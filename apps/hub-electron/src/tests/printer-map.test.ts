import { afterEach, describe, expect, it, vi } from "vitest";
import { createTestServer, pairTestDevice, setTestManagerPin } from "./api-server-helpers.js";
import { checkConnection, inspectPrinterNetwork } from "../printing/network-printers.js";
import { inventory, isolatedQueue, printerNeighbors } from "../printing/windows-queues.js";
import { matchPrinter, type PrinterMap, type PrintRoute } from "../printing/printer-map.js";
import { health } from "../renderer/components/setup/printer-health.js";

vi.mock("../printing/network-printers.js", async original => ({
  ...await original<typeof import("../printing/network-printers.js")>(), checkConnection: vi.fn(), inspectPrinterNetwork: vi.fn()
}));
vi.mock("../printing/windows-queues.js", () => ({ printerNeighbors: vi.fn(), inventory: vi.fn(), isolatedQueue: vi.fn() }));

const old = "192.168.1.51", moved = "192.168.1.71", mac = "02-10-7b-1a-11-22";
const target = old + ":9100";
const headers = { "x-device-token": "test-admin-token" };
const driver = "TVSE RP3200 Lite";
const url = "/settings/printers/map";
function setup() {
  const server = createTestServer();
  const { app, orderService } = server;
  orderService.updateReceiptPrinter({ printerMode: "network", printerHost: old, printerPort: 9100 });
  vi.mocked(inventory).mockResolvedValue({ queues: [], drivers: [driver] });
  vi.mocked(checkConnection).mockResolvedValue(true);
  vi.mocked(printerNeighbors).mockResolvedValue(new Map([[old, mac]]));
  vi.mocked(inspectPrinterNetwork).mockImplementation(async () => ({
    checks: { [target]: true }, printers: [], discoveryFailed: false, hubAddress: "192.168.1.2", checkedAt: new Date().toISOString()
  }));
  const inspect = async () => (await app.inject({ method: "POST", headers, url })).json<PrinterMap>();
  const connect = (map: PrinterMap, endpoint: string, opts: {driver?: string; remoteAddress?: string; route?: string} = {}) =>
    app.inject({ method: "POST", url: "/settings/printers/connect", headers, remoteAddress: opts.remoteAddress,
      payload: { route: opts.route ?? "default", endpoint, checkedAt: map.checkedAt, driver: opts.driver } });
  return { ...server, inspect, connect };
}

afterEach(() => vi.resetAllMocks());

describe("device map", () => {
  it("matches a moved TVS across checks without changing the route or printing until explicitly connected", async () => {
    const { app, database, inspect, connect, orderService } = setup();
    try {
      await inspect();
      vi.mocked(printerNeighbors).mockResolvedValue(new Map([[moved, mac]]));
      vi.mocked(inspectPrinterNetwork).mockResolvedValueOnce({ checks: { [target]: false }, printers: [], discoveryFailed: false, hubAddress: undefined, checkedAt: "" });
      const map = await inspect();
      expect(map.routes[0]?.suggestion).toBe(moved + ":9100");
      expect(orderService.getReceiptPrinter().printerHost).toBe(old);
      expect((await connect(map, "192.168.1.200:9100")).statusCode).toBe(400);
      expect((await connect(map, moved + ":9100")).statusCode).toBe(200);
      expect(orderService.getReceiptPrinter().printerHost).toBe(moved);
      expect(orderService.listPrintJobs(20)).toEqual([]);
    } finally { await app.close(); database.close(); }
  });

  it("rejects non-admin discovery, stale edits, remote driver provisioning and busy destination queues", async () => {
    const { app, database, inspect, connect, orderService } = setup();
    try {
      await setTestManagerPin(app);
      const waiter = await pairTestDevice(app, "waiter", "Waiter");
      expect((await app.inject({ method: "POST", url, headers: { "x-device-token": waiter.token } })).statusCode).toBe(403);
      expect(inventory).not.toHaveBeenCalled();
      vi.mocked(inventory).mockResolvedValue({ queues: [{ name: "Saffron", jobs: 1 }], drivers: [driver] });
      const map = await inspect();
      expect((await connect(map, target, { driver, remoteAddress: "192.168.1.101" })).statusCode).toBe(400);
      expect((await connect(map, "pc:Saffron")).statusCode).toBe(409);
      orderService.updateReceiptPrinter({ printerMode: "system", printerName: "Other", printerPort: 9100 });
      expect((await connect(map, target, { driver })).statusCode).toBe(409);
      expect(isolatedQueue).not.toHaveBeenCalled();
    } finally { await app.close(); database.close(); }
  });

  it("keeps the main route, bill sizes and KDS intact when connecting just the alternate or a station", async () => {
    const { app, database, inspect, connect, orderService } = setup();
    try {
      const before = orderService.updateBillPrinters({
        default: { label: "Sky", printerMode: "network", printerHost: old, printerPort: 9100 },
        alternate: { label: "Saffron", printerMode: "network", printerHost: old, printerPort: 9100, paymentQrSizeMm: 38, paperWidthMm: 80 }
      });
      vi.mocked(isolatedQueue).mockResolvedValue("Hub-TVS");
      expect((await connect(await inspect(), target, { driver, route: "alternate" })).statusCode).toBe(200);
      expect(orderService.getBillPrinters()).toMatchObject({ default: before.default,
        alternate: { printerMode: "system", printerName: "Hub-TVS", paymentQrSizeMm: 38, paperWidthMm: 80 } });
      const unit = orderService.listProductionUnits()[0]!;
      expect((await connect(await inspect(), target, { route: "station:" + unit.id })).statusCode).toBe(200);
      expect(orderService.listProductionUnits()[0]).toMatchObject({ printer_host: old, name: unit.name, kds_enabled: unit.kds_enabled });
      expect(orderService.listPrintJobs(20)).toEqual([]);
    } finally { await app.close(); database.close(); }
  });

  it("avoids guessing between two addresses and distinguishes a stale status from a stuck queue", () => {
    const route: PrintRoute = { id: "default", label: "Sky", kind: "Main bill", target };
    matchPrinter(route, { id: target, name: "Old", reachable: false }, { target, mac },
      ["a","b"].map(id => ({ id, mac, name: id, reachable: true })));
    expect(route.suggestion).toBeUndefined();
    const printer = { id: "pc:TVS", name: "TVS", queue: { name: "TVS", status: "Offline", jobs: 0 }, reachable: true };
    expect(health(printer).label).toBe("Check status");
    printer.queue.jobs = 2;
    expect(health(printer).label).toBe("2 queued");
    expect(health({ id: "wrong", name: "wrong", port: 515 }).label).toBe("Check protocol");
  });
});
