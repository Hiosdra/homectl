import { useEffect, useState } from "react";
import { alertPermission, askForAlerts } from "./alerts";
import { describeError } from "./api";
import { Icon } from "./icons";
import { InstallOwnerApp } from "./install-app";
import {
  disablePush,
  enablePush,
  pushIsEnabled,
  supportsPush,
} from "./push-api";
import { Badge, Notice } from "./ui";

export function NotificationSection({
  onError,
}: {
  onError: (error: unknown) => unknown;
}) {
  const [permission, setPermission] = useState(alertPermission);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const supported = supportsPush();

  useEffect(() => {
    if (!supported) return;
    let active = true;
    void pushIsEnabled()
      .then((value) => {
        if (active) setEnabled(value);
      })
      .catch((failure) => {
        if (active) onError(failure);
      });
    return () => {
      active = false;
    };
  }, [onError, supported]);

  const toggle = async () => {
    setBusy(true);
    setError(undefined);
    try {
      if (enabled) {
        await disablePush();
        setEnabled(false);
        return;
      }
      const result = await askForAlerts();
      setPermission(result);
      if (result === "granted" && supported) {
        await enablePush();
        setEnabled(true);
      }
    } catch (failure) {
      onError(failure);
      setError(describeError(failure));
    } finally {
      setBusy(false);
    }
  };

  const secure = window.isSecureContext;
  const blocked = permission === "denied";
  const canToggle =
    enabled || (secure && !blocked && (supported || permission === "default"));

  return (
    <section className="app-settings" aria-labelledby="alerts-heading">
      <h3 id="alerts-heading">App and notifications</h3>
      <InstallOwnerApp />
      <div className="app-setting">
        <span className="app-setting-icon">
          <Icon name="bell" />
        </span>
        <div className="app-setting-copy">
          <div className="app-setting-heading">
            <h4>Approval alerts</h4>
            <span role="status">
              {blocked ? (
                <Badge tone="warn">Blocked</Badge>
              ) : enabled ? (
                <Badge tone="good">Background alerts on</Badge>
              ) : permission === "granted" ? (
                <Badge>While panel is open</Badge>
              ) : permission === "default" ? (
                <Badge>Off</Badge>
              ) : null}
            </span>
          </div>
          <p>
            {blocked
              ? "Allow notifications for homectl in your browser or device settings."
              : !secure
                ? "Open the panel over trusted HTTPS to receive alerts in the background."
                : permission === "unsupported"
                  ? "On iPhone, open homectl from your Home Screen to turn on alerts."
                  : "Tap an alert to open the approval. Background alerts reach you when the app is closed."}
          </p>
        </div>
        {canToggle ? (
          <div className="app-setting-action">
            <button
              type="button"
              className={enabled ? undefined : "primary"}
              disabled={busy}
              onClick={() => void toggle()}
            >
              {busy
                ? enabled
                  ? "Turning off…"
                  : "Turning on…"
                : enabled
                  ? "Turn off background alerts"
                  : "Turn on notifications"}
            </button>
          </div>
        ) : null}
        {error ? (
          <div className="app-setting-feedback">
            <Notice tone="bad">{error}</Notice>
          </div>
        ) : null}
      </div>
    </section>
  );
}
