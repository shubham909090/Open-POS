import type { ReportRangeQueryInput } from "@gaurav-pos/shared";

import type { SqliteDatabase } from "../../db/database.js";
import { currentBusinessDayWindow } from "../business-day.js";
import { DomainError } from "../errors.js";
import { businessDatesBetween } from "./helpers.js";
import type { DailyReportSnapshotRow } from "./types.js";

export type RangeReportRows = {
  rows: DailyReportSnapshotRow[];
  skippedDates: string[];
  missingDates: string[];
  unfinalizedDates: string[];
};

export function loadRangeReportRows(db: SqliteDatabase, input: ReportRangeQueryInput): RangeReportRows {
  const currentBusinessDate = currentBusinessDayWindow(new Date()).businessDate;
  if (input.from > currentBusinessDate) throw new DomainError("Report range starts after the current business day", 400);

  const rows = db
    .prepare(
      `SELECT *
       FROM daily_report_snapshots
       WHERE business_date BETWEEN ? AND ?
       ORDER BY business_date ASC, finalized_at ASC`
    )
    .all(input.from, input.to) as DailyReportSnapshotRow[];
  const posDayRows = db
    .prepare(
      `SELECT id, business_date, status
       FROM pos_days
       WHERE business_date BETWEEN ? AND ?
       ORDER BY business_date ASC`
    )
    .all(input.from, input.to) as Array<{ id: string; business_date: string; status: string }>;

  const snapshotIds = new Set(rows.map((row) => row.pos_day_id));
  const recordedDates = new Set(posDayRows.map((row) => row.business_date));
  const unfinalizedDates = posDayRows.filter((row) => row.status !== "finalized").map((row) => row.business_date);
  const missingDates = posDayRows
    .filter((row) => row.status === "finalized" && !snapshotIds.has(row.id))
    .map((row) => row.business_date);

  // Hub creates a POS day only when used. A past date with no POS day has no orders to finalize.
  const skippedDates: string[] = [];
  for (const date of businessDatesBetween(input.from, input.to)) {
    if (recordedDates.has(date)) continue;
    if (date < currentBusinessDate) skippedDates.push(date);
    else unfinalizedDates.push(date);
  }

  return { rows, skippedDates, missingDates, unfinalizedDates };
}

export function requireCompleteFinalizedRange(result: RangeReportRows): void {
  if (!result.missingDates.length && !result.unfinalizedDates.length) {
    if (!result.rows.length) throw new DomainError("No finalized reports in this date range.", 400);
    return;
  }

  const parts = [
    result.missingDates.length ? `Missing finalized reports: ${result.missingDates.join(", ")}` : "",
    result.unfinalizedDates.length ? `Unfinalized reports: ${result.unfinalizedDates.join(", ")}` : ""
  ].filter(Boolean);
  throw new DomainError(`Each recorded business day must be finalized before export. ${parts.join(". ")}`, 400);
}
