// "Is the AI helper working?": a status line and how its decisions of the
// last days split between approved, denied, sent to the owner and failed.
// Only counts and times come from the broker, never requests or model words.
import { useEffect, useState } from "react";
import { OwnerApiError, ownerCall } from "./api";

export type HealthStatus = "unused" | "working" | "unstable" | "failing";

export interface HelperHealth {
  status: HealthStatus;
  windowDays: number;
  total: number;
  allowed: number;
  denied: number;
  asked: number;
  failed: number;
  consecutiveFailures: number;
  lastAnswerAt?: number;
  lastFailureAt?: number;
}

const STATUSES: readonly HealthStatus[] = [
  "unused",
  "working",
  "unstable",
  "failing",
];

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;
}

export function toHelperHealth(raw: unknown): HelperHealth | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const input = raw as Record<string, unknown>;
  if (!STATUSES.includes(input.status as HealthStatus)) return undefined;
  return {
    status: input.status as HealthStatus,
    windowDays: count(input.windowDays) || 7,
    total: count(input.total),
    allowed: count(input.allowed),
    denied: count(input.denied),
    asked: count(input.asked),
    failed: count(input.failed),
    consecutiveFailures: count(input.consecutiveFailures),
    ...(typeof input.lastAnswerAt === "number"
      ? { lastAnswerAt: input.lastAnswerAt }
      : {}),
    ...(typeof input.lastFailureAt === "number"
      ? { lastFailureAt: input.lastFailureAt }
      : {}),
  };
}

export async function readHelperHealth(): Promise<HelperHealth | undefined> {
  try {
    return toHelperHealth(
      await ownerCall<unknown>("/v1/owner/ai-helper/health"),
    );
  } catch (error) {
    // An older broker has no health route.
    if (error instanceof OwnerApiError && error.status === 404)
      return undefined;
    throw error;
  }
}

export function ago(at: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - at) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

export function percent(part: number, total: number): number {
  return total === 0 ? 0 : Math.round((part / total) * 100);
}

export function statusLine(
  health: HelperHealth,
  fallback: string,
  now: number,
): string {
  const then = fallback === "deny" ? "refused" : "sent to you";
  switch (health.status) {
    case "unused":
      return "No decisions yet. The first one shows here.";
    case "working":
      return health.lastAnswerAt === undefined
        ? "Working."
        : `Working. Last answer ${ago(health.lastAnswerAt, now)}.`;
    case "unstable":
      return `Its last answer failed, so that request was ${then}. The next request tries again.`;
    case "failing":
      return `Not answering. The last ${health.consecutiveFailures} requests failed and were ${then}. Check the key or the provider under Change AI helper.`;
  }
}

const SEGMENTS = [
  { key: "allowed", label: "Approved", tone: "good" },
  { key: "denied", label: "Denied", tone: "bad" },
  { key: "asked", label: "Sent to you", tone: "info" },
  { key: "failed", label: "Failed", tone: "warn" },
] as const;

// The split as one bar. Sizes are SVG attributes, so the panel's content
// security policy (no inline styles) holds; colours come from CSS classes.
function HealthBar({ health }: { health: HelperHealth }) {
  let x = 0;
  return (
    <svg
      className="health-bar"
      viewBox={`0 0 ${health.total} 1`}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      {SEGMENTS.map((segment) => {
        const width = health[segment.key];
        if (width === 0) return null;
        const rect = (
          <rect
            key={segment.key}
            className={segment.tone}
            x={x}
            y={0}
            width={width}
            height={1}
          />
        );
        x += width;
        return rect;
      })}
    </svg>
  );
}

export function HelperHealthPanel({
  fallback,
  refreshKey,
  now = Date.now,
}: {
  fallback: string;
  // Read again when the saved settings change.
  refreshKey: number;
  now?: () => number;
}) {
  const [health, setHealth] = useState<HelperHealth | undefined>();
  useEffect(() => {
    let current = true;
    void refreshKey;
    readHelperHealth()
      .then((next) => {
        if (current) setHealth(next);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [refreshKey]);

  if (health === undefined) return null;
  const tone =
    health.status === "failing"
      ? "bad"
      : health.status === "unstable"
        ? "warn"
        : health.status === "working"
          ? "good"
          : "neutral";
  return (
    <div className="helper-health" aria-label="How the AI helper is doing">
      <p className={`health-status ${tone}`} role="status">
        <span className="health-dot" aria-hidden="true" />
        {statusLine(health, fallback, now())}
      </p>
      {health.total > 0 ? (
        <>
          <HealthBar health={health} />
          <ul className="health-legend">
            {SEGMENTS.map((segment) => (
              <li key={segment.key} className={segment.tone}>
                {segment.label}{" "}
                <strong>{percent(health[segment.key], health.total)}%</strong>
              </li>
            ))}
          </ul>
          <p className="small muted">
            {health.total === 1 ? "1 decision" : `${health.total} decisions`} in
            the last {health.windowDays} days.
          </p>
        </>
      ) : null}
    </div>
  );
}
