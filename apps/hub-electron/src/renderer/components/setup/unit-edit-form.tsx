import { useState } from "react";
import { type NoticeSetter, messageOf } from "../../lib/format.js";
import { hubApi, type NetworkPrinter, type ProductionUnit } from "../../hub-api.js";
import { LanPrinterFields, rememberAssignment, usePrinterDiscovery, validPrinterPort } from "./printer-connections.js";

export function UnitEditForm({
  unit,
  suggestion,
  onSaved,
  setNotice,
  onCancel,
}: {
  unit: ProductionUnit;
  suggestion?: NetworkPrinter;
  onSaved: () => Promise<void>;
  setNotice: NoticeSetter;
  /** The printer overview edits just the connection, without changing the station or its display. */
  onCancel?: () => void;
}) {
  const [name, setName] = useState(unit.name);
  const [printerMode, setPrinterMode] = useState<"system" | "network">(suggestion?.rawPort ? "network" : unit.printer_mode ?? "system");
  const [printerName, setPrinterName] = useState(unit.printer_name ?? "");
  const [printerHost, setPrinterHost] = useState(suggestion?.address ?? unit.printer_host ?? "");
  const [printerPort, setPrinterPort] = useState(String(suggestion?.rawPort ?? unit.printer_port ?? 9100));
  const [kdsEnabled, setKdsEnabled] = useState(Boolean(unit.kds_enabled));
  const [saving, setSaving] = useState(false);
  const { pc } = usePrinterDiscovery();
  const canSave = Boolean(name.trim()) && !saving &&
    (printerMode === "system" || (Boolean(printerHost.trim()) && validPrinterPort(printerPort)));
  const original = unit.printer_mode === "network" && unit.printer_host
    ? unit.printer_host + ":" + (unit.printer_port ?? 9100) : unit.printer_name ?? "";

  async function save() {
    if (!canSave) return;
    setSaving(true);
    try {
      await hubApi.updateUnit(unit.id, {
        ...(!onCancel && { name, kdsEnabled }),
        printerMode,
        printerName: printerMode === "system" ? printerName || null : null,
        printerHost: printerMode === "network" ? printerHost.trim() : "",
        printerPort: printerMode === "network" ? Number(printerPort || 9100) : 9100,
      });
      const target = printerMode === "network" ? `${printerHost.trim()}:${Number(printerPort || 9100)}` : "";
      rememberAssignment(`station-${unit.id}`, target, suggestion);
      await onSaved();
      setNotice({ tone: "good", text: onCancel ? `Printer saved for ${unit.name}.` : "Kitchen/counter printer settings saved." });
    } catch (error) {
      setNotice({ tone: "bad", text: messageOf(error) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="row-edit-form unit-edit-form" aria-label={`Edit printer for ${unit.name}`} onSubmit={(event) => {
      event.preventDefault();
      void save();
    }}>
      <fieldset className="row-edit-fields unit-edit-fields" disabled={saving}>
        {!onCancel && (
          <label>Kitchen or counter name<input value={name} onChange={(event) => setName(event.target.value)} /></label>
        )}
        <div className="printer-mode-tabs" role="group" aria-label="Station printer connection">
          {(["system", "network"] as const).map((mode) => (
            <button type="button" key={mode} className={printerMode === mode ? "active" : ""} aria-pressed={printerMode === mode} onClick={() => setPrinterMode(mode)}>
              {mode === "system" ? "PC printer" : "LAN printer"}
            </button>
          ))}
        </div>
        {printerMode === "system" ? (
          <div className="printer-fields-grid">
            <label>
              PC printer
              <select value={printerName} onChange={(event) => setPrinterName(event.target.value)}>
                <option value="">No printer</option>
                {printerName && !pc.data?.some((printer) => printer.name === printerName) && <option value={printerName}>{printerName}</option>}
                {pc.data?.map((printer) => (
                  <option key={printer.name} value={printer.name}>{printer.displayName}{printer.isDefault ? " (default)" : ""}</option>
                ))}
              </select>
            </label>
            <button type="button" className="secondary-button" onClick={() => void pc.refetch()} disabled={pc.isFetching}>
              {pc.isFetching ? "Loading…" : pc.data ? "Refresh list" : "Load PC printers"}
            </button>
            {pc.isError && <p role="alert">Couldn’t load printers on this PC. Check the print service and try again.</p>}
          </div>
        ) : (
          <LanPrinterFields label="LAN printer IP" original={original} host={printerHost} port={printerPort} onChange={(host, port) => {
            setPrinterHost(host);
            setPrinterPort(port);
          }} />
        )}
        {!onCancel && (
          <label className="checkbox-row">
            <input type="checkbox" checked={kdsEnabled} onChange={(event) => setKdsEnabled(event.target.checked)} />
            Show this counter on Kitchen screen
          </label>
        )}
      </fieldset>
      <div className="row-edit-actions">
        {onCancel && <button type="button" disabled={saving} className="secondary-button" onClick={onCancel}>Cancel</button>}
        <button type="submit" disabled={!canSave}>{saving ? "Saving…" : onCancel ? "Save printer" : "Save counter setup"}</button>
      </div>
    </form>
  );
}
