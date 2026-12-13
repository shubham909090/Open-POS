import type { PrintProcessSummary } from "@gaurav-pos/shared";
import type { PrintJobService } from "../printing/print-job-service.js";

export type PrintJobTotals = Required<PrintProcessSummary>;

export function createPrintJobProcessor(printJobService: PrintJobService) {
  return async (printJobIds: string[] = []): Promise<PrintJobTotals> => {
    const totals = { printed: 0, failed: 0, skipped: 0 };
    // Different printers work at the same time. Tickets for one printer stay
    // in order, one after another, so a shared printer never gets two at once.
    await Promise.all(printJobService.groupByPrinter(printJobIds).map(async (group) => {
      for (const printJobId of group) {
        const result = await printJobService.processOne(printJobId);
        totals.printed += result.printed;
        totals.failed += result.failed;
        totals.skipped += result.skipped ? 1 : 0;
      }
    }));
    return totals;
  };
}
