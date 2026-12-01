// "OpenRouter" and "OpenRouter, always free" post to the same chat address, so a
// key saved for one is used by the other. A fixed model list needs no key.
import { expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultPolicy } from "../src/authz";
import { AiHelperRoutes } from "../src/broker/ai-helper-routes";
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
