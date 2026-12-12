import { useEffect, useId, useRef, useState } from "react";
import { updateSaleGroupSchema } from "@gaurav-pos/shared";
import { Plus, X } from "lucide-react";
import { type NoticeSetter, messageOf } from "../../lib/format.js";
import { hubApi, type Bootstrap } from "../../hub-api.js";
import "./sale-group-row.css";

type SaleGroup = Bootstrap["saleGroups"][number];
type TaxRow = { key: number; name: string; percent: string };
type Draft = { ticketLabel: SaleGroup["ticket_label"]; taxes: TaxRow[] };

function sameTaxes(left: Draft, right: Draft) {
  return left.ticketLabel === right.ticketLabel && left.taxes.length === right.taxes.length
    && left.taxes.every((tax, i) => tax.name === right.taxes[i]?.name && tax.percent === right.taxes[i]?.percent);
}

function readGroup(group: SaleGroup): Draft | null {
  try {
    const { taxComponents } = updateSaleGroupSchema.parse({ taxComponents: JSON.parse(group.tax_components_json) });
    return {
      ticketLabel: group.ticket_label,
      taxes: (taxComponents ?? []).map(({ name, rateBps }, key) => ({ key, name, percent: String(rateBps / 100) })),
    };
  } catch {
    return null;
  }
}

function validRate(value: string) {
  return /^(?:\d+\.?\d{0,2}|\.\d{1,2})$/.test(value.trim()) && Number(value) <= 1000;
}

export function SaleGroupRow({ group, setNotice, onSaved }: {
  group: SaleGroup;
  setNotice: NoticeSetter;
  onSaved: () => Promise<unknown>;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [committed, setCommitted] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nextKey = useRef(4);
  const errorId = useId();
  useEffect(() => { setCommitted(null); }, [group.ticket_label, group.tax_components_json]);
  const current = committed ?? readGroup(group);
  const values = draft ?? current;
  const invalidName = values?.taxes.some((tax) => !tax.name.trim());
  const invalidRate = values?.taxes.some((tax) => !validRate(tax.percent));
  const issue = !current
    ? "Saved taxes could not be read. Check this category before making changes."
    : invalidName
      ? "Enter a name for each tax or remove the empty row."
      : invalidRate
        ? "Enter a rate from 0 to 1,000% with up to two decimal places."
        : null;
  const components = values?.taxes.map(({ name, percent }) => ({
    name: name.trim(),
    rateBps: Math.round(Number(percent) * 100),
  })) ?? [];
  const total = components.reduce((sum, tax) => sum + tax.rateBps, 0) / 100;
  const dirty = Boolean(draft && (!current || !sameTaxes(draft, current)));

  function update(next: Draft) {
    setError(null);
    setDraft(current && sameTaxes(next, current) ? null : next);
  }

  function editTax(key: number, patch: Partial<Pick<TaxRow, "name" | "percent">>) {
    if (values) update({ ...values, taxes: values.taxes.map((row) => row.key === key ? { ...row, ...patch } : row) });
  }

  async function save() {
    if (saving || !values || !dirty || issue) return;
    setSaving(true);
    setError(null);
    let accepted = false;
    try {
      await hubApi.updateSaleGroup(group.id, { ticketLabel: values.ticketLabel, taxComponents: components });
      accepted = true;
      setCommitted(values);
      setDraft(null);
      await onSaved();
      setNotice({ tone: "good", text: `${group.name} taxes and ticket saved.` });
    } catch (cause) {
      const text = accepted ? `Saved, but the category could not refresh. ${messageOf(cause)}` : messageOf(cause);
      setError(text);
      setNotice({ tone: "bad", text });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="record-row sale-group-row sale-group-editor" aria-label={`${group.name} tax settings`}
      onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <div className="record-row-main">
        <strong>{group.name}</strong>
        {group.kind.toLowerCase() !== group.name.toLowerCase() ? <span>{group.kind}</span> : null}
        {values && !issue ? <small>{components.length ? `${total}% total tax` : "No tax"}</small> : null}
      </div>
      {values ? <>
        <label>
          <span className="sr-only">Ticket for {group.name}</span>
          <select disabled={saving} value={values.ticketLabel}
            onChange={(event) => update({ ...values, ticketLabel: event.target.value as Draft["ticketLabel"] })}>
            <option value="KOT">KOT</option>
            <option value="BOT">BOT</option>
          </select>
        </label>
        <div className="sale-group-taxes">
          {values.taxes.map(({ key, name, percent }, index) => (
            <div key={key} className="sale-group-tax">
              <input aria-label={`${group.name} tax ${index + 1} name`} placeholder="Tax name" maxLength={40} autoFocus={key >= 4}
                value={name} disabled={saving} aria-invalid={!name.trim()}
                aria-describedby={!name.trim() ? errorId : undefined}
                onChange={(event) => editTax(key, { name: event.target.value })} />
              <label>
                <input aria-label={`${group.name} tax ${index + 1} percentage`} placeholder="0" inputMode="decimal"
                  value={percent} disabled={saving} aria-invalid={!validRate(percent)}
                  aria-describedby={!validRate(percent) ? errorId : undefined}
                  onChange={(event) => editTax(key, { percent: event.target.value })} />
                <span aria-hidden="true">%</span>
              </label>
              <button type="button" className="secondary-inline compact" aria-label={`Remove ${name || `tax ${index + 1}`} from ${group.name}`}
                disabled={saving} onClick={() => update({ ...values, taxes: values.taxes.filter((tax) => tax.key !== key) })}>
                <X size={15} aria-hidden="true" />
              </button>
            </div>
          ))}
          {values.taxes.length < 4 ? <button type="button" className="secondary-inline compact" disabled={saving}
            onClick={() => update({ ...values, taxes: [...values.taxes, { key: nextKey.current++, name: "", percent: "" }] })}>
            <Plus size={14} aria-hidden="true" /> Add tax
          </button> : null}
        </div>
        <div className="sale-group-save">
          <button type="submit" className={dirty ? "" : "secondary-button"} disabled={saving || !dirty || Boolean(issue)}>
            {saving ? "Saving…" : dirty ? "Save" : "Saved"}
          </button>
          {dirty ? <button type="button" className="secondary-inline compact" disabled={saving}
            onClick={() => { setDraft(null); setError(null); }}>Discard</button> : null}
        </div>
      </> : null}
      {issue || error ? <small id={errorId} className="field-error" role="alert">{issue ?? error}</small> : null}
    </form>
  );
}
