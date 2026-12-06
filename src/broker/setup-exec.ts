// The owner's setup routes as the broker's SetupPort. Each approved request calls
// the same owner route the panel uses, with the password step-up already settled
// by the approval (decide checks it before dispatch). Results and failures are
// returned as plain sentences: no address, key or probe text reaches the agent.
import { HomectlError, type ProcessResult } from "../types";
import type { ScanRecords } from "./scan-records";
import { describeApprovalWait } from "./approval-wait";
import { APPROVAL_WAIT_PATH } from "./settings-routes";
import type { PresentedKey, SetupPort, SetupRun } from "./types";

export type OwnerCall = (
  path: string,
  input: Record<string, unknown>,
) => Promise<unknown>;

export interface SetupExecDeps {
  // The owner-hosts routes (scan, probe, enroll, access, remove, key-status).
  hosts: OwnerCall;
  // The policy routes (preset).
  policy: OwnerCall;
  // The scans the owner's scan route recorded. Read only: planning uses it.
  scans: ScanRecords;
  // The owner's settings routes (approval-wait).
  settings: OwnerCall;
  aiHelper?: OwnerCall;
  permissions?: OwnerCall;
  update?: (input: Record<string, unknown>) => Promise<unknown>;
}

const PRESET_LABEL: Record<string, string> = {
  conservative: "Ask me first",
  routine: "AI helps with small fixes",
  delegated: "AI rarely asks",
};

class GrantOutcomeUnknown extends Error {}

const KEYS_CHANGED =
  "The machine now shows a different key from the one on the card. Nothing was added. Ask for a new scan.";

interface ScanReply {
  keys?: { type: string; fingerprint: string }[];
}

// The text an agent may see for a failure: the message, with the requested
// address taken out. Other failures get one generic sentence.
function plainFailure(error: unknown, address: string | undefined): string {
  const text =
    error instanceof HomectlError
      ? error.message
      : "The change did not finish. The owner can see why in Details.";
  return address ? text.split(address).join("that address") : text;
}

function summary(
  kind: SetupRun["kind"],
  input: Record<string, unknown>,
  reply: unknown,
): string {
  const value = (reply ?? {}) as Record<string, unknown>;
  switch (kind) {
    case "scan": {
      const keys = (reply as ScanReply).keys ?? [];
      return `Found ${keys.length} host key(s) at the address. Nothing was added or trusted.`;
    }
    case "probe":
      return value.ok === true
        ? "The machine answered the check."
        : "The machine did not answer the check. The owner can see why in Details.";
    case "enroll":
      return `Added the machine with ${String(value.access ?? input.access)} access.`;
    case "access":
      return `${String(input.name)} now has ${String(input.access)} access.`;
    case "remove":
      return "Removed the machine from homectl.";
    case "preset":
      return `The AI permission setting is now ${PRESET_LABEL[String(input.preset)] ?? String(input.preset)}.`;
    case "create-key":
      return "The machine key is ready. The owner can retrieve its public half from Machines. The private key stays in the vault.";
    case "sudo-grant":
      return "The managed sudo rules were validated and verified on the machine.";
    case "ai-helper":
      return "The AI helper connection was saved. The key, if provided, is in the vault.";
    case "update":
      return `homectl ${String(input.version)} is staged. The service will restart to activate it.`;
    case "approval-wait":
      return `Requests now wait for you up to ${describeApprovalWait(Number(input.waitMs))}.`;
  }
}

export function ownerSetupPort(deps: SetupExecDeps): SetupPort {
  const keyStatus = async (name: string) =>
    (await deps.hosts("/v1/owner/hosts/key-status", { name })) as {
      present?: boolean;
    };
  return {
    supportsSudoGrant: deps.permissions !== undefined,
    supportsUpdate: deps.update !== undefined,
    async lastScan(address, port) {
      return deps.scans.last(address, port);
    },
    async keyReady(name) {
      return (await keyStatus(name)).present === true;
    },
    async run(request): Promise<ProcessResult> {
      const { kind, input } = request;
      const address =
        typeof input.address === "string" ? input.address : undefined;
      try {
        const reply = await execute(deps, request);
        return {
          exitCode: 0,
          stdout: summary(kind, input, reply),
          stderr: "",
        };
      } catch (error) {
        if (error instanceof GrantOutcomeUnknown) throw error;
        return {
          exitCode: 1,
          stdout: "",
          stderr:
            kind === "ai-helper"
              ? "The AI helper connection could not be saved. Check the owner panel."
              : plainFailure(error, address),
        };
      }
    },
  };
}

// Enrolment reads the machine's keys again. They must be exactly the keys the card
// showed (the recorded scan) and include the one the owner typed; otherwise the
// owner's confirmation no longer describes this machine, and nothing is added.
async function keysUnchanged(
  deps: SetupExecDeps,
  request: SetupRun,
  typed: string,
): Promise<void> {
  const recorded = (request.presented ?? [])
    .map((key: PresentedKey) => key.fingerprint)
    .sort();
  if (recorded.length === 0 || !recorded.includes(typed))
    throw new HomectlError(3, KEYS_CHANGED);
  const reply = (await deps.hosts("/v1/owner/hosts/scan", {
    address: request.input.address,
    port: request.input.port ?? 22,
  })) as ScanReply;
  const now = (reply.keys ?? []).map((key) => key.fingerprint).sort();
  if (
    now.length !== recorded.length ||
    now.some((fingerprint, index) => fingerprint !== recorded[index])
  )
    throw new HomectlError(3, KEYS_CHANGED);
}

// One approved request, through one owner route. Enrolment passes the fingerprint
// the owner typed; the route checks it against a fresh scan before it pins anything.
async function execute(
  deps: SetupExecDeps,
  request: SetupRun,
): Promise<unknown> {
  const { kind, input } = request;
  switch (kind) {
    case "scan":
      return deps.hosts("/v1/owner/hosts/scan", {
        address: input.address,
        port: input.port ?? 22,
      });
    case "create-key":
      return deps.hosts("/v1/owner/hosts/create-key", { name: input.name });
    case "probe":
      return deps.hosts("/v1/owner/hosts/probe", { name: input.name });
    case "enroll": {
      const typed = request.confirmFingerprint;
      if (typed === undefined)
        throw new HomectlError(
          3,
          "The owner has not confirmed the machine's fingerprint",
        );
      await keysUnchanged(deps, request, typed);
      return deps.hosts("/v1/owner/hosts/enroll", {
        ...input,
        fingerprint: typed,
      });
    }
    case "access":
      return deps.hosts("/v1/owner/hosts/access", {
        name: input.name,
        access: input.access,
      });
    case "remove":
      return deps.hosts("/v1/owner/hosts/remove", { name: input.name });
    case "preset":
      return deps.policy("/v1/owner/policy/preset", { preset: input.preset });
    case "sudo-grant": {
      if (!deps.permissions || !request.grantFingerprint)
        throw new HomectlError(
          3,
          "The sudo grant has no owner-reviewed preview",
        );
      const { apply } = (await deps.permissions("/v1/owner/hosts/apply-grant", {
        host: input.name,
        fingerprint: request.grantFingerprint,
      })) as { apply?: { status?: string } };
      if (
        apply?.status === "outcome-unknown" ||
        apply?.status === "restore-failed"
      )
        throw new GrantOutcomeUnknown(
          "The machine's sudo grant could not be verified",
        );
      if (apply?.status !== "applied" && apply?.status !== "unchanged")
        throw new HomectlError(
          3,
          "The sudo grant did not apply. Check the owner audit history.",
        );
      return apply;
    }
    case "ai-helper":
      if (!deps.aiHelper)
        throw new HomectlError(5, "The AI helper is unavailable");
      return deps.aiHelper("/v1/owner/ai-helper/connect", {
        provider: input.provider,
        baseUrl: input.baseUrl,
        model: input.model,
        ...(request.reviewerApiKey === undefined
          ? {}
          : { apiKey: request.reviewerApiKey }),
      });
    case "update":
      if (!deps.update)
        throw new HomectlError(5, "Service updates are unavailable");
      return deps.update(input);
    case "approval-wait":
      return deps.settings(APPROVAL_WAIT_PATH, { waitMs: input.waitMs });
  }
}
