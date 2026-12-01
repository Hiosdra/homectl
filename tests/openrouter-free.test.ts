// "OpenRouter, always free": free decision models first, then free chat models,
// the next model on silence, an error or a wrong answer, and never a paid model.
import { expect, test } from "bun:test";
import type { ReviewerInput } from "../src/authz/types";
import { listModels, testReviewer } from "../src/broker/ai-models";
import { policyProviderId, providerSpec } from "../src/broker/ai-providers";
import {
  COOLDOWN_MS,
  FREE_DECIDERS,
  freeCandidates,
  freeChainReviewer,
  isFreeModel,
} from "../src/broker/openrouter-free";
import { reviewerFrom } from "../src/broker/reviewer-settings";

const input: ReviewerInput = {
  kind: "exec",
  host: "voron",
  argv: ["uptime"],
  classification: "inspect",
  risk: "R1",
};

const DECIDERS = {
  data: [
    {
      id: "perplexity/pplx-decider-v1.3:free",
      pricing: { prompt: "0", completion: "0" },
    },
    {
      id: "perplexity/pplx-decider-v1.3",
      pricing: { prompt: "0.000001", completion: "0.000002" },
    },
  ],
};
const CHAT = {
  data: [
    { id: "paid/big", pricing: { prompt: "0.000003", completion: "0.000015" } },
    { id: "meta/llama:free", pricing: { prompt: "0", completion: "0" } },
    {
      id: "zero/priced",
      pricing: { prompt: "0", completion: "0", request: "0" },
    },
    { id: "img/painter:free", architecture: { output_modalities: ["image"] } },
    { id: "perplexity/pplx-decider-v1.3:free" },
  ],
};

function decision(choice: string, p: number) {
  return { answers: { verdict: { choice, probabilities: { [choice]: p } } } };
}
function chat(content: string) {
  return { choices: [{ message: { content } }] };
}

type Reply = Response | "hang" | "throw";

// A fake OpenRouter: model lists, and one scripted reply per model.
function fakeOpenRouter(replies: Record<string, Reply>, lists = true) {
  const calls: string[] = [];
  const fetchImpl = (async (url: URL | string, init: RequestInit) => {
    const href = String(url);
    if (href.includes("/models")) {
      if (!lists) return new Response("down", { status: 503 });
      return Response.json(href.includes("decisions") ? DECIDERS : CHAT);
    }
    const model = JSON.parse(String(init.body)).model as string;
    calls.push(`${href.includes("decisions") ? "decide" : "chat"} ${model}`);
    const reply = replies[model] ?? new Response("no", { status: 500 });
    if (reply === "throw") throw new TypeError("network down");
    if (reply === "hang")
      return new Promise<Response>((_, reject) =>
        init.signal?.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        ),
      );
    return reply.clone();
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

test("only models OpenRouter marks free are candidates, decision models first", async () => {
  const { fetchImpl } = fakeOpenRouter({});
  const list = await freeCandidates("key", fetchImpl);
  expect(list).toEqual([
    { model: "perplexity/pplx-decider-v1.3:free", protocol: "decisions" },
    { model: "perplexity/pplx-decider-flash-v1.3:free", protocol: "decisions" },
    { model: "meta/llama:free", protocol: "openai-chat" },
    { model: "zero/priced", protocol: "openai-chat" },
  ]);
  expect(
    isFreeModel({
      id: "paid/big",
      pricing: { prompt: "0.1", completion: "0" },
    }),
  ).toBe(false);
  expect(
    isFreeModel({
      id: "x",
      pricing: { prompt: "0", completion: "0", request: "0.01" },
    }),
  ).toBe(false);
});

test("an unreadable list leaves only the built-in free decision models", async () => {
  const { fetchImpl } = fakeOpenRouter({}, false);
  const list = await freeCandidates("key", fetchImpl);
  expect(list.map((c) => c.model)).toEqual([...FREE_DECIDERS]);
  for (const id of FREE_DECIDERS) expect(id.endsWith(":free")).toBe(true);
});

test("the first free decision model that answers decides", async () => {
  const { fetchImpl, calls } = fakeOpenRouter({
    "perplexity/pplx-decider-v1.3:free": Response.json(decision("allow", 0.95)),
  });
  const reviewer = freeChainReviewer({ getApiKey: async () => "k", fetchImpl });
  expect(reviewer.id).toBe("openrouter-free");
  expect(reviewer.timeoutMs).toBeGreaterThan(8000);
  const out = (await reviewer.review(input, new AbortController().signal)) as {
    verdict: string;
    reason: string;
  };
  expect(out.verdict).toBe("allow");
  expect(out.reason).toContain("perplexity/pplx-decider-v1.3:free");
  expect(calls).toEqual(["decide perplexity/pplx-decider-v1.3:free"]);
});

test("an error, a wrong format and silence each move on to the next model", async () => {
  const { fetchImpl, calls } = fakeOpenRouter({
    "perplexity/pplx-decider-v1.3:free": new Response("busy", { status: 429 }),
    "perplexity/pplx-decider-flash-v1.3:free": Response.json({ answers: {} }),
    "meta/llama:free": "hang",
    "zero/priced": Response.json(chat('{"verdict":"ask","reason":"unsure"}')),
  });
  const reviewer = freeChainReviewer({ getApiKey: async () => "k", fetchImpl });
  const out = await reviewer.review(input, new AbortController().signal);
  expect(out).toMatchObject({ verdict: "ask" });
  expect(calls).toEqual([
    "decide perplexity/pplx-decider-v1.3:free",
    "decide perplexity/pplx-decider-flash-v1.3:free",
    "chat meta/llama:free",
    "chat zero/priced",
  ]);
  expect(calls.some((c) => c.includes("paid"))).toBe(false);
}, 15_000);

test("a model that failed rests, then gets its turn back", async () => {
  let clock = 1_000;
  const replies: Record<string, Reply> = {
    "perplexity/pplx-decider-v1.3:free": "throw",
    "perplexity/pplx-decider-flash-v1.3:free": Response.json(
      decision("deny", 0.8),
    ),
  };
  const { fetchImpl, calls } = fakeOpenRouter(replies);
  const reviewer = freeChainReviewer({
    getApiKey: async () => "k",
    fetchImpl,
    now: () => clock,
  });
  const signal = new AbortController().signal;
  await reviewer.review(input, signal);
  await reviewer.review(input, signal);
  expect(reviewer.lastTried()).toEqual([
    "perplexity/pplx-decider-flash-v1.3:free",
  ]);
  clock += COOLDOWN_MS + 1;
  replies["perplexity/pplx-decider-v1.3:free"] = Response.json(
    decision("ask", 0.7),
  );
  expect(await reviewer.review(input, signal)).toMatchObject({
    verdict: "ask",
  });
  expect(calls.at(-1)).toBe("decide perplexity/pplx-decider-v1.3:free");
});

test("a refused key stops the chain instead of trying every model", async () => {
  const { fetchImpl, calls } = fakeOpenRouter({
    "perplexity/pplx-decider-v1.3:free": new Response("no", { status: 401 }),
  });
  const reviewer = freeChainReviewer({ getApiKey: async () => "k", fetchImpl });
  await expect(
    reviewer.review(input, new AbortController().signal),
  ).rejects.toThrow();
  expect(calls).toHaveLength(1);
});

test("the panel lists one automatic model and the test call uses the chain", async () => {
  const spec = providerSpec("openrouter-free");
  expect(spec.chatUrl).toBe(providerSpec("openrouter").chatUrl);
  expect(policyProviderId("openrouter-free")).toBe("openrouter-free");
  const { fetchImpl, calls } = fakeOpenRouter({
    "perplexity/pplx-decider-v1.3:free": Response.json(decision("allow", 0.99)),
  });
  const list = await listModels(spec, "k", fetchImpl);
  expect(list.models.map((m) => m.id)).toEqual(["auto-free"]);
  expect(await testReviewer(spec, "auto-free", "k", fetchImpl)).toEqual({
    verdict: "allow",
  });
  expect(calls).toEqual(["decide perplexity/pplx-decider-v1.3:free"]);
});

test("saved settings for this provider build the chain reviewer", () => {
  const reviewer = reviewerFrom(
    {
      version: 1,
      provider: "openrouter-free",
      endpoint: providerSpec("openrouter-free").chatUrl,
      model: "auto-free",
    },
    {},
    async () => "k",
  );
  expect(reviewer?.id).toBe("openrouter-free");
});
