// How the AI helper's decisions are going: what share it approved, denied or
// sent to the owner, and whether it still answers. Only the outcome and the
// time of each decision are kept, never the request, the command or the
// model's words. After a few failures in a row the owner is told once (push),
// and told again only after the helper has answered in between.
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import type { PolicyDecision } from "../core/contracts";
import { atomicReplace } from "../platform";
import type { RouteExtension } from "./server";

export type ReviewerResult = "allowed" | "denied" | "asked" | "failed";
export type ReviewerHealthStatus =
  "unused" | "working" | "unstable" | "failing";

interface Entry {
  at: number;
  result: ReviewerResult;
}

interface HealthFile {
  entries: Entry[];
  // Set when the owner was told the helper stopped; cleared by an answer.
  alertedAt?: number;
}

export interface ReviewerHealthView {
  status: ReviewerHealthStatus;
  windowDays: number;
  total: number;
  allowed: number;
  denied: number;
  asked: number;
  failed: number;
  consecutiveFailures: number;
  lastAnswerAt?: number;
  lastFailureAt?: number;
}

export const FAILURES_TO_ALERT = 3;
export const HEALTH_WINDOW_DAYS = 7;
const DAY_MS = 86_400_000;
const MAX_ENTRIES = 2000;
const RESULTS: readonly ReviewerResult[] = [
  "allowed",
  "denied",
  "asked",
  "failed",
];

// The helper's part in a decision, or undefined when it was not consulted.
// A decision with a model call that did not come from the reviewer is the
// fallback after a timeout, an error or an answer in the wrong format.
export function reviewerResult(
  decision: Pick<PolicyDecision, "source" | "verdict"> & {
    modelCalls?: number;
  },
): ReviewerResult | undefined {
  if (decision.source === "reviewer")
    return decision.verdict === "allow"
      ? "allowed"
      : decision.verdict === "deny"
        ? "denied"
        : "asked";
  if ((decision.modelCalls ?? 0) > 0) return "failed";
  return undefined;
}

function trailingFailures(entries: readonly Entry[]): number {
  let count = 0;
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (entries[i]?.result !== "failed") break;
    count += 1;
  }
  return count;
}

export function summarizeHealth(
  entries: readonly Entry[],
  now: number,
): ReviewerHealthView {
  const since = now - HEALTH_WINDOW_DAYS * DAY_MS;
  const recent = entries.filter((entry) => entry.at >= since);
  const count = (result: ReviewerResult) =>
    recent.filter((entry) => entry.result === result).length;
  const consecutiveFailures = trailingFailures(entries);
  const lastAnswer = [...entries]
    .reverse()
    .find((entry) => entry.result !== "failed");
  const lastFailure = [...entries]
    .reverse()
    .find((entry) => entry.result === "failed");
  const status: ReviewerHealthStatus =
    entries.length === 0
      ? "unused"
      : consecutiveFailures >= FAILURES_TO_ALERT
        ? "failing"
        : consecutiveFailures > 0
          ? "unstable"
          : "working";
  return {
    status,
    windowDays: HEALTH_WINDOW_DAYS,
    total: recent.length,
    allowed: count("allowed"),
    denied: count("denied"),
    asked: count("asked"),
    failed: count("failed"),
    consecutiveFailures,
    ...(lastAnswer ? { lastAnswerAt: lastAnswer.at } : {}),
    ...(lastFailure ? { lastFailureAt: lastFailure.at } : {}),
  };
}

export interface ReviewerHealthOptions {
  path: string;
  now: () => number;
  // Called once when the helper starts failing; errors are ignored.
  onFailing?: (view: ReviewerHealthView) => Promise<void> | void;
}

export class ReviewerHealth implements RouteExtension {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: ReviewerHealthOptions) {}

  async owner(path: string): Promise<unknown> {
    if (path !== "/v1/owner/ai-helper/health") return undefined;
    return this.view();
  }

  // Records the helper's part in one decision. Never throws: health is a
  // report, and a failed write must not fail the request it describes.
  observe(decision: PolicyDecision): Promise<void> {
    const result = reviewerResult(decision);
    if (result === undefined) return Promise.resolve();
    return this.record(result);
  }

  record(result: ReviewerResult): Promise<void> {
    const next = this.queue.then(async () => {
      const state = await this.read();
      const entries = [
        ...state.entries,
        { at: this.options.now(), result },
      ].slice(-MAX_ENTRIES);
      let alertedAt = result === "failed" ? state.alertedAt : undefined;
      const view = summarizeHealth(entries, this.options.now());
      const alert = view.status === "failing" && alertedAt === undefined;
      if (alert) alertedAt = this.options.now();
      await this.write({
        entries,
        ...(alertedAt !== undefined ? { alertedAt } : {}),
      });
      if (alert)
        await Promise.resolve(this.options.onFailing?.(view)).catch(
          () => undefined,
        );
    });
    this.queue = next.catch(() => undefined);
    return next.catch(() => undefined);
  }

  async view(): Promise<ReviewerHealthView> {
    await this.queue;
    return summarizeHealth((await this.read()).entries, this.options.now());
  }

  private async read(): Promise<HealthFile> {
    let source: string;
    try {
      source = await readFile(this.options.path, "utf8");
    } catch {
      return { entries: [] };
    }
    try {
      const parsed = JSON.parse(source) as Partial<HealthFile>;
      const entries = Array.isArray(parsed.entries)
        ? parsed.entries.filter(
            (entry): entry is Entry =>
              typeof entry?.at === "number" &&
              RESULTS.includes(entry.result as ReviewerResult),
          )
        : [];
      return {
        entries,
        ...(typeof parsed.alertedAt === "number"
          ? { alertedAt: parsed.alertedAt }
          : {}),
      };
    } catch {
      return { entries: [] };
    }
  }

  private async write(state: HealthFile): Promise<void> {
    const temp = `${this.options.path}.${randomUUID()}.tmp`;
    await writeFile(temp, `${JSON.stringify(state)}\n`, {
      encoding: "utf8",
      mode: 0o600,
      flag: "wx",
    });
    await atomicReplace(temp, this.options.path);
  }
}
