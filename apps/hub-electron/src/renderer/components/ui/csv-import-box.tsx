import { useState } from "react";
import { Download, FileUp, LoaderCircle } from "lucide-react";
import { importCsvSchema } from "@gaurav-pos/shared";
import type { CsvImportResult } from "../../hub-api.js";
import { Button } from "./button.js";
import { Notice } from "./notice.js";
import "./csv-import-box.css";

export async function decodeCsvFile(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

const errorsPerPage = 5;

function ImportSummary({ result }: { result: CsvImportResult }) {
  const [start, setStart] = useState(0);
  const { created, updated, failed, errors } = result;
  const end = Math.min(start + errorsPerPage, errors.length);
  return (
    <div className="csv-import-result">
      <Notice variant={failed ? "warning" : "success"}>
        <strong>{created} added · {updated} updated{failed ? ` · ${failed} failed` : ""}</strong>
      </Notice>
      {errors.length > 0 && (
        <>
          <ul className="csv-import-errors" aria-label="Rows to fix">
            {errors.slice(start, end).map(({ row, message }, index) => (
              <li key={start + index}><strong>Row {row}</strong> {message}</li>
            ))}
          </ul>
          {errors.length > errorsPerPage && (
            <div className="csv-error-pages">
              <span aria-live="polite">{start + 1}–{end} of {errors.length} errors</span>
              <Button type="button" size="sm" variant="secondary" disabled={!start}
                onClick={() => setStart(start - errorsPerPage)}>Previous</Button>
              <Button type="button" size="sm" variant="secondary" disabled={end === errors.length}
                onClick={() => setStart(end)}>Next</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function CsvImportBox({
  title,
  description,
  templateName,
  templateCsv,
  busy,
  result,
  onImport,
}: {
  title: string;
  description?: string;
  templateName: string;
  templateCsv: string;
  busy: boolean;
  result: CsvImportResult | null;
  onImport: (csv: string) => void | Promise<void>;
}) {
  const [phase, setPhase] = useState<"reading" | "importing" | null>(null);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  // Callers keep their last successful result even when a later import fails.
  const [previousResult, setPreviousResult] = useState<CsvImportResult | null>(null);
  const pending = phase !== null || busy;
  const progress = phase === "reading" ? "Reading CSV…" : "Importing…";

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob([templateCsv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = templateName;
    link.click();
    URL.revokeObjectURL(url);
  };

  const importFile = async (file?: File) => {
    if (!file || pending) return;
    setFileName(file.name);
    setPreviousResult(result);
    setError("");
    if (!/\.csv$/i.test(file.name) && file.type !== "text/csv") {
      setError("Choose a CSV file. In Excel, use Save As and select CSV.");
      return;
    }
    const limit = importCsvSchema.shape.csv.maxLength;
    const tooLarge = "This CSV is too large. Split it into smaller files and keep the header in each one.";
    // UTF-8 needs at most three bytes per UTF-16 unit, plus an optional BOM.
    if (limit && file.size > limit * 3 + 3) {
      setError(tooLarge);
      return;
    }
    setPhase("reading");
    let csv: string;
    try {
      csv = await decodeCsvFile(file);
    } catch {
      setPhase(null);
      setError("Couldn’t read the file. Check that it’s available on this computer and choose it again.");
      return;
    }
    const empty = !csv.trim();
    if (empty || (limit && csv.length > limit)) {
      setError(empty ? "This CSV is empty. Add rows below the template header and try again." : tooLarge);
      setPhase(null);
      return;
    }
    setPhase("importing");
    try {
      await onImport(csv);
    } catch {
      setError("Couldn’t import this CSV. Check the column names against the template and try again.");
    } finally {
      setPhase(null);
    }
  };

  return (
    <section className="csv-import-box" aria-label={title}>
      <div className="csv-import-copy">
        <strong>{title}</strong>
        <span>{description ?? "Choosing a CSV imports the rows immediately."}</span>
      </div>
      <div className="csv-import-actions">
        <label className="csv-file-button">
          {pending ? <LoaderCircle size={15} className="motion-safe:animate-spin" aria-hidden /> : <FileUp size={15} aria-hidden />}
          {pending ? progress : "Choose CSV"}
          <input
            aria-label={`Choose CSV for ${title}`}
            type="file"
            accept=".csv,text/csv"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              void importFile(file);
            }}
            disabled={pending}
          />
        </label>
        <Button type="button" variant="secondary" onClick={downloadTemplate} aria-label={`Download template for ${title}`}>
          <Download size={15} aria-hidden />
          Download template
        </Button>
      </div>
      {fileName && <span className="csv-file-name" role="status">{pending && <span className="sr-only">{progress} </span>}{fileName}</span>}
      {error && <Notice variant="error">{error}</Notice>}
      {!pending && !error && result && result !== previousResult && <ImportSummary result={result} />}
    </section>
  );
}
