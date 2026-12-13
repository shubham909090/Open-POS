import { describe, expect, it } from "vitest";
import { createTestHub } from "./helpers.js";
import type { PrinterAdapter } from "../printing/escpos.js";
import { DryRunPrinterAdapter } from "../printing/escpos.js";
import { PrintJobService } from "../printing/print-job-service.js";
import { createPrintJobProcessor } from "../api/print-job-processing.js";

class FailingPrinterAdapter implements PrinterAdapter {
  async print(): Promise<void> {
    throw new Error("printer offline");
  }
}

describe("PrintJobService", () => {
  it("marks pending jobs as printed when the adapter succeeds", async () => {
    const { database, orderService } = createTestHub();
    orderService.submitOrder({
      tableId: "table-t1",
      captainId: "waiter-1",
      pax: 1,
      orderType: "dine_in",
      items: [{ menuItemId: "item-dal-fry", quantity: 1 }]
    });

    const adapter = new DryRunPrinterAdapter();
    const service = new PrintJobService(database.orm, new FailingPrinterAdapter(), adapter);
    const result = await service.processPending();

    expect(result).toEqual({ printed: 1, failed: 0 });
    expect(adapter.printed).toHaveLength(1);
    expect(database.db.prepare("SELECT status FROM print_jobs LIMIT 1").get()).toEqual({ status: "printed" });

    database.close();
  });

  it("keeps failed jobs retryable when the printer is offline", async () => {
    const { database, orderService } = createTestHub();
    orderService.updatePrinterOutputMode("live");
    orderService.submitOrder({
      tableId: "table-t1",
      captainId: "waiter-1",
      pax: 1,
      orderType: "dine_in",
      items: [{ menuItemId: "item-dal-fry", quantity: 1 }]
    });

    const service = new PrintJobService(database.orm, new FailingPrinterAdapter());
    const result = await service.processPending();

    expect(result).toEqual({ printed: 0, failed: 1 });
    expect(database.db.prepare("SELECT status, attempts, last_error FROM print_jobs LIMIT 1").get()).toEqual({
      status: "failed",
      attempts: 1,
      last_error: "printer offline"
    });

    database.close();
  });

  it("returns the exact print failure message when processing one requested job", async () => {
    const { database, orderService } = createTestHub();
    orderService.updatePrinterOutputMode("live");
    orderService.updateReceiptPrinter({
      printerMode: "network",
      printerHost: "192.168.1.70",
      printerPort: 9100
    });
    const testJob = orderService.enqueueTestBillPrint("admin");
    const service = new PrintJobService(database.orm, new FailingPrinterAdapter());

    const result = await service.processOne(testJob.printJobId);

    expect(result).toEqual({ printed: 0, failed: 1, skipped: false, error: "printer offline" });
    expect(database.db.prepare("SELECT status, last_error FROM print_jobs WHERE id = ?").get(testJob.printJobId)).toEqual({
      status: "failed",
      last_error: "printer offline"
    });

    database.close();
  });

  it("stops automatic retries after five failed print attempts", async () => {
    const { database, orderService } = createTestHub();
    orderService.updatePrinterOutputMode("live");
    orderService.submitOrder({
      tableId: "table-t1",
      captainId: "waiter-1",
      pax: 1,
      orderType: "dine_in",
      items: [{ menuItemId: "item-dal-fry", quantity: 1 }]
    });

    const service = new PrintJobService(database.orm, new FailingPrinterAdapter());
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await service.processPending();
    }
    const skipped = await service.processPending();

    expect(skipped).toEqual({ printed: 0, failed: 0 });
    expect(database.db.prepare("SELECT status, attempts, last_error FROM print_jobs LIMIT 1").get()).toEqual({
      status: "failed",
      attempts: 5,
      last_error: "printer offline"
    });

    database.close();
  });

  it("prints a job after a manual retry resets the retry cap", async () => {
    const { database, orderService } = createTestHub();
    orderService.updatePrinterOutputMode("live");
    orderService.submitOrder({
      tableId: "table-t1",
      captainId: "waiter-1",
      pax: 1,
      orderType: "dine_in",
      items: [{ menuItemId: "item-dal-fry", quantity: 1 }]
    });
    const printJob = database.db.prepare("SELECT id FROM print_jobs LIMIT 1").get() as { id: string };

    const failingService = new PrintJobService(database.orm, new FailingPrinterAdapter());
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await failingService.processPending();
    }

    orderService.retryPrintJob(printJob.id, { requestedBy: "captain-1" });
    orderService.updatePrinterOutputMode("test");
    const adapter = new DryRunPrinterAdapter();
    const retryService = new PrintJobService(database.orm, new FailingPrinterAdapter(), adapter);
    const result = await retryService.processPending();

    expect(result).toEqual({ printed: 1, failed: 0 });
    expect(adapter.printed).toHaveLength(1);
    expect(database.db.prepare("SELECT status, attempts, last_error FROM print_jobs WHERE id = ?").get(printJob.id)).toEqual({
      status: "printed",
      attempts: 1,
      last_error: null
    });

    database.close();
  });

  it("uses the current printer mode for the next print job without restarting", async () => {
    const { database, orderService } = createTestHub();
    orderService.submitOrder({
      tableId: "table-t1",
      captainId: "waiter-1",
      pax: 1,
      orderType: "dine_in",
      items: [{ menuItemId: "item-dal-fry", quantity: 1 }]
    });
    const liveAdapter = new FailingPrinterAdapter();
    const testAdapter = new DryRunPrinterAdapter();
    const service = new PrintJobService(database.orm, liveAdapter, testAdapter);

    orderService.updatePrinterOutputMode("test");
    expect(await service.processPending()).toEqual({ printed: 1, failed: 0 });
    expect(testAdapter.printed).toHaveLength(1);

    orderService.updatePrinterOutputMode("live");
    const { printJobId } = orderService.enqueueTestKotPrint("captain-1", "unit-kitchen");
    expect(await service.processPending()).toEqual({ printed: 0, failed: 1 });
    expect(database.db.prepare("SELECT status, last_error FROM print_jobs WHERE id = ?").get(printJobId)).toEqual({
      status: "failed",
      last_error: "printer offline"
    });

    database.close();
  });

  it("claims a pending ticket once and refuses to reset an in-flight or completed job", async () => {
    const { database, orderService } = createTestHub();
    try {
      const { printJobId } = orderService.enqueueTestKotPrint("Owner", "unit-kitchen");
      orderService.updatePrinterOutputMode("live");
      const adapter = new DryRunPrinterAdapter();
      const service = new PrintJobService(database.orm, adapter);
      const retry = () => orderService.retryPrintJob(printJobId, { requestedBy: "captain-1" });
      const first = service.processOne(printJobId);
      expect(retry).toThrow(/Only failed jobs/);
      const second = service.processOne(printJobId);
      expect(await first).toMatchObject({ printed: 1 });
      expect(await second).toMatchObject({ skipped: true });
      expect(retry).toThrow(/Only failed jobs/);
      expect(adapter.printed).toHaveLength(1);
    } finally {
      database.close();
    }
  });

  it("holds interrupted tickets for review across restarts without another automatic copy", async () => {
    const { database, orderService } = createTestHub();
    try {
      const { printJobId } = orderService.enqueueTestKotPrint("Owner", "unit-kitchen");
      database.db.prepare("UPDATE print_jobs SET status='printing', attempts=1 WHERE id=?").run(printJobId);
      orderService.updatePrinterOutputMode("live");
      const adapter = new DryRunPrinterAdapter();
      const service = new PrintJobService(database.orm, adapter);
      expect(service.recoverInterrupted()).toBe(1);
      expect(service.recoverInterrupted()).toBe(0);
      expect(await service.processPending()).toEqual({ printed: 0, failed: 0 });
      expect(await service.processOne(printJobId)).toMatchObject({ skipped: true });
      const job = database.db.prepare<[string], { updated_at: string; status: string }>(
        "SELECT updated_at, status FROM print_jobs WHERE id=?"
      ).get(printJobId)!;
      expect(job.status).toBe("interrupted");
      orderService.prepareFailedJobRetry(printJobId, { updatedAt: job.updated_at, destination: "192.168.1.51:9100" }, "Owner");
      expect(await service.processOne(printJobId)).toMatchObject({ printed: 1 });
      expect(adapter.printed).toHaveLength(1);
    } finally {
      database.close();
    }
  });

  it("never marks a failed paper job completed by running the queue in test mode", async () => {
    const { database, orderService } = createTestHub();
    try {
      orderService.updatePrinterOutputMode("live");
      const { printJobId } = orderService.enqueueTestKotPrint("Owner", "unit-kitchen");
      const service = new PrintJobService(database.orm, new FailingPrinterAdapter());
      expect(await service.processOne(printJobId)).toMatchObject({ failed: 1 });
      orderService.updatePrinterOutputMode("test");
      expect(await service.processPending()).toEqual({ printed: 0, failed: 0 });
      expect(await service.processOne(printJobId)).toMatchObject({ skipped: true });
      expect(orderService.listPrintJobs(1)[0]).toMatchObject({ status: "failed", attempts: 1 });
    } finally {
      database.close();
    }
  });

  it("processes one requested print job without draining older queued jobs", async () => {
    const { database, orderService } = createTestHub();
    orderService.submitOrder({
      tableId: "table-t1",
      captainId: "waiter-1",
      pax: 1,
      orderType: "dine_in",
      items: [{ menuItemId: "item-dal-fry", quantity: 1 }]
    });
    const olderJob = database.db.prepare("SELECT id FROM print_jobs LIMIT 1").get() as { id: string };
    const testJob = orderService.enqueueTestBillPrint("admin");
    const testAdapter = new DryRunPrinterAdapter();
    const service = new PrintJobService(database.orm, new FailingPrinterAdapter(), testAdapter);

    const result = await service.processOne(testJob.printJobId);

    expect(result).toEqual({ printed: 1, failed: 0, skipped: false });
    expect(testAdapter.printed).toHaveLength(1);
    expect(database.db.prepare("SELECT status, attempts FROM print_jobs WHERE id = ?").get(olderJob.id)).toEqual({
      status: "pending",
      attempts: 0
    });
    expect(database.db.prepare("SELECT status, attempts FROM print_jobs WHERE id = ?").get(testJob.printJobId)).toEqual({
      status: "printed",
      attempts: 1
    });

    database.close();
  });
  it("prints to different printers at once but one ticket at a time per printer, in order", async () => {
    const { database, orderService } = createTestHub();
    try {
      orderService.updatePrinterOutputMode("live");
      const ids = ["a1", "b1", "a2"].map(() => orderService.enqueueTestKotPrint("Owner", "unit-kitchen").printJobId);
      const setHost = database.db.prepare("UPDATE print_jobs SET printer_host = ?, printer_port = 9100, printer_name = NULL WHERE id = ?");
      setHost.run("192.168.1.51", ids[0]!);
      setHost.run("192.168.1.52", ids[1]!);
      setHost.run("192.168.1.51", ids[2]!);
      const events: string[] = [];
      const busy = new Set<string>();
      let overlapped = false;
      const adapter: PrinterAdapter = {
        async print(target) {
          if (busy.has(target.printerHost!)) throw new Error("two tickets sent to one printer at once");
          busy.add(target.printerHost!);
          overlapped ||= busy.size > 1;
          events.push(target.printerHost!);
          await new Promise((resolve) => setTimeout(resolve, 20));
          busy.delete(target.printerHost!);
        }
      };
      const process = createPrintJobProcessor(new PrintJobService(database.orm, adapter));

      expect(await process([...ids, ids[0]!])).toEqual({ printed: 3, failed: 0, skipped: 1 });
      expect(overlapped).toBe(true);
      expect(events.filter((host) => host === "192.168.1.51")).toHaveLength(2);
      const statuses = database.db.prepare("SELECT id, status, attempts FROM print_jobs").all() as { id: string; status: string; attempts: number }[];
      expect(statuses.filter((row) => ids.includes(row.id)).every((row) => row.status === "printed" && row.attempts === 1)).toBe(true);
    } finally {
      database.close();
    }
  });
});
