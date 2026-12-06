import { useId, useState } from "react";
import { PRESETS, type PresetId, presetLabel } from "./permissions-copy";
import { PasswordStep } from "./ui";

type AiPreset = Exclude<PresetId, "conservative">;

export function ModeChooser({
  currentId,
  choice,
  onChoice,
  password,
  onPassword,
  busy,
  onApply,
  onConnect,
}: {
  currentId: PresetId | undefined;
  choice: PresetId | undefined;
  onChoice: (choice: PresetId) => void;
  password: string;
  onPassword: (value: string) => void;
  busy: boolean;
  onApply: (preset: PresetId) => void;
  onConnect?: (preset: AiPreset) => void;
}) {
  const baseId = useId();
  const [preview, setPreview] = useState<PresetId>();
  const target = choice ?? currentId;
  const pending = target !== undefined && target !== currentId;
  const setupPreset =
    pending && onConnect && target !== "conservative" ? target : undefined;
  const explained = PRESETS.find(({ id }) => id === (preview ?? target));

  return (
    <form
      className="stack approval-mode"
      onSubmit={(event) => {
        event.preventDefault();
        if (target && pending && !setupPreset && !busy && password.length > 0)
          onApply(target);
      }}
    >
      <fieldset disabled={busy}>
        <legend className="sr-only">How much should homectl decide?</legend>
        <div
          className="approval-scale"
          onPointerLeave={() => setPreview(undefined)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget))
              setPreview(undefined);
          }}
        >
          {PRESETS.map((preset) => (
            <label
              key={preset.id}
              className="approval-stop"
              onPointerEnter={(event) => {
                if (event.pointerType === "mouse") setPreview(preset.id);
              }}
            >
              <input
                type="radio"
                name={`${baseId}-mode`}
                value={preset.id}
                checked={target === preset.id}
                aria-describedby={`${baseId}-${preset.id}-detail`}
                onFocus={() => setPreview(preset.id)}
                onChange={() => onChoice(preset.id)}
              />
              <span>{preset.label}</span>
              <span id={`${baseId}-${preset.id}-detail`} hidden>
                {preset.detail}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="approval-explanation">
        <strong>{explained?.label ?? "Custom setting"}</strong>
        <p>
          {explained?.detail ??
            "Review your current setting in Connection details under The AI helper."}
        </p>
      </div>
      <p className="small muted">
        Saved setting <strong>{presetLabel(currentId)}</strong>
      </p>
      {setupPreset ? (
        <div className="request-actions">
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => onConnect?.(setupPreset)}
          >
            Connect AI helper
          </button>
        </div>
      ) : pending ? (
        <>
          <PasswordStep
            value={password}
            onChange={onPassword}
            hint="required to change"
          />
          <div className="request-actions">
            <button
              type="submit"
              className="primary"
              disabled={busy || password.length === 0}
            >
              {busy ? "Saving…" : "Save this setting"}
            </button>
          </div>
        </>
      ) : null}
    </form>
  );
}
