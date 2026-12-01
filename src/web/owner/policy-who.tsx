// "Who can do what": one row per assistant, its machines as chips, and what it
// may do there in two short lines, from the broker's own answer for each pair.
// Machines with the same answer share a row. The check under Details picks the assistant
// and the machine from lists, so nobody types an identifier.
import { useEffect, useId, useState } from "react";
import {
  type ClientView,
  type EffectiveView,
  describeError,
  type PolicyDocument,
  type PolicyRule,
  ownerCall,
} from "./api";
import { assistantLabels } from "./assistant-labels";
import { effectLabel } from "./permissions-copy";
import { Icon } from "./icons";
import {
  LOOK_LINE,
  type PairFacts,
  pairFacts,
  ruleCovers,
} from "./policy-sentences";
import { Badge, Field, MachineText, Notice } from "./ui";

export function activeClients(clients: ClientView[]): ClientView[] {
  return clients.filter((client) => !client.revoked);
}

// The name each assistant is shown by; a shared name gets its id after it.
export function namesOf(clients: ClientView[]): Record<string, string> {
  return assistantLabels(clients);
}

// Every machine an active assistant is allowed on, one entry per pair. A machine
// listed twice for one assistant is still one sentence.
function pairsOf(clients: ClientView[]) {
  return activeClients(clients).flatMap((client) =>
    [...new Set(client.hosts)].map((machine) => ({ client, machine })),
  );
}

// One assistant and the machines that get the same answer. An assistant with
// different answers on different machines has one group per answer.
type Group = {
  key: string;
  name: string;
  machines: string[];
  facts?: PairFacts;
};

function groupsOf(
  pairs: { client: ClientView; machine: string; facts?: PairFacts }[],
  labels: Record<string, string>,
): Group[] {
  const groups = new Map<string, Group>();
  for (const { client, machine, facts } of pairs) {
    const key = `${client.id}|${JSON.stringify(facts ?? null)}`;
    const group = groups.get(key);
    if (group) group.machines.push(machine);
    else
      groups.set(key, {
        key,
        name: labels[client.id] ?? client.id,
        machines: [machine],
        facts,
      });
  }
  return [...groups.values()];
}

export function WhoCanDo({
  policy,
  clients,
  reviewerReady,
}: {
  policy: PolicyDocument;
  clients: ClientView[];
  reviewerReady: boolean;
}) {
  const [groups, setGroups] = useState<Group[] | undefined>();

  useEffect(() => {
    let current = true;
    setGroups(undefined);
    const labels = namesOf(clients);
    Promise.all(
      pairsOf(clients).map(async ({ client, machine }) => {
        try {
          const view = await ownerCall<EffectiveView>(
            "/v1/owner/policy/explain",
            { client: client.id, host: machine },
          );
          return {
            client,
            machine,
            facts: pairFacts({ view, rules: policy.rules, reviewerReady }),
          };
        } catch {
          return { client, machine };
        }
      }),
    ).then((pairs) => {
      if (current) setGroups(groupsOf(pairs, labels));
    });
    return () => {
      current = false;
    };
  }, [policy, clients, reviewerReady]);

  if (activeClients(clients).length === 0)
    return (
      <p className="muted">
        No assistants are set up yet. Add one on the Assistants page, and it
        will appear here.
      </p>
    );
  if (groups === undefined) return <p className="muted">Checking…</p>;
  if (groups.length === 0)
    return (
      <p className="muted">
        Your assistants are not allowed on any machine yet.
      </p>
    );
  return (
    <ul className="grouped who-list">
      {groups.map((group) => (
        <li key={group.key}>
          <span className="tile-icon" aria-hidden="true">
            <Icon name="bot" />
          </span>
          <span className="grouped-text">
            <strong>{group.name}</strong>
            <span className="chips" aria-label="Machines">
              {group.machines.map((machine) => (
                <code key={machine} className="chip">
                  {machine}
                </code>
              ))}
            </span>
            {group.facts ? (
              <ul className="fact-lines">
                <li className={`fact ${group.facts.look}`}>
                  {LOOK_LINE[group.facts.look]}
                </li>
                <li className="fact">{group.facts.changes}</li>
                {group.facts.blockedChanges ? (
                  <li className="fact blocked">
                    Some changes are blocked by your rules.
                  </li>
                ) : null}
              </ul>
            ) : (
              <span className="small muted">
                Could not be checked just now.
              </span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

// The check for one assistant on one machine, both picked from lists. It shows
// each rule and whether it applies, with the broker's reasons.
export function CheckRules({
  clients,
  rules,
  onError,
}: {
  clients: ClientView[];
  rules: PolicyRule[];
  onError: (error: unknown) => unknown;
}) {
  const baseId = useId();
  const active = activeClients(clients);
  const machines = [
    ...new Set([
      ...active.flatMap((client) => client.hosts),
      ...rules.flatMap((rule) =>
        Array.isArray(rule.match.hosts) ? rule.match.hosts.map(String) : [],
      ),
    ]),
  ].sort();
  const [assistant, setAssistant] = useState("");
  const [machine, setMachine] = useState("");
  const [view, setView] = useState<EffectiveView | undefined>();
  const [error, setError] = useState<string | undefined>();
  const names = namesOf(clients);

  return (
    <div className="stack">
      <form
        className="stack"
        onSubmit={async (event) => {
          event.preventDefault();
          setError(undefined);
          try {
            setView(
              await ownerCall<EffectiveView>("/v1/owner/policy/explain", {
                client: assistant,
                host: machine,
              }),
            );
          } catch (failure) {
            onError(failure);
            setError(describeError(failure));
          }
        }}
      >
        <Field id={`${baseId}-assistant`} label="Assistant">
          <select
            id={`${baseId}-assistant`}
            value={assistant}
            onChange={(event) => setAssistant(event.target.value)}
          >
            <option value="">Choose an assistant</option>
            {active.map((client) => (
              <option key={client.id} value={client.id}>
                {names[client.id] ?? client.id}
              </option>
            ))}
          </select>
        </Field>
        <Field id={`${baseId}-machine`} label="Machine">
          <select
            id={`${baseId}-machine`}
            value={machine}
            onChange={(event) => setMachine(event.target.value)}
          >
            <option value="">Choose a machine</option>
            {machines.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </Field>
        <button type="submit" disabled={!assistant || !machine}>
          Check
        </button>
      </form>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {view ? (
        <ul className="small plain-list">
          {view.rules.map((entry) => {
            const rule = rules.find((item) => item.id === entry.ruleId);
            return (
              <li key={entry.ruleId}>
                {rule ? `${ruleCovers(rule, names)}: ` : ""}
                {entry.applies
                  ? "this rule applies"
                  : "this rule does not apply"}
                {entry.reasons.length > 0
                  ? ` (${entry.reasons.join("; ")})`
                  : ""}{" "}
                <Badge>{effectLabel(entry.effect)}</Badge>{" "}
                <span className="mono">
                  {entry.effect} · {entry.ruleId}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
