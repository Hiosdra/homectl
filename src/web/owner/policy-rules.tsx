// The saved rules as a grouped list: one row per rule, its plain sentence and
// result first, who saved it underneath, and the stored facts behind "Why?".
// Built-in rules stay; the others can be removed (the page asks for the owner
// password in a dialog).
import { Fragment } from "react";
import type { PolicyRule } from "./api";
import { effectLabel } from "./permissions-copy";
import { ruleCovers, ruleFacts, ruleOwner } from "./policy-sentences";
import { Badge, fmtTime } from "./ui";

export function RulesList({
  rules,
  names,
  busy,
  onRemove,
}: {
  rules: PolicyRule[];
  names: Readonly<Record<string, string>>;
  busy: boolean;
  onRemove: (rule: PolicyRule) => void;
}) {
  if (rules.length === 0)
    return (
      <p className="muted">
        No rules yet. Each request is decided by your setting, and you answer it
        when homectl asks.
      </p>
    );
  return (
    <ul className="grouped rule-list">
      {rules.map((rule) => (
        <li key={rule.id} className="rule-row">
          <span className="grouped-text">
            <span>{ruleCovers(rule, names)}</span>
            <span className="small muted">{ruleOwner(rule)}</span>
            <details className="why">
              <summary>Why?</summary>
              <dl>
                <dt>Rule ID</dt>
                <dd className="mono">{rule.id}</dd>
                <dt>Stored effect</dt>
                <dd className="mono">{rule.effect}</dd>
                {ruleFacts(rule, names).map((fact) => (
                  <Fragment key={fact.key}>
                    <dt>{fact.term}</dt>
                    <dd>
                      {fact.value}
                      <div className="small muted">
                        {fact.meaning} Stored as {fact.key}.
                      </div>
                    </dd>
                  </Fragment>
                ))}
                {rule.note ? (
                  <>
                    <dt>Note</dt>
                    <dd>{rule.note}</dd>
                  </>
                ) : null}
                <dt>Saved</dt>
                <dd>{fmtTime(rule.createdAt)}</dd>
              </dl>
            </details>
          </span>
          <span className="rule-side">
            <Badge
              tone={
                rule.effect === "deny"
                  ? "bad"
                  : rule.effect === "allow"
                    ? "good"
                    : "warn"
              }
            >
              {effectLabel(rule.effect)}
            </Badge>
            {rule.id.startsWith("default-") ? (
              <span className="small muted">Built in</span>
            ) : (
              <button
                type="button"
                className="danger"
                disabled={busy}
                onClick={() => onRemove(rule)}
              >
                Remove rule…
              </button>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}
