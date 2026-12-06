// Panel-level settings: updates for this homectl, and browser notifications.
// Notification permission belongs to the browser; the panel only asks for it
// from a button press, and shows what the browser answered.
import { useState } from "react";
import { NotificationSection } from "./notification-settings";
import { ApprovalWaitSection } from "./approval-wait";
import { SavedSecretGrants } from "./secret-grants";
import { type SetupStatus, stepOf } from "./setup-api";
import { SetupLink } from "./setup-checklist";
import { readTheme, type ThemePreference, writeTheme } from "./theme";
import { UpdatePanel } from "./update-panel";
import { IntegrationsSection } from "./integrations";
import { WorkspaceJoinCard } from "./workspace-join";

export function SystemScreen({
  onError,
  setup,
}: {
  onError: (error: unknown) => unknown;
  // The guided setup's progress, when the panel has it (it links the optional steps).
  setup?: SetupStatus;
}) {
  return (
    <>
      <div className="page-head">
        <h2>System</h2>
        <p>
          Appearance, approval timing, integrations, updates and browser
          notifications.
        </p>
      </div>
      <NotificationSection onError={onError} />
      <AppearanceSection />
      <ApprovalWaitSection onError={onError} />
      <SavedSecretGrants onError={onError} />
      <IntegrationsSection onError={onError} />
      <UpdatePanel onError={onError} />
      {setup && !setup.facts.workspaceServer ? (
        <WorkspaceJoinCard onError={onError} />
      ) : null}
      {setup && stepOf(setup, "notifications").state !== "done" ? (
        <p className="small muted">
          <SetupLink step="notifications">
            Set up alerts and updates, step by step →
          </SetupLink>
        </p>
      ) : null}
    </>
  );
}

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

function AppearanceSection() {
  const [theme, setTheme] = useState<ThemePreference>(() => readTheme());
  const choose = (next: ThemePreference) => {
    setTheme(next);
    writeTheme(next);
  };
  return (
    <section aria-labelledby="appearance-heading">
      <h3 id="appearance-heading">Appearance</h3>
      <p className="small muted">
        Choose how this panel looks in this browser. System follows your device
        setting.
      </p>
      <div className="segmented" role="group" aria-label="Theme">
        {THEME_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            className={theme === option.value ? "active" : ""}
            aria-pressed={theme === option.value}
            onClick={() => choose(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </section>
  );
}
