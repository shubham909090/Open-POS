import mdns from "multicast-dns";
import { createConnection, isIPv4 } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { detectLanIpv4Address, isPrivateIpv4Address } from "../api/pairing-url.js";
import type { OrderService } from "../domain/order-service.js";

const BROWSE_MS = 2400;
const PRINTER_TIMEOUT_MS = 1400;
const SERVICES = ["_pdl-datastream._tcp.local", "_ipp._tcp.local", "_ipps._tcp.local", "_printer._tcp.local"];
type RecordAnswer = mdns.ResponsePacket["answers"][number];

export interface NetworkPrinter {
  name: string;
  hostname: string;
  address: string;
  // IPP and LPD are not raw ESC/POS transports.
  rawPort: number | null;
}

export function isLanAddress(address: string) {
  return isIPv4(address) && (isPrivateIpv4Address(address) || address.startsWith("169.254."));
}

// DNS-SD responses can split service and address records across packets.
// Count a printer offering several protocols once and prefer its raw service.
export function advertisedPrinters(records: RecordAnswer[]): NetworkPrinter[] {
  const addresses = new Map<string, Set<string>>();
  const services = new Map<string, Extract<RecordAnswer, { type: "SRV" }>>();
  for (const record of records) {
    const key = record.name.toLowerCase();
    if (record.type === "A" && isLanAddress(record.data)) {
      const ips = addresses.get(key) ?? new Set<string>();
      if (record.ttl === 0) ips.delete(record.data);
      else ips.add(record.data);
      addresses.set(key, ips);
    }
    if (record.type === "SRV" && SERVICES.some((suffix) => key.endsWith("." + suffix))) {
      if (record.ttl === 0 || !record.data.port) services.delete(key);
      else services.set(key, record);
    }
  }

  const printers = new Map<string, NetworkPrinter>();
  for (const [key, record] of services) {
    const hostname = record.data.target.toLowerCase();
    const name = record.name.replace(/\._[^.]+\._tcp\.local$/i, "");
    const raw = key.endsWith("." + SERVICES[0]);
    for (const address of addresses.get(hostname) ?? []) {
      if (printers.has(address) && !raw) continue;
      printers.set(address, { name, address, hostname, rawPort: raw ? record.data.port : null });
    }
  }
  return [...printers.values()].sort((a, b) => a.name.localeCompare(b.name));
}

async function browsePrinters() {
  const browser = mdns();
  const answers: RecordAnswer[] = [];
  const received = new Set<string>();
  const requested = new Set<string>();
  let failed = false;
  const onError = () => { failed = true; };
  // Some printers announce the service name alone. Ask only for missing
  // details of advertised printer services, once per name within this browse.
  function resolve(name: string, type: "SRV" | "A") {
    const key = type + ":" + name.toLowerCase();
    if (requested.size >= 64 || received.has(key) || requested.has(key)) return;
    requested.add(key);
    browser.query(name, type, (error) => { if (error) onError(); });
  }
  try {
    browser.on("error", onError);
    browser.on("response", (packet) => {
      const records = [...packet.answers, ...packet.additionals].slice(0, 2048 - answers.length);
      for (const answer of records) {
        if (answer.type !== "A" && answer.type !== "SRV") continue;
        answers.push(answer);
        received.add(answer.type + ":" + answer.name.toLowerCase());
      }
      for (const answer of records) {
        if ((answer.type !== "PTR" && answer.type !== "SRV") || answer.ttl === 0) continue;
        const key = answer.name.toLowerCase();
        if (answer.type === "PTR" && SERVICES.includes(key) && answer.data.toLowerCase().endsWith("." + key)) {
          resolve(answer.data, "SRV");
        }
        if (answer.type === "SRV" && SERVICES.some((suffix) => key.endsWith("." + suffix)) &&
            answer.data.target.toLowerCase().endsWith(".local")) {
          resolve(answer.data.target, "A");
        }
      }
    });
    browser.query(SERVICES.map((name) => ({ name, type: "PTR" })), (error) => {
      if (error) onError();
    });
    await delay(BROWSE_MS);
    return { printers: advertisedPrinters(answers), discoveryFailed: failed };
  } finally {
    browser.destroy();
  }
}

type Destination = { host: string; port: number };

// Only check the restaurant's saved LAN destinations. No print data is sent.
export function checkConnection({ host, port }: Destination): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ host, port, timeout: PRINTER_TIMEOUT_MS });
    const finish = (connected: boolean) => {
      socket.destroy();
      resolve(connected);
    };
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

async function checkSavedPrinters(orders: OrderService) {
  const targets = new Map<string, Destination>();
  function add(host: string | null, port: number | null) {
    if (!host || !isLanAddress(host) || !port || !Number.isInteger(port) || port < 1 || port > 65535) return;
    targets.set(`${host}:${port}`, { host, port });
  }
  for (const profile of Object.values(orders.getBillPrinters())) {
    if (profile.printerMode === "network") add(profile.printerHost, profile.printerPort ?? 9100);
  }
  for (const unit of orders.listProductionUnits()) {
    if (unit.active && unit.printer_mode === "network") add(unit.printer_host, unit.printer_port);
  }
  const queue = [...targets.values()];
  const checks: Record<string, boolean> = {};
  async function worker() {
    for (let target = queue.shift(); target; target = queue.shift()) {
      checks[`${target.host}:${target.port}`] = await checkConnection(target);
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker));
  return checks;
}

export async function inspectPrinterNetwork(orders: OrderService) {
  const hubAddress = detectLanIpv4Address();
  const [discovery, checks] = await Promise.all([
    browsePrinters().catch(() => ({ printers: [], discoveryFailed: true })),
    checkSavedPrinters(orders)
  ]);
  return { ...discovery, checks, hubAddress, checkedAt: new Date().toISOString() };
}

export type PrinterNetwork = Awaited<ReturnType<typeof inspectPrinterNetwork>>;
