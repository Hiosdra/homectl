// Every command an assistant asks to run carries what it is working on and why
// this command. The owner decides with it, so the agent routes refuse without it.
import { expect, test } from "bun:test";
import {
  CONTEXT_MAX,
  MISSING_CONTEXT,
  PURPOSE_MAX,
  withRequestContext,
} from "../src/broker/request-context";
import { TOOLS } from "../src/mcp/tools";
import { WHY } from "./request-context-fixture";

const base = { host: "pc", argv: ["hostname"] };

test("context and purpose are required, and too-short text does not count", () => {
  expect(() => withRequestContext(base)).toThrow(MISSING_CONTEXT);
  expect(() => withRequestContext({ ...base, context: WHY.context })).toThrow(
    MISSING_CONTEXT,
  );
  expect(() =>
    withRequestContext({ ...base, context: "fix", purpose: WHY.purpose }),
  ).toThrow(MISSING_CONTEXT);
  expect(() =>
    withRequestContext({ ...base, context: 42, purpose: WHY.purpose }),
  ).toThrow("context must be text");
});

test("both parts become one labelled narrative for the owner and the reviewer", () => {
  const out = withRequestContext({ ...base, ...WHY, narrative: " extra " });
  expect(out).toEqual({
    ...base,
    narrative: `Working on: ${WHY.context}\nWhy this command: ${WHY.purpose}\nNotes: extra`,
  });
  expect(out).not.toHaveProperty("context");
  expect(out).not.toHaveProperty("purpose");
});

test("the limits keep context and purpose inside the reviewer's 1000 characters", () => {
  expect(() =>
    withRequestContext({
      ...base,
      context: "x".repeat(CONTEXT_MAX + 1),
      purpose: WHY.purpose,
    }),
  ).toThrow(`at most ${CONTEXT_MAX}`);
  const longest = withRequestContext({
    ...base,
    context: "c".repeat(CONTEXT_MAX),
    purpose: "p".repeat(PURPOSE_MAX),
  });
  expect(String(longest.narrative).length).toBeLessThanOrEqual(1000);
});

test("the MCP exec and proxmox tools require both fields", () => {
  for (const name of ["exec", "proxmox"]) {
    const tool = TOOLS.find((t) => t.name === name);
    const schema = tool?.inputSchema as { required?: string[] };
    expect(schema.required).toContain("context");
    expect(schema.required).toContain("purpose");
  }
});
