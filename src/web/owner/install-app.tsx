import { useEffect, useState } from "react";
import { Icon } from "./icons";
import { Badge } from "./ui";

type InstallPrompt = Event & {
  prompt(): Promise<{ outcome: "accepted" | "dismissed" }>;
};

const install = (navigator as Navigator & { install?: () => Promise<unknown> })
  .install;
let promptEvent: InstallPrompt | undefined;
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  promptEvent = event as InstallPrompt;
  window.dispatchEvent(new Event("homectl-install-ready"));
});

function installPromptReady() {
  return typeof install === "function" || promptEvent !== undefined;
}

export function InstallOwnerApp() {
  const [canPrompt, setCanPrompt] = useState(installPromptReady);
  const [installed, setInstalled] = useState(
    () => matchMedia("(display-mode: standalone)").matches,
  );
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const update = () => setCanPrompt(installPromptReady());
    window.addEventListener("homectl-install-ready", update);
    return () => window.removeEventListener("homectl-install-ready", update);
  }, []);
  const installApp = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (install) {
        await install.call(navigator);
        setInstalled(true);
      } else if (promptEvent) {
        const event = promptEvent;
        promptEvent = undefined;
        setInstalled((await event.prompt()).outcome === "accepted");
      }
    } catch {
      // Browser cancellation leaves the installation instructions available.
    } finally {
      setBusy(false);
      setCanPrompt(installPromptReady());
    }
  };
  const secure = window.isSecureContext;
  return (
    <div className="app-setting">
      <span className="app-setting-icon">
        <Icon name="devices" />
      </span>
      <div className="app-setting-copy">
        <div className="app-setting-heading">
          <h4>Install on this device</h4>
          {installed ? <Badge tone="good">Installed</Badge> : null}
        </div>
        <p>
          {installed || (secure && canPrompt)
            ? "Open homectl from your Home Screen or app launcher."
            : secure
              ? "Use your browser's install menu. On iPhone, choose Share → Add to Home Screen."
              : "Open the panel over trusted HTTPS to install homectl."}
        </p>
      </div>
      {secure && !installed && canPrompt ? (
        <div className="app-setting-action">
          <button
            type="button"
            disabled={busy}
            onClick={() => void installApp()}
          >
            Install homectl
          </button>
        </div>
      ) : null}
    </div>
  );
}
