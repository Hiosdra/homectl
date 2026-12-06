import { HomectlError } from "../types";

const MAX_BYTES = 16 * 1024;

export async function readContextFile(
  path: string,
): Promise<{ context: string; purpose: string }> {
  let input: unknown;
  try {
    const bytes = await Bun.file(path)
      .slice(0, MAX_BYTES + 1)
      .arrayBuffer();
    if (bytes.byteLength > MAX_BYTES) throw new Error("Too large");
    input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new HomectlError(
      2,
      "Read --context-file as a UTF-8 JSON file (up to 16 KiB)",
    );
  }
  if (
    typeof input !== "object" ||
    input === null ||
    Array.isArray(input) ||
    !("context" in input) ||
    typeof input.context !== "string" ||
    !("purpose" in input) ||
    typeof input.purpose !== "string" ||
    Object.keys(input).length !== 2
  ) {
    throw new HomectlError(
      2,
      "--context-file must contain the text fields context and purpose",
    );
  }
  return { context: input.context, purpose: input.purpose };
}
