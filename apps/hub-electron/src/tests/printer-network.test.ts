import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { advertisedPrinters } from "../printing/network-printers.js";
import { createTestServer, listenForWebSockets, pairTestDevice, setTestManagerPin, waitForSocketOpen } from "./api-server-helpers.js";

const { createBrowser, openPrinter } = vi.hoisted(() => ({
  createBrowser: vi.fn(),
  openPrinter: vi.fn(),
}));

vi.mock("multicast-dns", () => ({ default: createBrowser }));
vi.mock("node:net", async (original) => ({ ...await original<typeof import("node:net")>(), createConnection: openPrinter }));

const headers = { "x-device-token": "test-admin-token" };
const raw = {
  name: "Front.counter._pdl-datastream._tcp.local", type: "SRV" as const, ttl: 120,
  data: { target: "EPSON.local", port: 9100 }
};
const ipp = { ...raw, name: "Office._ipp._tcp.local", data: { target: "epson.local", port: 631 } };
const ip = { name: "epson.local", type: "A" as const, ttl: 120, data: "192.168.1.70" };

afterEach(() => vi.clearAllMocks());

describe("printer discovery", () => {
  it("groups services by address, keeps the raw port and ignores unrelated records", () => {
    expect(advertisedPrinters([
      ipp, raw, ip, ip,
      { ...raw, name: "Music._airplay._tcp.local", data: { target: "audio.local", port: 5500 } },
      { ...ip, name: "audio.local", data: "192.168.1.11" },
      { ...ip, data: "127.0.0.1" },
      { ...ip, data: "198.51.100.20" },
    ])).toEqual([{ name: "Front.counter", hostname: "epson.local", address: ip.data, rawPort: 9100 }]);
    expect(advertisedPrinters([raw, ip, { ...ip, ttl: 0 }])).toEqual([]);
    expect(advertisedPrinters([raw, ip, { ...raw, ttl: 0 }])).toEqual([]);
    expect(advertisedPrinters([ipp, ip])[0]?.rawPort).toBeNull();
  });

  it("limits discovery to admins, checks each saved connection once and never enqueues a job", async () => {
    const { app, database, orderService } = createTestServer();
    const browser = Object.assign(new EventEmitter(), { query: vi.fn(), destroy: vi.fn() });
    createBrowser.mockReturnValue(browser);
    openPrinter.mockImplementation(({ host }: { host: string }) => {
      const socket = Object.assign(new EventEmitter(), { destroy: vi.fn() });
      queueMicrotask(() => socket.emit(host.endsWith(".51") ? "connect" : "timeout"));
      return socket;
    });
    try {
      await setTestManagerPin(app);
      const waiter = await pairTestDevice(app, "waiter", "Waiter");
      const url = "/settings/printers/discover";
      const denied = await app.inject({ method: "POST", url, headers: { "x-device-token": waiter.token } });
      expect(denied.statusCode).toBe(403);
      expect(createBrowser).not.toHaveBeenCalled();
      orderService.updateReceiptPrinter({ printerMode: "network", printerHost: "192.168.1.51", printerPort: 9100 });
      const requests = Promise.all([1, 2].map(() => app.inject({ method: "POST", url, headers })));
      await vi.waitFor(() => expect(browser.query).toHaveBeenCalledOnce());
      const ptr = { name: "_pdl-datastream._tcp.local", type: "PTR", ttl: 120, data: raw.name };
      browser.emit("response", { answers: [ptr, ptr], additionals: [] });
      expect(browser.query).toHaveBeenCalledWith(raw.name, "SRV", expect.any(Function));
      browser.emit("response", { answers: [raw], additionals: [] });
      expect(browser.query).toHaveBeenCalledWith(raw.data.target, "A", expect.any(Function));
      browser.emit("response", { answers: [ip], additionals: [ipp] });
      expect(browser.query).toHaveBeenCalledTimes(3);
      const responses = await requests;
      expect(openPrinter).toHaveBeenCalledTimes(2);
      expect(browser.destroy).toHaveBeenCalledOnce();
      for (const response of responses) {
        expect(response.statusCode).toBe(200);
        expect(response.json()).toMatchObject({
          checks: { "192.168.1.51:9100": true, "192.168.1.52:9100": false },
          printers: [{ address: ip.data, rawPort: 9100 }]
        });
      }
      expect(orderService.listPrintJobs(20)).toEqual([]);
    } finally {
      await app.close();
      database.close();
    }
  });

  it("test prints only to the chosen station and never falls back from a bad selection", async () => {
    const { app, database } = createTestServer();
    try {
      const test = (productionUnitId: string) => app.inject({ method: "POST", url: "/print-jobs/test-kot", headers, payload: { productionUnitId } });
      expect((await test("unit-kitchen")).statusCode).toBe(200);
      expect((await test("")).statusCode).toBe(400);
      expect((await test("unknown")).statusCode).toBe(404);
      database.db.prepare("UPDATE production_units SET active = 0 WHERE id = 'unit-bar'").run();
      expect((await test("unit-bar")).statusCode).toBe(404);
      expect(database.db.prepare("SELECT production_unit_id, printer_host FROM print_jobs").all()).toEqual([
        { production_unit_id: "unit-kitchen", printer_host: "192.168.1.51" }
      ]);
    } finally {
      await app.close();
      database.close();
    }
  });
});

it("shows one connected device across overlapping sockets and clears it on last disconnect", async () => {
  const { app, database } = createTestServer();
  await setTestManagerPin(app);
  const staff = await pairTestDevice(app, "waiter", "Dining room");
  const base = await listenForWebSockets(app);
  const presence = async () => {
    const devices = await app.inject({ url: "/devices", method: "GET", headers });
    return devices.json<Array<{ name: string; connected: boolean }>>().filter((row) => row.name === "Dining room").map((row) => row.connected);
  };
  const url = `${base}/realtime?token=${encodeURIComponent(staff.token)}`;
  const sockets = [new WebSocket(url), new WebSocket(url)];
  try {
    await Promise.all(sockets.map(waitForSocketOpen));
    expect(await presence()).toEqual([true]);
    sockets[0]!.terminate();
    await vi.waitFor(() => expect(sockets[0]!.readyState).toBe(WebSocket.CLOSED));
    expect(await presence()).toEqual([true]);
    sockets[1]!.terminate();
    await vi.waitFor(async () => expect(await presence()).toEqual([false]));
  } finally {
    sockets.forEach((socket) => socket.terminate());
    await app.close();
    database.close();
  }
});

describe("single-job recovery", () => {
  it("keeps older failures reachable and allows an admin to close one without printing", async () => {
    const { app, orderService, database } = createTestServer();
    try {
      await setTestManagerPin(app);
      const captain = await pairTestDevice(app, "captain", "Counter");
      const updatedAt = "2026-05-12T05:28:50.000Z";
      const first = orderService.enqueueTestKotPrint("Owner", "unit-kitchen");
      const second = orderService.enqueueTestKotPrint("Owner", "unit-kitchen");
      database.db.prepare("UPDATE print_jobs SET status='failed', attempts=1, updated_at=?, created_at=?").run(updatedAt, updatedAt);
      for (let i = 0; i < 21; i++) orderService.enqueueTestKotPrint("Owner", "unit-kitchen");
      database.db.prepare("UPDATE print_jobs SET status='printed' WHERE status='pending'").run();
      orderService.updatePrinterOutputMode("live");
      const response = await app.inject({ method: "GET", url: "/sync/bootstrap", headers });
      expect(response.json().printQueue).toEqual({ failed: 2, active: 0, pending: 0 });
      expect(response.json().printJobs).toHaveLength(20);
      const list = (offset: number) => app.inject({ method: "GET", url: `/print-jobs?filter=failed&limit=1&offset=${offset}`, headers });
      expect((await list(0)).json()).toMatchObject([{ id: second.printJobId }]);
      expect((await list(1)).json()).toMatchObject([{ id: first.printJobId }]);
      expect((await list(-1)).statusCode).toBe(400);
      const run = await app.inject({ method: "POST", url: "/print-jobs/process?scope=waiting", headers });
      expect(run.json()).toEqual({ printed: 0, failed: 0 });
      const url = `/print-jobs/${first.printJobId}/resolve`;
      const resolve = (stamp: string, token = headers["x-device-token"]) =>
        app.inject({ method: "POST", url, headers: { "x-device-token": token }, payload: { updatedAt: stamp } });
      expect((await resolve(updatedAt, captain.token)).statusCode).toBe(403);
      expect((await resolve("2026-05-12T05:28:49.000Z")).statusCode).toBe(409);
      expect((await resolve(updatedAt)).statusCode).toBe(200);
      expect((await resolve(updatedAt)).statusCode).toBe(409);
      expect(database.db.prepare("SELECT status, attempts FROM print_jobs WHERE id=?").get(first.printJobId)).toEqual({ status: "resolved", attempts: 1 });
      expect(orderService.listPrintJobs(50, "failed")).toMatchObject([{ id: second.printJobId }]);
    } finally {
      await app.close();
      database.close();
    }
  });

  it("requires admin approval of the current station destination and rejects duplicates", async () => {
    const { app, orderService, database } = createTestServer();
    try {
      await setTestManagerPin(app);
      const captain = await pairTestDevice(app, "captain", "Counter");
      const { printJobId } = orderService.enqueueTestKotPrint("Owner", "unit-kitchen");
      const url = `/print-jobs/${printJobId}/recover`;
      const updatedAt = "2026-05-12T05:28:50.000Z";
      database.db.prepare("UPDATE print_jobs SET status='failed', attempts=5, updated_at=? WHERE id=?").run(updatedAt, printJobId);
      orderService.updateProductionUnit("unit-kitchen", { printerMode: "network", printerHost: "192.168.1.93", printerPort: 9100 });
      const payload = { updatedAt, destination: "192.168.1.93:9100" };
      const retry = () => app.inject({ method: "POST", url, headers, payload });
      expect((await retry()).statusCode).toBe(409);
      orderService.updatePrinterOutputMode("live");
      expect((await app.inject({ method: "POST", url, headers: { "x-device-token": captain.token }, payload })).statusCode).toBe(403);
      const stale = await app.inject({ method: "POST", url, headers, payload: { ...payload, destination: "192.168.1.51:9100" } });
      expect(stale.statusCode).toBe(409);
      expect(orderService.listPrintJobs(1)[0]).toMatchObject({ status: "failed", attempts: 5, printer_host: "192.168.1.51" });
      expect((await retry()).json()).toMatchObject({ printed: 1 });
      expect((await retry()).statusCode).toBe(409);
      expect(orderService.listPrintJobs(1)[0]).toMatchObject({ status: "printed", attempts: 1, printer_host: "192.168.1.93" });
    } finally {
      await app.close();
      database.close();
    }
  });

  it("requires a saved bill slot and retries just the selected failure", async () => {
    const { app, orderService, database } = createTestServer();
    try {
      orderService.updateBillPrinters({
        default: { label: "Main", printerMode: "system", printerName: "Main printer", printerPort: 9100 },
        alternate: { label: "Spare", printerMode: "network", printerHost: "192.168.1.80", printerPort: 9100 }
      });
      orderService.updatePrinterOutputMode("live");
      const { printJobId } = orderService.enqueueTestBillPrint("Owner");
      const other = orderService.enqueueTestBillPrint("Owner");
      const updatedAt = "2026-05-12T05:28:50.000Z";
      database.db.prepare("UPDATE print_jobs SET status='failed', updated_at=?").run(updatedAt);
      const url = `/print-jobs/${printJobId}/recover`;
      const payload = { updatedAt, destination: "192.168.1.80:9100" };
      expect((await app.inject({ method: "POST", url, headers, payload })).statusCode).toBe(400);
      expect((await app.inject({ method: "POST", url, headers, payload: { ...payload, printerSlot: "alternate" } })).json()).toMatchObject({ printed: 1 });
      expect(orderService.listPrintJobs(2)).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: printJobId, printer_host: "192.168.1.80", printer_name: null, status: "printed" }),
        expect.objectContaining({ id: other.printJobId, printer_name: "Main printer", status: "failed" })
      ]));
    } finally {
      await app.close();
      database.close();
    }
  });
});
