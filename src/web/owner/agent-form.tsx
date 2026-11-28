import { type FormEvent, useId, useState } from "react";
import { type ClientView, describeError, ownerCall } from "./api";
import { CopyButton } from "./copy";
import { displayName } from "./plain-words";
import { Field, Notice, Badge } from "./ui";

export interface Issued {
  client: ClientView;
  token: string;
}

const ID_PATTERN = /^[a-z][a-z0-9-]{0,62}$/;

// The identifier the broker stores, from a name: "Claude Desktop" becomes
// "claude-desktop". Empty when the name has no letters or digits.
export function idFromName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63)
    .replace(/-+$/, "");
  if (slug === "") return "";
  return /^[a-z]/.test(slug) ? slug : `a-${slug}`.slice(0, 63);
}

export interface AccessOptions {
  hosts: string[];
  scopes: string[];
}

export function assistantAccessOptions() {
  return ownerCall<AccessOptions>("/v1/owner/clients/access-options");
}

export function AccessChoices({
  legend,
  options,
  selected,
  onChange,
  disabled,
}: {
  legend: string;
  options: readonly { value: string; label: string }[];
  selected: readonly string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled}>
      <legend>{legend}</legend>
      {options.length === 0 ? (
        <p className="small muted">No options available.</p>
      ) : (
        <div className="radio-group">
          {options.map(({ value, label }) => (
            <label key={value} className="check-row">
              <input
                type="checkbox"
                checked={selected.includes(value)}
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? [...selected, value]
                      : selected.filter((item) => item !== value),
                  )
                }
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

// --client reconnects the identity the owner just created and keeps its access.
export function connectCommand(id: string): string {
  const kind = id === "codex" || id === "claude" ? id : "other";
  return `home-ctl agent connect ${kind} --client ${id}`;
}

export function AddAssistant({
  machines,
  onCreated,
  onError,
}: {
  machines?: string[];
  onCreated: (result: Issued) => void;
  onError: (error: unknown) => unknown;
}) {
  const baseId = useId();
  const [name, setName] = useState("");
  const [idOverride, setIdOverride] = useState<string | undefined>();
  const [excluded, setExcluded] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const id = idOverride ?? idFromName(name);
  const hosts = machines?.filter((host) => !excluded.includes(host)) ?? [];
  // Why the button is off, in plain words, so the owner knows what is missing.
  const missing: string[] = [];
  if (name.trim() === "") missing.push("a name");
  if (name.trim() !== "" && !ID_PATTERN.test(id))
    missing.push("an identifier (Advanced)");
  if (machines === undefined) missing.push("the machine list to load");
  else if (hosts.length === 0) missing.push("at least one machine");
  const ready = missing.length === 0;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !ready) return;
    setBusy(true);
    setError(undefined);
    try {
      const result = await ownerCall<Issued>("/v1/owner/clients/create", {
        id,
        name: name.trim(),
        hosts,
      });
      setName("");
      setIdOverride(undefined);
      setExcluded([]);
      onCreated(result);
    } catch (failure) {
      onError(failure);
      setError(describeError(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby={`${baseId}-title`}>
      <h3 id={`${baseId}-title`}>Add an assistant</h3>
      <p className="small muted">
        An assistant is an AI tool, such as Claude or Codex. It gets its own key
        and can only use the machines you pick.
      </p>
      <form className="stack" onSubmit={submit}>
        <Field id={`${baseId}-name`} label="Name">
          <input
            id={`${baseId}-name`}
            value={name}
            required
            maxLength={100}
            placeholder="for example, Claude"
            onChange={(event) => setName(event.target.value)}
          />
        </Field>

        {machines === undefined ? (
          <p className="small muted" role="status">
            Loading machines…
          </p>
        ) : (
          <AccessChoices
            legend="Machines it may use"
            options={machines.map((host) => ({ value: host, label: host }))}
            selected={hosts}
            onChange={(next) =>
              setExcluded(machines.filter((host) => !next.includes(host)))
            }
            disabled={busy}
          />
        )}

        <details className="advanced">
          <summary>Advanced</summary>
          <Field
            id={`${baseId}-id`}
            label="Identifier"
            hint="lowercase, no spaces; filled in from the name"
          >
            <input
              id={`${baseId}-id`}
              value={id}
              pattern="[a-z][a-z0-9\-]{0,62}"
              onChange={(event) => setIdOverride(event.target.value)}
            />
          </Field>
        </details>

        {error ? <Notice tone="bad">{error}</Notice> : null}
        <div className="request-actions">
          <button type="submit" className="primary" disabled={busy || !ready}>
            Add assistant
          </button>
        </div>
        {!ready && !busy ? (
          <p className="small muted" role="note">
            To add it: {missing.join(", ")}.
          </p>
        ) : null}
      </form>
    </section>
  );
}

// The key, shown once, and the next steps. The key stays in this component's state
// only: the owner dismisses it, or it goes when the screen is left.
export function NewKey({
  issued,
  onDismiss,
}: {
  issued: Issued;
  onDismiss: () => void;
}) {
  const name = displayName(issued.client.id);
  const command = connectCommand(issued.client.id);
  return (
    <section aria-labelledby="token-title">
      <div className="row between">
        <h3 id="token-title">Key for {issued.client.name || name}</h3>
        <Badge tone="good" icon="check">
          Added
        </Badge>
      </div>
      <Notice tone="warn">
        Shown once. Copy it now; it cannot be displayed again. Getting a new key
        later stops this one working.
      </Notice>
      <pre className="copy" aria-label="Assistant key">
        {issued.token}
      </pre>
      <div className="row">
        <CopyButton label="key" text={issued.token} primary />
        <button type="button" onClick={onDismiss}>
          I have copied it
        </button>
      </div>
      <h3 className="sub-title">Connect {name}</h3>
      <ol className="plain-steps">
        <li>
          On this computer, run this command. It sets {name} up to use the
          machines you picked.
          <pre className="copy">{command}</pre>
          <CopyButton label="command" text={command} />
        </li>
        <li>
          Or give the key above to {name} as <code>HOMECTL_TOKEN</code>. Never
          paste it into a chat.
        </li>
      </ol>
    </section>
  );
}
