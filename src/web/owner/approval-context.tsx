import { untrustedText, type PendingOperation } from "./api";

export function ApprovalContext({
  narrative,
}: Pick<PendingOperation, "narrative">) {
  const text = untrustedText(narrative);
  if (!text) return null;
  const parts =
    /^Working on: ([\s\S]+?)\r?\nWhy this command: ([\s\S]+?)(?:\r?\nNotes: ([\s\S]+))?$/.exec(
      text,
    );
  return (
    <div className="approval-context">
      <p className="approval-context-label">
        Assistant context <span>· not verified</span>
      </p>
      {parts ? (
        <dl>
          <dt>Task</dt>
          <dd>{parts[1]}</dd>
          <dt>Purpose</dt>
          <dd>{parts[2]}</dd>
          {parts[3] ? (
            <>
              <dt>Notes</dt>
              <dd>{parts[3]}</dd>
            </>
          ) : null}
        </dl>
      ) : (
        <p>{text}</p>
      )}
    </div>
  );
}
