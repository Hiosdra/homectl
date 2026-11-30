// The context every agent command request must carry (src/broker/request-context.ts).
export const WHY = {
  context: "Test suite: checking how homectl handles this request.",
  purpose: "Runs the command this test exercises and checks its outcome.",
} as const;

// The same context as CLI flags, placed before `--`.
export const WHY_FLAGS = [
  "--context",
  WHY.context,
  "--purpose",
  WHY.purpose,
] as const;
