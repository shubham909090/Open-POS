import type { KotType } from "@gaurav-pos/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Check, ChefHat, Clock3, ClipboardCheck, ListChecks, Timer } from "lucide-react";
import type { MutableRefObject } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { hubApi, type Bootstrap, type KdsTicket } from "../../hub-api.js";
import { type NoticeSetter, messageOf } from "../../lib/format.js";
import { useHubStore } from "../../store.js";
import { EmptyState } from "../ui/empty-state.js";

const stages = [
  { key: "all", label: "All", icon: ListChecks },
  { key: "queued", label: "Queued", icon: Clock3 },
  { key: "preparing", label: "Preparing", icon: ChefHat },
  { key: "ready", label: "Ready", icon: BellRing },
  { key: "changes", label: "Review", icon: ClipboardCheck },
] as const;
type Stage = typeof stages[number]["key"];

function ticketState(ticket: KdsTicket) {
  const cancellation = ticket.type === "cancelled" || ticket.type === "partial_cancel"
    || (ticket.items.some((item) => item.quantity_delta < 0) && ticket.items.every((item) => item.quantity_delta <= 0));
  const acknowledgeOnly = cancellation || ticket.items.every((item) => item.quantity_delta === 0);
  const stage = acknowledgeOnly ? "changes" : ticket.status === "ready" || ticket.status === "preparing" ? ticket.status : "queued";
  return { ticket, cancellation, acknowledgeOnly, stage } as const;
}

export function KitchenView({
  bootstrap,
  setNotice,
}: {
  bootstrap: Bootstrap;
  setNotice: NoticeSetter;
}) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Stage>("all");
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const selectedKdsUnitId = useHubStore((state) => state.selectedKdsUnitId);
  const setSelectedKdsUnitId = useHubStore((state) => state.setSelectedKdsUnitId);
  const knownTicketIdsRef = useRef<{ unitId: string; ids: Set<string>; initialized: boolean }>({ unitId: "", ids: new Set(), initialized: false });
  const audioContextRef = useRef<AudioContext | null>(null);
  const kdsEnabled = bootstrap.setup?.kdsEnabled ?? true;
  const activeUnits = useMemo(
    () => kdsEnabled ? bootstrap.productionUnits.filter((unit) => unit.active && unit.kds_enabled !== false && unit.kds_enabled !== 0) : [],
    [bootstrap.productionUnits, kdsEnabled]
  );
  const selectedUnitIsActive = activeUnits.some((unit) => unit.id === selectedKdsUnitId);
  const unitId = selectedUnitIsActive ? selectedKdsUnitId ?? "" : activeUnits[0]?.id ?? "";

  useEffect(() => {
    if (!kdsEnabled) {
      if (selectedKdsUnitId) setSelectedKdsUnitId("");
      return;
    }
    if (selectedKdsUnitId !== unitId) setSelectedKdsUnitId(unitId);
  }, [kdsEnabled, selectedKdsUnitId, setSelectedKdsUnitId, unitId]);

  const tickets = useQuery({
    queryKey: ["kds", unitId],
    queryFn: () => hubApi.kds(unitId),
    enabled: Boolean(unitId) && kdsEnabled,
  });

  useEffect(() => {
    const unlockAudio = () => {
      const AudioContextCtor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextCtor) return;
      const context = audioContextRef.current ?? new AudioContextCtor();
      audioContextRef.current = context;
      void context.resume().catch(() => undefined);
    };
    window.addEventListener("pointerdown", unlockAudio, { passive: true });
    window.addEventListener("keydown", unlockAudio);
    return () => {
      window.removeEventListener("pointerdown", unlockAudio);
      window.removeEventListener("keydown", unlockAudio);
      void audioContextRef.current?.close().catch(() => undefined);
      audioContextRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!kdsEnabled || !unitId) {
      knownTicketIdsRef.current = { unitId: "", ids: new Set(), initialized: false };
      return;
    }
    if (tickets.data === undefined) return;
    const nextTickets = tickets.data ?? [];
    const previous = knownTicketIdsRef.current.unitId === unitId ? knownTicketIdsRef.current.ids : new Set<string>();
    const initialized = knownTicketIdsRef.current.unitId === unitId && knownTicketIdsRef.current.initialized;
    const nextIds = new Set(nextTickets.map((ticket) => ticket.id));
    if (initialized && nextTickets.some((ticket) => !previous.has(ticket.id))) playKitchenChime(audioContextRef);
    knownTicketIdsRef.current = { unitId, ids: nextIds, initialized: Boolean(unitId) };
  }, [kdsEnabled, tickets.data, unitId]);

  useEffect(() => { setFilter("all"); }, [unitId]);
  const queue = kdsEnabled && unitId ? (tickets.data ?? []).map(ticketState) : [];
  const counts = { all: queue.length, queued: 0, preparing: 0, ready: 0, changes: 0 };
  for (const { stage } of queue) counts[stage]++;
  const visibleTickets = filter === "all" ? queue : queue.filter(({ stage }) => stage === filter);

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      hubApi.updateKotStatus(id, status),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["kds", unitId] });
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });

  return (
    <div className="kitchen-layout">
      <section className="panel">
        <div className="kitchen-toolbar">
          <div className="kitchen-station-picker">
            <label htmlFor="kitchen-station">Station</label>
            <select
              id="kitchen-station"
              value={unitId}
              onChange={(event) => setSelectedKdsUnitId(event.target.value)}
              disabled={!kdsEnabled || activeUnits.length === 0}
            >
              {activeUnits.length === 0 ? <option value="">{kdsEnabled ? "No kitchen" : "KDS off"}</option> : null}
              {activeUnits.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
            </select>
          </div>
          {unitId && tickets.data && (
            <div className="kitchen-filter" role="group" aria-label="Show tickets">
              {stages.map(({ key, label, icon: Icon }) => (
                <button
                  type="button"
                  key={key}
                  className={`stage-${key}`}
                  aria-pressed={key === filter}
                  aria-label={`${label} ${counts[key]}`}
                  onClick={() => setFilter(key)}
                >
                  <Icon size={15} aria-hidden="true" />
                  {label}
                  <b>{counts[key]}</b>
                </button>
              ))}
            </div>
          )}
        </div>
        {queue.length > 0 && (
          <div className="kitchen-queue-summary">
            <h2>Kitchen queue</h2>
            <span role="status">{filter !== "all" ? `${visibleTickets.length} of ` : ""}{queue.length} active ticket{queue.length === 1 ? "" : "s"}</span>
            {filter !== "all" && filter !== "changes" && counts.changes > 0 && (
              <button type="button" className="danger-link" onClick={() => setFilter("changes")}>
                {counts.changes} {counts.changes === 1 ? "ticket needs" : "tickets need"} review
              </button>
            )}
            {filter !== "all" && <button type="button" className="secondary-button" onClick={() => setFilter("all")}>Show all</button>}
          </div>
        )}
        {!kdsEnabled ? (
          <EmptyState
            title="KDS is off"
            description="Turn on Kitchen Display in Settings."
          />
        ) : null}
        {kdsEnabled && !unitId ? (
          <EmptyState
            title="No kitchen added"
            description="Add a kitchen or counter in Settings."
          />
        ) : null}
        {kdsEnabled && unitId && tickets.isLoading ? (
          <div className="kot-load-state" role="status">Loading kitchen tickets…</div>
        ) : null}
        {kdsEnabled && unitId && tickets.isError ? (
          <div className="kitchen-error" role="alert">
            <span>{messageOf(tickets.error)}</span>
            <button type="button" disabled={tickets.isFetching} onClick={() => void tickets.refetch()}>{tickets.isFetching ? "Retrying…" : "Retry"}</button>
          </div>
        ) : null}
        {kdsEnabled && unitId && !tickets.isLoading && !tickets.isError && visibleTickets.length === 0 ? (
          queue.length ? (
            <EmptyState title="No tickets in this view" description="Choose All to see the rest of the queue." />
          ) : (
            <EmptyState icon={<ClipboardCheck size={30} aria-hidden="true" />} title="All caught up" description="New kitchen tickets will appear here as orders are sent." />
          )
        ) : null}
        <div className="kot-grid">
          {visibleTickets.map(({ ticket, cancellation, acknowledgeOnly }) => {
            const kind = ticket.type ? ticketLabels[ticket.type] : cancellation ? "Items cancelled" : "Kitchen ticket";
            const primaryStatus = ticket.status === "ready" ? "served" : ticket.status === "queued" ? "preparing" : "ready";
            const createdMs = ticket.created_at ? Date.parse(ticket.created_at) : NaN;
            const ageMinutes = Number.isFinite(createdMs) ? Math.max(0, Math.floor((now - createdMs) / 60_000)) : null;
            const age = ageMinutes === null ? null : ageMinutes < 60 ? `${ageMinutes}m` : `${Math.floor(ageMinutes / 60)}h ${ageMinutes % 60}m`;
            return <article key={ticket.id} className={`kot-card status-${ticket.status}${cancellation ? " cancellation" : ""}${acknowledgeOnly ? " acknowledge-only" : ""}`}>

              <header>
                <div className="kot-ticket-id">
                  <strong className="kot-table-name">{ticket.table_name}</strong>
                  <span>#{ticket.sequence}</span>
                </div>
                {age && <time className="kot-age" dateTime={ticket.created_at} title={ticket.created_at}><Timer size={15} aria-hidden="true" /> {ageMinutes === 0 ? "Just now" : `${age} ago`}</time>}
                <div className="kot-ticket-kind">
                  <span className={`kot-status status-${ticket.status}`}>{acknowledgeOnly ? "Needs acknowledgment" : ticket.status}</span>
                  {ticket.type !== "new" && <strong>{kind}</strong>}
                </div>
              </header>
              <ul>
                {ticket.note ? <li className="kot-note">Note: {ticket.note}</li> : null}
                {ticket.items.map((item, index) => (
                  <li key={`${item.name_snapshot}-${index}`} className={`kot-change-row${item.quantity_delta < 0 ? " removal" : ticket.type !== "new" && item.quantity_delta > 0 ? " addition" : ""}`}>
                    <span className="kot-item-change">{item.quantity_delta < 0 ? `−${Math.abs(item.quantity_delta)} ×` : item.quantity_delta === 0 ? item.note_snapshot ? "Note updated" : "Note cleared" : ticket.type === "new" ? `${item.quantity_delta} ×` : `+${item.quantity_delta} ×`}</span>
                    <div><span>{item.name_snapshot}</span>{item.note_snapshot ? <small className="kot-note">{item.note_snapshot}</small> : null}</div>
                  </li>
                ))}
              </ul>
              <footer>
                {acknowledgeOnly ? <button type="button" className="kot-acknowledge-button" aria-label={`Acknowledge ticket ${ticket.sequence}${cancellation ? " cancellation" : " changes"}`} disabled={ticket.status === "served" || statusMutation.isPending} onClick={() => statusMutation.mutate({ id: ticket.id, status: "served" })}>{statusMutation.isPending && statusMutation.variables?.id === ticket.id ? "Saving…" : "Acknowledge"}</button> : ["preparing", "ready", "served"].map((status) => (
                  <button
                    key={status}
                    type="button"
                    className={`kot-status-button ${status}${status === primaryStatus ? " kot-next-action" : ""}`}
                    aria-label={`Mark ticket ${ticket.sequence} ${status}`}
                    aria-pressed={ticket.status === status}
                    disabled={
                      ticket.status === status || statusMutation.isPending
                    }
                    onClick={() =>
                      statusMutation.mutate({ id: ticket.id, status })
                    }
                  >
                    {status === primaryStatus && <Check size={15} aria-hidden="true" />}
                    {statusMutation.isPending && statusMutation.variables?.id === ticket.id && statusMutation.variables.status === status ? "Saving…" : status === "preparing" ? "Start" : status === "ready" ? "Ready" : "Served"}
                  </button>
                ))}
              </footer>
            </article>;
          })}
        </div>
      </section>
    </div>
  );
}

function playKitchenChime(audioContextRef: MutableRefObject<AudioContext | null>) {
  try {
    const AudioContextCtor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) return;
    const context = audioContextRef.current ?? new AudioContextCtor();
    audioContextRef.current = context;
    const ring = () => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = 880;
      gain.gain.setValueAtTime(0.001, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.16, context.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.22);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + 0.24);
    };
    if (context.state === "suspended") {
      void context.resume().then(ring).catch(() => undefined);
      return;
    }
    ring();
  } catch {
    // Browsers may block audio until a user gesture; the next kitchen interaction can unlock it.
  }
}

const ticketLabels: Record<KotType, string> = {
  new: "New order", modified: "Modified order", partial_cancel: "Items cancelled",
  cancelled: "Order cancelled", table_shifted: "Table moved", reprint: "Reprint",
};
