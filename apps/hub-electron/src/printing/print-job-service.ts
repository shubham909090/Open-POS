import { and, asc, eq, inArray, lt, sql } from "drizzle-orm";
import type { HubOrm } from "../db/database.js";
import { eventLog, hubSettings, printJobs } from "../db/drizzle-schema.js";
import { makeId } from "../domain/ids.js";
import type { PrinterAdapter } from "./escpos.js";

type PrinterOutputMode = "test" | "live";

// SQLite already records simulated jobs. Only test fixtures need an adapter
// that also keeps an in-memory copy of each ticket and its embedded images.
const simulatePrint: PrinterAdapter = { print: async () => {} };

export class PrintJobService {
  constructor(
    private readonly db: HubOrm,
    private readonly liveAdapter: PrinterAdapter,
    private readonly testAdapter: PrinterAdapter = simulatePrint
  ) {}

  // Only the process that acquired the Hub's listening port may recover jobs.
  // A printer may already have produced paper before the previous run exited.
  recoverInterrupted() {
    return this.db.update(printJobs)
      .set({
        status: "interrupted",
        lastError: "Hub stopped while printing. Check for a paper copy before retrying.",
        updatedAt: new Date().toISOString()
      })
      .where(eq(printJobs.status, "printing"))
      .run().changes;
  }

  async processPending(limit = 10, includeFailed = true): Promise<{ printed: number; failed: number }> {
    const mode = this.printerOutputMode();
    const statuses = includeFailed && mode === "live" ? ["pending", "failed"] : ["pending"];
    const jobs = this.db
      .select({ id: printJobs.id, updatedAt: printJobs.updatedAt })
      .from(printJobs)
      .where(and(inArray(printJobs.status, statuses), lt(printJobs.attempts, 5)))
      .orderBy(asc(printJobs.createdAt))
      .limit(limit)
      .all();

    let printed = 0;
    let failed = 0;

    for (const job of jobs) {
      if (this.printerOutputMode() !== mode) break;
      // Another operator may have recovered this ticket while an earlier job was printing.
      const result = await this.processOne(job.id, job.updatedAt);
      printed += result.printed;
      failed += result.failed;
    }

    return { printed, failed };
  }

  // Groups keep the given order. A system printer is keyed by name, a LAN
  // printer by address; jobs without a destination share one group.
  groupByPrinter(printJobIds: string[]): string[][] {
    if (printJobIds.length < 2) return printJobIds.length ? [printJobIds] : [];
    const rows = this.db
      .select({ id: printJobs.id, printerHost: printJobs.printerHost, printerPort: printJobs.printerPort, printerName: printJobs.printerName })
      .from(printJobs)
      .where(inArray(printJobs.id, printJobIds))
      .all();
    const keyById = new Map(rows.map((row) => [
      row.id,
      row.printerName ? `system:${row.printerName}` : `lan:${row.printerHost ?? ""}:${row.printerPort ?? ""}`
    ]));
    const groups = new Map<string, string[]>();
    for (const id of printJobIds) {
      const key = keyById.get(id) ?? "";
      groups.set(key, [...(groups.get(key) ?? []), id]);
    }
    return [...groups.values()];
  }

  async processOne(printJobId: string, expectedUpdate?: string): Promise<{ printed: number; failed: number; skipped: boolean; error?: string }> {
    const mode = this.printerOutputMode();
    const adapter = mode === "test" ? this.testAdapter : this.liveAdapter;
    // Claim and read in one statement. Only the winner can send this ticket.
    const job = this.db
      .update(printJobs)
      .set({ status: "printing", attempts: sql`${printJobs.attempts} + 1`, updatedAt: new Date().toISOString() })
      .where(and(
        eq(printJobs.id, printJobId),
        inArray(printJobs.status, mode === "live" ? ["pending", "failed"] : ["pending"]),
        lt(printJobs.attempts, 5),
        expectedUpdate ? eq(printJobs.updatedAt, expectedUpdate) : undefined
      ))
      .returning({
        printerHost: printJobs.printerHost,
        printerPort: printJobs.printerPort,
        printerName: printJobs.printerName,
        payload: printJobs.payload
      })
      .get();

    if (!job) return { printed: 0, failed: 0, skipped: true };
    try {
      if (mode === "live" && !job.printerName && (!job.printerHost || !job.printerPort)) {
        throw new Error("No printer configured for print job");
      }

      await adapter.print(job);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown print error";
      this.db
        .update(printJobs)
        .set({
          status: "failed",
          lastError: message,
          updatedAt: new Date().toISOString()
        })
        .where(eq(printJobs.id, printJobId))
        .run();
      this.appendFailureEvent(printJobId, message);
      return { printed: 0, failed: 1, skipped: false, error: message };
    }
    // A persistence problem after the adapter succeeds is not a printer failure.
    this.db.update(printJobs)
      .set({ status: "printed", lastError: null, updatedAt: new Date().toISOString() })
      .where(eq(printJobs.id, printJobId))
      .run();
    return { printed: 1, failed: 0, skipped: false };
  }

  private printerOutputMode(): PrinterOutputMode {
    const row = this.db.select({ value: hubSettings.value }).from(hubSettings).where(eq(hubSettings.key, "printer_output_mode")).get();
    return row?.value === "live" ? "live" : "test";
  }

  private appendFailureEvent(printJobId: string, message: string): void {
    const now = new Date().toISOString();
    const event = {
      eventId: makeId("evt"),
      type: "print_job.failed",
      aggregateType: "print_job",
      aggregateId: printJobId,
      payload: JSON.stringify({ printJobId, message }),
      createdAt: now
    };
    this.db.insert(eventLog).values(event).run();
  }
}
