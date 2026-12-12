import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CircleAlert, CircleCheck, Monitor, Network, Printer, RefreshCw, Smartphone } from "lucide-react";
import { useContext, useEffect } from "react";
import { hubApi, type BillPrinters, type BillPrinterSlot, type NetworkPrinter, type PrinterNetwork, type ProductionUnit, type SystemPrinterInfo } from "../../hub-api.js";
import { SettingsPageActiveContext } from "./setup-card.js";
import { openHubSection } from "./settings-workspace.js";

export function usePrinterDiscovery() {
  const lan = useQuery({
    queryKey: ["printer-network"], queryFn: () => hubApi.discoverPrinters(), enabled: false, retry: false,
  });
  const pc = useQuery({
    queryKey: ["system-printers"], queryFn: () => hubApi.systemPrinters({ refresh: true }), enabled: false, retry: false,
  });
  return { lan, pc };
}

type Discovery = ReturnType<typeof usePrinterDiscovery>;

export function PrinterFinder({ discovery: { lan, pc }, printers, units, editing, onAssign }: {
  discovery: Discovery;
  printers?: BillPrinters;
  units: ProductionUnit[];
  editing: boolean;
  onAssign: (target: BillPrinterSlot | { station: string }, suggestion: NetworkPrinter) => void;
}) {
  const active = useContext(SettingsPageActiveContext);
  const devices = useQuery({
    queryKey: ["devices"], queryFn: hubApi.devices, enabled: active, retry: false,
    refetchInterval: active ? 15_000 : false,
  });
  const staff = devices.data?.filter((device) => device.role !== "admin" && device.status === "active");
  const saved = new Set<string>();
  for (const bill of Object.values(printers ?? {})) {
    if (bill.configured) saved.add(bill.printerMode === "system" ? "pc:" + bill.printerName : bill.printerHost + ":" + (bill.printerPort ?? 9100));
  }
  for (const unit of units) {
    if (unit.printer_mode === "network" && unit.printer_host) saved.add(unit.printer_host + ":" + (unit.printer_port ?? 9100));
    else if (unit.printer_name) saved.add("pc:" + unit.printer_name);
  }
  const busy = lan.isFetching || pc.isFetching;
  const network = lan.data;
  const failed = lan.isError || network?.discoveryFailed;
  const checked = network && !lan.isError ? new Date(network.checkedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : null;
  const checks = Object.values(network?.checks ?? {});
  const responseSummary = checks.length
    ? ` · ${checks.filter(Boolean).length} of ${checks.length} saved LAN connection${checks.length === 1 ? "" : "s"} responded`
    : "";
  const found = network?.printers ?? [];

  return (
    <section className="printer-finder" aria-label="Printer connections">
      <div className="printer-finder-head">
        <div>
          <h3><Network size={18} /> Printer connections</h3>
          <p>{busy ? "Looking for printers and checking saved LAN connections…" : checked
            ? `Checked at ${checked}${network?.hubAddress ? " · Hub " + network.hubAddress : ""}${responseSummary}`
            : "Find printers on this network and PC without sending a ticket."}</p>
        </div>
        <button type="button" disabled={busy} onClick={() => { void lan.refetch(); void pc.refetch(); void devices.refetch(); }}>
          <RefreshCw size={15} /> {busy ? "Checking…" : network ? "Check again" : "Find printers"}
        </button>
      </div>
      <div className="printer-counts" aria-live="polite">
        <span><Printer size={15} /><b>{printers ? saved.size : "…"}</b> saved</span>
        {network && !failed && <span><Network size={15} /><b>{found.length}</b> announced on LAN</span>}
        {pc.data && !pc.isError && <span><Monitor size={15} /><b>{pc.data.length}</b> on this PC</span>}
        <button type="button" onClick={() => openHubSection("devices")}><Smartphone size={15} />
          {staff && !devices.isError && staff.every((device) => typeof device.connected === "boolean")
            ? staff.length ? <><b>{staff.filter((device) => device.connected).length}/{staff.length}</b> staff connected</> : "0 staff paired"
            : "Staff devices"} <ArrowRight size={14} />
        </button>
      </div>
      {failed && <p role="alert">LAN discovery unavailable. Check Wi-Fi or Ethernet, then try again. You can still enter the printer IP manually.</p>}
      {pc.isError && <p role="alert">Couldn’t load printers from this PC. Check the print service and try again.</p>}
      {!busy && !failed && network && (
        <div className="printer-found">
          {found.map((item) => (
            <div key={item.address}>
              <Printer size={15} />
              <strong>{item.name}</strong>
              <span>{item.address}{item.rawPort ? ":" + item.rawPort : ""}</span>
              {item.rawPort ? (
                <select
                  aria-label={`Assign ${item.name} to a printer slot or station`}
                  value=""
                  disabled={editing || !printers}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (value) onAssign(value === "default" || value === "alternate" ? value : { station: value.slice(5) }, item);
                  }}
                >
                  <option value="">{saved.has(item.address + ":" + item.rawPort) ? "Saved · assign…" : "Assign to…"}</option>
                  <optgroup label="Bill printers">
                    <option value="default">{printers?.default.label}</option>
                    <option value="alternate">{printers?.alternate.label}</option>
                  </optgroup>
                  {units.length > 0 && <optgroup label="Kitchen stations">
                    {units.map((unit) => <option key={unit.id} value={`unit:${unit.id}`}>{unit.name}</option>)}
                  </optgroup>}
                </select>
              ) : <small>Use a PC driver</small>}
            </div>
          ))}
          <p>{found.length ? "Choose a destination to review the address before saving." : "No printers announced themselves."} If a printer is missing, use Edit and enter the IP from its network slip.</p>
        </div>
      )}
      {Boolean(pc.data?.length) && !pc.isError && (
        <details>
          <summary>Installed PC printers</summary>
          <div className="printer-found">
            {pc.data?.map((item) => <div key={item.name}><Monitor size={15} /><strong>{item.displayName}</strong>
              <span>{item.isDefault ? "Default" : ""}</span><small>{item.status}</small></div>)}
          </div>
        </details>
      )}
    </section>
  );
}

// An explicit assignment can be remembered immediately, before the next
// connection check. Never associate a suggestion the operator edited away.
export function rememberAssignment(id: string, target: string, suggestion?: NetworkPrinter) {
  const key = "printer-hostname:" + id;
  if (suggestion?.rawPort && target === suggestion.address + ":" + suggestion.rawPort) {
    localStorage.setItem(key, target + "/" + suggestion.hostname);
  } else if (!target || !localStorage.getItem(key)?.startsWith(target + "/")) {
    localStorage.removeItem(key);
  }
}

export function ConnectionStatus({ id, target, network, printerName, installed }: {
  id: string;
  target: string;
  network?: PrinterNetwork;
  printerName?: string | null;
  installed?: SystemPrinterInfo[];
}) {
  const connected = network?.checks[target];
  const current = network?.printers.find((item) => item.address + ":" + item.rawPort === target);
  const key = "printer-hostname:" + id;
  const prefix = target + "/";
  const previous = localStorage.getItem(key);
  const known = previous?.startsWith(prefix) ? previous.slice(prefix.length) : null;
  // Learn previously saved destinations when they respond. A future match is
  // only a hint, never permission to send a ticket to a different address.
  useEffect(() => {
    if (!printerName && connected && current && !known) localStorage.setItem(key, prefix + current.hostname);
  }, [printerName, key, connected, current, known, prefix]);
  if (printerName) {
    if (!installed) return null;
    const match = installed.find((printer) => printer.name === printerName);
    return match ? <small>Installed on this PC</small> : <small className="printer-issue">Missing on this PC</small>;
  }
  if (!network || !target) return null;
  const moved = known && network.printers.filter((printer) => printer.hostname === known && printer.rawPort !== null);
  if (moved && moved.length === 1 && moved[0]!.address + ":" + moved[0]!.rawPort !== target) {
    return <small className="printer-issue">IP may have changed. Check {moved[0]!.name} at {moved[0]!.address} in Edit.</small>;
  }
  if (known && current && known !== current.hostname) return <small className="printer-issue">Different printer name at this address. Check before printing.</small>;
  if (connected === undefined) return <small>Connection not checked</small>;
  return connected
    ? <small className="printer-ok"><CircleCheck size={13} /> Responded</small>
    : <small className="printer-issue"><CircleAlert size={13} /> No response</small>;
}

export function validPrinterPort(value: string) {
  return !value || (/^\d+$/.test(value) && Number(value) > 0 && Number(value) <= 65535);
}

export function LanPrinterFields({ host, port, original, onChange, label = "Printer IP" }: {
  host: string;
  port: string;
  original: string;
  onChange: (host: string, port: string) => void;
  label?: string;
}) {
  const { lan } = usePrinterDiscovery();
  const choices = lan.data?.printers.filter((printer) => printer.rawPort !== null) ?? [];
  const selected = host.trim() + ":" + (port || "9100");
  const addressOf = (printer: NetworkPrinter) => printer.address + ":" + printer.rawPort;
  return (
    <div className="lan-fields">
      <div className="lan-picker">
        <label>
          Found on this network
          <select disabled={lan.isFetching || lan.isError || !choices.length}
            value={choices.some((item) => addressOf(item) === selected) ? selected : ""}
            onChange={(event) => {
              const item = choices.find((printer) => addressOf(printer) === event.target.value);
              if (item) onChange(item.address, String(item.rawPort));
            }}>
            <option value="">{choices.length ? "Choose a printer" : lan.data ? "No direct printers found" : "Find printers or enter an address below"}</option>
            {choices.map((printer) => <option key={printer.address} value={addressOf(printer)}>{printer.name} · {addressOf(printer)}</option>)}
          </select>
        </label>
        <button type="button" className="secondary-button" disabled={lan.isFetching} onClick={() => void lan.refetch()}>
          {lan.isFetching ? "Checking…" : "Find LAN printers"}
        </button>
      </div>
      {(lan.isError || lan.data?.discoveryFailed) && <p role="alert">Discovery unavailable. Enter the address manually.</p>}
      <div className="lan-address">
        <label>{label}<input maxLength={120} value={host} onChange={(event) => onChange(event.target.value, port)} placeholder="192.168.1.50" /></label>
        <label>Port<input inputMode="numeric" value={port} onChange={(event) => onChange(host, event.target.value)} placeholder="9100" aria-invalid={!validPrinterPort(port)} /></label>
      </div>
      {!validPrinterPort(port) && <p role="alert">Enter a port from 1 to 65535.</p>}
      {host.trim() && original !== selected && <p className="printer-change" role="status">{original || "Not configured"} <ArrowRight size={14} /> {selected}. Saving affects new jobs only.</p>}
    </div>
  );
}
