// System > Integrations: optional modules on top of homectl's core (approved
// commands over SSH). Each module can be turned on or off here; UniFi is also set
// up here: its address, the certificate homectl will trust, and a local account
// kept in the homectl vault. The password lives only in this form's state and is
// cleared as soon as it is sent.
import { useCallback, useEffect, useId, useState } from "react";
import { describeError, ownerCall } from "./api";
import { Badge, Field, Notice } from "./ui";

interface ModuleView {
  id: string;
  title: string;
  summary: string;
  enabled: boolean;
  target?: string;
  settings: Record<string, string>;
  account: { saved: boolean; username?: string };
  providers?: { name: string; host: string; api: boolean }[];
}

interface Certificate {
  sha256: string;
  subject: string;
  validTo: string;
}

export function IntegrationsSection({
  onError,
}: {
  onError: (error: unknown) => unknown;
}) {
  const [modules, setModules] = useState<ModuleView[]>();
  const load = useCallback(async () => {
    try {
      const result = await ownerCall<{ modules: ModuleView[] }>(
        "/v1/owner/modules",
      );
      setModules(result.modules);
    } catch (error) {
      onError(error);
    }
  }, [onError]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section aria-labelledby="integrations-heading">
      <h3 id="integrations-heading">Integrations</h3>
      <p className="small muted">
        Extra connections for assistants, on top of running commands on your
        machines. Each one is off until you turn it on, and every change still
        waits for your approval.
      </p>
      {modules === undefined ? <p className="small muted">Loading…</p> : null}
      {modules?.map((module) =>
        module.id === "unifi" ? (
          <UnifiCard key={module.id} module={module} onSaved={load} />
        ) : (
          <SimpleCard key={module.id} module={module} onSaved={load} />
        ),
      )}
    </section>
  );
}

function StatusBadge({ on }: { on: boolean }) {
  return on ? <Badge tone="good">On</Badge> : <Badge>Off</Badge>;
}

function SimpleCard({
  module,
  onSaved,
}: {
  module: ModuleView;
  onSaved: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const toggle = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await ownerCall("/v1/owner/modules/save", {
        id: module.id,
        enabled: !module.enabled,
      });
      await onSaved();
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="integration">
      <div className="row">
        <strong>{module.title}</strong>
        <StatusBadge on={module.enabled} />
      </div>
      <p className="small">{module.summary}</p>
      {module.providers && module.providers.length > 0 ? (
        <ul className="small">
          {module.providers.map((p) => (
            <li key={p.name}>
              {p.host}: {p.api ? "API set up" : "no API yet"}
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <div className="row">
        <button type="button" disabled={busy} onClick={() => void toggle()}>
          {module.enabled ? "Turn off" : "Turn on"}
        </button>
      </div>
    </div>
  );
}

function UnifiCard({
  module,
  onSaved,
}: {
  module: ModuleView;
  onSaved: () => Promise<void>;
}) {
  const ids = useId();
  const [url, setUrl] = useState(module.settings.url ?? "");
  const [site, setSite] = useState(module.settings.site ?? "");
  const [mode, setMode] = useState(
    module.settings.mode === "read-write" ? "read-write" : "read-only",
  );
  const [entry, setEntry] = useState(
    module.settings.credential_entry ?? "homectl-unifi",
  );
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [certificate, setCertificate] = useState<Certificate>();
  const [trusted, setTrusted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    tone: "good" | "bad";
    text: string;
  }>();

  const addressChanged = url !== (module.settings.url ?? "");
  const needsCertificate = addressChanged || !module.settings.cert_sha256;

  const run = async (work: () => Promise<string | undefined>) => {
    setBusy(true);
    setMessage(undefined);
    try {
      const text = await work();
      if (text) setMessage({ tone: "good", text });
    } catch (failure) {
      setMessage({ tone: "bad", text: describeError(failure) });
    } finally {
      setBusy(false);
    }
  };

  const check = () =>
    run(async () => {
      setTrusted(false);
      setCertificate(
        await ownerCall<Certificate>("/v1/owner/modules/certificate", { url }),
      );
      return undefined;
    });

  const save = (enabled: boolean) =>
    run(async () => {
      const account =
        username && password ? { account: { username, password } } : {};
      try {
        await ownerCall("/v1/owner/modules/save", {
          id: "unifi",
          enabled,
          settings: { url, site, credential_entry: entry, mode },
          ...(certificate && trusted
            ? { certificate: certificate.sha256 }
            : {}),
          ...account,
        });
      } finally {
        setPassword("");
      }
      setCertificate(undefined);
      await onSaved();
      return enabled ? "Saved. UniFi is on." : "Saved.";
    });

  const test = () =>
    run(async () => {
      const result = await ownerCall<{ ok: boolean; detail: string }>(
        "/v1/owner/modules/test",
        { id: "unifi" },
      );
      if (!result.ok) throw new Error(result.detail);
      return result.detail;
    });

  return (
    <div className="integration">
      <div className="row">
        <strong>{module.title}</strong>
        <StatusBadge on={module.enabled} />
      </div>
      <p className="small">{module.summary}</p>
      <fieldset disabled={busy}>
        <legend>Access mode</legend>
        <label className="check-row">
          <input
            type="radio"
            name={`${ids}-mode`}
            value="read-only"
            checked={mode === "read-only"}
            onChange={() => setMode("read-only")}
          />
          Read only
        </label>
        <label className="check-row">
          <input
            type="radio"
            name={`${ids}-mode`}
            value="read-write"
            checked={mode === "read-write"}
            onChange={() => setMode("read-write")}
          />
          Read-write
        </label>
        <p className="small muted">
          Read-write lets assistants request changes. Approvals still apply, and
          the UniFi account needs permission to make the change.
        </p>
      </fieldset>
      <Field
        id={`${ids}-url`}
        label="Router address"
        hint="for example https://192.168.1.1"
      >
        <input
          id={`${ids}-url`}
          className="mono"
          autoComplete="off"
          spellCheck={false}
          value={url}
          onChange={(event) => setUrl(event.target.value.trim())}
        />
      </Field>
      {needsCertificate ? (
        <div className="field">
          <button
            type="button"
            disabled={busy || !url}
            onClick={() => void check()}
          >
            Check the router's certificate
          </button>
          {certificate ? (
            <>
              <p className="small">
                homectl will trust only this certificate. If you opened this
                panel from your home network, it is the router's own.
              </p>
              <details className="advanced">
                <summary>Details</summary>
                <dl className="small">
                  <dt>Fingerprint (SHA-256)</dt>
                  <dd className="mono">{certificate.sha256}</dd>
                  <dt>Issued to</dt>
                  <dd>{certificate.subject}</dd>
                  <dt>Valid until</dt>
                  <dd>{certificate.validTo}</dd>
                </dl>
              </details>
              <label className="check">
                <input
                  type="checkbox"
                  checked={trusted}
                  onChange={(event) => setTrusted(event.target.checked)}
                />{" "}
                Trust this certificate
              </label>
            </>
          ) : null}
        </div>
      ) : (
        <p className="small muted">The router's certificate is saved.</p>
      )}
      <Field
        id={`${ids}-user`}
        label="UniFi account name"
        hint={
          module.account.saved
            ? `saved: ${module.account.username ?? ""}; fill in to replace`
            : "a local account made for homectl"
        }
      >
        <input
          id={`${ids}-user`}
          autoComplete="off"
          spellCheck={false}
          value={username}
          onChange={(event) => setUsername(event.target.value)}
        />
      </Field>
      <Field
        id={`${ids}-pass`}
        label="UniFi account password"
        hint="kept in your homectl vault"
      >
        <input
          id={`${ids}-pass`}
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </Field>
      <details className="advanced">
        <summary>More settings</summary>
        <Field
          id={`${ids}-site`}
          label="Site"
          hint="leave empty for the default site"
        >
          <input
            id={`${ids}-site`}
            autoComplete="off"
            spellCheck={false}
            value={site}
            onChange={(event) => setSite(event.target.value.trim())}
          />
        </Field>
        <Field id={`${ids}-entry`} label="Vault entry name">
          <input
            id={`${ids}-entry`}
            className="mono"
            autoComplete="off"
            spellCheck={false}
            value={entry}
            onChange={(event) => setEntry(event.target.value)}
          />
        </Field>
        <p className="small muted">
          Assistants reach UniFi under the name{" "}
          <span className="mono">{module.target}</span>. Give it to an assistant
          in Assistants, like a machine.
        </p>
      </details>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={busy || (needsCertificate && !(certificate && trusted))}
          onClick={() => void save(true)}
        >
          {module.enabled ? "Save" : "Save and turn on"}
        </button>
        {module.enabled ? (
          <>
            <button type="button" disabled={busy} onClick={() => void test()}>
              Test the connection
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void save(false)}
            >
              Turn off
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}
