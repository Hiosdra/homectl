import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withRequestContext } from "../src/broker/request-context";
import { readContextFile } from "../src/cli/request-context-file";

test("UTF-8 request files preserve Polish letters in the exact owner narrative", async () => {
  const folder = await mkdtemp(join(tmpdir(), "homectl-context-"));
  const request = join(folder, "context.json");
  const input = {
    context: "Sprawdzam zgodność konfiguracji po zmianie.",
    purpose: "Usuń błędny wpis i zweryfikuj pozostałe wartości.",
  };
  try {
    await writeFile(request, `\ufeff${JSON.stringify(input)}`, "utf8");
    const parsed = await readContextFile(request);
    expect(parsed).toEqual(input);
    expect(withRequestContext(parsed).narrative).toBe(
      `Working on: ${input.context}\nWhy this command: ${input.purpose}`,
    );
    await writeFile(request, Buffer.from([0xff, 0xfe, 0x7b, 0]));
    await expect(readContextFile(request)).rejects.toThrow("UTF-8 JSON");
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
