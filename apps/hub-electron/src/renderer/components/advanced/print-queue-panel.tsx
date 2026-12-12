import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatPosDateTime } from "@gaurav-pos/shared";
import { CircleAlert, ListFilter, Printer, ReceiptText, Search, Settings2 } from "lucide-react";
import { useContext, useState } from "react";
import { hubApi, type BillPrinterSlot, type Bootstrap } from "../../hub-api.js";
import { messageOf, type NoticeSetter } from "../../lib/format.js";
import { isWaitingForPrint, needsPrintReview, printQueueCounts } from "../../lib/print-queue.js";
import { openHubSection } from "../setup/settings-workspace.js";
import { SettingsPageActiveContext } from "../setup/setup-card.js";
import { AlertDialog } from "../ui/alert-dialog.js";
import { Button } from "../ui/button.js";
import { Dialog } from "../ui/dialog.js";
import { EmptyState } from "../ui/empty-state.js";

type Job = Bootstrap["printJobs"][number];
const filters = {
  all: "Recent",
  failed: "Failed",
  active: "In queue",
  printed: "Completed",
};
type Filter = keyof typeof filters;
const PAGE_SIZE = 50;

function jobLabel(job: Job) {
  const number = job.bill_number ?? job.ticket_sequence;
  const isTest = job.target_id === "test-bill" || job.target_id === "test-kot";
  return [
    isTest ? "Test " : "",
    job.target_type,
    number != null ? ` #${number}` : "",
    job.table_name ? ` · ${job.table_name}` : "",
  ].join("");
}

function destination(job: Pick<Job, "printer_name" | "printer_host" | "printer_port">) {
  if (job.printer_name) return job.printer_name;
  if (!job.printer_host) return "No printer saved";
  return job.printer_port ? `${job.printer_host}:${job.printer_port}` : job.printer_host;
}

function matches(job: Job, filter: Filter) {
  if (filter === "active") return isWaitingForPrint(job);
  if (filter === "failed") return needsPrintReview(job);
  return filter === "all" || job.status === "printed" || job.status === "resolved";
}

export function PrintQueuePanel({ bootstrap, setNotice }: { bootstrap: Bootstrap; setNotice: NoticeSetter }) {
  const queryClient = useQueryClient();
  const active = useContext(SettingsPageActiveContext);
  const counts = printQueueCounts(bootstrap);
  const [filter, setFilter] = useState<Filter>(() =>
    counts.failed > bootstrap.printJobs.filter(needsPrintReview).length ? "failed" : "all"
  );
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [review, setReview] = useState<Job | null>(null);
  const [handled, setHandled] = useState<Job | null>(null);
  const live = bootstrap.setup?.printerOutputMode === "live";
  const recent = bootstrap.printJobs;
  const latestMatches = recent.filter((job) => matches(job, filter));
  const backlog = (filter === "failed" || filter === "active") && counts[filter] > latestMatches.length ? filter : null;
  const pageCount = backlog ? Math.ceil(counts[backlog] / PAGE_SIZE) : 1;
  const currentPage = Math.min(page, pageCount - 1);
  const older = useQuery({
    queryKey: ["bootstrap", "print-queue", backlog, currentPage],
    queryFn: () => backlog ? hubApi.queuedPrintJobs(backlog, PAGE_SIZE, currentPage * PAGE_SIZE) : [],
    enabled: active && Boolean(backlog),
    retry: false,
  });
  const jobs = backlog ? older.data ?? [] : latestMatches;
  const stations = new Map(bootstrap.productionUnits?.map((unit) => [unit.id, unit]));
  const stationFor = (job: Job) => job.production_unit_id ? stations.get(job.production_unit_id) : undefined;
  const needle = search.trim().toLowerCase();
  const visible = jobs.filter((job) => !needle ||
    [jobLabel(job), destination(job), stationFor(job)?.name, job.last_error]
      .some((text) => text?.toLowerCase().includes(needle))
  );
  const resolve = useMutation({
    mutationFn: (job: Job) => {
      if (!job.updated_at) throw new Error("Refresh the queue and review the job again.");
      return hubApi.resolvePrintJob(job.id, job.updated_at);
    },
    onSuccess: () => setNotice({ tone: "good", text: "Marked as handled. No copy was sent." }),
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["bootstrap"] }),
  });
  const prints = useMutation({
    mutationFn: hubApi.processPrints,
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      setNotice({
        tone: result.failed ? "bad" : "good",
        text: result.printed || result.failed
          ? `${live ? "Sent" : "Logged in test mode"} ${result.printed} · ${result.failed} failed.`
          : "No jobs are waiting.",
      });
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });

  return (
    <section className="panel queue-panel" aria-label="Recent print jobs">
      <header className="queue-actions">
        <span className={`record-status ${live ? "active" : "warning"}`}>
          {live ? "Live printing" : "Test mode · jobs are logged without printing"}
        </span>
        <Button type="button" variant="secondary" onClick={() => openHubSection("printers")}>
          <Settings2 size={16} aria-hidden="true" /> Printers &amp; receipts
        </Button>
        <Button type="button" disabled={prints.isPending || !counts.pending} onClick={() => prints.mutate()} aria-describedby="queue-scope">
          <Printer size={16} aria-hidden="true" /> {prints.isPending ? "Processing…" : `Run waiting jobs (${counts.pending})`}
        </Button>
      </header>
      <p className="queue-scope" id="queue-scope">
        Each run processes up to 10 waiting jobs across all printers. Review failed or interrupted jobs individually.
        {live ? " Check for a paper copy before retrying." : " Switch to live printing to retry."}
      </p>
      {!recent.length && !counts.failed && !counts.active ? (
        <EmptyState
          icon={<Printer size={22} />}
          title="No print jobs yet"
          description="Send a test from Printers & receipts to check the connection."
        />
      ) : (
        <>
          <div className="queue-filters" role="group" aria-label="Filter recent print jobs">
            {(Object.keys(filters) as Filter[]).map((key) => {
              const count = key === "failed" || key === "active" ? counts[key] : recent.filter((job) => matches(job, key)).length;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={filter === key}
                  onClick={() => { setFilter(key); setPage(0); }}
                  className={key === "failed" && count ? "has-failures" : ""}
                >
                  {filters[key]} <b>{count}</b>
                </button>
              );
            })}
          </div>
          <div className="queue-tools">
            <label>
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                aria-label={backlog ? "Search this page of print jobs" : "Search recent print jobs"}
                placeholder={pageCount > 1 ? "Search this page" : "Bill, table, station or printer IP"}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <span role="status">{backlog && older.isPending ? "Loading jobs…" : `Showing ${visible.length} of ${jobs.length} ${backlog ? "on this page" : jobs.length === 1 ? "recent job" : "recent jobs"}`}</span>
            {pageCount > 1 && <>
              <Button type="button" size="sm" variant="secondary" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Previous</Button>
              <span>{currentPage + 1} / {pageCount}</span>
              <Button type="button" size="sm" variant="secondary" disabled={currentPage + 1 === pageCount} onClick={() => setPage(currentPage + 1)}>Next</Button>
            </>}
          </div>
          {backlog && older.isError ? (
            <EmptyState title="Couldn’t load the queue" description={messageOf(older.error)}
              action={<Button variant="secondary" onClick={() => void older.refetch()}>Try again</Button>} />
          ) : backlog && older.isPending ? null : !visible.length ? (
            <EmptyState
              icon={<ListFilter size={18} />}
              title={backlog ? "No matches on this page" : "No recent jobs match"}
              action={<Button type="button" variant="secondary" onClick={() => { setSearch(""); setFilter("all"); }}>Clear filters</Button>}
            />
          ) : (
            <div className="queue-list">
              {visible.map((job) => {
                const failed = needsPrintReview(job);
                const complete = job.status === "printed" || job.status === "resolved";
                const Icon = failed ? CircleAlert : ReceiptText;
                const station = stationFor(job);
                const routeChanged = station && (failed || job.status === "pending") && destination(station) !== destination(job);
                return (
                  <article key={job.id} className={`queue-job${failed ? " failed" : ""}`}>
                    <Icon size={17} className="queue-job-icon" aria-hidden="true" />
                    <div className="queue-description">
                      <strong>{jobLabel(job)}{job.printer_name ? <> <small>· {job.printer_name}</small></> : null}</strong>
                      {station || !job.printer_name ? (
                        <span>{[station?.name, !job.printer_name ? destination(job) : null].filter(Boolean).join(" · ")}</span>
                      ) : null}
                      {routeChanged ? (
                        <p>Station changed to {destination(station)}. This job still uses its original destination.</p>
                      ) : null}
                      {job.last_error && !complete ? <p>{job.last_error}</p> : null}
                      {job.status === "failed" && job.attempts >= 5 ? <p>Retry limit reached. Check the printer before reprinting.</p> : null}
                      {failed && job.updated_at && (
                        <div className="queue-job-actions">
                          {live && <Button size="sm" variant="secondary" disabled={prints.isPending || resolve.isPending}
                            onClick={() => setReview(job)} aria-label={`Review retry for ${jobLabel(job)}`}>
                            Review retry
                          </Button>}
                          <Button size="sm" variant="ghost" disabled={resolve.isPending}
                            onClick={() => setHandled(job)} aria-label={`Mark ${jobLabel(job)} handled`}>Mark handled</Button>
                        </div>
                      )}
                    </div>
                    <time dateTime={job.created_at}>{formatPosDateTime(job.created_at)}</time>
                    <span>{job.attempts} attempt{job.attempts === 1 ? "" : "s"}</span>
                    <span className={`record-status ${failed ? "danger" : complete ? "active" : "warning"}`}>
                      {job.status === "resolved" ? "Handled" : complete ? "Completed" : job.status}
                    </span>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
      {review && <RetryDialog job={review} station={stationFor(review)} setNotice={setNotice} onClose={() => setReview(null)} />}
      {handled && <AlertDialog open onOpenChange={(open) => { if (!open) setHandled(null); }}
        title={`Mark ${jobLabel(handled)} handled?`}
        description={`Check the copy from ${destination(handled)} first. This closes the print job without sending another copy. The order and payment stay unchanged.`}
        confirm="Mark handled" confirmVariant="default" onConfirm={() => resolve.mutate(handled)} />}
    </section>
  );
}

function RetryDialog({ job, station: initialStation, setNotice, onClose }: {
  job: Job;
  station?: Bootstrap["productionUnits"][number];
  setNotice: NoticeSetter;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const bill = job.target_type === "BILL";
  // Keep the reviewed destination stable while the hub refreshes its settings.
  // The server rejects the retry if the saved route has since changed.
  const [station] = useState(initialStation);
  const [choice, setChoice] = useState<{ slot: BillPrinterSlot; address: string }>();
  const slot = choice?.slot;
  const profiles = useQuery({ queryKey: ["bill-printers"], queryFn: hubApi.billPrinters, enabled: bill });
  const billTarget = (key: BillPrinterSlot) => {
    const profile = profiles.data?.[key];
    if (!profile?.configured) return "";
    return profile.printerMode === "system" ? profile.printerName ?? "" : `${profile.printerHost}:${profile.printerPort ?? 9100}`;
  };
  const changed = choice && choice.address !== billTarget(choice.slot);
  const next = bill ? choice?.address : station?.active && (station.printer_name || station.printer_host) ? destination(station) : "";
  const retry = useMutation({
    mutationFn: () => {
      if (!job.updated_at || !next) throw new Error("Choose a saved printer.");
      return hubApi.recoverPrintJob(job.id, { printerSlot: slot, updatedAt: job.updated_at, destination: next });
    },
    onSuccess: (result) => {
      onClose();
      setNotice(result.printed
        ? { tone: "good", text: `${jobLabel(job)} sent to ${next}.` }
        : { tone: "bad", text: result.error ?? "The job could not be sent. Check the print queue." });
    },
    onSettled: () => client.invalidateQueries({ queryKey: ["bootstrap"] }),
  });

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !retry.isPending) onClose(); }} title={`Retry ${jobLabel(job)}`}>
      <div className="retry-review">
        <p>Failed at <strong>{destination(job)}</strong></p>
        {bill ? (
          <label>Send this copy to
            <select data-autofocus value={changed ? "" : slot ?? ""} disabled={retry.isPending} onChange={(event) => {
              const value = event.target.value;
              setChoice(value === "default" || value === "alternate" ? { slot: value, address: billTarget(value) } : undefined);
            }}>
              <option value="">Choose a saved bill printer</option>
              {(["default", "alternate"] as const).map((key) => billTarget(key) && (
                <option key={key} value={key}>{profiles.data?.[key].label} · {billTarget(key)}</option>
              ))}
            </select>
          </label>
        ) : next ? <p>Current printer for {station?.name} <strong>{next}</strong></p> : null}
        {changed && <p role="alert">The saved printer changed. Choose a destination again.</p>}
        {(bill ? !profiles.isPending && !billTarget("default") && !billTarget("alternate") : !next) &&
          <p role="alert">No saved destination available. Check Printers &amp; receipts.</p>}
        <p className="retry-warning">Check for an existing paper copy first. This sends the original ticket immediately and saves this destination for any further retries.</p>
        {retry.isError && <p role="alert">{messageOf(retry.error)}</p>}
        <div className="form-actions">
          <Button type="button" variant="secondary" disabled={retry.isPending} onClick={onClose}>Cancel</Button>
          <Button type="button" disabled={!next || changed || retry.isPending || retry.isError} onClick={() => retry.mutate()}>
            {retry.isPending ? "Sending…" : "Print this job"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
