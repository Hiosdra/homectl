// Messages that send the owner to the panel instead of a private terminal: a
// rejected or missing assistant key, and the local SSH session (which is not the
// broker vault the panel unlocks).
import { afterEach, expect, test } from "bun:test";
import { connectHint } from "../src/broker/client";
import { endpointCandidates } from "../src/broker/paths";
import { probeFailureMessage } from "../src/diagnostics";
import { noToken } from "../src/mcp/broker-port";

const saved = process.env.HOMECTL_BROKER_ENDPOINT;
afterEach(() => {
  if (saved === undefined) delete process.env.HOMECTL_BROKER_ENDPOINT;
  else process.env.HOMECTL_BROKER_ENDPOINT = saved;
});

test("a locked local session is not confused with the panel's vault unlock", () => {
  const message = probeFailureMessage({
    stdout: "",
    stderr: "homectl SSH session is locked",
    exitCode: 5,
  });
  expect(message).toContain("does not open it");
  expect(message).toContain("panel under Assistants");
});

test("key hints name the panel and its address when known", () => {
  expect(connectHint("http://127.0.0.1:7451")).toContain(
    "the homectl panel (http://127.0.0.1:7451) → Assistants",
  );
  expect(connectHint()).toContain("Open the homectl panel → Assistants");
  expect(noToken()).toStartWith("This assistant is not connected");
});

test("an explicit broker endpoint replaces the default search", () => {
  process.env.HOMECTL_BROKER_ENDPOINT = "/tmp/only-this.json";
  expect(endpointCandidates()).toEqual(["/tmp/only-this.json"]);
  delete process.env.HOMECTL_BROKER_ENDPOINT;
  expect(endpointCandidates().length).toBe(2);
});
