import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { reviewerFailingPushMessage } from "../src/broker/owner-push";
import {
  FAILURES_TO_ALERT,
  ReviewerHealth,
  reviewerResult,
  summarizeHealth,
} from "../src/broker/reviewer-health";
import {
  percent,
  statusLine,
  toHelperHealth,
} from "../src/web/owner/ai-helper-health";

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0))
    await rm(dir, { recursive: true, force: true });
});

async function tracker(onFailing?: () => void) {
  const dir = await mkdtemp(join(tmpdir(), "hc-health-"));
  dirs.push(dir);
  let clock = 1_000_000;
  const health = new ReviewerHealth({
    path: join(dir, "reviewer-health.json"),
    now: () => clock,
    ...(onFailing ? { onFailing } : {}),
  });
  return {
    health,
    path: join(dir, "reviewer-health.json"),
    tick: (ms: number) => {
      clock += ms;
    },
  };
}

describe("reviewerResult", () => {
  test("maps the reviewer's verdicts", () => {
    expect(reviewerResult({ source: "reviewer", verdict: "allow" })).toBe(
      "allowed",
    );
    expect(reviewerResult({ source: "reviewer", verdict: "deny" })).toBe(
      "denied",
    );
    expect(reviewerResult({ source: "reviewer", verdict: "ask" })).toBe(
      "asked",
    );
  });

  test("a fallback after a model call is a failure", () => {
    expect(
      reviewerResult({ source: "default", verdict: "ask", modelCalls: 1 }),
    ).toBe("failed");
  });

  test("decisions without the reviewer are not counted", () => {
    expect(reviewerResult({ source: "rule", verdict: "allow" })).toBe(
      undefined,
    );
    expect(reviewerResult({ source: "default", verdict: "ask" })).toBe(
      undefined,
    );
    expect(
      reviewerResult({ source: "mode", verdict: "ask", modelCalls: 0 }),
    ).toBe(undefined);
  });
});

describe("summarizeHealth", () => {
  test("counts the last seven days only", () => {
    const now = 30 * 86_400_000;
    const view = summarizeHealth(
      [
        { at: now - 8 * 86_400_000, result: "denied" },
        { at: now - 1000, result: "allowed" },
        { at: now - 500, result: "asked" },
      ],
      now,
    );
    expect(view).toMatchObject({
      status: "working",
      total: 2,
      allowed: 1,
      asked: 1,
      denied: 0,
      lastAnswerAt: now - 500,
    });
  });

  test("status follows the failures in a row", () => {
    expect(summarizeHealth([], 0).status).toBe("unused");
    const failed = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        at: i,
        result: "failed" as const,
      }));
    expect(summarizeHealth(failed(1), 10).status).toBe("unstable");
    expect(summarizeHealth(failed(FAILURES_TO_ALERT), 10)).toMatchObject({
      status: "failing",
      consecutiveFailures: FAILURES_TO_ALERT,
    });
  });
});

describe("ReviewerHealth", () => {
  test("alerts once when the helper stops answering, again after it recovers", async () => {
    let alerts = 0;
    const { health, tick } = await tracker(() => {
      alerts += 1;
    });
    await health.record("allowed");
    for (let i = 0; i < FAILURES_TO_ALERT + 2; i += 1) {
      tick(1000);
      await health.record("failed");
    }
    expect(alerts).toBe(1);
    expect((await health.view()).status).toBe("failing");

    await health.record("denied");
    expect((await health.view()).status).toBe("working");
    for (let i = 0; i < FAILURES_TO_ALERT; i += 1)
      await health.record("failed");
    expect(alerts).toBe(2);
  });

  test("keeps only outcomes and times on disk", async () => {
    const { health, path } = await tracker();
    await health.observe({
      verdict: "allow",
      source: "reviewer",
      reason: "Allowed within routine reviewer authority",
      stepUp: false,
      humanOnly: false,
      policyRevision: 1,
      modelCalls: 1,
    } as never);
    const saved = JSON.parse(await readFile(path, "utf8"));
    expect(saved).toEqual({ entries: [{ at: 1_000_000, result: "allowed" }] });
  });

  test("a broken file reads as no history", async () => {
    const { health, path } = await tracker();
    await Bun.write(path, "not json");
    expect((await health.view()).status).toBe("unused");
    await health.record("asked");
    expect((await health.view()).total).toBe(1);
  });

  test("serves the owner route only", async () => {
    const { health } = await tracker();
    expect(await health.owner("/v1/owner/other")).toBeUndefined();
    expect(await health.owner("/v1/owner/ai-helper/health")).toMatchObject({
      status: "unused",
    });
  });
});

describe("panel side", () => {
  test("parses the view and words the status plainly", () => {
    const health = toHelperHealth({
      status: "failing",
      windowDays: 7,
      total: 10,
      allowed: 5,
      denied: 1,
      asked: 1,
      failed: 3,
      consecutiveFailures: 3,
    });
    if (health === undefined) throw new Error("health did not parse");
    expect(health.failed).toBe(3);
    expect(statusLine(health, "ask", 0)).toContain("sent to you");
    expect(statusLine(health, "deny", 0)).toContain("refused");
    expect(percent(1, 3)).toBe(33);
    expect(percent(0, 0)).toBe(0);
    expect(toHelperHealth({ status: "odd" })).toBeUndefined();
  });

  test("push message links to Permissions without request details", () => {
    const message = JSON.parse(
      reviewerFailingPushMessage("https://panel.example.test"),
    );
    expect(message.notification.navigate).toBe(
      "https://panel.example.test/#/policy",
    );
    expect(message.notification.tag).toBe("ai-helper-health");
  });
});
