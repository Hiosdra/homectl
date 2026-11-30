// End to end over the real transport (unix socket on POSIX, loopback TCP on
// Windows): migrate, start the daemon, create an agent client as the owner,
// run a safe command, and get a risky one approved by the owner.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callBroker } from "../src/broker/client";
import { startDaemon } from "../src/broker/daemon";
import { FileVerifier } from "../src/broker/owner";
import { compatPaths } from "../src/broker/paths";
import { MARKER_FILE } from "../src/migrate";
import { WHY } from "./request-context-fixture";

let dir: string;
let stop: (() => Promise<void>) | undefined;
const PASSWORD = "owner password for tests";

// Real password verification with small test-only Argon2 settings. The daemon's
// default (64 MiB per check) made these tests run past bun's 5 s timeout on Windows.
const setOwnerPassword = (inventoryPath: string) =>
  new FileVerifier(join(compatPaths(inventoryPath).state, "owner.json"), {
    iterations: 1,
    memorySize: 1024,
    parallelism: 1,
  }).set(PASSWORD);

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "homectl-daemon-"));
  await writeFile(
    join(dir, "inventory.yaml"),
    "version: 1\nmachines:\n  pc:\n    description: this computer\n    transport: local\n    access: user\n",
  );
});
afterEach(async () => {
  await stop?.();
  stop = undefined;
  await rm(dir, { recursive: true, force: true });
});

test("agent and owner flows through the running daemon", async () => {
  const inventoryPath = join(dir, "inventory.yaml");
  const paths = compatPaths(inventoryPath);
  const ran: string[][] = [];
  const daemon = await startDaemon({
    mode: "compat",
    ...paths,
    inventoryPath,
    sshConfigPath: join(dir, "ssh_config"),
    panelOrigin: "http://127.0.0.1:7448",
    executor: {
      run: async ({ argv }) => {
        ran.push(argv);
        return { exitCode: 0, stdout: "fine", stderr: "" };
      },
    },
  });
  stop = daemon.stop;
  // Automatic migration marked the workspace.
  expect(
    JSON.parse(await readFile(join(dir, MARKER_FILE), "utf8")).data_version,
  ).toBe(3);
  await setOwnerPassword(inventoryPath);
  const endpoint = daemon.endpoint;

  const { token: owner } = await callBroker<{ token: string }>(
    "/v1/owner/login",
    { password: PASSWORD },
    { endpoint },
  );
  const asOwner = { endpoint, authorization: `Owner ${owner}` };
  await expect(
    callBroker(
      "/v1/owner/clients/create",
      { id: "codex-pc", name: "Codex", hosts: ["pc"] },
      asOwner,
    ),
  ).rejects.toThrow("owner password");
  const created = await callBroker<{ token: string }>(
    "/v1/owner/clients/create",
    { id: "codex-pc", name: "Codex", hosts: ["pc"], password: PASSWORD },
    asOwner,
  );
  const asAgent = { endpoint, authorization: `Bearer ${created.token}` };

  const safe = await callBroker<{ state: string; result: { stdout: string } }>(
    "/v1/exec",
    { ...WHY, host: "pc", argv: ["hostname"], waitMs: 5000 },
    asAgent,
  );
  expect(safe.state).toBe("succeeded");
  expect(safe.result.stdout).toBe("fine");

  const risky = await callBroker<{
    id: string;
    fingerprint: string;
    state: string;
    approvalSurface: string;
  }>(
    "/v1/exec",
    { ...WHY, host: "pc", argv: ["systemctl", "--user", "restart", "x"] },
    asAgent,
  );
  expect(risky.state).toBe("awaiting-approval");
  expect(risky.approvalSurface).toContain("127.0.0.1:7448");
  // The agent's token cannot decide.
  await expect(
    callBroker(
      "/v1/owner/decide",
      {
        operationId: risky.id,
        fingerprint: risky.fingerprint,
        decision: "approve-once",
      },
      { endpoint, authorization: `Owner ${created.token}` },
    ),
  ).rejects.toThrow();
  await callBroker(
    "/v1/owner/decide",
    {
      operationId: risky.id,
      fingerprint: risky.fingerprint,
      decision: "approve-once",
      password: PASSWORD,
    },
    asOwner,
  );
  const done = await callBroker<{ state: string }>(
    "/v1/wait",
    { id: risky.id, timeoutMs: 5000 },
    asAgent,
  );
  expect(done.state).toBe("succeeded");
  expect(ran.length).toBe(2);

  // Event catch-up: the owner sees every event, an agent only its own, and
  // a request without a token sees nothing.
  const poll = async (path: string, authorization?: string) => {
    const unix = endpoint.transport === "unix";
    const response = await fetch(
      unix ? `http://localhost${path}` : `${endpoint.address}${path}`,
      {
        ...(authorization ? { headers: { authorization } } : {}),
        ...(unix ? { unix: endpoint.address } : {}),
      } as RequestInit,
    );
    return {
      status: response.status,
      events:
        response.status === 200
          ? ((await response.json()) as { events: { audience: string[] }[] })
              .events
          : [],
    };
  };
  const ownerView = await poll("/v1/owner/events/poll", `Owner ${owner}`);
  expect(ownerView.events.length).toBeGreaterThan(0);
  const agentView = await poll("/v1/events/poll", `Bearer ${created.token}`);
  expect(agentView.events.length).toBe(ownerView.events.length);
  expect(agentView.events.every((e) => e.audience.includes("codex-pc"))).toBe(
    true,
  );
  expect((await poll("/v1/events/poll")).status).toBe(401);
  expect(
    (await poll("/v1/owner/events/poll", `Bearer ${created.token}`)).status,
  ).toBe(401);

  const queued = await callBroker<{
    id: string;
    fingerprint: string;
    state: string;
  }>(
    "/v1/exec",
    { ...WHY, host: "pc", argv: ["systemctl", "--user", "restart", "queued"] },
    asAgent,
  );
  expect(queued.state).toBe("awaiting-approval");
  // Revocation takes effect on the next request.
  await callBroker("/v1/owner/clients/revoke", { id: "codex-pc" }, asOwner);
  const refused = await callBroker<{
    operation: { state: string; reason: string };
    grant?: unknown;
  }>(
    "/v1/owner/decide",
    {
      operationId: queued.id,
      fingerprint: queued.fingerprint,
      decision: "approve-once",
      password: PASSWORD,
    },
    asOwner,
  );
  expect(refused.operation).toMatchObject({
    state: "failed",
    reason: "client-grant-changed",
  });
  expect(refused.grant).toBeUndefined();
  expect(ran).toHaveLength(2);
  // A revoked key is told apart from a missing one, and both point to the panel.
  await expect(callBroker("/v1/whoami", {}, asAgent)).rejects.toThrow(
    "did not accept this assistant's key",
  );
  await expect(callBroker("/v1/whoami", {}, asAgent)).rejects.toThrow(
    "→ Assistants",
  );
  await expect(callBroker("/v1/whoami", {}, { endpoint })).rejects.toThrow(
    "Client token required",
  );
});

test("owner grants default to the current inventory, and edits keep the existing agent token", async () => {
  const inventoryPath = join(dir, "inventory.yaml");
  const addMachine = async (name: string) =>
    writeFile(
      inventoryPath,
      (await readFile(inventoryPath, "utf8")) +
        `  ${name}:\n    description: test machine\n    transport: local\n    access: user\n`,
    );
  await addMachine("nas");
  const daemon = await startDaemon({
    mode: "compat",
    ...compatPaths(inventoryPath),
    inventoryPath,
    sshConfigPath: join(dir, "ssh_config"),
    panelOrigin: "http://127.0.0.1:7448",
    executor: { run: async () => ({ exitCode: 0, stdout: "ok", stderr: "" }) },
  });
  stop = daemon.stop;
  await setOwnerPassword(inventoryPath);
  const endpoint = daemon.endpoint;
  const { token: owner } = await callBroker<{ token: string }>(
    "/v1/owner/login",
    { password: PASSWORD },
    { endpoint },
  );
  const asOwner = { endpoint, authorization: `Owner ${owner}` };
  const create = (id: string, hosts?: string[]) =>
    callBroker<{ token: string }>(
      "/v1/owner/clients/create",
      { id, name: id, hosts, password: PASSWORD },
      asOwner,
    );
  const defaults = await create("defaults");
  const limited = await create("limited", ["pc"]);
  await expect(create("empty", [])).rejects.toThrow(
    "at least one explicit host grant",
  );
  const asDefault = { endpoint, authorization: `Bearer ${defaults.token}` };
  const asLimited = { endpoint, authorization: `Bearer ${limited.token}` };

  await addMachine("later");
  expect(await callBroker("/v1/whoami", {}, asDefault)).toMatchObject({
    hosts: ["nas", "pc"],
  });
  expect(await callBroker("/v1/whoami", {}, asLimited)).toMatchObject({
    hosts: ["pc"],
  });
  const edit = { id: "limited", hosts: ["later", "pc"] };
  const path = "/v1/owner/clients/access";
  await expect(callBroker(path, edit, asOwner)).rejects.toThrow(
    "owner password",
  );
  await expect(
    callBroker(path, { ...edit, password: PASSWORD }, asLimited),
  ).rejects.toThrow("Owner requests must come from the homectl panel");
  await expect(
    callBroker(
      path,
      { ...edit, hosts: ["missing"], password: PASSWORD },
      asOwner,
    ),
  ).rejects.toThrow("Unknown inventory");
  await expect(
    callBroker(
      path,
      { id: "limited", scopes: ["approve:decide"], password: PASSWORD },
      asOwner,
    ),
  ).rejects.toThrow("Scope cannot be changed");
  await callBroker(path, { ...edit, password: PASSWORD }, asOwner);
  expect(await callBroker("/v1/whoami", {}, asLimited)).toMatchObject({
    hosts: ["later", "pc"],
  });

  const exec = () =>
    callBroker(
      "/v1/exec",
      { ...WHY, host: "later", argv: ["hostname"], waitMs: 5000 },
      asLimited,
    );
  expect(await exec()).toMatchObject({ state: "succeeded" });
  await callBroker(
    path,
    { id: "limited", scopes: ["status:read"], password: PASSWORD },
    asOwner,
  );
  await expect(exec()).rejects.toThrow();
  expect(await callBroker("/v1/whoami", {}, asLimited)).toMatchObject({
    hosts: ["later", "pc"],
    scopes: ["status:read"],
  });
  await callBroker(
    path,
    { id: "limited", hosts: [], scopes: ["plan:create"], password: PASSWORD },
    asOwner,
  );
  await expect(exec()).rejects.toThrow();
  expect(await callBroker("/v1/whoami", {}, asLimited)).toMatchObject({
    hosts: [],
  });
  await callBroker("/v1/owner/clients/revoke", { id: "limited" }, asOwner);
  await expect(
    callBroker(path, { ...edit, password: PASSWORD }, asOwner),
  ).rejects.toThrow("Unknown or revoked client");
});
