// "OpenRouter" and "OpenRouter, always free" post to the same chat address, so a
// key saved for one is used by the other. A fixed model list needs no key.
import { expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultPolicy } from "../src/authz";
import { AiHelperRoutes } from "../src/broker/ai-helper-routes";
import { credentialEndpoint } from "../src/broker/ai-providers";
import type { ReviewerKeyStore } from "../src/broker/reviewer-key";
import { saveReviewerSettings } from "../src/broker/reviewer-settings";

const CHAT = "https://openrouter.ai/api/v1/chat/completions";
const SAVED = "sk-or-v1-saved-0007";

async function routesWith(provider: "openrouter" | "openrouter-free") {
  const settingsPath = join(
    await mkdtemp(join(tmpdir(), "homectl-shared-key-")),
    "reviewer.json",
  );
  await saveReviewerSettings(settingsPath, {
    version: 1,
    provider,
    endpoint: CHAT,
  });
  const headers: Record<string, string>[] = [];
  const keys: ReviewerKeyStore = {
    state: () => "open",
    read: (endpoint: string) => (endpoint === CHAT ? SAVED : undefined),
    save: async () => undefined,
    remove: async () => undefined,
  };
  const doc = defaultPolicy("conservative", Date.now());
  const routes = new AiHelperRoutes({
    store: { document: async () => doc, save: async (next) => next },
    settingsPath,
    env: {},
    keys,
    fetchImpl: (async (_url: string, init?: RequestInit) => {
      headers.push((init?.headers ?? {}) as Record<string, string>);
      return Response.json({ data: [{ id: "meta/llama:free" }] });
    }) as unknown as typeof fetch,
  });
  return { routes, headers };
}

const stepUp = async () => undefined;

test("the always-free model list needs no key and no network call", async () => {
  const { routes, headers } = await routesWith("openrouter");
  const list = await routes.owner(
    "/v1/owner/ai-helper/models",
    { provider: "openrouter-free" },
    stepUp,
  );
  expect(JSON.stringify(list)).toContain("auto-free");
  expect(headers).toHaveLength(0);
});

test("a key saved for always free is used for plain OpenRouter", async () => {
  const { routes, headers } = await routesWith("openrouter-free");
  await routes.owner(
    "/v1/owner/ai-helper/models",
    { provider: "openrouter" },
    stepUp,
  );
  expect(headers[0]?.authorization).toBe(`Bearer ${SAVED}`);
});

test("switching to OpenAI and back uses each saved key and forget targets the selected provider", async () => {
  const settingsPath = join(
    await mkdtemp(join(tmpdir(), "homectl-provider-keys-")),
    "reviewer.json",
  );
  const openAiKey = "openai-fixture";
  const saved = new Map([[CHAT, SAVED]]);
  const keys: ReviewerKeyStore = {
    state: () => "open",
    read: (endpoint) => saved.get(credentialEndpoint(endpoint)),
    save: async (key, endpoint) => {
      saved.set(credentialEndpoint(endpoint), key);
    },
    remove: async (endpoint) => {
      saved.delete(credentialEndpoint(endpoint));
    },
  };
  await saveReviewerSettings(settingsPath, {
    version: 1,
    provider: "openrouter-free",
    endpoint: CHAT,
    model: "auto-free",
  });
  let doc = defaultPolicy("delegated", Date.now());
  const headers: Array<[string, string | undefined]> = [];
  const routes = new AiHelperRoutes({
    store: { document: async () => doc, save: async (next) => (doc = next) },
    settingsPath,
    env: {},
    keys,
    fetchImpl: (async (url, init) => {
      headers.push([
        String(url),
        new Headers(init?.headers).get("authorization") ?? undefined,
      ]);
      return Response.json({
        data: [{ id: "fixture-model" }],
        answers: [
          {
            type: "choice",
            name: "verdict",
            choice: "allow",
            probabilities: [{ value: "allow", probability: 0.99 }],
          },
        ],
      });
    }) as typeof fetch,
  });
  const call = (path: string, input: Record<string, unknown>) =>
    routes.owner(`/v1/owner/ai-helper/${path}`, input, stepUp);
  expect(await call("key-status", { provider: "openai" })).toEqual({
    source: "none",
    locked: false,
  });
  await call("connect", {
    provider: "openai",
    model: "fixture-model",
    apiKey: openAiKey,
    password: "fixture",
  });
  expect(await call("key-status", { provider: "openai-decisions" })).toEqual({
    source: "vault",
    locked: false,
  });
  await call("test", { provider: "openai-decisions", model: "gpt-6-luna" });
  expect(headers.at(-1)).toEqual([
    "https://api.openai.com/v1/decisions",
    `Bearer ${openAiKey}`,
  ]);
  await call("connect", {
    provider: "openai-decisions",
    model: "gpt-6-luna",
    password: "fixture",
  });
  await call("models", { provider: "openrouter" });
  expect(headers.at(-1)).toEqual([
    "https://openrouter.ai/api/v1/models",
    `Bearer ${SAVED}`,
  ]);
  await call("connect", {
    provider: "openrouter-free",
    model: "auto-free",
    password: "fixture",
  });
  expect(saved.get(CHAT)).toBe(SAVED);
  await call("forget-key", {
    provider: "openai-decisions",
    password: "fixture",
  });
  expect(await call("key-status", { provider: "openai" })).toEqual({
    source: "none",
    locked: false,
  });
  expect(saved.get(CHAT)).toBe(SAVED);
});
