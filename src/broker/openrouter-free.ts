// "OpenRouter, always free": an AI helper that uses only OpenRouter's free
// models. It tries free decision models first (they pick allow, deny or ask
// with a probability), then free chat models. When a model does not answer in
// time, answers with an error, or answers in the wrong format, it moves on to
// the next one, and rests that model for a while so a working one is tried
// first next time. A paid model is never called: every candidate comes from
// OpenRouter's own list and must be marked free there (an id ending in ":free"
// or a price of zero), and the built-in decision models end in ":free".
import { httpReviewer, ReviewerRequestError } from "../authz/http-reviewer";
import { parseReviewerOutput } from "../authz/reviewer";
import type { Reviewer, ReviewerInput, ReviewerOutput } from "../authz/types";
import { isRecord } from "../authz/validate";

export const OPENROUTER_FREE_MODEL = "auto-free";
export const FREE_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";
export const FREE_DECISIONS_URL = "https://openrouter.ai/api/alpha/decisions";
export const FREE_MODELS_URL = "https://openrouter.ai/api/v1/models";
export const FREE_DECISION_MODELS_URL = `${FREE_MODELS_URL}?output_modalities=decisions`;
// Used when OpenRouter's list cannot be read. Both are free per OpenRouter.
export const FREE_DECIDERS = [
  "perplexity/pplx-decider-v1.3:free",
  "perplexity/pplx-decider-flash-v1.3:free",
] as const;

export const ATTEMPT_TIMEOUT_MS = 4_000;
export const MAX_ATTEMPTS = 5;
// The whole chain's budget, used instead of the single-model default.
export const CHAIN_TIMEOUT_MS = ATTEMPT_TIMEOUT_MS * MAX_ATTEMPTS + 2_000;
const CATALOG_TIMEOUT_MS = 2_000;
const CATALOG_TTL_MS = 60 * 60_000;
export const COOLDOWN_MS = 10 * 60_000;
const MAX_CHAT_CANDIDATES = 20;
const MAX_REASON = 300;

export interface FreeCandidate {
  model: string;
  protocol: "decisions" | "openai-chat";
}

export interface FreeChainOptions {
  getApiKey: () => Promise<string | undefined>;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

function priceIsZero(value: unknown): boolean {
  const n = typeof value === "string" ? Number(value) : value;
  return n === 0;
}

// True only when OpenRouter itself marks the model as free.
export function isFreeModel(raw: unknown): raw is { id: string } {
  if (!isRecord(raw) || typeof raw.id !== "string" || raw.id.length > 200)
    return false;
  if (raw.id.endsWith(":free")) return true;
  const pricing = raw.pricing;
  return (
    isRecord(pricing) &&
    priceIsZero(pricing.prompt) &&
    priceIsZero(pricing.completion) &&
    (pricing.request === undefined || priceIsZero(pricing.request))
  );
}

function writesText(raw: Record<string, unknown>): boolean {
  const arch = raw.architecture;
  if (!isRecord(arch) || !Array.isArray(arch.output_modalities)) return true;
  return arch.output_modalities.includes("text");
}

async function freeIds(
  url: string,
  apiKey: string | undefined,
  fetchImpl: typeof fetch,
  keep: (raw: Record<string, unknown>) => boolean,
): Promise<string[] | undefined> {
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
      redirect: "error",
      signal: AbortSignal.timeout(CATALOG_TIMEOUT_MS),
    });
    if (!response.ok) return undefined;
    const body: unknown = await response.json();
    if (!isRecord(body) || !Array.isArray(body.data)) return undefined;
    return body.data
      .filter((raw) => isFreeModel(raw) && keep(raw as Record<string, unknown>))
      .map((raw) => (raw as { id: string }).id);
  } catch {
    return undefined;
  }
}

// The candidates in priority order: free decision models, then free chat
// models. A list that cannot be read leaves the built-in free deciders.
export async function freeCandidates(
  apiKey: string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<FreeCandidate[]> {
  const [deciders, chat] = await Promise.all([
    freeIds(FREE_DECISION_MODELS_URL, apiKey, fetchImpl, () => true),
    freeIds(FREE_MODELS_URL, apiKey, fetchImpl, writesText),
  ]);
  const decisionIds = [...new Set([...(deciders ?? []), ...FREE_DECIDERS])];
  const known = new Set(decisionIds);
  const chatIds = (chat ?? [])
    .filter((id) => !known.has(id) && !id.includes("decider"))
    .slice(0, MAX_CHAT_CANDIDATES);
  return [
    ...decisionIds.map((model) => ({ model, protocol: "decisions" as const })),
    ...chatIds.map((model) => ({ model, protocol: "openai-chat" as const })),
  ];
}

function withModel(output: ReviewerOutput, model: string): ReviewerOutput {
  const reason = `${output.reason} Answered by ${model}.`;
  return reason.length <= MAX_REASON ? { ...output, reason } : output;
}

export interface FreeChainReviewer extends Reviewer {
  // Which models were tried in the last review, in order, for tests and logs.
  lastTried(): string[];
}

export function freeChainReviewer(
  options: FreeChainOptions,
): FreeChainReviewer {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const resting = new Map<string, number>();
  let catalog: { at: number; list: FreeCandidate[] } | undefined;
  let tried: string[] = [];

  const candidates = async (apiKey: string | undefined) => {
    if (catalog === undefined || now() - catalog.at > CATALOG_TTL_MS)
      catalog = { at: now(), list: await freeCandidates(apiKey, fetchImpl) };
    const t = now();
    const ready = catalog.list.filter((c) => (resting.get(c.model) ?? 0) <= t);
    // When every model is resting, try them anyway rather than give up.
    return ready.length > 0 ? ready : catalog.list;
  };

  return {
    id: "openrouter-free",
    timeoutMs: CHAIN_TIMEOUT_MS,
    lastTried: () => [...tried],
    async review(input: ReviewerInput, signal: AbortSignal) {
      tried = [];
      const apiKey = await options.getApiKey();
      let lastError: unknown;
      for (const candidate of (await candidates(apiKey)).slice(
        0,
        MAX_ATTEMPTS,
      )) {
        if (signal.aborted) break;
        tried.push(candidate.model);
        const reviewer = httpReviewer({
          url:
            candidate.protocol === "decisions"
              ? FREE_DECISIONS_URL
              : FREE_CHAT_URL,
          model: candidate.model,
          protocol: candidate.protocol,
          getApiKey: async () => apiKey,
          fetchImpl,
        });
        try {
          const raw = await reviewer.review(
            input,
            AbortSignal.any([signal, AbortSignal.timeout(ATTEMPT_TIMEOUT_MS)]),
          );
          const output = parseReviewerOutput(raw);
          if (output !== null) {
            resting.delete(candidate.model);
            return withModel(output, candidate.model);
          }
          lastError = new ReviewerRequestError("format");
        } catch (error) {
          // A key the provider refuses will not work for any other model.
          if (
            error instanceof ReviewerRequestError &&
            (error.status === 401 || error.status === 403)
          )
            throw error;
          lastError = error;
        }
        resting.set(candidate.model, now() + COOLDOWN_MS);
      }
      if (lastError instanceof ReviewerRequestError) throw lastError;
      return null;
    },
  };
}
