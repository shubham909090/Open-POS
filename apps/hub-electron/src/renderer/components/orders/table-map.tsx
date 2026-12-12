import { formatInr, getTableDisplayState, tableDisplayClass, tableDisplayLabel, type TableDisplayState } from "@gaurav-pos/shared";
import { ArrowRight, Clock3, Layers3, Plus, ReceiptText, Search, X } from "lucide-react";
import { memo, useRef, useState } from "react";
import type { Bootstrap, Table } from "../../hub-api.js";
import { sortTables } from "../../lib/table-order.js";
import { useHubStore, type OrderPanel } from "../../store.js";
import { EmptyState } from "../ui/empty-state.js";

const LONG_RUNNING_TABLE_MINUTES = 180;
const floorFilters = [
  { value: "all", label: "All" },
  { value: "running", label: "Running" },
  { value: "billed", label: "Billed" },
  { value: "free", label: "Free" },
  { value: "draft", label: "Unsent" },
] as const;
type FloorFilter = typeof floorFilters[number]["value"];
type OpenTable = (tableId: string, panel: OrderPanel) => void;

export const TableMap = memo(function TableMap({
  bootstrap, nowMs, onOpen,
}: {
  bootstrap: Bootstrap;
  nowMs: number;
  onOpen: OpenTable;
}) {
  const drafts = useHubStore((state) => state.drafts);
  const tableOrderMode = useHubStore((state) => state.tableOrderMode);
  const selectedTableId = useHubStore((state) => state.selectedTableId);
  const [filter, setFilter] = useState<FloorFilter>("all");
  const [query, setQuery] = useState("");
  const searchField = useRef<HTMLInputElement>(null);
  const search = query.trim().toLowerCase();
  const counts = { all: 0, running: 0, billed: 0, free: 0, draft: 0 };
  let onTablesPaise = 0;
  const floors = bootstrap.floors.filter((floor) => floor.active).map((floor) => {
    let freeCount = 0;
    const tables = sortTables(bootstrap.tables.filter((table) => table.active && table.floor_id === floor.id), tableOrderMode);
    const visible = tables.flatMap((table) => {
      const state = getTableDisplayState(table);
      const draft = Object.values(drafts[table.id] ?? {});
      const draftQty = draft.reduce((total, item) => total + item.quantity, 0);
      const group = state === "free" && !draftQty ? "free" : state === "bill_printed" ? "billed" : "running";
      // A free table with unsent items is already in use on this hub.
      if (group === "free") freeCount++;
      if (table.current_order_id && state !== "free") onTablesPaise += table.current_order_total_paise;
      if (search && !`${floor.name} ${table.name}`.toLowerCase().includes(search)) return [];
      counts.all++;
      counts[group]++;
      if (draftQty) counts.draft++;
      if (filter === "draft" ? !draftQty : filter !== "all" && group !== filter) return [];
      const draftTotal = draft.reduce((total, item) => total + item.pricePaise * item.quantity, 0);
      return [{ table, state, draftQty, draftTotal }];
    });
    return { floor, total: tables.length, freeCount, visible };
  });
  const visibleTables = floors.flatMap(({ visible }) => visible);
  const exactMatches = visibleTables.filter(({ table }) => table.name.toLowerCase() === search);
  const quickOpen = search && (exactMatches.length === 1 || visibleTables.length === 1)
    ? (exactMatches[0] ?? visibleTables[0])?.table : undefined;
  const noTables = !floors.some(({ total }) => total > 0);

  return (
    <>
      <div className="floor-toolbar">
        <div className="floor-filter" role="group" aria-label="Show tables">
          {floorFilters.map(({ value, label }) => value === "draft" && !counts.draft && filter !== "draft" ? null : (
            <button
              key={value}
              type="button"
              className={`floor-filter-chip ${value}${filter === value ? " active" : ""}`}
              aria-pressed={filter === value}
              aria-label={`${label} ${counts[value]}`}
              onClick={() => setFilter(value)}
            >
              <span>{label}</span>
              <b>{counts[value]}</b>
            </button>
          ))}
        </div>
        <div className="floor-search">
          <Search size={16} aria-hidden="true" />
          <input
            ref={searchField}
            value={query}
            aria-label="Find table or floor"
            placeholder="Find table or floor"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape") setQuery("");
              if (event.key === "Enter" && quickOpen) onOpen(quickOpen.id, "new");
            }}
          />
          {query && <button type="button" onClick={() => { setQuery(""); searchField.current?.focus(); }} aria-label="Clear table search"><X size={15} /></button>}
        </div>
        <p className="floor-open-value" aria-label={`Open on tables ${formatInr(onTablesPaise)}`}>
          <span>Open on tables</span>
          <strong>{formatInr(onTablesPaise)}</strong>
        </p>
      </div>
      {search && visibleTables.length > 0 && (
        <div className="floor-search-hint" role="status">
          {visibleTables.length} {visibleTables.length === 1 ? "table" : "tables"} found
          {quickOpen && <span><kbd>Enter</kbd> Open {quickOpen.name} <ArrowRight size={13} aria-hidden="true" /></span>}
        </div>
      )}
      <div className="floor-table-list">
        {floors.map(({ floor, total, freeCount, visible }) => visible.length > 0 && (
          <section className="floor-group" key={floor.id} aria-labelledby={`floor-${floor.id}`}>
            <header className="floor-group-header">
              <Layers3 size={17} aria-hidden="true" />
              <h3 id={`floor-${floor.id}`}>{floor.name}</h3>
              <span>{freeCount} free of {total}</span>
            </header>
            <div className="table-list">
              {visible.map((tile) => (
                <TableTile key={tile.table.id} {...tile} nowMs={nowMs} selected={selectedTableId === tile.table.id} onOpen={onOpen} />
              ))}
            </div>
          </section>
        ))}
        {noTables ? <EmptyState title="Add a table first" description="Add an active table in Settings to start taking orders." /> : null}
        {!noTables && !visibleTables.length && (
          <EmptyState
            className="floor-filter-empty"
            title={search ? "No matching tables" : filter === "draft" ? "No unsent items" : `No ${filter} tables right now`}
            action={<button type="button" className="secondary-button" onClick={() => { setQuery(""); setFilter("all"); }}>Show all tables</button>}
          />
        )}
      </div>
    </>
  );
});

function TableTile({ table, state, draftQty, draftTotal, nowMs, selected, onOpen }: {
  table: Table;
  state: TableDisplayState;
  draftQty: number;
  draftTotal: number;
  nowMs: number;
  selected: boolean;
  onOpen: OpenTable;
}) {
  const draftOnly = state === "free" && draftQty > 0;
  const hasOrder = Boolean(table.current_order_id) && state !== "free";
  const live = state !== "free" || draftOnly;
  const duration = formatTableDuration(table, nowMs);
  const billed = state === "bill_printed";
  const longRunning = state === "running" && tableMinutes(table, nowMs) >= LONG_RUNNING_TABLE_MINUTES;
  const tileClass = [
    "table-tile",
    draftOnly ? "draft-warning" : tableDisplayClass(state),
    live && "live",
    longRunning && "long-running",
    selected && "active",
  ].filter(Boolean).join(" ");
  const label = [
    `Open table ${table.name}`,
    !draftOnly && !(billed && duration) && tableDisplayLabel(state),
    draftQty && `${draftQty} unsent ${draftQty === 1 ? "item" : "items"}`,
    duration && (billed ? duration : `open for ${duration}`),
  ].filter(Boolean).join(", ");

  return (
    <article className={tileClass}>
      <button type="button" className="table-tile-main" aria-label={label} onClick={() => onOpen(table.id, "new")}>
        <span className="table-tile-topline">
          <strong className="table-tile-name" title={table.name}>{table.name}</strong>
          {duration ? (
            <span className="table-tile-duration" title={duration} aria-hidden="true">
              <Clock3 size={12} />
              <span>{billed ? duration.replace(/^Billed /, "").replace(/(\d+)h \d+m/, "$1h") : duration}</span>
            </span>
          ) : !live ? <Plus size={16} aria-hidden="true" /> : null}
        </span>
        {live && (
          <span className="table-tile-meta">
            <span className="table-tile-state">
              {draftOnly ? `Draft ${draftQty} ${draftQty === 1 ? "item" : "items"}` : tableDisplayLabel(state)}
            </span>
            {hasOrder && draftQty > 0 && <span className="table-unsent" title={`${draftQty} unsent`}>+{draftQty}</span>}
            {(hasOrder || draftOnly) && <b className="table-tile-total">{formatInr(draftOnly ? draftTotal : table.current_order_total_paise).replace(/\.00$/, "")}</b>}
          </span>
        )}
        {draftOnly && <span className="table-unsent">Unsent</span>}
      </button>
      {hasOrder && (
        <div className="table-tile-actions" aria-label={`${table.name} shortcuts`}>
          <button type="button" className="table-tile-shortcut" onClick={() => onOpen(table.id, "sent")}>
            Sent {table.sent_item_count}
          </button>
          <button type="button" className="table-tile-shortcut primary" onClick={() => onOpen(table.id, "bill")}>
            <ReceiptText size={13} aria-hidden="true" /> Bill
          </button>
        </div>
      )}
    </article>
  );
}

function tableMinutes(table: Pick<Bootstrap["tables"][number], "occupied_at">, nowMs: number): number {
  if (!table.occupied_at) return 0;
  const startMs = new Date(table.occupied_at).getTime();
  return Number.isFinite(startMs) ? Math.max(0, Math.floor((nowMs - startMs) / 60_000)) : 0;
}

export function formatTableDuration(table: Pick<Bootstrap["tables"][number], "occupied_at" | "timer_ended_at" | "status">, nowMs = Date.now()): string | null {
  const billed = getTableDisplayState(table) === "bill_printed";
  const timestamp = billed ? table.timer_ended_at : table.occupied_at;
  if (!timestamp) return null;
  const startMs = new Date(timestamp).getTime();
  if (!Number.isFinite(startMs)) return null;
  const minutes = Math.max(0, Math.floor((nowMs - startMs) / 60_000));
  const duration = minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return billed ? `Billed ${duration} ago` : duration;
}
