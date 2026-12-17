import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { defaultTallySaleLedgerName, tallyExportSettingsSchema } from "@gaurav-pos/shared";
import { FileArchive, FileCode2, Save, ChartNoAxesCombined } from "lucide-react";

import { hubApi, type RangeReportDetail, type TallyExportSettings } from "../../hub-api.js";
import { SalesProjection } from "./sales-projection.js";
import { triggerDownload } from "../../lib/download.js";

type RangeExportKind = "csv" | "tally";
type TallyTextField = keyof Omit<TallyExportSettings, "saleLedgerNames">;

const ledgerFields: Array<[TallyTextField, string]> = [
  ["voucherTypeName", "Voucher type"],
  ["cashLedgerName", "Cash ledger"],
  ["upiLedgerName", "UPI ledger"],
  ["cardLedgerName", "Card ledger"],
  ["onlineLedgerName", "Online ledger"],
  ["discountLedgerName", "Discount ledger"],
  ["tipLedgerName", "Tip ledger"],
];

type RangeReportExportsProps = {
  report: RangeReportDetail;
  rangeFrom: string;
  rangeTo: string;
  rangeRequest: { from: string; to: string };
  rangeIsFetching: boolean;
};

export function RangeReportExports({ report, rangeFrom, rangeTo, rangeRequest, rangeIsFetching }: RangeReportExportsProps) {
  const queryClient = useQueryClient();
  const [projecting, setProjecting] = useState(false);
  const [exportBusy, setExportBusy] = useState<RangeExportKind | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [downloadName, setDownloadName] = useState("");
  const [draft, setDraft] = useState<TallyExportSettings | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [settingsSaved, setSettingsSaved] = useState(false);
  const [tallySettingsSaving, setTallySettingsSaving] = useState(false);
  const tallyExportSettings = useQuery({
    queryKey: ["tallyExportSettings"],
    queryFn: hubApi.tallyExportSettings,
  });

  const savedSettings = tallyExportSettings.data
    ? mergeTallySettingsWithGroups(tallyExportSettings.data, report.groupSummaries)
    : null;
  const tallySettingsDraft = draft ?? savedSettings;
  const tallySettingsTouched = Boolean(draft && JSON.stringify(draft) !== JSON.stringify(savedSettings));
  const validation = tallyExportSettingsSchema.safeParse(tallySettingsDraft);
  const ledgerInvalid = (name: string) => !name.trim() || name.trim().length > 120;
  const rangeHasPendingChanges = rangeFrom !== rangeRequest.from || rangeTo !== rangeRequest.to;
  const exportBlockedReason = getRangeExportBlockedReason(report, rangeHasPendingChanges, rangeIsFetching);
  const tallyBlockedReason = tallySettingsTouched ? "Save Tally settings before Tally export." : exportBlockedReason;
  const csvExportDisabled = Boolean(exportBlockedReason) || Boolean(exportBusy);
  const tallyExportDisabled = Boolean(tallyBlockedReason) || Boolean(exportBusy) || tallySettingsSaving;
  const saleGroups = uniqueSaleGroups(report.groupSummaries);

  const downloadRangeExport = async (kind: RangeExportKind) => {
    if ((kind === "csv" && csvExportDisabled) || (kind === "tally" && tallyExportDisabled)) return;
    setDownloadName("");
    setExportBusy(kind);
    setExportError(null);
    try {
      const file = kind === "csv"
        ? await hubApi.rangeReportCsv(rangeRequest.from, rangeRequest.to)
        : await hubApi.rangeReportTally(rangeRequest.from, rangeRequest.to);
      triggerDownload(file);
      setDownloadName(file.fileName);
    } catch (error) {
      setExportError(messageFromError(error));
    } finally {
      setExportBusy(null);
    }
  };

  const updateTallySettingsDraft = (settings: TallyExportSettings) => {
    setDraft(settings);
    setSettingsSaved(false);
    setSettingsError(null);
  };

  const updateTallyField = (field: TallyTextField, value: string) => {
    if (!tallySettingsDraft) return;
    updateTallySettingsDraft({ ...tallySettingsDraft, [field]: value });
  };

  const updateSaleLedger = (saleGroupId: string, value: string) => {
    if (!tallySettingsDraft) return;
    updateTallySettingsDraft({
      ...tallySettingsDraft,
      saleLedgerNames: { ...tallySettingsDraft.saleLedgerNames, [saleGroupId]: value },
    });
  };

  const saveTallySettings = async () => {
    if (!validation.success || !tallySettingsTouched || tallySettingsSaving) return;
    setTallySettingsSaving(true);
    setSettingsError(null);
    try {
      const saved = await hubApi.updateTallyExportSettings(validation.data);
      queryClient.setQueryData(["tallyExportSettings"], saved);
      setDraft(null);
      setSettingsSaved(true);
    } catch (error) {
      setSettingsError(error instanceof Error ? error.message : "Could not save the Tally settings.");
    } finally {
      setTallySettingsSaving(false);
    }
  };

  if (projecting) {
    return (
      <SalesProjection
        key={`${rangeRequest.from}-${rangeRequest.to}-${report.finalSalesPaise}`}
        report={report}
        blockedReason={exportBlockedReason}
        onBack={() => setProjecting(false)}
      />
    );
  }

  return (
    <>
      <div className="range-export-bar">
        <div className="range-export-copy">
          <strong>Recorded sales</strong>
          <span>{rangeRequest.from} to {rangeRequest.to} · CSV archive or TallyPrime XML</span>
          {report.skippedDates.length ? <span>Skipped dates with no recorded POS activity · {report.skippedDates.join(", ")}</span> : null}
          {exportBlockedReason ? <em>{exportBlockedReason}</em> : null}
          {!exportBlockedReason && tallyBlockedReason ? <em>{tallyBlockedReason}</em> : null}
          {exportError ? <p role="alert" className="warning-text">{exportError}</p> : null}
          {downloadName ? <span role="status">Download requested for {downloadName}</span> : null}
        </div>
        <div className="range-export-actions" aria-label="Report export actions">
          <button type="button" className="secondary-button" onClick={() => setProjecting(true)} disabled={csvExportDisabled || tallySettingsSaving}>
            <ChartNoAxesCombined size={16} />
            Project sales
          </button>
          <button type="button" className="secondary-button" onClick={() => void downloadRangeExport("csv")} disabled={csvExportDisabled}>
            <FileArchive size={16} />
            {exportBusy === "csv" ? "Preparing CSV..." : "Download CSV"}
          </button>
          <button type="button" className="secondary-button" onClick={() => void downloadRangeExport("tally")} disabled={tallyExportDisabled}>
            <FileCode2 size={16} />
            {exportBusy === "tally" ? "Preparing Tally..." : "Download Tally"}
          </button>
        </div>
      </div>
      <details className="tally-settings-details">
        <summary>
          <span>Tally ledger settings</span>
          <small className={tallySettingsTouched ? "ledger-dirty" : undefined}>
            {tallySettingsTouched ? "Unsaved changes" : settingsSaved ? "Settings saved" : "Used by XML export"}
          </small>
        </summary>
        {tallyExportSettings.isLoading && !tallySettingsDraft ? (
          <p className="plain-state tally-settings-status">Loading ledger settings...</p>
        ) : tallySettingsDraft ? (
          <form
            className="tally-settings-body"
            onSubmit={(event) => {
              event.preventDefault();
              void saveTallySettings();
            }}
          >
            <fieldset className="tally-settings-grid" disabled={tallySettingsSaving}>
              <legend className="sr-only">Voucher and ledger names</legend>
              {ledgerFields.map(([field, label]) => (
                <label key={field}>
                  {label}
                  <input value={tallySettingsDraft[field]} maxLength={120}
                    aria-invalid={ledgerInvalid(tallySettingsDraft[field])}
                    onChange={(event) => updateTallyField(field, event.target.value)} />
                </label>
              ))}
              {saleGroups.map((group) => (
                <label key={group.saleGroupId}>
                  {group.name} sale ledger
                  <input
                    maxLength={120}
                    aria-invalid={ledgerInvalid(tallySettingsDraft.saleLedgerNames[group.saleGroupId] ?? defaultTallySaleLedgerName(group.name))}
                    value={tallySettingsDraft.saleLedgerNames[group.saleGroupId] ?? defaultTallySaleLedgerName(group.name)}
                    onChange={(event) => updateSaleLedger(group.saleGroupId, event.target.value)}
                  />
                </label>
              ))}
            </fieldset>
            {!validation.success ? <p role="alert" className="warning-text">Enter a name of 1 to 120 characters in every ledger field.</p> : null}
            {settingsError ? <p role="alert" className="warning-text">{settingsError}</p> : null}
            <div className="tally-settings-actions">
              <span>{saleGroups.length ? `${saleGroups.length} sale group${saleGroups.length === 1 ? "" : "s"} mapped` : "Sale ledgers use export defaults"}</span>
              {tallySettingsTouched ? <button type="button" className="secondary-inline" disabled={tallySettingsSaving}
                onClick={() => { setDraft(null); setSettingsError(null); }}>Discard changes</button> : null}
              <button type="submit" className="secondary-button" disabled={tallySettingsSaving || !validation.success || !tallySettingsTouched}>
                <Save size={16} />
                {tallySettingsSaving ? "Saving..." : "Save Tally settings"}
              </button>
            </div>
          </form>
        ) : (
          <div className="tally-settings-status">
            <p role="alert" className="warning-text">Ledger settings could not load.</p>
            <button type="button" className="secondary-button" disabled={tallyExportSettings.isFetching}
              onClick={() => void tallyExportSettings.refetch()}>Retry ledger settings</button>
          </div>
        )}
      </details>
    </>
  );
}

function getRangeExportBlockedReason(report: RangeReportDetail | undefined, hasPendingChanges: boolean, isFetching: boolean) {
  if (hasPendingChanges) return "Apply the selected dates before export.";
  if (isFetching) return "Report is refreshing.";
  if (!report) return "Load a finalized range before export.";
  if (report.missingDates.length || report.unfinalizedDates.length) return "Each recorded business day must be finalized before export.";
  if (!report.availableDays.length) return "No finalized reports in this date range.";
  return null;
}

function mergeTallySettingsWithGroups(settings: TallyExportSettings, groups: RangeReportDetail["groupSummaries"]) {
  const saleLedgerNames = { ...settings.saleLedgerNames };
  for (const group of groups) {
    if (!saleLedgerNames[group.saleGroupId]) saleLedgerNames[group.saleGroupId] = defaultTallySaleLedgerName(group.name);
  }
  return { ...settings, saleLedgerNames };
}

function uniqueSaleGroups(groups: RangeReportDetail["groupSummaries"]) {
  const seen = new Set<string>();
  return groups.filter((group) => {
    if (seen.has(group.saleGroupId)) return false;
    seen.add(group.saleGroupId);
    return true;
  });
}

function messageFromError(error: unknown) {
  return error instanceof Error ? error.message : "Report export failed.";
}
