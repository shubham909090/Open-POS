import { useState } from "react";
import { formatInr } from "@gaurav-pos/shared";
import { ArrowLeft, FileArchive } from "lucide-react";
import { projectionSplit, projectionTarget } from "../../../domain/sales-projection.js";
import { hubApi, type RangeReportDetail } from "../../hub-api.js";
import { triggerDownload } from "../../lib/download.js";
import { Metric } from "../ui/metric.js";

type Props = {
  report: RangeReportDetail;
  blockedReason: string | null;
  onBack: () => void;
};

export function SalesProjection({ report, blockedReason, onBack }: Props) {
  const [direction, setDirection] = useState<"increase" | "decrease">("increase");
  const [unit, setUnit] = useState<"percent" | "rupees">("percent");
  const [value, setValue] = useState("10");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [download, setDownload] = useState("");
  const { range, finalSalesPaise: base } = report;
  const target = projectionTarget(base, direction, unit, value);
  const split = target === null ? null : projectionSplit(target);
  const missingKind = split && (["alcohol", "food"] as const).find((kind) =>
    split[kind] > 0 && !report.groupSummaries.some((group) => group.kind === kind && group.grossSalesPaise > 0)
  );
  const warning = blockedReason || (base <= 0 ? "Select a range with recorded sales."
    : target === null ? "Enter a positive change with up to two decimals. Sales cannot fall below zero."
    : missingKind ? `Choose a range with recorded ${missingKind} sales for the 40/60 split.`
    : null);

  async function downloadProjection() {
    if (warning || busy || target === null) return;
    setBusy(true);
    setError("");
    setDownload("");
    try {
      const file = await hubApi.rangeReportProjection(range.from, range.to, base, target);
      triggerDownload(file);
      setDownload(file.fileName);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not download the sales projection.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="sales-projection" aria-label="Sales projection">
      <div className="range-export-bar">
        <div className="range-export-copy">
          <strong>Sales projection · {range.from} to {range.to}</strong>
          <span>Compare projected and recorded sales by day, category, item, bill and bill line. Bills and Tally stay unchanged.</span>
          {report.skippedDates.length > 0 && <span>Skipped dates · {report.skippedDates.join(", ")}</span>}
        </div>
        <button type="button" className="secondary-inline" onClick={onBack} disabled={busy}>
          <ArrowLeft size={15} /> Recorded exports
        </button>
      </div>
      <fieldset className="projection-controls" disabled={busy} onChange={() => { setError(""); setDownload(""); }}>
        <legend className="sr-only">Adjust sales</legend>
        <label>
          Sales change
          <select value={direction} onChange={(e) => setDirection(e.target.value === "increase" ? "increase" : "decrease")}>
            <option value="increase">Increase</option>
            <option value="decrease">Decrease</option>
          </select>
        </label>
        <label>
          Adjust by
          <select value={unit} onChange={(e) => setUnit(e.target.value === "percent" ? "percent" : "rupees")}>
            <option value="percent">Percent (%)</option>
            <option value="rupees">Amount (₹)</option>
          </select>
        </label>
        <label>
          {unit === "percent" ? "Change (%)" : "Change (₹)"}
          <input inputMode="decimal" maxLength={16} value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={target === null} />
        </label>
        <button type="button" onClick={() => void downloadProjection()} disabled={Boolean(warning) || busy}>
          <FileArchive size={16} /> {busy ? "Preparing projection…" : "Download projection CSV"}
        </button>
      </fieldset>
      <div className="projection-preview" aria-live="polite">
        <Metric label="Recorded sales" value={formatInr(base)} className="report-metric" />
        <Metric label="Projected sales" value={target === null ? "—" : formatInr(target)} className="report-metric sales" />
        <Metric label="Alcohol · 40%" value={split ? formatInr(split.alcohol) : "—"} className="report-metric" />
        <Metric label="Food · 60%" value={split ? formatInr(split.food) : "—"} className="report-metric" />
      </div>
      <div className="range-export-copy">
        <span>The split applies to the whole range. Each category follows its recorded item mix. Beverage and other items receive ₹0 in the projection.</span>
        {warning && <em role="status">{warning}</em>}
        {error && <span role="alert" className="warning-text">{error}</span>}
        {download && <span role="status">Download requested for {download}</span>}
      </div>
    </section>
  );
}
