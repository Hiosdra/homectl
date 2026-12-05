// "Connect your AI helper": the onboarding the owner sees when they choose an AI
// setting or change providers. Testing the draft reveals the final confirmation.
import { useEffect, useId, useRef, useState } from "react";
import { describeError } from "./api";
import {
  connectAiHelper,
  listAiModels,
  type ModelList,
  type ProviderForm,
  readAiKeyStatus,
  testAiHelper,
} from "./ai-helper-api";
import {
  AUTO_MODEL_TEXT,
  CUSTOM_BASE_EXAMPLE,
  ENVIRONMENT_KEY_NOTE,
  CUSTOM_KEY_HELP,
  KEY_HELP,
  LOCKED_NOTE,
  PROVIDER_CHOICES,
  READY_TEXT,
  SHEET_INTRO,
  SHEET_TITLE,
} from "./ai-helper-copy";
import { ForgetKey } from "./ai-helper-forget";
import { ModelPicker } from "./ai-helper-models";
import {
  type AiProviderId,
  type AutoModeView,
  needsOwnerPassword,
} from "./auto-mode-api";
import { presetLabel } from "./permissions-copy";
import { Badge, Dialog, Field, Notice, PasswordStep } from "./ui";

export const DEFAULT_ANTHROPIC_MODEL = "claude-haiku-5-5";

// The model filled in when the owner picks a provider that has a sensible default.
const DEFAULT_MODELS: Partial<Record<AiProviderId, string>> = {
  anthropic: DEFAULT_ANTHROPIC_MODEL,
  "openai-decisions": "gpt-6-luna",
  typesafe: "jev-latest",
  perplexity: "pplx-decider-latest",
  "openrouter-free": "auto-free",
};

type TestState =
  | { kind: "idle" }
  | { kind: "testing" }
  | { kind: "ready" }
  | { kind: "failed"; message: string };

export function AiHelperSheet({
  preset,
  initial,
  onCancel,
  onConnected,
}: {
  // The Permissions choice the owner picked; undefined from Advanced.
  preset?: "routine" | "delegated";
  initial: AutoModeView;
  onCancel: () => void;
  onConnected: (view: AutoModeView) => void;
}) {
  const baseId = useId();
  const [view, setView] = useState(initial);
  const [form, setForm] = useState<ProviderForm>(() => ({
    provider: initial.reviewer.provider ?? "anthropic",
    baseUrl: "",
    apiKey: "",
    model:
      initial.reviewer.model ??
      DEFAULT_MODELS[initial.reviewer.provider ?? "anthropic"] ??
      "",
  }));
  // A saved key is kept unless the owner asks to replace it.
  const [replacing, setReplacing] = useState(false);
  const [list, setList] = useState<ModelList | undefined>();
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | undefined>();
  const [test, setTest] = useState<TestState>({ kind: "idle" });
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [keyStatus, setKeyStatus] =
    useState<Awaited<ReturnType<typeof readAiKeyStatus>>>();
  const [keyStatusFailed, setKeyStatusFailed] = useState(false);
  const [keyRefresh, setKeyRefresh] = useState(0);
  const formRevision = useRef(0);

  const { provider, baseUrl } = form;
  const keySource = keyStatus?.source ?? "none";
  const keyLocked = keyStatus?.locked ?? false;
  const custom = form.provider === "custom";
  const checkingKey =
    keyStatus === undefined &&
    !keyStatusFailed &&
    (!custom || baseUrl.trim() !== "");
  const providerOption = PROVIDER_CHOICES.find((item) => item.id === provider);
  const currentProvider = PROVIDER_CHOICES.find(
    (item) => item.id === view.reviewer.provider,
  );

  useEffect(() => {
    if (provider === "custom" && baseUrl.trim() === "") return;
    let active = true;
    void readAiKeyStatus({ provider, baseUrl }).then(
      (status) => {
        if (active) setKeyStatus(status);
      },
      () => {
        if (active) setKeyStatusFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [provider, baseUrl, keyRefresh]);

  // Any change to what is tested means the test must run again.
  const update = (patch: Partial<ProviderForm>) => {
    formRevision.current++;
    setForm((current) => ({ ...current, ...patch }));
    setTest({ kind: "idle" });
    setPassword("");
    setError(undefined);
  };

  const chooseProvider = (provider: AiProviderId) => {
    if (provider === form.provider) return;
    setList(undefined);
    setListError(undefined);
    setKeyStatus(undefined);
    setKeyStatusFailed(false);
    setReplacing(false);
    update({
      provider,
      apiKey: "",
      model:
        provider === view.reviewer.provider && view.reviewer.model
          ? view.reviewer.model
          : (DEFAULT_MODELS[provider] ?? ""),
    });
  };

  const refresh = async () => {
    const revision = formRevision.current;
    setListLoading(true);
    setListError(undefined);
    try {
      const models = await listAiModels(form);
      if (formRevision.current === revision) setList(models);
    } catch (failure) {
      if (formRevision.current === revision) {
        setList(undefined);
        setListError(describeError(failure));
      }
    } finally {
      setListLoading(false);
    }
  };

  const runTest = async () => {
    if (custom && baseUrl.trim() === "") {
      setTest({ kind: "failed", message: "Enter the server address first." });
      return;
    }
    if (replacing && form.apiKey.trim() === "") {
      setTest({
        kind: "failed",
        message: "Paste a replacement key or use the saved key.",
      });
      return;
    }
    if (
      !custom &&
      keySource === "none" &&
      !keyStatusFailed &&
      form.apiKey.trim() === ""
    ) {
      setTest({
        kind: "failed",
        message: keyLocked
          ? LOCKED_NOTE
          : "Paste the provider’s API key first.",
      });
      return;
    }
    if (form.model.length === 0) {
      setTest({ kind: "failed", message: "Choose a model first." });
      return;
    }
    setTest({ kind: "testing" });
    const revision = formRevision.current;
    try {
      await testAiHelper(form);
      if (formRevision.current === revision) setTest({ kind: "ready" });
    } catch (failure) {
      if (formRevision.current === revision)
        setTest({ kind: "failed", message: describeError(failure) });
    }
  };

  const connect = async () => {
    if (busy || password.length === 0 || test.kind !== "ready") return;
    const secret = password;
    setPassword("");
    setBusy(true);
    setError(undefined);
    try {
      const saved = await connectAiHelper({
        ...form,
        ...(preset === undefined ? {} : { preset }),
        password: secret,
      });
      onConnected(saved);
    } catch (failure) {
      setError(
        needsOwnerPassword(failure)
          ? "That owner password was not accepted. Nothing changed."
          : describeError(failure),
      );
    } finally {
      setBusy(false);
    }
  };

  const canConnect =
    test.kind === "ready" &&
    password.length > 0 &&
    form.model.length > 0 &&
    !busy;

  const automatic = form.provider === "openrouter-free";
  const openAiDecisions = form.provider === "openai-decisions";
  return (
    <Dialog
      title={SHEET_TITLE}
      onClose={() => {
        if (!busy) onCancel();
      }}
      className="ai-helper-sheet"
    >
      <div className="ai-helper-body">
        <p className="small muted">{SHEET_INTRO}</p>
        {currentProvider ? (
          <p className="sheet-now small">
            <Badge tone={view.reviewer.ready ? "good" : "neutral"}>
              {view.reviewer.ready ? "Connected" : "Configured"}
            </Badge>
            <span>
              {currentProvider.label}
              {view.reviewer.model ? ` · ${view.reviewer.model}` : ""}
            </span>
          </p>
        ) : null}
        {preset !== undefined ? (
          <p className="small">
            Approval mode <strong>{presetLabel(preset)}</strong>
          </p>
        ) : null}
        {keyLocked ? <Notice tone="warn">{LOCKED_NOTE}</Notice> : null}

        <Field id={`${baseId}-provider`} label="Provider">
          <select
            id={`${baseId}-provider`}
            value={provider}
            aria-describedby={`${baseId}-provider-description`}
            disabled={busy}
            onChange={(event) => {
              const next = PROVIDER_CHOICES.find(
                (item) => item.id === event.target.value,
              );
              if (next) chooseProvider(next.id);
            }}
          >
            {PROVIDER_CHOICES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
          <p
            id={`${baseId}-provider-description`}
            className="small muted field-help"
          >
            {providerOption?.blurb}
          </p>
        </Field>

        {custom ? (
          <div>
            <Field
              id="ai-base"
              label="Base URL"
              hint={`for example ${CUSTOM_BASE_EXAMPLE}`}
            >
              <input
                id="ai-base"
                type="url"
                autoComplete="off"
                placeholder={CUSTOM_BASE_EXAMPLE}
                value={form.baseUrl}
                onChange={(event) => {
                  setKeyStatus(undefined);
                  setKeyStatusFailed(false);
                  setReplacing(false);
                  setList(undefined);
                  setListError(undefined);
                  update({
                    baseUrl: event.target.value,
                    apiKey: "",
                    model: "",
                  });
                }}
              />
            </Field>
          </div>
        ) : null}

        <section aria-labelledby="ai-key-title">
          <h3 id="ai-key-title">API key</h3>
          {checkingKey ? (
            <p className="small muted" role="status">
              Checking for a saved key…
            </p>
          ) : null}
          {keySource === "environment" ? (
            <Notice tone="good">{ENVIRONMENT_KEY_NOTE}</Notice>
          ) : null}
          {keySource === "vault" && !replacing ? (
            <div className="row">
              <Badge tone="good">A key is saved</Badge>
              <button
                type="button"
                className="quiet"
                onClick={() => setReplacing(true)}
              >
                Replace key…
              </button>
              <ForgetKey
                key={`${provider}:${baseUrl}`}
                selection={{ provider, baseUrl }}
                onForgotten={(next) => {
                  setView(next);
                  setKeyStatus(undefined);
                  setKeyStatusFailed(false);
                  setKeyRefresh((current) => current + 1);
                  setReplacing(false);
                  update({ apiKey: "" });
                }}
              />
            </div>
          ) : null}
          {!checkingKey &&
          keySource !== "environment" &&
          (keySource !== "vault" || replacing) ? (
            <>
              <p className="small muted">
                {custom ? CUSTOM_KEY_HELP : KEY_HELP}
              </p>
              <Field
                id="ai-key"
                label="Paste API key"
                hint={providerOption?.keyHint}
              >
                <input
                  id="ai-key"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={form.apiKey}
                  onChange={(event) => update({ apiKey: event.target.value })}
                />
              </Field>
              {replacing ? (
                <button
                  type="button"
                  className="quiet"
                  onClick={() => {
                    setReplacing(false);
                    update({ apiKey: "" });
                  }}
                >
                  Use saved key
                </button>
              ) : null}
            </>
          ) : null}
        </section>

        <section aria-labelledby="ai-model-title">
          <h3 id="ai-model-title">Model</h3>
          {automatic ? (
            <p className="small">{AUTO_MODEL_TEXT}</p>
          ) : openAiDecisions ? (
            <p className="small">GPT-6 Luna</p>
          ) : (
            <ModelPicker
              list={list}
              loading={listLoading}
              error={listError}
              selected={form.model}
              onSelect={(model) => update({ model })}
              onRefresh={() => void refresh()}
            />
          )}
        </section>

        <form
          className="helper-confirm"
          onSubmit={(event) => {
            event.preventDefault();
            if (test.kind === "ready") void connect();
            else if (test.kind !== "testing") void runTest();
          }}
        >
          {test.kind === "ready" ? (
            <div className="stack">
              <Notice tone="good">{READY_TEXT}</Notice>
              <PasswordStep
                value={password}
                onChange={setPassword}
                hint="confirm and save"
              />
            </div>
          ) : null}
          {test.kind === "failed" ? (
            <Notice tone="bad">{test.message}</Notice>
          ) : null}
          {error ? <Notice tone="bad">{error}</Notice> : null}
          <div className="row sheet-actions">
            <button type="button" onClick={onCancel} disabled={busy}>
              Cancel
            </button>
            {test.kind === "ready" ? (
              <button type="submit" className="primary" disabled={!canConnect}>
                {busy ? "Connecting…" : "Connect"}
              </button>
            ) : (
              <button
                type="submit"
                className="primary"
                disabled={test.kind === "testing" || checkingKey}
              >
                {test.kind === "testing" ? "Testing…" : "Test the connection"}
              </button>
            )}
          </div>
          {test.kind !== "ready" ? (
            <p className="small muted">
              Test the provider and model before saving.
            </p>
          ) : null}
        </form>
      </div>
    </Dialog>
  );
}
