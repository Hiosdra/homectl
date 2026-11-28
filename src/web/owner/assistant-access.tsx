import { useState } from "react";
import { type AccessOptions, AccessChoices } from "./agent-form";
import { type ClientView, describeError, ownerCall } from "./api";
import { Dialog, Notice } from "./ui";

const scopeLabels: Record<string, string> = {
  "status:read": "Read status (control API)",
  "inspect:read": "Inspect machines (control API)",
  "plan:create": "Run commands and request changes",
};

export function EditAssistantAccess({
  client,
  label,
  options,
  onClose,
  onSaved,
  onError,
}: {
  client: ClientView;
  label: string;
  options: AccessOptions;
  onClose: () => void;
  onSaved: () => void;
  onError: (error: unknown) => unknown;
}) {
  const initialHosts = client.hosts.filter((host) =>
    options.hosts.includes(host),
  );
  const initialScopes = client.scopes.filter((scope) =>
    options.scopes.includes(scope),
  );
  const [hosts, setHosts] = useState(initialHosts);
  const [scopes, setScopes] = useState(initialScopes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const hostsChanged =
    hosts.length !== initialHosts.length ||
    !initialHosts.every((host) => hosts.includes(host));
  const scopesChanged =
    scopes.length !== initialScopes.length ||
    !initialScopes.every((scope) => scopes.includes(scope));

  return (
    <Dialog
      title={`Edit access for ${label}`}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        className="stack"
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy || (!hostsChanged && !scopesChanged)) return;
          setBusy(true);
          setError(undefined);
          try {
            await ownerCall("/v1/owner/clients/access", {
              id: client.id,
              ...(hostsChanged ? { hosts } : {}),
              ...(scopesChanged ? { scopes } : {}),
            });
            onSaved();
          } catch (failure) {
            onError(failure);
            setError(describeError(failure));
          } finally {
            setBusy(false);
          }
        }}
      >
        <AccessChoices
          legend="Machines it may use"
          options={options.hosts.map((host) => ({ value: host, label: host }))}
          selected={hosts}
          onChange={setHosts}
          disabled={busy}
        />
        <AccessChoices
          legend="Permissions"
          options={options.scopes.map((scope) => ({
            value: scope,
            label: scopeLabels[scope] ?? scope,
          }))}
          selected={scopes}
          onChange={setScopes}
          disabled={busy}
        />
        {error ? <Notice tone="bad">{error}</Notice> : null}
        <div className="row">
          <button
            type="submit"
            className="primary"
            disabled={busy || (!hostsChanged && !scopesChanged)}
          >
            Save access
          </button>
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}
