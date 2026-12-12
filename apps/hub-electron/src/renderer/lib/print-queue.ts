import { printOutcome, type PrinterOutputMode, type PrintProcessSummary } from "@gaurav-pos/shared";
import type { Bootstrap, PrintJob } from "../hub-api.js";

export function printNotice(label: string, summary?: PrintProcessSummary, mode?: PrinterOutputMode) {
  const { text, needsReview } = printOutcome(label, summary, mode);
  return { tone: needsReview ? "bad" : "good", text } as const;
}

export function needsPrintReview(job: PrintJob) {
  return job.status === "failed" || job.status === "interrupted";
}

export function isWaitingForPrint(job: PrintJob) {
  return job.status === "pending" || job.status === "printing";
}

export function printQueueCounts({ printJobs = [], printQueue }: Bootstrap) {
  // Previous versions only include the most recent jobs.
  return printQueue ?? {
    failed: printJobs.filter(needsPrintReview).length,
    active: printJobs.filter(isWaitingForPrint).length,
    pending: printJobs.filter((job) => job.status === "pending").length,
  };
}
