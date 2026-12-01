// "When does homectl ask you first?": one row per kind of request, from looking
// around to destructive changes, each with what happens in a short tag. The
// rows are a fixed ladder, so a person reads down until their case matches.
import type { Tone } from "./ui";
import { Badge } from "./ui";

const LADDER: {
  title: string;
  detail: string;
  outcome: string;
  tone: Tone;
}[] = [
  {
    title: "Looking around",
    detail:
      "Checking things, changing nothing. No question, unless a rule blocks it or your setting asks you about every request.",
    outcome: "No question",
    tone: "good",
  },
  {
    title: "Small, undoable changes",
    detail:
      "homectl asks you, unless one of your rules covers it or the AI helper decides it (if you turned that on).",
    outcome: "Asks you",
    tone: "info",
  },
  {
    title: "Big or risky changes",
    detail:
      "Also commands homectl cannot identify. homectl asks you and needs your owner password. Only a saved rule that covers it lets it run without asking.",
    outcome: "Asks, with password",
    tone: "warn",
  },
  {
    title: "Destructive changes",
    detail:
      "Also anything that changes who is trusted or copies out passwords or keys. homectl always asks you with your owner password. No rule and no AI helper can approve these.",
    outcome: "Always asks, with password",
    tone: "bad",
  },
  {
    title: "Too many changes in a short time",
    detail: "homectl pauses and asks you before it goes on.",
    outcome: "Pauses and asks",
    tone: "warn",
  },
];

export function AskLadder() {
  return (
    <ul className="grouped ladder">
      {LADDER.map((step) => (
        <li key={step.title}>
          <span className={`dot ${step.tone}`} aria-hidden="true" />
          <span className="grouped-text">
            <strong>{step.title}</strong>
            <span className="small muted">{step.detail}</span>
          </span>
          <Badge tone={step.tone}>{step.outcome}</Badge>
        </li>
      ))}
    </ul>
  );
}
