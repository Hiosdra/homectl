// Turns an agent's integration-module request (kind "module") into the operation
// base and the policy request the engine submits. The module's target ("unifi")
// is granted to agents like a machine name, so the same grants, approvals and
// audit apply. Grants are checked before the module is read.
import { hasScope, permitsHost } from "../control/clients";
import { fingerprint } from "../control/canonical";
import type { ClientIdentity } from "../control/types";
import type { ActionRequest } from "../core/contracts";
import { activeConfig, moduleById } from "../modules/registry";
import { HomectlError } from "../types";
import type { OperationBase } from "./submit";
import type { InventoryPort } from "./types";

const NOT_GRANTED = "Host is not in this client's grants";
const TASK_PATTERN = /^tsk_[A-Za-z0-9_-]{8,64}$/;

export interface ModuleOperationRequest {
  id: string;
  request: Record<string, unknown>;
}

// True when the module's settings changed since the request was planned. Such
// an operation never runs: the owner must see a fresh plan.
export async function moduleChanged(
  inventory: InventoryPort,
  op: { module?: ModuleOperationRequest; moduleHash?: string },
): Promise<boolean> {
  if (op.module === undefined) return false;
  if (!inventory.load) return true;
  const current = await inventory.load();
  return fingerprint(current.modules?.[op.module.id] ?? null) !== op.moduleHash;
}

export async function planModuleRequest(
  inventory: InventoryPort,
  client: ClientIdentity,
  raw: unknown,
): Promise<{
  base: OperationBase;
  request: ActionRequest;
  narrative?: string;
}> {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw))
    throw new HomectlError(2, "Expected a request object");
  const {
    module: id,
    task,
    narrative,
    ...input
  } = raw as Record<string, unknown>;
  if (typeof id !== "string") throw new HomectlError(2, "module is required");
  if (
    task !== undefined &&
    (typeof task !== "string" || !TASK_PATTERN.test(task))
  )
    throw new HomectlError(2, "task must be a task id");
  if (
    narrative !== undefined &&
    (typeof narrative !== "string" || narrative.length > 2000)
  )
    throw new HomectlError(2, "narrative must be text up to 2000 characters");
  const module = moduleById(id);
  if (module.target === undefined || !module.plan)
    throw new HomectlError(2, `${module.title} requests use their own tool`);
  const host = module.target;
  if (!hasScope(client, "plan:create") || !permitsHost(client, host))
    throw new HomectlError(3, NOT_GRANTED);
  if (!inventory.load)
    throw new HomectlError(
      5,
      "Integration modules are not available on this broker",
    );
  const current = await inventory.load();
  const config = activeConfig(current, id);
  const plan = module.plan(input, config as Record<string, unknown>);
  const machine = await inventory.machine(host);
  return {
    base: {
      client: client.id,
      ...(typeof task === "string" ? { task } : {}),
      host,
      argv: plan.argv,
      impact: plan.impact,
      classification: plan.classification,
      sudo: false,
      risk: plan.risk,
      machineHash: fingerprint(machine ?? null),
      module: { id, request: plan.request },
      moduleHash: fingerprint(current.modules?.[id] ?? null),
      ownerOnly: plan.ownerOnly,
      area: plan.area,
    },
    request: {
      client: client.id,
      ...(typeof task === "string" ? { task } : {}),
      kind: "module",
      host,
      argv: plan.argv,
      sudo: false,
      classification: plan.classification,
      risk: plan.risk,
      ...(typeof narrative === "string" ? { narrative } : {}),
    },
    ...(typeof narrative === "string" ? { narrative } : {}),
  };
}
