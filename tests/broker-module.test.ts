import {
  afterEach,
  beforeEach,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NonceLedger } from "../src/approvals/ledger";
import { agentMethod } from "../src/broker/agent-methods";
import { BasicPolicy } from "../src/broker/basic-policy";
import { ClientAdmin } from "../src/broker/clients-admin";
import { inventoryPort } from "../src/broker/daemon";
import { Broker } from "../src/broker/engine";
import { modulesExecutor } from "../src/broker/module-exec";
import { planProxmoxRequest } from "../src/broker/proxmox-submit";
import { BrokerStore } from "../src/broker/store";
import type { ExecutorPort } from "../src/broker/types";
import { ClientRegistry } from "../src/control/clients";
import { loadOrCreateDeviceKey } from "../src/control/device-key";
import type { ClientIdentity } from "../src/control/types";
import { parseInventory } from "../src/inventory";
import { runTool } from "../src/mcp/tools";
import { certificateDigest } from "../src/modules/unifi/client";
import { inventoryText } from "./proxmox-test-inventory";
import { WHY } from "./request-context-fixture";
import { fakeConsole, UNIFI_TEST_CERT } from "./unifi-fixture";

setDefaultTimeout(60_000);

// UniFi requests through the broker against a fake console. Synthetic names and
// addresses only; nothing contacts a network device.
const MAC = "aa:bb:cc:dd:ee:ff";
const ID = "0123456789abcdef01234567";
let dir: string;
let inventoryPath: string;
let fake: ReturnType<typeof fakeConsole>;
const clock = 1_800_000_000_000;
const brokers: Broker[] = [];
const agent: ClientIdentity = {
  id: "codex-pc",
  name: "Codex",
  scopes: ["plan:create", "status:read"],
  hosts: ["unifi"],
};

function unifiInventory(enabled: boolean, certFile: string) {
  return `version: 1
machines:
  nas:
    description: Synthetic NAS
    transport: local
    access: user
modules:
  unifi:
    enabled: ${enabled}
    url: https://192.0.2.1
    site: default
    cert_file: ${JSON.stringify(certFile)}
    cert_sha256: ${certificateDigest(UNIFI_TEST_CERT)}
    credential_entry: homectl-unifi
`;
}

async function makeBroker() {
  const key = await loadOrCreateDeviceKey(dir);
  const executor: ExecutorPort = {
    run: async () => {
      throw new Error("no ssh in this test");
    },
    modules: modulesExecutor({
      inventoryPath,
      credentials: async () => ({ username: "homectl", password: "pw" }),
      fetcher: fake.fetcher,
    }),
  };
  const broker = new Broker({
    store: new BrokerStore(dir),
    ledger: new NonceLedger(dir, () => clock),
    key,
    device: { id: "dev-test-0000000000", name: "test" },
    policy: new BasicPolicy(),
    inventory: inventoryPort(inventoryPath),
    executor,
    now: () => clock,
    approvalSurface: "http://127.0.0.1:7448/approvals",
  });
  await broker.init();
  brokers.push(broker);
  return broker;
}

const unifi = (broker: Broker, input: Record<string, unknown>, who = agent) =>
  agentMethod(broker, "/v1/module", { ...WHY, module: "unifi", ...input }, who);

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "homectl-broker-unifi-"));
  const certFile = join(dir, "unifi-cert.pem");
  await writeFile(certFile, UNIFI_TEST_CERT);
  inventoryPath = join(dir, "inventory.yaml");
  await writeFile(inventoryPath, unifiInventory(true, certFile));
  fake = fakeConsole({
    "/proxy/network/api/s/default/stat/device": [{ mac: MAC, name: "USW" }],
  });
});

afterEach(async () => {
  for (const b of brokers.splice(0))
    await Promise.race([b.settled(), Bun.sleep(500)]);
  await rm(dir, { recursive: true, force: true });
});

describe("UniFi through the broker", () => {
  test("a read through the MCP tool runs at once and returns redacted data", async () => {
    const broker = await makeBroker();
    const result = await runTool(
      { call: (path, input) => agentMethod(broker, path, input, agent) },
      "unifi",
      { ...WHY, method: "GET", path: "stat/device" },
    );
    expect(result.isError).toBe(false);
    await broker.settled();
    const [view] = await broker.list(agent);
    expect(view?.state).toBe("succeeded");
    expect(view?.host).toBe("unifi");
    expect(view?.result?.stdout).toContain("USW");
  });

  test("a device restart waits for the owner, then runs once", async () => {
    const broker = await makeBroker();
    const view = (await unifi(broker, {
      method: "POST",
      path: "cmd/devmgr",
      body: { cmd: "restart", mac: MAC },
    })) as { id: string; state: string; fingerprint: string };
    expect(view.state).toBe("awaiting-approval");
    expect(fake.calls).toEqual([]);
    const op = await broker.operation(view.id);
    expect(op?.module).toEqual({
      id: "unifi",
      request: {
        method: "POST",
        path: "cmd/devmgr",
        body: { cmd: "restart", mac: MAC },
      },
    });
    await broker.decide({
      operationId: view.id,
      fingerprint: view.fingerprint,
      decision: "approve-once",
      surface: "panel",
      stepUp: false,
    });
    await broker.settled();
    expect((await broker.status(agent, view.id)).state).toBe("succeeded");
    expect(fake.calls[1]).toMatchObject({
      method: "POST",
      path: "/proxy/network/api/s/default/cmd/devmgr",
      body: { cmd: "restart", mac: MAC },
    });
  });

  test("a fixed IP for a UUID client is sent only after approval", async () => {
    const broker = await makeBroker();
    const path = "rest/user/5ae068c8-bd74-4a2d-8391-ace1cfcc25d8";
    const body = {
      use_fixedip: true,
      fixed_ip: "192.0.2.42",
      network_id: "a0abdc1f-aa83-44c9-a64f-ce28ac73994f",
    };
    const view = (await unifi(broker, {
      method: "PUT",
      path,
      body,
    })) as { id: string; state: string; fingerprint: string };
    expect(view.state).toBe("awaiting-approval");
    expect(fake.calls).toEqual([]);

    const decision = {
      operationId: view.id,
      fingerprint: view.fingerprint,
      decision: "approve-once",
      surface: "panel",
    } as const;
    await expect(broker.decide({ ...decision, stepUp: false })).rejects.toThrow(
      "confirm your identity",
    );
    expect(fake.calls).toEqual([]);
    await broker.decide({ ...decision, stepUp: true });
    await broker.settled();

    expect((await broker.status(agent, view.id)).state).toBe("succeeded");
    expect(fake.calls.filter((call) => call.method === "PUT")).toMatchObject([
      { path: `/proxy/network/api/s/default/${path}`, body },
    ]);
  });

  test("a network change needs the owner's password and cannot be remembered", async () => {
    const broker = await makeBroker();
    const view = (await unifi(broker, {
      method: "PUT",
      path: `rest/networkconf/${ID}`,
      body: { vlan: 51 },
    })) as { id: string; fingerprint: string };
    const decide = (
      decision: "approve-once" | "approve-remember",
      stepUp: boolean,
    ) =>
      broker.decide({
        operationId: view.id,
        fingerprint: view.fingerprint,
        decision,
        surface: "panel",
        stepUp,
      });
    await expect(decide("approve-once", false)).rejects.toThrow(
      "confirm your identity",
    );
    await expect(decide("approve-remember", true)).rejects.toThrow();
    await decide("approve-once", true);
    await broker.settled();
    expect((await broker.status(agent, view.id)).state).toBe("succeeded");
  });

  test("an uncommon request waits for the owner and cannot be remembered", async () => {
    const broker = await makeBroker();
    const path = "v2/new-resource/1";
    const body = { enabled: false };
    const view = (await unifi(broker, { method: "PATCH", path, body })) as {
      id: string;
      fingerprint: string;
      state: string;
    };
    expect(view.state).toBe("awaiting-approval");
    const decision = {
      operationId: view.id,
      fingerprint: view.fingerprint,
      surface: "panel",
    } as const;
    await expect(
      broker.decide({ ...decision, decision: "approve-once", stepUp: false }),
    ).rejects.toThrow("confirm your identity");
    await expect(
      broker.decide({
        ...decision,
        decision: "approve-remember",
        stepUp: true,
      }),
    ).rejects.toThrow();
    expect(fake.calls).toEqual([]);
    await broker.decide({
      ...decision,
      decision: "approve-once",
      stepUp: true,
    });
    await broker.settled();
    expect((await broker.status(agent, view.id)).state).toBe("succeeded");
    expect(fake.calls.filter((call) => call.method === "PATCH")).toMatchObject([
      { path: "/proxy/network/v2/api/site/default/new-resource/1", body },
    ]);
  });

  test("switching to Read only invalidates a queued write and denies new writes", async () => {
    const broker = await makeBroker();
    const view = (await unifi(broker, {
      method: "POST",
      path: "cmd/stamgr",
      body: { cmd: "block-sta", mac: MAC },
    })) as { id: string; fingerprint: string };
    const text = await readFile(inventoryPath, "utf8");
    await writeFile(
      inventoryPath,
      text.replace("site: default", "site: default\n    mode: read-only"),
    );
    await broker.decide({
      operationId: view.id,
      fingerprint: view.fingerprint,
      decision: "approve-once",
      surface: "panel",
      stepUp: false,
    });
    await broker.settled();
    expect((await broker.status(agent, view.id)).state).toBe("failed");
    await expect(
      unifi(broker, {
        method: "POST",
        path: "cmd/stamgr",
        body: { cmd: "block-sta", mac: MAC },
      }),
    ).rejects.toThrow("Read only mode");
    expect(fake.calls).toEqual([]);
  });

  test("refusals: not granted, module off, unknown request, other modules", async () => {
    const broker = await makeBroker();
    await expect(
      unifi(
        broker,
        { method: "GET", path: "stat/device" },
        { ...agent, hosts: ["nas"] },
      ),
    ).rejects.toThrow("not in this client's grants");
    await expect(
      unifi(broker, { method: "GET", path: "rest/account" }),
    ).rejects.toThrow("cannot be requested");
    await expect(
      agentMethod(broker, "/v1/module", { ...WHY, module: "proxmox" }, agent),
    ).rejects.toThrow("use their own tool");
    await writeFile(
      inventoryPath,
      unifiInventory(false, join(dir, "unifi-cert.pem")),
    );
    await expect(
      unifi(broker, { method: "GET", path: "stat/device" }),
    ).rejects.toThrow("turned off");
    expect(await broker.list(agent)).toEqual([]);
    expect(fake.calls).toEqual([]);
  });

  test("editing assistant access uses the same enabled targets as the panel", async () => {
    const registry = new ClientRegistry(join(dir, "clients.json"));
    const admin = new ClientAdmin(registry, inventoryPort(inventoryPath), dir);
    const { token } = await admin.create({ ...agent, hosts: ["nas"] });
    expect((await admin.accessOptions()).hosts).toEqual(["nas", "unifi"]);

    await admin.updateAccess(agent.id, { hosts: ["nas", "unifi"] });
    expect(await registry.authenticate(token)).toMatchObject({
      hosts: ["nas", "unifi"],
      scopes: agent.scopes,
    });
    await expect(
      admin.updateAccess(agent.id, { hosts: ["nas", "missing"] }),
    ).rejects.toThrow("Unknown inventory host(s): missing");
    expect(await registry.authenticate(token)).toMatchObject({
      hosts: ["nas", "unifi"],
    });

    await writeFile(
      inventoryPath,
      unifiInventory(false, join(dir, "unifi-cert.pem")),
    );
    expect((await admin.accessOptions()).hosts).toEqual(["nas"]);
    await admin.updateAccess(agent.id, { hosts: ["nas"] });
    await expect(
      admin.updateAccess(agent.id, { hosts: ["nas", "unifi"] }),
    ).rejects.toThrow("Unknown inventory host(s): unifi");
    expect(await registry.authenticate(token)).toMatchObject({
      hosts: ["nas"],
    });
  });
});

describe("inventory rules for modules", () => {
  test("an enabled module reserves its name and needs complete settings", () => {
    const certFile = join(tmpdir(), "c.pem");
    expect(() =>
      parseInventory(
        unifiInventory(true, certFile).replace("  nas:", "  unifi:"),
      ),
    ).toThrow("used by the UniFi Network module");
    expect(() =>
      parseInventory(
        `version: 1\nmachines: {}\nmodules:\n  unifi:\n    enabled: true\n`,
      ),
    ).toThrow("address");
    // Off, a module may keep partial settings, and a machine may use its name.
    expect(() =>
      parseInventory(
        `version: 1\nmachines: {}\nmodules:\n  unifi:\n    enabled: false\n    url: https://192.0.2.1\n`,
      ),
    ).not.toThrow();
  });
});

describe("the Proxmox switch", () => {
  test("with Proxmox off, the proxmox tool refuses and points to exec", async () => {
    const caFile = join(dir, "ca.pem");
    await writeFile(caFile, UNIFI_TEST_CERT);
    await writeFile(
      inventoryPath,
      `${inventoryText(caFile)}modules:\n  proxmox:\n    enabled: false\n`,
    );
    const port = inventoryPort(inventoryPath);
    const client = { ...agent, hosts: ["pve-host"] };
    const raw = { host: "pve-host", method: "GET", path: "/version" };
    await expect(planProxmoxRequest(port, client, raw)).rejects.toThrow(
      "Run qm or pct through exec",
    );
    await writeFile(inventoryPath, inventoryText(caFile));
    await expect(planProxmoxRequest(port, client, raw)).resolves.toBeDefined();
  });
});
