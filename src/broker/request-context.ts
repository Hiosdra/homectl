// What an assistant must say with every command it asks to run: what it is
// working on overall, and why this command (what it should show or change for
// that work). The owner decides with this context, so the agent routes refuse a
// request without it. Both parts become the operation's narrative, which is
// stored, shown to the owner and given to the AI helper as untrusted text.
import { HomectlError } from "../types";

export const CONTEXT_MAX = 400;
export const PURPOSE_MAX = 500;
const NOTE_MAX = 600;
const MIN = 10;

export const MISSING_CONTEXT =
  "Say what you are doing before homectl runs this. Send `context`: what you are working on overall (the user's goal, in one or two sentences). Send `purpose`: why this command, and what it should show or change for that work.";

function part(value: unknown, field: string, max: number): string {
  if (value === undefined || value === null)
    throw new HomectlError(2, MISSING_CONTEXT);
  if (typeof value !== "string")
    throw new HomectlError(2, `${field} must be text`);
  const text = value.trim();
  if (text.length < MIN) throw new HomectlError(2, MISSING_CONTEXT);
  if (text.length > max)
    throw new HomectlError(2, `${field} must be at most ${max} characters`);
  return text;
}

// Takes context, purpose and an optional extra narrative out of an agent
// request and returns the rest with one combined narrative for the engine.
export function withRequestContext(
  input: Record<string, unknown>,
): Record<string, unknown> {
  const { context, purpose, narrative, ...rest } = input;
  const lines = [
    `Working on: ${part(context, "context", CONTEXT_MAX)}`,
    `Why this command: ${part(purpose, "purpose", PURPOSE_MAX)}`,
  ];
  if (narrative !== undefined) {
    if (typeof narrative !== "string" || narrative.length > NOTE_MAX)
      throw new HomectlError(
        2,
        `narrative must be text up to ${NOTE_MAX} characters`,
      );
    if (narrative.trim()) lines.push(`Notes: ${narrative.trim()}`);
  }
  return { ...rest, narrative: lines.join("\n") };
}
