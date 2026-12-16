import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Cable, Check, CircleAlert, GripVertical, Monitor, Printer, RefreshCw, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import type { Endpoint, PrinterMap, PrintRoute } from "../../../printing/printer-map.js";
import { hubApi, type LocalDevice } from "../../hub-api.js";
import { messageOf } from "../../lib/format.js";
import { Dialog } from "../ui/dialog.js";
import { address, health } from "./printer-health.js";
import "../../styles/printer-map.css";

const dragType = "application/x-hub-printer";

function Wire({ tone = "good" }: { tone?: string }) {
  return <div className="pm-wire" data-tone={tone} aria-hidden="true"><i /></div>;
}

export function RouteBoard({ map, devices, selected, choose, connect }: {
  map: PrinterMap; devices?: LocalDevice[]; selected: string;
  choose: (route: PrintRoute) => void; connect: (route: PrintRoute, endpoint: Endpoint) => void;
}) {
  const staff = devices?.filter(d => d.role !== "admin" && d.status === "active");
  const [over, setOver] = useState("");
  const [person, setPerson] = useState("");
  return <div className="pm-board">
    <div className="pm-input">
      <div className="pm-devices">
        <strong>Staff devices</strong>
        <small>{staff ? staff.every(d => d.connected !== undefined) ? staff.filter(d => d.connected).length + " of " + staff.length + " online" : staff.length + " paired" : "Status unavailable"}</small>
        <div>{staff?.map(device => <button type="button" key={device.id} title={device.name + " · " + device.role}
          aria-expanded={person === device.id} onClick={() => setPerson(person === device.id ? "" : device.id)}>
          <Smartphone size={15} /><span>{device.name}</span>
          <i className="pm-dot" data-tone={device.connected ? "good" : "idle"} aria-label={device.connected === undefined ? "Unknown" : device.connected ? "Connected" : "Disconnected"} />
          {person === device.id && <small>{device.role} · {device.connected ? "Connected" : device.last_seen_at ? "Last seen " + new Date(device.last_seen_at).toLocaleString() : "No recent activity"}</small>}
        </button>)}</div>
      </div>
      <Wire tone={staff?.some(d => d.connected) ? "good" : "idle"} />
      <div className="pm-hub"><Monitor size={27} /><strong>Hub</strong><small>{map.hubAddress ?? "Local PC"}</small></div>
    </div>
    <Wire />
    <div className="pm-routes">
      {map.routes.map(route => {
        const printer = map.endpoints.find(e => e.id === route.target);
        const status = health(printer, route);
        return <div key={route.id} className="pm-branch">
          <Wire tone={status.tone} />
          <button type="button" className="pm-node" data-tone={status.tone}
            aria-label={[route.kind, route.label, printer?.id, status.label].join(" ")} aria-pressed={route.id === selected} data-over={over === route.id}
            onDragOver={event => {
              if (!event.dataTransfer.types.includes(dragType)) return;
              event.preventDefault(); setOver(route.id);
            }}
            onDragLeave={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setOver(""); }}
            onDrop={event => {
              event.preventDefault(); setOver("");
              const e = map.endpoints.find(item => item.id === event.dataTransfer.getData(dragType));
              if (e) connect(route, e);
            }}
            onClick={() => choose(route)}>
            <span className="pm-glyph"><Printer size={19} /></span>
            <span><small>{route.kind}</small><strong>{route.label}</strong>
              <small>{printer ? printer.queue ? printer.name : address(printer) : "Drop printer here"}</small>
            </span>
            <span className="pm-tag"><i className="pm-dot" />{status.label}</span>
          </button>
        </div>;
      })}
    </div>
  </div>;
}

function PrinterDetails({ item }: { item: Endpoint }) {
  return <dl>
    <dt>Connection</dt><dd>{item.queue ? item.name : "Direct LAN"}</dd>
    {item.host && <><dt>Address</dt><dd>{address(item)}</dd></>}
    {item.mac && <><dt>Hardware ID</dt><dd>{item.mac}</dd></>}
    {item.queue && <>
      <dt>Driver</dt><dd>{item.queue.driver ?? item.name}</dd>
      <dt>PC status</dt><dd>{item.queue.status || "Unknown"}{item.queue.jobs !== undefined && " · " + item.queue.jobs + " jobs"}</dd>
      {item.queue.polling !== undefined && <><dt>SNMP polling</dt><dd>{item.queue.polling ? "On" : "Off"}</dd></>}
    </>}
  </dl>;
}

export default function PrinterMapDialog({ onClose, onChanged }: {
  onClose: () => void; onChanged: () => Promise<void>;
}) {
  const query = useQuery({ queryKey: ["printer-map"], queryFn: hubApi.printerMap, retry: false, gcTime: 0,
    enabled: false });
  // Order events invalidate the query cache. Only an explicit map check should start a printer probe.
  const { refetch } = query;
  useEffect(() => { void refetch({ cancelRefetch: false }); }, [refetch]);
  const devices = useQuery({ queryKey: ["devices"], queryFn: hubApi.devices, retry: false });
  const [selected, setSelected] = useState("");
  const [candidate, setCandidate] = useState("");
  const [driver, setDriver] = useState("");
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const map = query.data;
  const route = map?.routes.find(r => r.id === selected)
    ?? map?.routes.find(r => r.suggestion || r.changed)
    ?? map?.routes.find(r => health(map.endpoints.find(e => e.id === r.target), r).tone === "bad")
    ?? map?.routes.find(r => map.endpoints.find(e => e.id === r.target)?.queue?.jobs)
    ?? map?.routes[0];
  const current = map?.endpoints.find(e => e.id === route?.target);
  const next = map?.endpoints.find(e => e.id === candidate);
  const item = next ?? current;
  const status = health(item, next ? undefined : route);
  const suggestion = map?.endpoints.find(e => e.id === route?.suggestion);
  const busy = working || query.isFetching;
  const available = map?.endpoints.filter(e => !e.missing && (e.queue || e.host));
  const driverAllowed = item?.reachable && item.port === 9100 && map?.drivers.length && (next || !route?.changed);
  const matchingDriver = current?.queue?.driver && map?.drivers.includes(current.queue.driver) ? current.queue.driver : undefined;
  const canBypassPolling = driverAllowed && matchingDriver && !next && !driver && current?.queue?.polling &&
    /offline|error/i.test(current.queue.status ?? "");
  const shared = map?.routes.filter(r => item && r.id !== route?.id && r.target === item.id);
  const raw = current && !current.queue && (current.port === 515 || current.port === 631)
    ? map?.endpoints.find(e => e.id === current.host + ":9100" && e.reachable) : undefined;
  const otherQueue = map?.endpoints.find(e => e.queue && e.name.toLowerCase() === route?.label.toLowerCase() && e.host &&
    current?.host && e.host !== current.host && !map.routes.some(r => r.target === e.id));
  function select(r: PrintRoute, e?: Endpoint) {
    if (busy) return;
    setSelected(r.id); setCandidate(e && e.id !== r.target ? e.id : ""); setDriver(""); setNotice(""); setError("");
  }
  async function refresh() {
    setCandidate(""); setDriver("");
    await Promise.all([query.refetch(), devices.refetch()]);
  }
  async function apply(e: Endpoint, useDriver = "") {
    if (!map || !route || busy) return;
    setSelected(route.id); setWorking(true); setNotice(""); setError("");
    try {
      const result = await hubApi.connectPrinter({ checkedAt: map.checkedAt, route: route.id, endpoint: e.id, driver: useDriver || undefined });
      setNotice(route.label + " connected to " + result.destination.replace(/^pc:/, "") + ". Only new jobs use this route.");
      await Promise.all([refresh(), onChanged()]);
    } catch (err) { setError(messageOf(err)); }
    finally { setWorking(false); }
  }
  async function test(r: PrintRoute) {
    if (busy || !map?.live) return;
    setSelected(r.id);
    setWorking(true); setNotice(""); setError("");
    try {
      const { processed } = r.id === "default" || r.id === "alternate"
        ? await hubApi.testBillPrint(r.id) : await hubApi.testKotPrint(r.id.slice(8));
      if (processed.failed) setError(processed.error || "Test failed. Check the print queue.");
      else setNotice("Test submitted for " + r.label + ". Check the paper before retrying.");
      await refresh();
    } catch (err) { setError(messageOf(err)); }
    finally { setWorking(false); }
  }
  return <Dialog open title="Device map" className="pm-dialog" busy={working} onOpenChange={open => { if (!open) onClose(); }}>
    <div className="pm-bar">
      <span>{map && <b>{map.live ? "Live printing" : "Test mode · no paper"}</b>}
        {query.isFetching ? "Checking printers…" : map && "Checked " + new Date(map.checkedAt).toLocaleTimeString()}</span>
      <button type="button" className="secondary-button" disabled={busy} onClick={() => { setNotice(""); setError(""); void refresh(); }}>
        <RefreshCw size={15} /> Check again
      </button>
    </div>
    {query.isError && <div role="alert">Check failed. {messageOf(query.error)}</div>}
    {map && route && !query.isError && <>
      {(map.pcFailed || map.discoveryFailed) && <div role="alert">{map.pcFailed && "PC printer list unavailable. "}{map.discoveryFailed && "LAN announcements unavailable. "}Saved connections are shown where possible.</div>}
      <div className="pm-body" aria-busy={busy}>
        <div>
          <RouteBoard key={map.checkedAt} map={map} devices={devices.isError ? undefined : devices.data} selected={route.id} choose={select} connect={select} />
          <div className="pm-shelf">
            <strong>Printer connections</strong>
            <p>Drag a printer onto a route, or select a route and then a printer.</p>
            <div className="pm-options">
              {available?.map(e => <button key={e.id} type="button" draggable={!busy} disabled={busy} aria-pressed={item?.id === e.id}
                onDragStart={event => event.dataTransfer.setData(dragType, e.id)} onClick={() => select(route, e)}>
                <GripVertical size={14} /><span><strong>{e.name}</strong><small>{address(e)} · {health(e).label}</small></span>
              </button>)}
            </div>
            {!available?.length && <p>No printers found. Use Edit under Printers &amp; receipts to enter the IP from the network slip.</p>}
          </div>
        </div>
        <aside className="pm-inspector" data-tone={status.tone}>
          <small>{route.kind}</small><h3>{route.label}</h3>
          <div className="pm-diagnosis"><strong>{status.tone === "good" ? <Check size={16} /> : <CircleAlert size={16} />}{status.label}</strong>
            {status.detail}</div>
          {item && <PrinterDetails item={item} />}
          {!!shared?.length && <p>Also used by {shared.map(r => r.label).join(", ")}.</p>}
          {!next && otherQueue && <p>A separate PC queue named {otherQueue.name} points to {address(otherQueue)}. Hub does not use it.{otherQueue.queue?.jobs ? " It has waiting jobs." : ""}</p>}
          {!next && raw && !suggestion && <button type="button" disabled={busy} onClick={() => select(route, raw)}>Review RAW port 9100</button>}
          {suggestion && !next && !driver && (
            !current?.queue || matchingDriver
              ? <button type="button" disabled={busy} onClick={() => void apply(suggestion, matchingDriver)}>Reconnect to {address(suggestion)}{matchingDriver ? " via driver" : ""}</button>
              : <button type="button" disabled={busy} onClick={() => select(route, suggestion)}>Review {address(suggestion)}</button>
          )}
          {canBypassPolling && <>
            <p>Keep the same address and driver in a separate queue. Old jobs may still print.</p>
            <button type="button" disabled={busy} onClick={() => void apply(current, matchingDriver)}>Use queue without polling</button>
          </>}
          {item?.reachable && item.port === 9100 && !map.drivers.length && <p>For driver setup, open this map on the Windows Hub PC with a thermal driver installed.</p>}
          {driverAllowed ? <label>Windows driver
            <select value={driver} disabled={busy} onChange={event => setDriver(event.target.value)}>
              <option value="">Keep selected connection</option>
              {map.drivers.map(d => <option key={d} value={d}>{d}</option>)}
            </select>
          </label> : null}
          {item && (next || driver) ? <>
            <div className="pm-change">{current?.id ?? "Unassigned"} <ArrowRight size={14} /> {driver ? driver + " · " + address(item) : item.id}</div>
            <p>{driver && "Uses a dedicated Windows RAW queue without SNMP polling. "}Only new jobs change. Existing jobs may still print.</p>
            <button type="button" disabled={busy || (!driver && (!!item.queue?.jobs || item.reachable === false || status.tone === "bad"))} onClick={() => void apply(item, driver)}>
              <Cable size={16} />{driver ? "Connect via driver" : "Connect printer"}
            </button>
            <button type="button" disabled={busy} className="secondary-button" onClick={() => select(route)}>Cancel change</button>
          </> : current && !current.missing && map.live && !route.changed && <button type="button" className="secondary-button"
            disabled={busy || current.reachable === false || !!current.queue?.jobs || status.tone === "bad"} onClick={() => void test(route)}><Printer size={15} /> Print one test</button>}
          {notice && <div role="status">{notice}</div>}{error && <div role="alert">{error}</div>}
        </aside>
      </div>
    </>}
  </Dialog>;
}
