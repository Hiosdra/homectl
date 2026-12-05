// Decision models (TypeSafe Jev, Perplexity Decider) as the AI helper: one
// "choice" question over the same payload the chat reviewers get, and a verdict
// that only allows with a high probability.
import { expect, test } from "bun:test";
import { httpReviewer, parseReviewerOutput } from "../src/authz";
import {
  ALLOW_MIN_PROBABILITY,
  decisionVerdict,
  openAiDecisionVerdict,
} from "../src/authz/decision-reviewer";
import { listModels } from "../src/broker/ai-models";
import {
  policyProviderId,
  providerProtocol,
  providerSpec,
} from "../src/broker/ai-providers";
import type { ReviewerInput } from "../src/authz/types";

const input: ReviewerInput = {
  kind: "exec",
  host: "voron",
  argv: ["systemctl", "status", "klipper"],
  classification: "inspect",
  risk: "R1",
  narrative: { trust: "untrusted", text: "Working on: printer check" },
};

function answer(choice: string, probabilities: Record<string, number>) {
  return {
    model: "jev-latest",
    answers: {
      verdict: { type: "choice", choice, confidence: 0.9, probabilities },
    },
    usage: { input_tokens: 100, output_tokens: 3 },
  };
}

test("each decision provider posts to its documented address with its default model", () => {
  const jev = providerSpec("typesafe");
  expect(jev.chatUrl).toBe("https://api.typesafe.ai/v1/systemone");
  expect(jev.defaultModel).toBe("jev-latest");
  const decider = providerSpec("perplexity");
  expect(decider.chatUrl).toBe("https://api.perplexity.ai/v1/decisions");
  expect(decider.defaultModel).toBe("pplx-decider-latest");
  for (const provider of ["typesafe", "perplexity"] as const) {
    expect(providerProtocol(provider)).toBe("decisions");
    expect(policyProviderId(provider)).toBe("decision-model");
  }
  expect(providerProtocol("openrouter")).toBe("openai-chat");
});

test("the request is one choice question over the reviewer payload, with a bearer key", async () => {
  let sent: { url: string; init: RequestInit } | undefined;
  const reviewer = httpReviewer({
    url: "https://api.typesafe.ai/v1/systemone",
    model: "jev-latest",
    protocol: "decisions",
    getApiKey: async () => "key-1",
    fetchImpl: (async (url: URL, init: RequestInit) => {
      sent = { url: String(url), init };
      return Response.json(
        answer("allow", { allow: 0.97, deny: 0.01, ask: 0.02 }),
      );
    }) as unknown as typeof fetch,
  });
  expect(reviewer.id).toBe("decision-model");
  const raw = await reviewer.review(input, new AbortController().signal);
  expect(parseReviewerOutput(raw)).toEqual({
    verdict: "allow",
    reason: "The decision model chose allow (probability 0.97).",
  });
  const headers = sent?.init.headers as Record<string, string>;
  expect(headers.authorization).toBe("Bearer key-1");
  const body = JSON.parse(String(sent?.init.body));
  expect(body.model).toBe("jev-latest");
  expect(Object.keys(body)).toEqual(["model", "state", "questions"]);
  expect(body.state.request.argv).toEqual(input.argv);
  expect(body.state.request.narrative.trust).toBe("untrusted");
  expect(body.questions.verdict.type).toBe("choice");
  expect(Object.keys(body.questions.verdict.criteria)).toEqual([
    "allow",
    "deny",
    "ask",
  ]);
});

test("allow below the threshold goes to the owner; deny and ask are kept", () => {
  const unsure = decisionVerdict(
    answer("allow", {
      allow: ALLOW_MIN_PROBABILITY - 0.01,
      deny: 0.05,
      ask: 0.06,
    }),
  );
  expect(unsure?.verdict).toBe("ask");
  expect(
    decisionVerdict(answer("deny", { allow: 0.1, deny: 0.6, ask: 0.3 })),
  ).toMatchObject({ verdict: "deny" });
  expect(
    decisionVerdict(answer("ask", { allow: 0.2, deny: 0.2, ask: 0.6 })),
  ).toMatchObject({ verdict: "ask" });
});

test("an answer without the documented shape is no verdict", () => {
  expect(decisionVerdict({})).toBeUndefined();
  expect(decisionVerdict(answer("maybe", { maybe: 1 }))).toBeUndefined();
  expect(decisionVerdict(answer("allow", { deny: 1 }))).toBeUndefined();
  expect(decisionVerdict(answer("allow", { allow: 1.5 }))).toBeUndefined();
});

test("decision providers list their models without a network call", async () => {
  const fetchImpl = (async () => {
    throw new Error("no network expected");
  }) as unknown as typeof fetch;
  const list = await listModels(providerSpec("perplexity"), "key", fetchImpl);
  expect(list.models.map((m) => m.id)).toContain("pplx-decider-flash-latest");
  expect(list.pricing).toBe(false);
  const openAi = await listModels(
    providerSpec("openai-decisions"),
    undefined,
    fetchImpl,
  );
  expect(openAi.models.map((model) => model.id)).toEqual(["gpt-6-luna"]);
});

function openAiAnswer(choice: string, probability: number) {
  return {
    answers: [
      {
        type: "choice",
        name: "verdict",
        choice,
        confidence: probability,
        probabilities: [{ value: choice, probability }],
      },
    ],
  };
}

test("OpenAI Decisions uses its own request and parses named choice answers", async () => {
  const spec = providerSpec("openai-decisions");
  const reviewer = httpReviewer({
    url: spec.chatUrl,
    model: spec.defaultModel ?? "",
    protocol: providerProtocol(spec.id),
    getApiKey: async () => "openai-fixture",
    fetchImpl: (async (url, init) => {
      expect(String(url)).toBe("https://api.openai.com/v1/decisions");
      expect(init?.headers).toHaveProperty(
        "authorization",
        "Bearer openai-fixture",
      );
      expect(init?.redirect).toBe("error");
      const body = JSON.parse(String(init?.body));
      expect(body.model).toBe("gpt-6-luna");
      expect(body.input[0].content[0]).toMatchObject({
        type: "input_json",
        data: { argv: input.argv, narrative: { trust: "untrusted" } },
      });
      expect(body.questions[0]).toMatchObject({
        name: "verdict",
        type: "choice",
        choices: ["allow", "deny", "ask"].map((value) => ({ value })),
      });
      return Response.json(openAiAnswer("allow", 0.97));
    }) as typeof fetch,
  });
  expect(
    await reviewer.review(input, new AbortController().signal),
  ).toMatchObject({ verdict: "allow" });
  expect(openAiDecisionVerdict(openAiAnswer("allow", 0.8))).toMatchObject({
    verdict: "ask",
  });
  expect(openAiDecisionVerdict(openAiAnswer("deny", 0.97))).toMatchObject({
    verdict: "deny",
  });
  expect(
    openAiDecisionVerdict({ answers: [{ name: "verdict", type: "refusal" }] }),
  ).toBeUndefined();
  expect(openAiDecisionVerdict(openAiAnswer("allow", 2))).toBeUndefined();
});
