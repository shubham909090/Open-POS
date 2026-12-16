import { z } from "zod";
import { updateBillPrintersSchema, updateProductionUnitSchema } from "@gaurav-pos/shared";
import { DomainError } from "../domain/errors.js";
import { checkConnection, isLanAddress } from "../printing/network-printers.js";
import { inventory, isolatedQueue, printerNeighbors } from "../printing/windows-queues.js";
import { inspectMap, printRoutes, rememberPrinter, type Endpoint, type PrinterMap, type PrintRoute } from "../printing/printer-map.js";
import type { FastifyRequest } from "fastify";
import type { HubRouteContext, HubServerInput } from "./route-context.js";

const change = z.object({
  checkedAt: z.string(), route: z.string(), endpoint: z.string(), driver: z.string().optional()
}).strict();
export type MapChange = z.infer<typeof change>;

function verifyRoute(input: HubServerInput, route: PrintRoute) {
  const current = printRoutes(input.orderService).find(r => r.id === route.id);
  if (!current || current.target !== route.target || current.label !== route.label) {
    throw new DomainError("This route changed. Check again before connecting.", 409);
  }
}

function saveConnection(input: HubServerInput, route: PrintRoute, endpoint: Endpoint) {
  verifyRoute(input, route);
  const orders = input.orderService;
  const connection = endpoint.queue
    ? { printerMode: "system", printerName: endpoint.queue.name, printerHost: "", printerPort: 9100 }
    : { printerMode: "network", printerName: null, printerHost: endpoint.host, printerPort: endpoint.port };
  if (route.id.startsWith("station:")) {
    const result = orders.updateProductionUnit(route.id.slice(8), updateProductionUnitSchema.parse(connection));
    input.eventBus.publish({ type: "production_unit.updated", result });
  } else {
    const profiles = orders.getBillPrinters();
    const payload = (slot: "default" | "alternate") => {
      const p = profiles[slot];
      const c = route.id === slot ? connection : p;
      return { label: p.label, printerMode: c.printerMode, printerName: c.printerName ?? undefined,
        printerHost: c.printerHost ?? "", printerPort: c.printerPort ?? 9100 };
    };
    const result = orders.updateBillPrinters(updateBillPrintersSchema.parse({ default: payload("default"), alternate: payload("alternate") }));
    input.eventBus.publish({ type: "receipt_printer.updated", result });
  }
  rememberPrinter(input, route.id, endpoint);
}

async function connect(input: HubServerInput, map: PrinterMap, selection: MapChange, local: boolean) {
  const route = map.routes.find(r => r.id === selection.route);
  const target = map.endpoints.find(e => e.id === selection.endpoint);
  if (!route || !target || target.missing) throw new DomainError("Choose an available printer.", 400);
  verifyRoute(input, route);
  const { host, port, queue, mac } = target;
  const driver = selection.driver;
  if (driver && (!local || !map.drivers.includes(driver) || !host || port !== 9100 || !target.reachable)) {
    throw new DomainError("Choose an installed thermal driver on the Hub PC for a reachable RAW printer.", 400);
  }
  if (queue) {
    const current = (await inventory()).queues.find(q => q.name === queue.name);
    if (!current || current.host !== host || current.port !== port || current.driver !== queue.driver || current.protocol !== queue.protocol) {
      throw new DomainError("Windows printer changed. Check again.", 409);
    }
    if (!driver && current.jobs) throw new DomainError("This printer still has Windows jobs. Check the queue first.", 409);
  } else if (!host || !port || !isLanAddress(host) || [515, 631].includes(port)) {
    throw new DomainError("Choose a RAW printer or a PC driver.", 400);
  }
  if (driver || !queue || (queue.protocol === "RAW" && host && isLanAddress(host))) {
    if (!host || !port || !isLanAddress(host) || !(await checkConnection({ host, port }))) {
      throw new DomainError("Printer did not respond. Check its network slip, power and cable.", 409);
    }
    if (mac && (await printerNeighbors()).get(host) !== mac) throw new DomainError("Device identity changed. Check again.", 409);
  }
  let endpoint = target;
  if (driver && host) {
    verifyRoute(input, route);
    const name = await isolatedQueue(host, driver);
    endpoint = { id: "pc:" + name, name, queue: { name, host, driver, port }, mac };
  }
  saveConnection(input, route, endpoint);
  return { destination: endpoint.id };
}

export function registerPrinterMap({ app, auth, input }: HubRouteContext, isLocal: (request: FastifyRequest) => boolean) {
  let snapshot: PrinterMap | undefined;
  let checking: Promise<PrinterMap> | undefined;
  let saving = false;
  const preHandler = auth.adminOnly;
  app.post("/settings/printers/map", { preHandler }, async request => {
    if (saving) throw new DomainError("A connection is being saved. Check again shortly.", 409);
    checking ??= inspectMap(input).finally(() => { checking = undefined; });
    snapshot = await checking;
    return { ...snapshot, drivers: isLocal(request) ? snapshot.drivers : [] };
  });
  app.post("/settings/printers/connect", { preHandler }, async request => {
    const selection = change.parse(request.body);
    if (checking || saving || !snapshot || snapshot.checkedAt !== selection.checkedAt || Date.now() - Date.parse(snapshot.checkedAt) > 120000) {
      throw new DomainError("Printer check expired. Check again before connecting.", 409);
    }
    saving = true;
    try {
      const result = await connect(input, snapshot, selection, isLocal(request));
      snapshot = undefined;
      return result;
    } finally {
      saving = false;
    }
  });
}
