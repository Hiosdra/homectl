// The AI helper's providers (0.3 onboarding). The broker talks to the provider;
// the browser never does. Each provider has a fixed chat address and a model
// list address. Custom takes a base address from the owner (Ollama, LM Studio
// or any OpenAI-compatible server) and works without a key. TypeSafe (Jev) and
// Perplexity (Decider) are decision models: they pick allow, deny or ask with a
// probability instead of writing text, and offer a fixed set of models.
import { HomectlError } from "../types";
import type { ReviewerProtocol } from "../authz/http-reviewer";
import { parseEndpoint } from "../authz/http-reviewer";
import {
  FREE_CHAT_URL,
  FREE_MODELS_URL,
  OPENROUTER_FREE_MODEL,
} from "./openrouter-free";

export const AI_PROVIDERS = [
  "anthropic",
  "openai",
  "openai-decisions",
  "openrouter",
  "typesafe",
  "perplexity",
  "openrouter-free",
  "custom",
] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

const OPENAI_CHAT = "https://api.openai.com/v1/chat/completions";
const OPENAI_DECISIONS = "https://api.openai.com/v1/decisions";

// Only the two exact OpenAI URLs share a credential. Custom addresses keep
// their existing endpoint binding.
export function credentialEndpoint(endpoint: string): string {
  return endpoint === OPENAI_DECISIONS ? OPENAI_CHAT : endpoint;
}

export interface ProviderSpec {
  id: AiProvider;
  protocol: ReviewerProtocol;
  // Full address the reviewer posts to.
  chatUrl: string;
  // Full address that lists the models the provider offers.
  modelsUrl: string;
  keyRequired: boolean;
  // Only Anthropic and the decision models have a default; for the others the
  // owner picks a model.
  defaultModel?: string;
  // Decision models list their models in their docs, not through an API.
  fixedModels?: readonly { id: string; name: string; description: string }[];
}

// The providers, as words for a refusal message.
export const PROVIDER_LIST = `${AI_PROVIDERS.slice(0, -1).join(", ")} or custom`;

export function isAiProvider(value: unknown): value is AiProvider {
  return (
    typeof value === "string" &&
    (AI_PROVIDERS as readonly string[]).includes(value)
  );
}

// The owner's base address for Custom, without a trailing slash or the chat
// path. Credentials are refused, as they are for the endpoint.
export function normalizeBaseUrl(raw: unknown): string {
  if (typeof raw !== "string" || raw.trim().length === 0 || raw.length > 500)
    throw new HomectlError(2, "Enter the address of your AI server");
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new HomectlError(
      2,
      "That address is not valid. It should look like http://localhost:11434/v1",
    );
  }
  if (url.username !== "" || url.password !== "")
    throw new HomectlError(
      2,
      "The address must not contain a username or password",
    );
  url.search = "";
  url.hash = "";
  const root = url.href
    .replace(/\/chat\/completions\/?$/, "")
    .replace(/\/+$/, "");
  parseEndpoint(root);
  return root;
}

export function providerSpec(
  provider: AiProvider,
  baseUrl?: string,
): ProviderSpec {
  switch (provider) {
    case "anthropic":
      return {
        id: provider,
        protocol: "anthropic-messages",
        chatUrl: "https://api.anthropic.com/v1/messages",
        modelsUrl: "https://api.anthropic.com/v1/models",
        keyRequired: true,
        defaultModel: "claude-haiku-5-5",
      };
    case "openai":
      return {
        id: provider,
        protocol: "openai-chat",
        chatUrl: OPENAI_CHAT,
        modelsUrl: "https://api.openai.com/v1/models",
        keyRequired: true,
      };
    case "openai-decisions":
      return {
        id: provider,
        protocol: "openai-decisions",
        chatUrl: OPENAI_DECISIONS,
        modelsUrl: OPENAI_DECISIONS,
        keyRequired: true,
        defaultModel: "gpt-6-luna",
        fixedModels: [
          {
            id: "gpt-6-luna",
            name: "GPT-6 Luna",
            description: "OpenAI's decision model.",
          },
        ],
      };
    case "openrouter":
      return {
        id: provider,
        protocol: "openai-chat",
        chatUrl: "https://openrouter.ai/api/v1/chat/completions",
        modelsUrl: "https://openrouter.ai/api/v1/models",
        keyRequired: true,
      };
    case "typesafe":
      return {
        id: provider,
        protocol: "decisions",
        chatUrl: "https://api.typesafe.ai/v1/systemone",
        modelsUrl: "https://api.typesafe.ai/v1/models",
        keyRequired: true,
        defaultModel: "jev-latest",
        fixedModels: [
          {
            id: "jev-latest",
            name: "Jev (latest)",
            description: "TypeSafe's current Jev decision model.",
          },
          {
            id: "jev-1.14.0",
            name: "Jev 1.14.0",
            description:
              "Pinned version, so decisions stay the same over time.",
          },
        ],
      };
    case "perplexity":
      return {
        id: provider,
        protocol: "decisions",
        chatUrl: "https://api.perplexity.ai/v1/decisions",
        modelsUrl: "https://api.perplexity.ai/v1/decisions",
        keyRequired: true,
        defaultModel: "pplx-decider-latest",
        fixedModels: [
          {
            id: "pplx-decider-latest",
            name: "Decider (latest)",
            description: "Perplexity's current 27B decision model.",
          },
          {
            id: "pplx-decider-flash-latest",
            name: "Decider Flash (latest)",
            description: "Smaller and faster 4B decision model.",
          },
          {
            id: "pplx-decider-v1.3",
            name: "Decider v1.3",
            description:
              "Pinned version, so decisions stay the same over time.",
          },
        ],
      };
    case "openrouter-free":
      // The key is bound to the chat address, the same one plain OpenRouter
      // uses; the chain also posts decisions to openrouter.ai.
      return {
        id: provider,
        protocol: "openai-chat",
        chatUrl: FREE_CHAT_URL,
        modelsUrl: FREE_MODELS_URL,
        keyRequired: true,
        defaultModel: OPENROUTER_FREE_MODEL,
        fixedModels: [
          {
            id: OPENROUTER_FREE_MODEL,
            name: "Automatic, free models only",
            description:
              "Free decision models first, then free chat models. Moves to the next one when a model does not answer or answers in the wrong format.",
          },
        ],
      };
    case "custom": {
      if (baseUrl === undefined)
        throw new HomectlError(2, "Enter the address of your AI server");
      const root = normalizeBaseUrl(baseUrl);
      return {
        id: provider,
        protocol: "openai-chat",
        chatUrl: `${root}/chat/completions`,
        modelsUrl: `${root}/models`,
        keyRequired: false,
      };
    }
  }
}

// The wire protocol for a provider, without building its full spec.
export function providerProtocol(provider: AiProvider): ReviewerProtocol {
  if (provider === "anthropic") return "anthropic-messages";
  if (provider === "openai-decisions") return "openai-decisions";
  if (provider === "typesafe" || provider === "perplexity") return "decisions";
  return "openai-chat";
}

// The policy's adapter id: Anthropic, the decision models and the free
// OpenRouter chain have their own; the others share the OpenAI-compatible one.
export function policyProviderId(provider: AiProvider): string {
  if (provider === "openrouter-free" || provider === "openai-decisions")
    return provider;
  const protocol = providerProtocol(provider);
  return protocol === "anthropic-messages"
    ? "anthropic"
    : protocol === "decisions"
      ? "decision-model"
      : "openai-compatible";
}
