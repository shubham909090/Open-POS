import type { PrinterOutputMode } from "./schemas.js";

export interface PrintProcessSummary {
  printed: number;
  failed: number;
  skipped?: number;
}

/** A saved order and delivery to a printer are two separate outcomes. A
 * replayed request has no new print result, even when the order was saved. */
export function printOutcome(label: string, summary?: PrintProcessSummary, mode?: PrinterOutputMode) {
  if (summary?.failed) {
    const partial = summary.printed ? `${summary.printed} sent, ${summary.failed} failed.` : "Printing failed.";
    return { needsReview: true, text: `${label} ${partial} Check the Hub print queue.` };
  }
  if (!summary || summary.skipped || !mode) {
    return { needsReview: true, text: `${label} Check the Hub print queue before requesting another copy.` };
  }
  if (!summary.printed) return { needsReview: false, text: `${label} No print job was created.` };
  const detail = mode === "test" ? "Logged in test mode. Nothing printed." : "Sent to the printer.";
  return { needsReview: false, text: `${label} ${detail}` };
}
