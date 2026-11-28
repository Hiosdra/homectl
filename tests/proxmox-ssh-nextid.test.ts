import { describe, expect, test } from "bun:test";
import { buildProxmoxPlan, providerFacts } from "../src/proxmox/catalogue";
import { runProxmoxCatalogue } from "../src/broker/proxmox-ssh";
import type {
  Machine,
  ProcessResult,
  ProcessSpec,
  ProviderConfig,
} from "../src/types";

// Synthetic host and provider only; the runner simulates pvesh over SSH.
const machine: Machine = {
  description: "Synthetic Proxmox host",
  transport: "ssh",
  access: "full",
  user: "ops",
  ssh_alias: "pve-host",
  address: "192.0.2.10",
  auth: {
    type: "keepassxc",
    entry: "homectl-pve-host",
    socket: "/tmp/homectl-synthetic/agent.sock",
    public_key: "/tmp/homectl-synthetic/pve-host.pub",
  },
};
const provider: ProviderConfig = {
  type: "proxmox",
  host: "pve-host",
  node: "pve-test",
  vmid_range: [100, 200],
  storages: ["local", "local-test"],
  templates: ["debian-13-standard.tar.zst"],
};
const catalogues = {
  create: {
    kind: "lxc",
    action: "create",
    vmid: 105,
    name: "authentik",
    template: "debian-13-standard.tar.zst",
    template_storage: "local",
    storage: "local-test",
    cores: 2,
    memory_mb: 2048,
    swap_mb: 512,
    disk_gb: 16,
    bridge: "vmbr0",
    address: "dhcp",
  },
  clone: {
    kind: "qemu",
    action: "clone",
    vmid: 105,
    template: 100,
    name: "sample-clone",
    storage: "local-test",
  },
} as const;
const ok = (stdout: string): ProcessResult => ({
  exitCode: 0,
  stdout,
  stderr: "",
});

async function attempt(action: keyof typeof catalogues, nextid: ProcessResult) {
  const catalogue = catalogues[action];
  const { argv } = buildProxmoxPlan(catalogue, providerFacts(provider));
  const commands: string[] = [];
  let released = false;
  const result = await runProxmoxCatalogue(
    "/tmp/homectl-synthetic/inventory.yaml",
    machine,
    provider,
    catalogue,
    argv,
    async () => {
      released = true;
    },
    async (spec: ProcessSpec) => {
      const inner = JSON.parse(spec.stdin ?? "{}") as ProcessSpec;
      const command = inner.argv.at(-1) ?? "";
      commands.push(command);
      if (command.includes("'/cluster/status'"))
        return ok(
          JSON.stringify([{ type: "node", name: "pve-test", local: 1 }]),
        );
      if (command.includes("'/cluster/nextid'")) {
        expect(command).toContain("'--vmid' '105'");
        return nextid;
      }
      return ok("");
    },
  );
  const guest = commands.filter((c) => !c.includes("'pvesh'"));
  return { result, released, guest };
}

describe.each(["create", "clone"] as const)("%s VMID check", (action) => {
  // Live pvesh answered `/cluster/nextid --vmid 105` with the JSON text "105".
  test.each([
    ["number", ok("105")],
    ["JSON string", ok('"105"')],
  ])("Proxmox confirming 105 as a %s runs the guest command", async (_, r) => {
    const { result, released, guest } = await attempt(action, r);
    expect(result.exitCode).toBe(0);
    expect(released).toBe(true);
    expect(guest).toHaveLength(1);
  });

  test.each([
    ["another ID", ok('"106"')],
    ["another numeric ID", ok("106")],
    ["non-canonical text", ok('"0105"')],
    ["invalid JSON", ok("105 free")],
    ["an empty answer", ok("")],
    ["a non-zero exit", { exitCode: 2, stdout: '"105"', stderr: "" }],
  ])("%s blocks before any guest command", async (_, r) => {
    const { result, released, guest } = await attempt(action, r);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("No guest command was sent");
    expect(released).toBe(false);
    expect(guest).toEqual([]);
  });
});
