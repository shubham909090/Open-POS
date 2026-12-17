import AdmZip from "adm-zip";
import type { ReportRangeQueryInput } from "@gaurav-pos/shared";
import type { SqliteDatabase } from "../../db/database.js";
import { DomainError } from "../errors.js";
import { projectionSplit } from "../sales-projection.js";
import { parseJsonArray } from "./helpers.js";
import { csv, money } from "./report-csv.js";
import type { ReportExportFile } from "./report-exports.js";
import { loadRangeReportRows, requireCompleteFinalizedRange } from "./report-range-rows.js";
import type { DaySummary } from "./types.js";

type Comparison = { labels: (string | number)[]; recorded: number; projected: number };
type Line = Comparison & { kind: string; day: Comparison; bill: Comparison; item: Comparison; category: Comparison };

function spreadsheetLabel(value: string | number) {
  return typeof value === "string" && /^\s*[=+@-]/.test(value) ? `'${value}` : value;
}

function comparison(...labels: Comparison["labels"]): Comparison {
  return { labels, recorded: 0, projected: 0 };
}

// Round cumulative shares once. The last positive weight always receives the exact remaining paise.
function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((acc, n) => acc + BigInt(n), 0n);
  if (!sum) return weights.map(() => 0);
  let cumulative = sum / 2n;
  let previous = 0n;
  return weights.map((weight) => {
    cumulative += BigInt(total) * BigInt(weight);
    const next = cumulative / sum;
    const share = next - previous;
    previous = next;
    return Number(share);
  });
}

export async function exportSalesProjection(
  db: SqliteDatabase,
  input: ReportRangeQueryInput & { basePaise: number; targetPaise: number }
): Promise<ReportExportFile> {
  const range = loadRangeReportRows(db, input);
  requireCompleteFinalizedRange(range);
  const base = range.rows.reduce((sum, row) => sum + row.final_sales_paise, 0);
  if (base !== input.basePaise) throw new DomainError("Sales changed. Refresh the report and review the adjustment again.", 409);
  const target = input.targetPaise;
  if (base <= 0 || !Number.isSafeInteger(target) || target < 0 || target === base) {
    throw new DomainError("Choose a different sales total for a range with recorded sales.");
  }
  const split = projectionSplit(target);
  const days: Comparison[] = [];
  const categories = new Map<string, Comparison>();
  const categoryTaxes = new Map<string, number | null>();
  const items = new Map<string, Comparison>();
  const bills: Comparison[] = [];
  const lines: Line[] = [];

  for (const row of range.rows) {
    const date = row.business_date;
    const day = comparison(date);
    days.push(day);
    const groups = parseJsonArray<DaySummary["groupSummaries"][number]>(row.group_summaries_json);
    const kinds = new Map(groups.map((group) => [group.saleGroupId, group.kind]));
    // Older snapshots can lack tax. Keep it unknown instead of reporting a partial sum.
    for (const group of groups) {
      const previous = categoryTaxes.get(group.kind);
      categoryTaxes.set(group.kind, previous === null || !Number.isSafeInteger(group.taxPaise)
        ? null
        : (previous ?? 0) + group.taxPaise);
    }
    const history = parseJsonArray<DaySummary["billSummaries"][number]>(row.bill_summaries_json);
    const incomplete = () => new DomainError(`Incomplete bill or item detail for ${date}. Choose a range with complete reports.`);
    let sales = 0;
    let count = 0;
    for (const bill of history) {
      if (bill.isNc) continue;
      const amount = bill.finalTotalPaise;
      const details = bill.items ?? [];
      const weights = details.map((line) => line.lineTotalPaise);
      if (![amount, ...weights].every((n) => Number.isSafeInteger(n) && n >= 0)) throw incomplete();
      const gross = weights.reduce((sum, weight) => sum + weight, 0);
      if ((amount > 0 && !gross) || gross !== (bill.subtotalPaise ?? bill.totalPaise)) throw incomplete();
      sales += amount;
      count++;
      const billLabels = [date, bill.billNumber ?? bill.billId];
      const billRow = comparison(...billLabels, Number.isSafeInteger(bill.taxPaise) ? money(bill.taxPaise) : "");
      bills.push(billRow);
      const shares = allocate(amount, weights);
      for (const [index, line] of details.entries()) {
        const kind = kinds.get(line.saleGroupId);
        if (!kind) throw incomplete();
        const category = categories.get(kind) ?? comparison(kind);
        categories.set(kind, category);
        const key = JSON.stringify([kind, line.menuItemId, line.menuItemVariantId, line.name]);
        const item = items.get(key) ?? comparison(kind, line.name, line.menuItemVariantId ?? "");
        items.set(key, item);
        lines.push({
          labels: [...billLabels, ...item.labels, line.quantity],
          recorded: shares[index]!, projected: 0, kind, day, bill: billRow, item, category
        });
      }
    }
    if (sales !== row.final_sales_paise || count !== row.bill_count) throw incomplete();
  }

  for (const kind of ["alcohol", "food"] as const) {
    const eligible = lines.filter((line) => line.kind === kind && line.recorded > 0);
    if (split[kind] && !eligible.length) throw new DomainError(`Choose a range with recorded ${kind} sales for the 40/60 split.`);
    const shares = allocate(split[kind], eligible.map((line) => line.recorded));
    eligible.forEach((line, index) => { line.projected = shares[index]!; });
  }
  // Every comparison is a rollup of the same lines, including discounts and tips in the sales basis.
  for (const line of lines) {
    for (const group of [line.day, line.category, line.bill, line.item]) {
      group.recorded += line.recorded;
      group.projected += line.projected;
    }
  }

  const zip = new AdmZip();
  function add(name: string, headers: string[], rows: Comparison[]) {
    const data = csv([
      ["report_type", ...headers, "recorded_sales_inr", "adjusted_sales_inr", "change_inr"],
      ...rows.map(({ labels, recorded, projected }) => [
        "Sales comparison", ...labels.map(spreadsheetLabel), money(recorded), money(projected), money(projected - recorded)
      ])
    ]);
    zip.addFile(`comparison-${name}.csv`, Buffer.from("\uFEFF" + data, "utf8"));
  }
  add("summary", ["from", "to", "skipped_dates", "alcohol_percent", "food_percent"], [
    { labels: [input.from, input.to, range.skippedDates.join(" | "), 40, 60], recorded: base, projected: target }
  ]);
  add("daily-totals", ["business_date"], days);
  for (const [kind, row] of categories) {
    const tax = categoryTaxes.get(kind);
    row.labels.push(tax == null ? "" : money(tax));
  }
  add("category-totals", ["category", "recorded_tax_inr"], [...categories.values()]);
  const itemHeaders = ["category", "item", "variant_id"];
  const billHeaders = ["business_date", "source_bill"];
  add("item-totals", itemHeaders, [...items.values()]);
  add("bill-history", [...billHeaders, "recorded_tax_inr"], bills);
  add("bill-items", [...billHeaders, ...itemHeaders, "recorded_quantity"], lines);
  return {
    fileName: `sales-comparison-${input.from}-to-${input.to}-${target > base ? "increase" : "decrease"}.zip`,
    contentType: "application/zip",
    body: await zip.toBufferPromise()
  };
}
