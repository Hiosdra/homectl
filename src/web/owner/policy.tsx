// Permissions, in plain questions, most important first: how much homectl
// decides, the AI helper that can decide for you, who can do what on your
// machines, the rules you saved, and when homectl asks you first. Technical names and numbers are under
// Details and "Why?". Reads change nothing. Changing the setting, or removing a
// rule, needs the owner password again, because each changes what assistants may
// do.
import { Fragment, useEffect, useState } from "react";
import { AskLadder } from "./permissions-ask";
import { RulesList } from "./policy-rules";
import {
  type ClientView,
  describeError,
  ownerCall,
  type PolicyDocument,
  type PolicyRule,
} from "./api";
import { AiHelperSheet } from "./ai-helper-sheet";
import { statusSentence } from "./ai-helper-copy";
import { AutoModeSection } from "./auto-mode";
import { type AutoModeView, readAutoMode } from "./auto-mode-api";
import { ModeChooser } from "./permissions-choice";
import { ManualModeOption } from "./permissions-manual";
import {
  type PresetId,
  presetLabel,
  RISK_LEVELS,
  WORDS,
} from "./permissions-copy";
import { ruleCovers } from "./policy-sentences";
import { CheckRules, namesOf, WhoCanDo } from "./policy-who";
import { type SetupStatus, stepOf } from "./setup-api";
import { SetupLink } from "./setup-checklist";
import { Dialog, Notice, PasswordStep } from "./ui";

// Whether the permissions step is done (saved, or kept as it is).
function setupPermissionsDone(status: SetupStatus): boolean {
  return stepOf(status, "permissions").state === "done";
}

export function PolicyScreen({
  onError,
  setup,
}: {
  onError: (error: unknown) => unknown;
  // The guided setup's progress, when the panel has it (the review banner needs it).
  setup?: SetupStatus;
}) {
  const [policy, setPolicy] = useState<PolicyDocument | undefined>();
  const [clients, setClients] = useState<ClientView[]>([]);
  const [reviewerReady, setReviewerReady] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [notice, setNotice] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<PolicyRule | undefined>();
  const [password, setPassword] = useState("");
  // The choice the owner is making on this visit; undefined means the saved one.
  const [choice, setChoice] = useState<PresetId | undefined>();
  // The AI helper's status, and the onboarding the owner opened (0.3). `preset`
  // is the Permissions choice being saved; undefined when opened from Advanced.
  const [helper, setHelper] = useState<AutoModeView | undefined>();
  const [onboarding, setOnboarding] = useState<
    { preset?: "routine" | "delegated" } | undefined
  >();

  const load = async () => {
    try {
      const [loaded, listed, auto] = await Promise.all([
        ownerCall<PolicyDocument>("/v1/owner/policy/get"),
        ownerCall<ClientView[]>("/v1/owner/clients/list"),
        // A read. If the AI helper's status cannot be read, the sentences assume
        // it is not ready, so they never promise a decision by the helper.
        readAutoMode().catch(() => undefined),
      ]);
      setPolicy(loaded);
      setClients(listed);
      setReviewerReady(auto?.reviewer.ready === true);
      setHelper(auto);
    } catch (failure) {
      onError(failure);
      setError(describeError(failure));
    }
  };
  useEffect(() => {
    void load();
  }, []);

  // Runs one change that needs the password. The field is cleared first.
  const change = async (
    path: string,
    body: Record<string, unknown>,
    done: string,
  ) => {
    if (busy) return false;
    const secret = password;
    setPassword("");
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    try {
      setPolicy(
        await ownerCall<PolicyDocument>(path, { ...body, password: secret }),
      );
      setNotice(done);
      return true;
    } catch (failure) {
      onError(failure);
      setError(describeError(failure));
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!policy)
    return error ? (
      <Notice tone="bad">{error}</Notice>
    ) : (
      <p className="muted">Loading…</p>
    );

  const names = namesOf(clients);
  // The saved setting, and the choice on screen (a pending one, else the saved one).
  // The AI helper section is always shown; it says whether the level uses it.
  const savedChoice = presetOf(policy);
  const aiInUse = policy.mode === "auto";

  // Picking an AI choice while no helper is set up opens the onboarding at once.
  // Nothing is saved until the owner confirms there; Cancel keeps the setting.
  const pickChoice = (next: PresetId) => {
    if (busy) return;
    setPassword("");
    setError(undefined);
    if (
      (next === "routine" || next === "delegated") &&
      !reviewerReady &&
      helper !== undefined
    ) {
      setChoice(undefined);
      setOnboarding({ preset: next });
      return;
    }
    setChoice(next);
  };
  const finishOnboarding = (view: AutoModeView) => {
    const preset = onboarding?.preset;
    setOnboarding(undefined);
    setChoice(undefined);
    setHelper(view);
    setReviewerReady(view.reviewer.ready);
    setNotice(
      `${preset === undefined ? "AI helper saved." : `Saved: "${presetLabel(preset)}".`} ${statusSentence(view.reviewer)}`,
    );
    void load();
  };

  return (
    <>
      <div className="page-head">
        <h2>Permissions</h2>
        <p>Choose who can act on your machines and when a request needs you.</p>
      </div>
      {setup && !setupPermissionsDone(setup) ? (
        <Notice>
          <strong>Review how much homectl decides.</strong> Keep “Ask me first”
          or choose another level.{" "}
          <SetupLink step="permissions">Open the setup step →</SetupLink>
        </Notice>
      ) : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {notice ? <Notice tone="good">{notice}</Notice> : null}

      <div className="permission-controls">
        <section aria-labelledby="choice-title">
          <h3 id="choice-title">How much should homectl decide?</h3>
          <ModeChooser
            currentId={savedChoice}
            choice={choice}
            onChoice={pickChoice}
            password={password}
            onPassword={setPassword}
            busy={busy}
            onApply={(preset) => {
              void change(
                "/v1/owner/policy/preset",
                { preset },
                `Changed to "${presetLabel(preset)}".`,
              ).then((saved) => {
                if (saved) setChoice(undefined);
              });
            }}
          />
          <ManualModeOption
            manual={policy.mode === "manual"}
            onError={onError}
            onSaved={() => {
              setNotice("Saved. Every change now waits for you.");
              void load();
            }}
          />
        </section>
        <AutoModeSection
          key={policy.revision}
          onError={onError}
          onSaved={load}
          onConnectHelper={
            helper === undefined ? undefined : () => setOnboarding({})
          }
          custom={savedChoice === undefined}
          inUse={aiInUse}
        />
      </div>

      {onboarding !== undefined && helper !== undefined ? (
        <AiHelperSheet
          preset={onboarding.preset}
          initial={helper}
          onCancel={() => setOnboarding(undefined)}
          onConnected={finishOnboarding}
        />
      ) : null}
      <section aria-labelledby="who-title">
        <h3 id="who-title">Who can do what on your machines?</h3>
        <WhoCanDo
          policy={policy}
          clients={clients}
          reviewerReady={reviewerReady}
        />
      </section>

      <section aria-labelledby="rules-title">
        <h3 id="rules-title">Rules ({policy.rules.length})</h3>
        <p className="small muted section-lead">
          A rule decides matching requests without asking you again. Some come
          with homectl; others you saved from your answers.
        </p>
        <RulesList
          rules={policy.rules}
          names={names}
          busy={busy}
          onRemove={setRemoving}
        />
      </section>

      <section aria-labelledby="ask-title">
        <h3 id="ask-title">When does homectl ask you first?</h3>
        <AskLadder />
      </section>

      <section aria-labelledby="details-title" className="disclosure-card">
        <details className="details">
          <summary id="details-title">Details</summary>
          <div className="stack">
            <h4>Risk levels</h4>
            <p className="small muted">
              Each command gets one of these levels. Higher levels need you more
              often.
            </p>
            <table>
              <thead>
                <tr>
                  <th>Level</th>
                  <th>What it means</th>
                </tr>
              </thead>
              <tbody>
                {RISK_LEVELS.map((risk) => (
                  <tr key={risk.level}>
                    <td>
                      <span className="mono">{risk.level}</span>
                    </td>
                    <td>{risk.meaning}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <h4>Limits (budgets)</h4>
            <p className="small">
              An assistant may make up to {policy.budgets.clientMaxRiskPoints}{" "}
              risk points in{" "}
              {Math.round(policy.budgets.clientWindowMs / 60_000)} minutes. A
              task may make up to {policy.budgets.taskMaxOperations} operations
              and {policy.budgets.taskMaxRiskPoints} risk points. Going over a
              limit asks you. Each risk level counts for a different number of
              points.
            </p>

            <h4>Check one assistant on one machine</h4>
            <CheckRules
              clients={clients}
              rules={policy.rules}
              onError={onError}
            />

            <h4>Words used on this page</h4>
            <dl>
              {WORDS.map((word) => (
                <Fragment key={word.term}>
                  <dt>{word.term}</dt>
                  <dd>{word.meaning}</dd>
                </Fragment>
              ))}
            </dl>

            <h4>Technical values</h4>
            <dl>
              <dt>Revision</dt>
              <dd>{policy.revision}</dd>
              <dt>Stored setting</dt>
              <dd>
                mode {policy.mode}; the AI helper&apos;s authority{" "}
                {policy.reviewer.authority}
              </dd>
              <dt>Highest level the AI helper may decide</dt>
              <dd>{policy.reviewer.maxRisk}</dd>
              <dt>When the AI helper is unsure</dt>
              <dd>
                {policy.reviewer.fallback === "ask"
                  ? "Asks you (fallback: ask)"
                  : `${policy.reviewer.fallback} (fallback)`}
              </dd>
            </dl>
          </div>
        </details>
      </section>

      {removing ? (
        <Dialog
          title="Remove this rule?"
          onClose={() => setRemoving(undefined)}
        >
          <p>{ruleCovers(removing, names)}</p>
          <p>Requests it covered will be decided again from the start.</p>
          <PasswordStep
            value={password}
            onChange={setPassword}
            hint="required to remove"
          />
          <div className="row">
            <button
              type="button"
              className="danger"
              disabled={!password || busy}
              onClick={() => {
                const rule = removing;
                setRemoving(undefined);
                void change(
                  "/v1/owner/policy/remove-rule",
                  { id: rule.id },
                  "Rule removed.",
                );
              }}
            >
              Remove rule
            </button>
            <button type="button" onClick={() => setRemoving(undefined)}>
              Cancel
            </button>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}

function presetOf(policy: PolicyDocument): PresetId | undefined {
  if (policy.mode === "auto" && policy.reviewer.authority === "delegated")
    return "delegated";
  if (policy.mode === "auto" && policy.reviewer.authority === "routine")
    return "routine";
  // Rules with routine authority is not a choice on this screen any more: the
  // AI helper is never called in that mode, so it shows as Custom.
  if (policy.mode === "rules" && policy.reviewer.authority === "recommend")
    return "conservative";
  return undefined;
}
