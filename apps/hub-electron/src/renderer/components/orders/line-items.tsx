import { formatInr } from "@gaurav-pos/shared";
import { type ReactNode, useRef, useState } from "react";
import { ChevronDown, Trash2 } from "lucide-react";
import { EmptyState } from "../ui/empty-state.js";
import { CategoryBadge } from "./menu-card.js";
import "./line-items.css";

export function LineItems({
  rows,
  emptyTitle,
  emptyText,
}: {
  rows: Array<{
    id: string;
    title: string;
    meta: string;
    punch?: string;
    saleGroupKind?: string;
    saleGroupName?: string;
    quantity: number;
    amount: number;
    onMinus?: () => void;
    onPlus?: () => void;
    onRemove?: () => void;
    note?: string;
    onNoteChange?: (note: string) => void;
    /** Unsaved edit against what the kitchen already has. */
    changed?: boolean;
    action?: ReactNode;
  }>;
  emptyTitle: string;
  emptyText: string;
}) {
  if (!rows.length)
    return <EmptyState title={emptyTitle} description={emptyText} />;

  return (
    <div className="line-list">
      {rows.map((row) => {
        const editable = Boolean(row.onMinus || row.onPlus);
        return (
          <article key={row.id} className={`line-row${row.quantity === 0 ? " removed" : ""}${row.changed ? " changed" : ""}`}>
            {row.saleGroupKind ? <CategoryBadge kind={row.saleGroupKind} className={`line-category-icon category-${row.saleGroupKind}`} /> : null}
            <div className="line-main">
              <strong className="line-title">{row.title}</strong>
              <div className="line-metadata">
                {row.quantity === 0 ? <strong className="line-change">Removed</strong>
                  : row.changed ? <strong className="line-change">Edited</strong> : null}
                <span>{row.meta}</span>
                {row.punch ? <small className="line-punch">{row.punch}</small> : null}
              </div>
            </div>
            <div role="group" aria-label={`Quantity for ${row.title}`} className={`${editable ? "qty-cluster" : "qty-cluster qty-readonly"}${row.onRemove ? " has-remove" : ""}`}>
              {row.onMinus ? (
                <button type="button" onClick={row.onMinus} disabled={row.quantity <= 0} aria-label={`Decrease ${row.title}`}>
                  −
                </button>
              ) : null}
              <b aria-live={editable ? "polite" : undefined}>{editable ? row.quantity : `${row.quantity}×`}</b>
              {row.onPlus ? (
                <button type="button" onClick={row.onPlus} aria-label={`Increase ${row.title}`}>
                  +
                </button>
              ) : null}
              {row.onRemove ? (
                <button type="button" className="remove-line-button" onClick={row.onRemove} disabled={row.quantity === 0} aria-label={`Remove ${row.title}`} title="Remove item">
                  <Trash2 size={13} aria-hidden="true" />
                </button>
              ) : null}
            </div>
            <strong className="line-amount">{formatInr(row.amount)}</strong>
            {row.onNoteChange ? (
              <KitchenNote title={row.title} note={row.note ?? ""} onChange={row.onNoteChange} disabled={row.quantity === 0} />
            ) : row.note ? (
              <p className="line-note-text">{row.note}</p>
            ) : null}
            {row.action ? <div className="line-row-action">{row.action}</div> : null}
          </article>
        );
      })}
    </div>
  );
}

function KitchenNote({ title, note, onChange, disabled }: {
  title: string;
  note: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(Boolean(note.trim()));
  const summary = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const hasNote = Boolean(note.trim());

  return (
    <details className="line-note-field" open={open}
      onToggle={(event) => {
        const expanded = event.currentTarget.open;
        if (expanded && !open) input.current?.focus();
        setOpen(expanded);
      }}>
      <summary ref={summary}>
        <ChevronDown aria-hidden="true" size={13} />
        {hasNote ? "Note" : "Add note"}
        {!open && hasNote ? <span>{note}</span> : null}
      </summary>
      <div className="line-note-entry">
        <input
          ref={input}
          value={note}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Escape" && event.key !== "Enter") return;
            if (event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
            summary.current?.focus();
          }}
          maxLength={500}
          aria-label={`Kitchen note for ${title}`}
          placeholder="Kitchen/bar note"
        />
        {note.length >= 450 ? <small role="status">{500 - note.length} left</small> : null}
      </div>
    </details>
  );
}
