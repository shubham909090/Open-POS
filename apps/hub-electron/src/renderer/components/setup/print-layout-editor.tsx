import { useState, type ReactNode } from "react";
import { Check, ClipboardList, ReceiptText, RotateCcw, Ruler, Type } from "lucide-react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { billPrinterLineWidthChars, resolveReceiptRestaurantName, type PaymentQr } from "@gaurav-pos/shared";
import { type NoticeSetter, messageOf } from "../../lib/format.js";
import type { ManagerApprovalRequest } from "../../hooks/use-manager-approval.js";
import {
  hubApi,
  type BillPrinterSlot,
  type BillPrinters,
  type PrintLayoutSettings,
  type PrintLayouts,
  type ProductionUnit,
} from "../../hub-api.js";
import { PrintLayoutPreview } from "./print-layout-preview.js";
import { defaultSectionStyle, PrintLayoutStyleControls } from "./print-layout-style-controls.js";

type Scope = "receipt" | "unit";
type ToggleKey = "showRestaurantName" | "showRestaurantLogo" | "showPaymentQr" | "showTable" | "showDateTime" | "showBillId" | "showTaxBreakup" | "showDiscountTip" | "showPaymentSplit" | "showCaptain" | "showNcReprintRevision" | "showCustomerName" | "showOrderNote" | "showItemNotes";

// Only flags the renderer actually reads for each ticket type (see domain/tickets.ts).
const TOGGLES: Record<Scope, Array<[ToggleKey, string]>> = {
  receipt: [
    ["showTable", "Table"],
    ["showDateTime", "Date and time"],
    ["showBillId", "Bill number"],
    ["showCustomerName", "Customer name"],
    ["showTaxBreakup", "Tax breakup"],
    ["showDiscountTip", "Discount and tip"],
    ["showPaymentSplit", "Payment split"],
    ["showNcReprintRevision", "NC / reprint labels"],
  ],
  unit: [
    ["showTable", "Table"],
    ["showCaptain", "Captain"],
    ["showDateTime", "Time"],
    ["showOrderNote", "Order note"],
    ["showItemNotes", "Item notes"],
  ],
};

const PAPER_OPTIONS: Array<[number, string]> = [
  [42, "80 mm"],
  [48, "80 mm, wide text"],
  [32, "58 mm"],
  [28, "50 mm"],
  [25, "45 mm"],
];

export function PrintLayoutEditor({
  layouts,
  paymentQr,
  billPrinters,
  units,
  setNotice,
  requestManagerApproval,
  onSaved,
}: {
  layouts?: PrintLayouts;
  paymentQr?: PaymentQr | null;
  billPrinters?: BillPrinters;
  units: ProductionUnit[];
  setNotice: NoticeSetter;
  requestManagerApproval: ManagerApprovalRequest;
  onSaved: () => Promise<void>;
}) {
  const [target, setTarget] = useState("receipt");
  const [slot, setSlot] = useState<BillPrinterSlot>("default");
  const previewSlot = slot === "alternate" && billPrinters?.alternate.configured ? slot : "default";
  const scope: Scope = target === "receipt" ? "receipt" : "unit";
  const selectedUnit = units.find((unit) => unit.id === target);
  const selectedLayout = scope === "receipt" ? layouts?.receipt : selectedUnit && layouts?.units.find((entry) => entry.productionUnitId === target)?.layout;
  const branding = useQuery({ queryKey: ["restaurant-branding"], queryFn: hubApi.restaurantBranding }).data?.branding;
  // Keep a confirmed write visible until the layouts query has caught up.
  const [edits, setEdits] = useState(new Map<string, {
    source: PrintLayoutSettings;
    saved: PrintLayoutSettings;
    draft?: PrintLayoutSettings;
  }>());
  const edit = edits.get(target);
  const savedLayout = edit && edit.source === selectedLayout ? edit.saved : selectedLayout;
  const draft = edit?.draft ?? savedLayout;
  const [approving, setApproving] = useState(false);
  const save = useMutation({
    mutationFn: ({ pin, layout }: { pin: string; layout: PrintLayoutSettings; source: PrintLayoutSettings }) => hubApi.updatePrintLayout(layout.scope, layout, pin),
    onSuccess: async (saved, { source, layout }) => {
      const key = layout.scope === "receipt" ? "receipt" : layout.productionUnitId!;
      setEdits((current) => new Map(current).set(key, { source, saved }));
      await onSaved();
      setNotice({ tone: "good", text: "Print layout saved." });
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });

  if (!layouts) return <p className="soft-note" role="status">Loading print layout…</p>;
  if (!selectedLayout || !savedLayout || !draft) return (
    <div className="settings-info-row">
      <p role="status">This station’s layout is unavailable. Choose another layout or come back after the station list refreshes.</p>
      <button type="button" className="secondary-button" onClick={() => setTarget("receipt")}>Back to customer bill</button>
    </div>
  );

  const remember = (next: PrintLayoutSettings) => {
    const changed = JSON.stringify(next) !== JSON.stringify(savedLayout);
    setEdits((current) => new Map(current).set(target, { source: selectedLayout, saved: savedLayout, draft: changed ? next : undefined }));
  };
  const update = <K extends keyof PrintLayoutSettings>(key: K, value: PrintLayoutSettings[K]) => remember({ ...draft, [key]: value });
  const updateSectionStyle = (key: keyof PrintLayoutSettings["sectionStyles"], patch: Partial<PrintLayoutSettings["sectionStyles"][keyof PrintLayoutSettings["sectionStyles"]]>) => {
    const style = { ...(draft.sectionStyles[key] ?? defaultSectionStyle), ...patch };
    // Ticket rendering reads sectionStyles before the legacy alignment fields.
    const align = style.align === "right" ? "center" : style.align;
    remember({
      ...draft,
      ...(key === "header" && patch.align ? { headerAlign: align } : {}),
      ...(key === "footer" && patch.align ? { footerAlign: align } : {}),
      sectionStyles: { ...draft.sectionStyles, [key]: style },
    });
  };

  const dirty = !!edit?.draft;
  const busy = approving || save.isPending;
  const otherDrafts = [...edits].filter(([key, value]) => key !== target && value.draft).length;
  const previewPrinter = scope === "receipt" ? billPrinters?.[previewSlot] : undefined;
  const networkPrinter = (scope === "receipt" ? previewPrinter?.printerMode : selectedUnit?.printer_mode) === "network";
  const effectiveWidth = previewPrinter ? billPrinterLineWidthChars(previewPrinter.paperWidthMm, draft.lineWidthChars) : draft.lineWidthChars;
  const effectivePaper = PAPER_OPTIONS.find(([chars]) => chars === effectiveWidth)?.[1] ?? `${effectiveWidth} characters`;
  const brandName = resolveReceiptRestaurantName(branding, draft.restaurantName);
  const unitName = selectedUnit?.name ?? "Kitchen";

  const saveLayout = async () => {
    if (busy || !dirty) return;
    setApproving(true);
    const approval = await requestManagerApproval({
      title: "Save print layout",
      defaultReason: "Print layout changed",
      confirmLabel: "Save layout",
    }).catch(() => null);
    setApproving(false);
    if (approval)
      save.mutate({
        source: selectedLayout,
        pin: approval.pin,
        layout: { ...draft, scope, productionUnitId: scope === "unit" ? target : undefined },
      });
  };

  return (
    <section className="layout-studio" aria-labelledby="layout-studio-title">
      <header className="layout-studio-head">
        <div>
          <h3 id="layout-studio-title"><ReceiptText aria-hidden size={19} /> Ticket layout</h3>
          <p>Choose a bill or station, then check the sample before saving.</p>
        </div>
        <label className="layout-target">
          Layout for
          <select id="layout-target" value={target} disabled={busy} onChange={(event) => setTarget(event.target.value)}>
            <option value="receipt">Customer bill{edits.get("receipt")?.draft ? " · unsaved" : ""}</option>
            {units.map((unit) => {
              const available = layouts.units.some((entry) => entry.productionUnitId === unit.id);
              return (
                <option key={unit.id} value={unit.id} disabled={!available}>
                  Kitchen ticket · {unit.name}{!available ? " · unavailable" : edits.get(unit.id)?.draft ? " · unsaved" : ""}
                </option>
              );
            })}
          </select>
        </label>
      </header>

      <div className="layout-studio-body">
        <form className="layout-controls" onSubmit={(event) => event.preventDefault()} aria-label={scope === "receipt" ? "Customer bill layout" : `${unitName} kitchen ticket layout`}>
          <fieldset disabled={busy}>
            <div className="layout-group">
              <h4><Ruler aria-hidden size={16} /> Paper and spacing</h4>
              <div className="layout-fields three">
                <label>
                  Paper width
                  <select value={draft.lineWidthChars} onChange={(event) => update("lineWidthChars", Number(event.target.value))}>
                    {!PAPER_OPTIONS.some(([chars]) => chars === draft.lineWidthChars) && (
                      <option value={draft.lineWidthChars}>{draft.lineWidthChars} characters</option>
                    )}
                    {PAPER_OPTIONS.map(([chars, label]) => (
                      <option key={chars} value={chars}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Blank lines before
                  <select value={draft.topPaddingLines} onChange={(event) => update("topPaddingLines", Number(event.target.value))}>
                    {Array.from({ length: 7 }, (_, i) => <option key={i} value={i}>{i}</option>)}
                  </select>
                </label>
                <label>
                  Blank lines after
                  <select value={draft.feedLines} onChange={(event) => update("feedLines", Number(event.target.value))}>
                    {Array.from({ length: 8 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
                  </select>
                </label>
              </div>
              {previewPrinter?.paperWidthMm ? (
                <p className="layout-hint">{previewPrinter.label} uses its own {previewPrinter.paperWidthMm} mm roll. The preview follows that setting.</p>
              ) : null}
            </div>

            <div className="layout-group">
              <h4><Type aria-hidden size={16} /> {scope === "receipt" ? "Branding and text" : "Kitchen ticket text"}</h4>
              {scope === "receipt" ? (
                <>
                  <div className="layout-check-grid layout-branding-checks">
                    {([["showRestaurantLogo", "Logo"], ["showRestaurantName", "Restaurant name"], ["showPaymentQr", "Payment QR"]] as const).map(([key, label]) => (
                      <label key={key}>
                        <input type="checkbox" checked={draft[key] !== false} onChange={(event) => update(key, event.target.checked)} />
                        {label}
                      </label>
                    ))}
                  </div>
                  <p className="layout-hint">{brandName || "Name and logo"} · Edit in General</p>
                </>
              ) : null}
              <div className="layout-fields two">
                {scope === "receipt" ? (
                  <>
                    <OptionalLayoutField label="Address" checked={draft.showRestaurantAddress !== false} onChange={(checked) => update("showRestaurantAddress", checked)}>
                      <textarea aria-label="Address on bill" maxLength={500} value={draft.restaurantAddress} onChange={(event) => update("restaurantAddress", event.target.value)} rows={2} placeholder="Shop address, phone" />
                    </OptionalLayoutField>
                    <OptionalLayoutField label="GST registration" checked={draft.showTaxRegistration !== false} onChange={(checked) => update("showTaxRegistration", checked)}>
                      <input aria-label="GST registration line" maxLength={240} value={draft.taxRegistrationText} onChange={(event) => update("taxRegistrationText", event.target.value)} placeholder="GSTIN 27ABCDE1234F1Z5" />
                    </OptionalLayoutField>
                  </>
                ) : null}
                <OptionalLayoutField label="Header" checked={draft.showHeader !== false} onChange={(checked) => update("showHeader", checked)}>
                  <textarea aria-label="Header text" rows={2} maxLength={1000} placeholder="Optional header" value={scope === "receipt" ? draft.billHeader : draft.kotHeader} onChange={(event) => update(scope === "receipt" ? "billHeader" : "kotHeader", event.target.value)} />
                  <label className="layout-text-align">
                    Align
                    <select aria-label="Header alignment" value={draft.sectionStyles.header?.align ?? draft.headerAlign} onChange={(event) => updateSectionStyle("header", { align: event.target.value as "left" | "center" | "right" })}>
                      <option value="center">Center</option>
                      <option value="left">Left</option>
                      <option value="right">Right</option>
                    </select>
                  </label>
                </OptionalLayoutField>
                <OptionalLayoutField label="Footer" checked={draft.showFooter !== false} onChange={(checked) => update("showFooter", checked)}>
                  <textarea aria-label="Footer text" rows={2} maxLength={1000} placeholder="Optional footer" value={scope === "receipt" ? draft.billFooter : draft.kotFooter} onChange={(event) => update(scope === "receipt" ? "billFooter" : "kotFooter", event.target.value)} />
                  <label className="layout-text-align">
                    Align
                    <select aria-label="Footer alignment" value={draft.sectionStyles.footer?.align ?? draft.footerAlign} onChange={(event) => updateSectionStyle("footer", { align: event.target.value as "left" | "center" | "right" })}>
                      <option value="center">Center</option>
                      <option value="left">Left</option>
                      <option value="right">Right</option>
                    </select>
                  </label>
                </OptionalLayoutField>
              </div>
            </div>

            <fieldset className="layout-group layout-checks">
              <legend><ClipboardList aria-hidden size={16} /> Print on {scope === "receipt" ? "bill" : "kitchen ticket"}</legend>
              <div className="layout-check-grid">
                {TOGGLES[scope].map(([key, label]) => (
                  <label key={key}>
                    <input type="checkbox" checked={draft[key] !== false} onChange={(event) => update(key, event.target.checked)} />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>

            <PrintLayoutStyleControls draft={draft} scope={scope} networkPrinter={networkPrinter} updateSectionStyle={updateSectionStyle} />

            <div className="layout-actions">
              <small role="status" className={dirty ? "layout-unsaved" : undefined}>
                {dirty ? "Unsaved changes" : "No unsaved changes"}
                {otherDrafts > 0 ? ` · ${otherDrafts} other ${otherDrafts === 1 ? "draft" : "drafts"}` : ""}
              </small>
              <button type="button" className="quiet-button layout-jump" onClick={() => document.getElementById("layout-sample")?.focus()}>View sample</button>
              {dirty && <button type="button" className="quiet-button" onClick={() => remember(savedLayout)}>
                <RotateCcw size={14} aria-hidden /> Undo changes
              </button>}
              <button type="button" disabled={busy || !dirty} onClick={() => void saveLayout()}>
                <Check size={16} aria-hidden /> {save.isPending ? "Saving layout…" : "Save layout"}
              </button>
            </div>
          </fieldset>
        </form>

        <aside className="layout-preview-pane" aria-label="Print preview">
          <div className="layout-preview-head">
            <strong>{scope === "receipt" ? "Sample bill" : "Sample ticket"}</strong>
            {scope === "receipt" && billPrinters ? (
              <label>
                <span className="sr-only">Preview printer</span>
                <select value={previewSlot} onChange={(event) => setSlot(event.target.value as BillPrinterSlot)}>
                  <option value="default">{billPrinters.default.label}</option>
                  <option value="alternate" disabled={!billPrinters.alternate.configured}>
                    {billPrinters.alternate.label}
                    {billPrinters.alternate.configured ? "" : " (not set)"}
                  </option>
                </select>
              </label>
            ) : (
              <span>{scope === "receipt" ? "Customer bill" : unitName}</span>
            )}
          </div>
          <p className="layout-preview-meta">
            {effectivePaper}
            {previewPrinter?.paperWidthMm ? " · printer setting" : ""}
            {scope === "receipt" && draft.showPaymentQr !== false && paymentQr ? ` · QR ${previewPrinter?.paymentQrSizeMm ?? paymentQr.sizeMm} mm` : ""}
          </p>
          <div id="layout-sample" className="layout-paper-scroll" tabIndex={0} role="region" aria-label="Sample printout">
            <PrintLayoutPreview
              draft={{ ...draft, lineWidthChars: effectiveWidth }}
              paymentQr={paymentQr && previewPrinter ? { ...paymentQr, sizeMm: previewPrinter.paymentQrSizeMm } : paymentQr}
              restaurantName={brandName ?? draft.restaurantName}
              restaurantLogo={branding?.logoImageDataUrl ?? null}
              logoSettings={previewPrinter}
              networkPrinter={networkPrinter}
              scope={scope}
              unitName={unitName}
            />
          </div>
          <button type="button" className="quiet-button layout-jump" onClick={() => document.getElementById("layout-target")?.focus()}>Back to layout</button>
        </aside>
      </div>
    </section>
  );
}

function OptionalLayoutField({ label, checked, onChange, children }: { label: string; checked: boolean; onChange: (checked: boolean) => void; children: ReactNode }) {
  return (
    <div className="layout-optional-field">
      <label className="layout-print-check">
        <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
        {label}
      </label>
      {checked ? <div className="layout-optional-content">{children}</div> : null}
    </div>
  );
}
