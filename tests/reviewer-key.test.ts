import { describe, expect, test } from "bun:test";
import {
  REVIEWER_KEY_ENTRY,
  vaultReviewerKey,
} from "../src/broker/reviewer-key";
import type { VaultSession } from "../src/vault";

const CANARY = "fixture-reviewer-key";
const ANTHROPIC_ENDPOINT = "https://api.anthropic.com/v1/messages";
const OPENROUTER_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const OPENAI_ENDPOINT = "https://api.openai.com/v1/chat/completions";
const DECISIONS_ENDPOINT = "https://api.openai.com/v1/decisions";

describe("reviewer vault key", () => {
  test("a vault that was never set up cannot store the key", async () => {
    const session = {
      check: () => true,
      listEntries: () => [],
      getSecret: () => ({}),
      putSecret: async () => ({}),
      removeEntry: async () => undefined,
    } as unknown as Pick<
      VaultSession,
      "check" | "listEntries" | "getSecret" | "putSecret" | "removeEntry"
    >;
    const absent = vaultReviewerKey(session, false);
    expect(absent.state()).toBe("absent");
    await expect(absent.save(CANARY, ANTHROPIC_ENDPOINT)).rejects.toThrow(
      "not set up yet",
    );
  });

  test("legacy and new destinations coexist, and removing one credential preserves the others", async () => {
    const written: {
      name: string;
      values: Record<string, string>;
      group?: string;
    }[] = [];
    const entries = new Map<string, Record<string, string>>([
      [REVIEWER_KEY_ENTRY, { "API key": CANARY }],
    ]);
    const session = {
      check: () => true,
      listEntries: () =>
        Array.from(entries.keys(), (name) => ({ id: name, name })),
      getSecret: (id: string) => entries.get(id) ?? {},
      putSecret: async (
        name: string,
        values: Record<string, string>,
        options: { group?: string },
      ) => {
        written.push({ name, values, group: options.group });
        entries.set(name, values);
        return {};
      },
      removeEntry: async (id: string) => {
        entries.delete(id);
      },
    } as unknown as Pick<
      VaultSession,
      "check" | "listEntries" | "getSecret" | "putSecret" | "removeEntry"
    >;
    const store = vaultReviewerKey(session, true);
    expect(store.read(OPENROUTER_ENDPOINT, OPENROUTER_ENDPOINT)).toBe(CANARY);
    expect(store.read(OPENAI_ENDPOINT, OPENROUTER_ENDPOINT)).toBeUndefined();
    await store.save("openai-fixture", OPENAI_ENDPOINT, OPENROUTER_ENDPOINT);
    await store.save(
      "anthropic-fixture",
      ANTHROPIC_ENDPOINT,
      OPENROUTER_ENDPOINT,
    );
    expect(written.map((item) => item.group)).toEqual([
      "homectl/api",
      "homectl/api",
    ]);
    expect(written[0]?.name).not.toBe(written[1]?.name);
    expect(store.read(OPENROUTER_ENDPOINT, OPENROUTER_ENDPOINT)).toBe(CANARY);
    expect(store.read(DECISIONS_ENDPOINT, OPENROUTER_ENDPOINT)).toBe(
      "openai-fixture",
    );
    expect(
      store.read("https://api.openai.com.example.test/v1/decisions"),
    ).toBeUndefined();
    await store.save("replacement", OPENROUTER_ENDPOINT, OPENROUTER_ENDPOINT);
    expect(store.read(OPENROUTER_ENDPOINT)).toBe("replacement");
    expect(written[2]?.name).toBe(REVIEWER_KEY_ENTRY);
    await store.remove(DECISIONS_ENDPOINT, OPENROUTER_ENDPOINT);
    expect(store.read(OPENAI_ENDPOINT)).toBeUndefined();
    expect(store.read(OPENROUTER_ENDPOINT)).toBe("replacement");
    await store.remove(ANTHROPIC_ENDPOINT, OPENROUTER_ENDPOINT);
    expect(store.read(ANTHROPIC_ENDPOINT)).toBeUndefined();
  });
});
