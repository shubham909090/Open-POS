import type { HubServerInput } from "../api/route-context.js";
import { readSetting, writeSetting } from "../domain/order-service/settings-records.js";
import type { OrderService } from "../domain/order-service.js";
import { checkConnection, inspectPrinterNetwork, isLanAddress } from "./network-printers.js";
import { inventory, printerNeighbors, type Inventory, type Queue } from "./windows-queues.js";

export type Endpoint = {
  id: string; name: string; host?: string; port?: number; queue?: Queue;
  reachable?: boolean; mac?: string; hostname?: string; missing?: boolean;
};
export type PrintRoute = {
  id: string; label: string; kind: "Main bill" | "Second bill" | "Kitchen ticket";
  target: string; changed?: boolean; suggestion?: string;
};
export type PrinterMap = {
  routes: PrintRoute[]; endpoints: Endpoint[]; drivers: string[];
  checkedAt: string; hubAddress?: string; pcFailed: boolean; discoveryFailed: boolean; live: boolean;
};

const pcId = (name: string) => name ? "pc:" + name : "";
const lanId = (host: string, port: number) => host ? host + ":" + port : "";

export function printRoutes(orders: OrderService) {
  const routes: PrintRoute[] = [];
  for (const [id, p] of Object.entries(orders.getBillPrinters())) {
    routes.push({ id, label: p.label, kind: id === "default" ? "Main bill" : "Second bill",
      target: p.printerMode === "system" ? pcId(p.printerName ?? "") : lanId(p.printerHost ?? "", p.printerPort ?? 9100) });
  }
  for (const p of orders.listProductionUnits()) {
    if (p.active) routes.push({ id: "station:" + p.id, label: p.name, kind: "Kitchen ticket",
      target: p.printer_mode === "system" ? pcId(p.printer_name ?? "") : lanId(p.printer_host ?? "", p.printer_port ?? 9100) });
  }
  return routes;
}

export function queueEndpoint(queue: Queue): Endpoint {
  return { id: pcId(queue.name), name: queue.name, queue, host: queue.host, port: queue.port };
}

type Identity = { target: string; mac?: string; hostname?: string };
const identityKey = (id: string) => "printer_map_identity:" + id;
export function rememberPrinter(input: HubServerInput, id: string, endpoint: Endpoint) {
  const { mac, hostname } = endpoint;
  writeSetting(input.database.orm, identityKey(id), JSON.stringify({ target: endpoint.id, mac, hostname }));
}

export function matchPrinter(route: PrintRoute, current: Endpoint, previous: Identity, candidates: Endpoint[]) {
  if (previous.target !== current.id) return;
  route.changed = Boolean(previous.mac && current.mac && previous.mac !== current.mac ||
    !previous.mac && previous.hostname && current.hostname && previous.hostname !== current.hostname);
  if (!route.changed && current.reachable !== false && !current.missing) return;
  const matches = candidates.filter(e => e.id !== current.id && e.reachable && !e.queue &&
    (previous.mac ? previous.mac === e.mac : previous.hostname && previous.hostname === e.hostname));
  if (matches.length === 1) route.suggestion = matches[0]!.id;
}

export async function inspectMap(input: HubServerInput): Promise<PrinterMap> {
  const routes = printRoutes(input.orderService);
  const [network, pc] = await Promise.all([
    inspectPrinterNetwork(input.orderService),
    inventory().catch((): Inventory => ({ queues: [], drivers: [], unavailable: true }))
  ]);
  const byId = new Map<string, Endpoint>();
  function lan(host: string, port: number, name = "LAN printer", hostname?: string) {
    const id = lanId(host, port);
    if (!byId.has(id) || hostname) byId.set(id, { id, name, host, port, hostname });
  }
  for (const item of network.printers) if (item.rawPort) lan(item.address, item.rawPort, item.name, item.hostname);
  for (const queue of pc.queues) {
    if (/^(Microsoft (Print to PDF|XPS Document Writer)|OneNote|Fax)/i.test(queue.name) &&
      !routes.some(r => r.target === pcId(queue.name))) continue;
    const endpoint = queueEndpoint(queue);
    byId.set(endpoint.id, endpoint);
    if (queue.host && queue.port === 9100 && queue.protocol === "RAW" && isLanAddress(queue.host)) lan(queue.host, queue.port);
  }
  for (const route of routes) {
    if (!route.target || byId.has(route.target)) continue;
    if (route.target.startsWith("pc:")) {
      byId.set(route.target, { id: route.target, name: route.target.slice(3), missing: !pc.unavailable });
    } else {
      const index = route.target.lastIndexOf(":");
      lan(route.target.slice(0, index), Number(route.target.slice(index + 1)));
    }
  }
  // A common mistake is entering an LPD/IPP port in a direct ESC/POS route.
  for (const route of routes) {
    const e = byId.get(route.target);
    if (e?.host && !e.queue && (e.port === 515 || e.port === 631) && isLanAddress(e.host)) lan(e.host, 9100, "RAW printer");
  }
  const neighbors = await printerNeighbors().catch(() => new Map<string, string>());
  const previous = new Map<string, Identity>();
  for (const route of routes) {
    const saved = readSetting(input.database.orm, identityKey(route.id));
    if (!saved) continue;
    let known: Identity;
    try { known = JSON.parse(saved) as Identity; } catch { continue; }
    if (known?.target !== route.target) continue;
    previous.set(route.id, known);
    if (known.mac) {
      for (const [ip, mac] of neighbors) {
        if (mac === known.mac) lan(ip, 9100, "Known printer");
      }
    }
  }

  // Supplement the existing checks with bounded, deduplicated checks for known printer ports.
  const endpoints = [...byId.values()];
  const checks = network.checks;
  const assigned = new Set(routes.map(r => byId.get(r.target)?.host));
  const extra = endpoints.filter(e => !e.queue && e.host && isLanAddress(e.host) && e.port === 9100 && checks[e.id] === undefined)
    .sort((a, b) => Number(assigned.has(b.host)) - Number(assigned.has(a.host)))
    .slice(0, 16);
  async function worker() {
    for (let e = extra.shift(); e; e = extra.shift()) checks[e.id] = await checkConnection({ host: e.host!, port: 9100 });
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  const fresh = endpoints.some(e => e.host && !neighbors.has(e.host))
    ? await printerNeighbors().catch(() => neighbors) : neighbors;
  for (const e of endpoints) {
    if (!e.host || !e.port || (e.queue && e.queue.protocol !== "RAW")) continue;
    e.reachable = checks[lanId(e.host, e.port)];
    if (e.reachable) e.mac = fresh.get(e.host);
  }
  for (const route of routes) {
    const current = byId.get(route.target);
    if (!current) continue;
    const known = previous.get(route.id);
    if (known) matchPrinter(route, current, known, endpoints);
    if (current.reachable && !route.changed && ((!known?.mac && current.mac) || (!known?.mac && !known?.hostname && current.hostname))) {
      rememberPrinter(input, route.id, current);
    }
  }
  return { routes, endpoints, drivers: pc.drivers, pcFailed: !!pc.unavailable,
    discoveryFailed: network.discoveryFailed, hubAddress: network.hubAddress,
    checkedAt: new Date().toISOString(), live: input.orderService.getPrinterOutputMode() === "live" };
}
