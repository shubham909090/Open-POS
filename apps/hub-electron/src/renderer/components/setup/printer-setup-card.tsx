import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChefHat, Network, ListOrdered, Pencil, Printer, ReceiptText } from "lucide-react";
import { lazy, Suspense, useContext, useEffect, useRef, useState } from "react";

import { hubApi, type BillPrinterProfile, type BillPrinterSlot, type Bootstrap, type NetworkPrinter } from "../../hub-api.js";
import type { ManagerApprovalRequest } from "../../hooks/use-manager-approval.js";
import { messageOf, type NoticeSetter } from "../../lib/format.js";
import { printQueueCounts } from "../../lib/print-queue.js";
import {
  BillPrinterEditor,
  billPrinterConnectionPayload,
  billPrinterDraft,
  defaultBillPrinterLabel,
  type BillPrinterDraft,
} from "./bill-printer-editor.js";
import { ConnectionStatus, PrinterFinder, rememberAssignment, usePrinterDiscovery } from "./printer-connections.js";
import { UnitEditForm } from "./unit-edit-form.js";
import { openHubSection } from "./settings-workspace.js";
import { PrintLayoutEditor } from "./print-layout-editor.js";
import { SettingsPageActiveContext, SetupCard } from "./setup-card.js";

const PrinterMapDialog = lazy(() => import("./printer-map-dialog.js"));
const BILL_PRINTER_SLOTS: BillPrinterSlot[] = ["default", "alternate"];

export function PrinterSetupCard({
  bootstrap,
  setNotice,
  requestManagerApproval,
  onChanged,
}: {
  bootstrap: Bootstrap;
  setNotice: NoticeSetter;
  requestManagerApproval: ManagerApprovalRequest;
  onChanged: () => Promise<unknown> | unknown;
}) {
  const queryClient = useQueryClient();
  const active = useContext(SettingsPageActiveContext);
  const [mapOpen, setMapOpen] = useState(false);
  const overview = useRef<HTMLElement>(null);
  const [editor, setEditor] = useState<{
    target: BillPrinterSlot | { station: string };
    suggestion?: NetworkPrinter;
  } | null>(null);
  useEffect(() => {
    if (!editor?.suggestion) return;
    const field = overview.current?.querySelector<HTMLInputElement>(".editing .lan-address input");
    field?.focus({ preventScroll: true });
    field?.scrollIntoView?.({ block: "center" });
  }, [editor]);
  const discovery = usePrinterDiscovery();
  const { pc: systemPrinters, lan } = discovery;
  const network = lan.isError ? undefined : lan.data;
  const units = bootstrap.productionUnits.filter((unit) => unit.active);
  const { failed } = printQueueCounts(bootstrap);
  const printerOutputMode = bootstrap.setup?.printerOutputMode ?? "test";
  const billPrinters = useQuery({ queryKey: ["bill-printers"], queryFn: hubApi.billPrinters, enabled: active });
  const printLayouts = useQuery({ queryKey: ["print-layouts"], queryFn: hubApi.printLayouts, enabled: active });
  const paymentQr = useQuery({
    queryKey: ["payment-qr"],
    queryFn: hubApi.paymentQr,
    enabled: active,
    refetchInterval: active ? 30_000 : false,
  });
  const branding = useQuery({ queryKey: ["restaurant-branding"], queryFn: hubApi.restaurantBranding, enabled: active });
  const printers = billPrinters.data;
  const mainConfigured = Boolean(printers?.default.configured);
  const receiptLayoutWidth = printLayouts.data?.receipt.lineWidthChars;
  const systemPrinterLabel = (name: string) => systemPrinters.data?.find((printer) => printer.name === name)?.displayName ?? name;
  const cardSummary = `${printerOutputMode === "live" ? "Live" : "Test mode"} · ${
    printers ? (mainConfigured ? printers.default.label : "main bill printer not set") : "loading printers"
  }${printers?.alternate.configured ? ` + ${printers.alternate.label}` : ""}`;

  const invalidate = () => onChanged();
  const updatePrinterMode = useMutation({
    mutationFn: (mode: "test" | "live") => hubApi.updatePrinterMode(mode),
    onSuccess: async (result) => {
      await invalidate();
      setNotice({
        tone: "good",
        text: result.mode === "live" ? "Printers are live. Real tickets will print." : "Printer test mode is on. Tickets are logged without printing.",
      });
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });
  const requestPrinterMode = async (mode: "test" | "live") => {
    if (mode === printerOutputMode) return;
    if (mode === "live") {
      const approval = await requestManagerApproval({
        title: "Turn on live printing",
        message: "Live mode sends paper bills and kitchen tickets. Check the saved connections before you continue.",
        defaultReason: "Enable live printer output",
        requireReason: false,
        confirmLabel: "Turn on live mode",
      }).catch(() => null);
      if (!approval) return;
    }
    updatePrinterMode.mutate(mode);
  };

  const savePrinter = useMutation({
    mutationFn: ({ slot, draft }: { slot: BillPrinterSlot; draft: BillPrinterDraft }) => {
      if (!printers) throw new Error("Printer settings are still loading.");
      // The PUT replaces both connections; the untouched printer is resent as saved,
      // and its print sizing is omitted so the hub keeps it.
      const payloadFor = (target: BillPrinterSlot) =>
        target === slot
          ? {
              ...billPrinterConnectionPayload(draft, slot),
              paperWidthMm: draft.paperWidthMm,
              paymentQrSizeMm: draft.paymentQrSizeMm,
              logoWidthMm: draft.logoWidthMm,
              logoPrintMode: draft.logoPrintMode,
              logoThreshold: draft.logoThreshold,
            }
          : billPrinterConnectionPayload(billPrinterDraft(printers[target], target), target);
      return hubApi.updateBillPrinters({ default: payloadFor("default"), alternate: payloadFor("alternate") });
    },
    onSuccess: async (saved, { slot }) => {
      const profile = saved[slot];
      rememberAssignment(slot, profile.printerMode === "network" ? targetText(profile) : "", editor?.suggestion);
      queryClient.setQueryData(["bill-printers"], saved);
      setEditor(null);
      await invalidate();
      setNotice({ tone: "good", text: "Bill printer saved." });
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });

  const testBillPrint = useMutation({
    mutationFn: hubApi.testBillPrint,
    onSuccess: async (result) => {
      await invalidate();
      setNotice({
        tone: result.processed.failed ? "bad" : "good",
        text: result.processed.failed
          ? `Test bill failed: ${result.processed.error ?? "check the print queue in Administration."}`
          : printerOutputMode === "live" ? "Test bill sent to the printer." : "Test bill logged (test mode, nothing printed).",
      });
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });
  const testKotPrint = useMutation({
    mutationFn: (stationId: string) => hubApi.testKotPrint(stationId),
    onSuccess: async (result) => {
      await invalidate();
      setNotice({
        tone: result.processed.failed ? "bad" : "good",
        text: result.processed.failed
          ? `Test kitchen ticket failed: ${result.processed.error ?? "Check the print queue in Administration."}`
          : printerOutputMode === "live" ? "Test kitchen ticket sent." : "Test kitchen ticket logged (test mode, nothing printed).",
      });
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });

  const targetText = (profile: BillPrinterProfile) =>
    profile.printerMode === "system"
      ? profile.printerName ? systemPrinterLabel(profile.printerName) : ""
      : profile.printerHost ? `${profile.printerHost}:${profile.printerPort ?? 9100}` : "";

  return (
    <SetupCard
      title="Printing"
      done={printerOutputMode === "test" || mainConfigured}
      icon={<Printer size={20} />}
      summary={cardSummary}
    >
      <section ref={overview} className="printer-overview" aria-label="Print destinations">
        <header className="printer-overview-head">
          <div className="printer-output" role="radiogroup" aria-label="Printer output">
            <span className={printerOutputMode === "live" ? "printer-output-state live" : "printer-output-state"}>
              {printerOutputMode === "live" ? "Live · real tickets print" : "Test mode · nothing prints"}
            </span>
            <div className="segmented-row">
              {(["test", "live"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={printerOutputMode === mode}
                  className={printerOutputMode === mode ? "active" : ""}
                  disabled={updatePrinterMode.isPending}
                  onClick={() => void requestPrinterMode(mode)}
                >
                  {mode === "test" ? "Test" : "Live"}
                </button>
              ))}
            </div>
          </div>
          <button type="button" disabled={Boolean(editor) || savePrinter.isPending} onClick={() => setMapOpen(true)}>
            <Network size={16} /> Device map
          </button>
          <button type="button" className={failed ? "danger-link" : "secondary-button"} onClick={() => openHubSection("print-queue")}>
            <ListOrdered size={16} /> Print queue{failed ? ` · ${failed} to review` : ""}
          </button>
        </header>
        {mapOpen && active && <Suspense fallback={<p>Opening device map…</p>}>
          <PrinterMapDialog onClose={() => setMapOpen(false)} onChanged={async () => {
            await Promise.all([billPrinters.refetch(), invalidate(), queryClient.resetQueries({ queryKey: ["printer-network"] }),
              queryClient.resetQueries({ queryKey: ["system-printers"] })]);
          }} />
        </Suspense>}
        <PrinterFinder
          discovery={discovery}
          printers={printers}
          units={units}
          editing={Boolean(editor)}
          onAssign={(target, suggestion) => setEditor({ target, suggestion })}
        />
        <h3><ReceiptText size={17} /> Bill printers</h3>
        {printers ? (
          <div className="bill-printer-list">
            {BILL_PRINTER_SLOTS.map((slot) => {
              const profile = printers[slot];
              const target = targetText(profile);
              const editing = editor?.target === slot;
              return (
                <article key={slot} className={`bill-printer-row${editing ? " editing" : ""}`} aria-label={profile.label}>
                  <div className="bill-printer-summary">
                    <div className="bill-printer-name">
                      <strong>{profile.label || defaultBillPrinterLabel(slot)}</strong>
                      <span>{slot === "default" ? "Main" : "Second · optional"}</span>
                    </div>
                    <dl className="bill-printer-facts">
                      <div>
                        <dt>Connection</dt>
                        <dd className={profile.configured ? "" : "missing"}>
                          {profile.configured ? `${profile.printerMode === "system" ? "PC" : "LAN"} · ${target}` : slot === "default" ? "Not set" : "Not used"}
                        </dd>
                        {profile.configured && <ConnectionStatus id={slot} target={target} network={network}
                          printerName={profile.printerMode === "system" ? profile.printerName : null}
                          installed={systemPrinters.isError ? undefined : systemPrinters.data} />}
                      </div>
                      <div>
                        <dt>Roll</dt>
                        <dd>{profile.paperWidthMm ? `${profile.paperWidthMm} mm` : `Layout${receiptLayoutWidth ? ` · ${paperLabelForChars(receiptLayoutWidth)}` : ""}`}</dd>
                      </div>
                      <div>
                        <dt>Images</dt>
                        <dd className="bill-printer-image-sizes">
                          <span>Logo {profile.logoWidthMm ? `${profile.logoWidthMm} mm` : "Auto"}</span>
                          <span>QR {profile.paymentQrSizeMm} mm</span>
                        </dd>
                      </div>
                    </dl>
                    <div className="bill-printer-actions">
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => testBillPrint.mutate(slot)}
                        disabled={testBillPrint.isPending || editing || !profile.configured}
                        aria-label={`Test print on ${profile.label}`}
                      >
                        <Printer size={15} /> {testBillPrint.isPending && testBillPrint.variables === slot ? "Sending…" : "Test"}
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => setEditor({ target: slot })}
                        aria-expanded={editing}
                        aria-label={`Edit ${profile.label}`}
                        disabled={Boolean(editor) || savePrinter.isPending}
                      >
                        <Pencil size={15} /> Edit
                      </button>
                    </div>
                  </div>
                  {editing ? (
                    <BillPrinterEditor
                      slot={slot}
                      initial={billPrinterDraft(profile, slot)}
                      suggestion={editor?.suggestion}
                      layoutWidthChars={receiptLayoutWidth}
                      logoImageDataUrl={branding.data?.branding.logoImageDataUrl ?? null}
                      systemPrinters={systemPrinters.data}
                      systemPrintersLoading={systemPrinters.isFetching}
                      onLoadSystemPrinters={() => void systemPrinters.refetch()}
                      saving={savePrinter.isPending}
                      onSave={(draft) => savePrinter.mutate({ slot, draft })}
                      onCancel={() => setEditor(null)}
                    />
                  ) : null}
                </article>
              );
            })}
          </div>
        ) : (
          <div className="settings-info-row" role={billPrinters.isError ? "alert" : "status"}>
            <p className="soft-note">{billPrinters.isError ? messageOf(billPrinters.error) : "Loading bill printers…"}</p>
            {billPrinters.isError ? (
              <button type="button" className="secondary-button" onClick={() => void billPrinters.refetch()}>
                Retry printers
              </button>
            ) : null}
          </div>
        )}
        <h3><ChefHat size={18} /> Kitchen tickets</h3>
        {units.length ? (
          <div className="bill-printer-list">
            {units.map((unit) => {
              const editing = typeof editor?.target === "object" && editor.target.station === unit.id;
              const lanMode = unit.printer_mode === "network";
              const target = lanMode ? unit.printer_host && `${unit.printer_host}:${unit.printer_port ?? 9100}` : unit.printer_name;
              return (
                <article key={unit.id} className={`bill-printer-row kitchen${editing ? " editing" : ""}`} aria-label={unit.name}>
                  <div className="bill-printer-summary">
                    <div className="bill-printer-name">
                      <strong>{unit.name}</strong>
                      <span>{unit.kds_enabled ? "Kitchen display on" : "Kitchen display off"}</span>
                    </div>
                    <div className="station-target">
                      {target ? `${lanMode ? "LAN" : "PC"} · ${target}` : "No printer set"}
                      {target && <ConnectionStatus id={`station-${unit.id}`} target={target} network={network}
                        printerName={lanMode ? null : unit.printer_name} installed={systemPrinters.isError ? undefined : systemPrinters.data} />}
                    </div>
                    <div className="bill-printer-actions">
                      <button type="button" className="secondary-button" aria-label={`Test kitchen ticket on ${unit.name}`}
                        onClick={() => testKotPrint.mutate(unit.id)} disabled={testKotPrint.isPending || editing || !target}>
                        <Printer size={15} /> {testKotPrint.isPending && testKotPrint.variables === unit.id ? "Sending…" : "Test"}
                      </button>
                      <button type="button" className="secondary-button" aria-label={`Edit printer for ${unit.name}`} aria-expanded={editing}
                        onClick={() => setEditor({ target: { station: unit.id } })} disabled={Boolean(editor)}>
                        <Pencil size={15} /> Edit
                      </button>
                    </div>
                  </div>
                  {editing && (
                    <UnitEditForm unit={unit} suggestion={editor?.suggestion} setNotice={setNotice} onCancel={() => setEditor(null)}
                      onSaved={async () => { await invalidate(); setEditor(null); }} />
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <div className="settings-info-row"><p>No active stations.</p>
            <button type="button" className="secondary-button" onClick={() => openHubSection("stations")}>Set up stations</button>
          </div>
        )}
      </section>

      <section className="settings-print-layout-section">
        {printLayouts.isError ? (
          <div className="settings-info-row" role="alert">
            <p className="soft-note">{messageOf(printLayouts.error)}</p>
            <button type="button" className="secondary-button" onClick={() => void printLayouts.refetch()}>
              Retry layouts
            </button>
          </div>
        ) : null}
        {printLayouts.data || !printLayouts.isError ? (
          <PrintLayoutEditor
            layouts={printLayouts.data}
            paymentQr={paymentQr.isError ? null : paymentQr.data?.qr}
            billPrinters={printers}
            units={bootstrap.productionUnits}
            setNotice={setNotice}
            requestManagerApproval={requestManagerApproval}
            onSaved={async () => {
              await printLayouts.refetch();
              await invalidate();
            }}
          />
        ) : null}
      </section>
    </SetupCard>
  );
}

/** Layout widths are stored as characters per line; show the roll they correspond to. */
export function paperLabelForChars(lineWidthChars: number): string {
  if (lineWidthChars <= 25) return "45 mm";
  if (lineWidthChars <= 28) return "50 mm";
  if (lineWidthChars <= 32) return "58 mm";
  return lineWidthChars >= 48 ? "80 mm wide" : "80 mm";
}
