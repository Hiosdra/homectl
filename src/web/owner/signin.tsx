import { type FormEvent, useState } from "react";
import { describeError, ownerCall, setOwnerTabProof } from "./api";
import { Icon } from "./icons";
import { Field, Notice } from "./ui";

export function SignInScreen({
  notice,
  onSignedIn,
}: {
  notice?: string;
  onSignedIn: () => void;
}) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const attempt = password;
    setPassword("");
    setBusy(true);
    setError(undefined);
    try {
      const session = await ownerCall<{ tabProof: string }>("/v1/owner/login", {
        password: attempt,
        tabSession: true,
      });
      setOwnerTabProof(session.tabProof);
      onSignedIn();
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="center">
      <section>
        <div className="brand-large">
          <span className="brand-mark" aria-hidden="true">
            <Icon name="shield" />
          </span>
          <h1>homectl owner</h1>
        </div>
        <h2>Sign in to open your vault and decide</h2>
        <p className="small muted">
          Approvals, secrets and assistant access are decided here, by you. When
          your owner password is also your vault password (the usual setup),
          signing in also opens your vault. This tab stays signed in while it is
          connected.
        </p>
        {notice ? <Notice tone="warn">{notice}</Notice> : null}
        <form className="stack" method="post" onSubmit={submit}>
          <Field id="owner-password" label="Owner password">
            <input
              id="owner-password"
              name="password"
              type="password"
              enterKeyHint="done"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>
          {error ? <Notice tone="bad">{error}</Notice> : null}
          <button type="submit" className="primary" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </section>
    </div>
  );
}
