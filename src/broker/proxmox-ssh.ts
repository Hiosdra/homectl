import { dirname, join } from "node:path";
import { credentialSpec } from "../credentials";
import { workerArgv } from "../operations";
import { run } from "../process";
import { trustedHostProbeSpec } from "../transports";
import { HomectlError, type Machine, type Runner } from "../types";

export function proxmoxSsh(
  inventoryPath: string,
  machine: Machine,
  runner: Runner = run,
) {
  if (
    machine.access !== "full" ||
    machine.transport !== "ssh" ||
    machine.auth?.type !== "keepassxc"
  )
    throw new HomectlError(
      3,
      "The Proxmox catalogue needs a full-access SSH host with a managed key",
    );
  const knownHosts = join(dirname(inventoryPath), "known_hosts");
  return (argv: string[], timeoutMs = 10_000) =>
    runner(
      credentialSpec(
        machine.auth,
        {
          ...trustedHostProbeSpec(
            machine,
            [...(machine.user === "root" ? [] : ["sudo", "-n"]), ...argv],
            knownHosts,
          ),
          timeoutMs,
        },
        workerArgv,
      ),
    );
}

export async function readProxmoxSsh(
  call: ReturnType<typeof proxmoxSsh>,
  path: string,
  params: string[] = [],
): Promise<unknown> {
  const result = await call([
    "pvesh",
    "--noproxy",
    "get",
    path,
    "--output-format",
    "json",
    ...params,
  ]);
  if (result.exitCode === 0) {
    try {
      return JSON.parse(result.stdout);
    } catch {
      // An invalid result cannot prove a precondition.
    }
  }
  return undefined;
}

export async function localProxmoxNode(call: ReturnType<typeof proxmoxSsh>) {
  const nodes = await readProxmoxSsh(call, "/cluster/status");
  const local = Array.isArray(nodes)
    ? nodes.filter((entry) => entry?.type === "node" && entry.local === 1)
    : [];
  const name: unknown = local.length === 1 ? local[0]?.name : undefined;
  if (typeof name !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9-]{0,62}$/.test(name))
    throw new HomectlError(
      3,
      "Could not identify the local Proxmox node over SSH",
    );
  return name;
}
