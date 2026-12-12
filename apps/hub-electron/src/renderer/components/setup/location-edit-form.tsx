import { ArrowRight, Check, RotateCcw } from "lucide-react";
import { useState, type ReactNode } from "react";
import { type NoticeSetter, messageOf } from "../../lib/format.js";
import "../../styles/setup-editors.css";

export function LocationEditForm({
  kind,
  originalName,
  save,
  onSaved,
  setNotice,
  move,
  children,
}: {
  kind: "floor" | "table";
  originalName: string;
  save: (name: string) => Promise<unknown>;
  onSaved: () => Promise<void>;
  setNotice: NoticeSetter;
  move?: { from: string; to: string; reset: () => void };
  children?: ReactNode;
}) {
  const [name, setName] = useState(originalName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const title = kind === "floor" ? "Floor" : "Table";
  const trimmed = name.trim();
  const renamed = trimmed !== originalName;
  const changed = renamed || !!move;

  async function submit() {
    if (!changed || !trimmed || saving) return;
    setSaving(true);
    setError("");
    try {
      await save(trimmed);
      await onSaved();
      setNotice({ tone: "good", text: `${title} updated.` });
    } catch (reason) {
      const text = messageOf(reason);
      setError(text);
      setNotice({ tone: "bad", text });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className={`row-edit-form location-edit-form ${kind}-edit-form`}
      aria-label={`Edit ${kind} ${originalName}`}
      onSubmit={(event) => { event.preventDefault(); void submit(); }}
      onChange={() => setError("")}
    >
      <fieldset className="row-edit-fields" disabled={saving}>
        <label>
          {title} name
          <input
            autoFocus
            required
            maxLength={kind === "floor" ? 80 : 40}
            value={name}
            onChange={(event) => setName(event.target.value)}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
        {children}
      </fieldset>
      <div className="row-edit-actions">
        {error ? <span className="location-edit-error" role="alert">{error}</span> : (
          <span className="location-edit-change" role="status">
            {!trimmed ? `Enter a ${kind} name.` : move ? (
              <>Move from <b>{move.from}</b> <ArrowRight aria-hidden size={14} /> <b>{move.to}</b></>
            ) : renamed ? <>Rename <b>{originalName}</b> <ArrowRight aria-hidden size={14} /> <b>{trimmed}</b></> : null}
          </span>
        )}
        {changed && (
          <button type="button" className="quiet-button" disabled={saving} onClick={() => {
            setName(originalName);
            move?.reset();
            setError("");
          }}>
            <RotateCcw aria-hidden size={14} /> Undo changes
          </button>
        )}
        <button type="submit" disabled={!changed || !trimmed || saving}>
          <Check aria-hidden size={16} /> {saving ? "Saving…" : `Save ${kind}`}
        </button>
      </div>
    </form>
  );
}
