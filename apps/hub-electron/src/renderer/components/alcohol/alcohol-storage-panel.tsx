import { useIsMutating, useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { ListFilter, RotateCcw, Search, TriangleAlert } from "lucide-react";
import { hubApi, type AlcoholStorageRow } from "../../hub-api.js";
import { type NoticeSetter, messageOf } from "../../lib/format.js";
import type { ManagerApproval, ManagerApprovalRequest } from "../../hooks/use-manager-approval.js";
import { EmptyState } from "../ui/empty-state.js";
import { Button } from "../ui/button.js";
import { Segmented } from "../ui/segmented.js";

export function AlcoholStoragePanel({
  rows,
  invalidate,
  setNotice,
  requestManagerApproval,
}: {
  rows: AlcoholStorageRow[];
  invalidate: () => Promise<void>;
  setNotice: NoticeSetter;
  requestManagerApproval: ManagerApprovalRequest;
}) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"active" | "disabled">("active");
  const [shortOnly, setShortOnly] = useState(false);
  const activeCount = rows.filter((row) => row.active).length;
  const busy = useIsMutating({ mutationKey: ["alcoholStock"] }) > 0;
  const reset = useMutation({
    mutationKey: ["alcoholStock"],
    mutationFn: (approval: ManagerApproval) => hubApi.resetAlcoholStock({ masterApproval: approval }),
    onSuccess: async ({ resetCount }) => {
      await invalidate();
      setNotice({ tone: "good", text: `Liquor stock reset to zero for ${resetCount} item(s).` });
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });
  const needle = search.trim().toLowerCase();
  const matched = rows.filter((row) =>
    Boolean(row.active) === (status === "active") && row.name.toLowerCase().includes(needle)
  );
  const shortages = matched.filter((row) => row.expected_after_settlement_ml < 0);
  const visibleRows = shortOnly ? shortages : matched;
  return (
    <div className="storage-list">
      {rows.length > 0 ? (
        <div className="stock-tools">
          <label className="alcohol-search">
            <Search size={16} aria-hidden="true" />
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search liquor stock" aria-label="Search liquor stock" />
          </label>
          <Button
            type="button"
            variant="secondary"
            className="stock-reset-button"
            disabled={busy || !rows.some((row) => row.sealed_large_count !== 0 || row.open_large_ml !== 0 || row.sealed_small_count !== 0)}
            onClick={async () => {
              const approval = await requestManagerApproval({
                title: "Reset all liquor stock?",
                message: "Set all active and disabled liquor items' large bottles, open ml, and small bottles to zero. Bills, sales, and stock history will be kept. Pending orders will still deduct stock when settled.",
                defaultReason: "Owner liquor stock reset",
                pinLabel: "Master PIN",
                confirmLabel: "Reset stock to zero",
                approvedBy: "owner",
                danger: true,
              }).catch(() => null);
              if (approval) reset.mutate(approval);
            }}
          >
            <RotateCcw size={16} aria-hidden="true" />
            {reset.isPending ? "Resetting..." : "Reset liquor stock"}
          </Button>
        </div>
      ) : null}
      {rows.length ? (
        <div className="stock-filters">
          <Segmented
            className="catalog-status-filter"
            value={status}
            onChange={(next) => { setStatus(next); setShortOnly(false); }}
            options={[
              { value: "active", label: `Active (${activeCount})` },
              { value: "disabled", label: `Disabled (${rows.length - activeCount})` },
            ]}
          />
          <Button type="button" variant="secondary" className="stock-shortage-filter" aria-pressed={shortOnly} onClick={() => setShortOnly(!shortOnly)}>
            <ListFilter size={16} aria-hidden="true" /> Projected shortages ({shortages.length})
          </Button>
          <span role="status">{visibleRows.length} shown</span>
        </div>
      ) : null}
      {visibleRows.map((row) => (
        <AlcoholStorageCard
          key={row.id}
          row={row}
          invalidate={invalidate}
          setNotice={setNotice}
          requestManagerApproval={requestManagerApproval}
          busy={busy}
        />
      ))}
      {rows.length === 0 ? (
        <EmptyState
          title="No liquor stock yet"
          description="Add plain liquor from the Items tab first."
        />
      ) : rows.length > 0 && visibleRows.length === 0 ? (
        <EmptyState
          title={shortOnly ? "No projected shortages match these filters" : `No ${status} liquor stock${needle ? " matches this search" : ""}.`}
          action={shortOnly || needle ? (
            <Button type="button" variant="secondary" onClick={() => { setSearch(""); setShortOnly(false); }}>Clear filters</Button>
          ) : null}
        />
      ) : null}
    </div>
  );
}

function AlcoholStorageCard({
  row,
  invalidate,
  setNotice,
  requestManagerApproval,
  busy,
}: {
  row: AlcoholStorageRow;
  invalidate: () => Promise<void>;
  setNotice: NoticeSetter;
  requestManagerApproval: ManagerApprovalRequest;
  busy: boolean;
}) {
  const [mode, setMode] = useState<"delta" | "set">("delta");
  const [large, setLarge] = useState("");
  const [open, setOpen] = useState("");
  const [small, setSmall] = useState("");

  const shortage = row.expected_after_settlement_ml < 0;
  const sensitiveEdit = mode === "set" || [large, open, small].some((value) => Number(value || 0) < 0);

  const adjust = useMutation({
    mutationKey: ["alcoholStock"],
    mutationFn: (approval: ManagerApproval) =>
      hubApi.adjustAlcoholStock(row.id, {
        mode,
        sealedLargeCount: large === "" ? undefined : Number(large),
        openLargeMl: open === "" ? undefined : Number(open),
        sealedSmallCount: small === "" ? undefined : Number(small),
        ...(sensitiveEdit
          ? { masterApproval: { ...approval, approvedBy: "owner" } }
          : { managerApproval: { ...approval, approvedBy: "manager" } }),
      }),
    onSuccess: async () => {
      setLarge("");
      setOpen("");
      setSmall("");
      await invalidate();
      setNotice({ tone: "good", text: "Alcohol stock updated." });
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });

  return (
    <article className={`panel storage-card${shortage ? " low-stock" : ""}`}>
      <div className="panel-title">
        <div>
          <h2>{row.name}</h2>
          <span>
            {row.large_bottle_ml} ml large · {row.small_bottle_ml} ml small
          </span>
        </div>
        <div className="stock-on-hand">
          <span>On hand</span>
          <strong>{row.total_available_ml} ml</strong>
        </div>
      </div>
      <div className="stock-metrics">
        <span>
          Large bottles <b data-negative={row.sealed_large_count < 0}>{row.sealed_large_count}</b>
        </span>
        <span>
          Open large <b data-negative={row.open_large_ml < 0}>{row.open_large_ml} ml</b>
        </span>
        <span>
          Small bottles <b data-negative={row.sealed_small_count < 0}>{row.sealed_small_count}</b>
        </span>
        <span>
          Pending <b>{row.pending_total_ml} ml</b>
        </span>
        <span className="stock-projection">
          After settlement
          <b>
            {shortage ? <TriangleAlert size={16} aria-label="Projected shortage" /> : null}
            {row.expected_after_settlement_ml} ml
          </b>
        </span>
      </div>
      <details className="stock-adjustment">
        <summary>Adjust stock<span className="sr-only"> for {row.name}</span></summary>
        <form
          className="stock-adjust-form"
          onSubmit={async (event) => {
            event.preventDefault();
            const approval = await requestManagerApproval({
              title: sensitiveEdit ? `Master approval for ${row.name}` : `Approve stock edit for ${row.name}`,
              defaultReason: sensitiveEdit ? "Owner liquor stock correction" : "Alcohol stock addition",
              pinLabel: sensitiveEdit ? "Master PIN" : "Manager PIN",
              confirmLabel: "Save stock",
              danger: true,
            }).catch(() => null);
            if (!approval) return;
            adjust.mutate(approval);
          }}
        >
          <label>
            Adjustment
            <select
              value={mode}
              onChange={(event) => setMode(event.target.value as "delta" | "set")}
            >
              <option value="delta">Plus / minus</option>
              <option value="set">Set exact</option>
            </select>
          </label>
          <label>
            Large bottles
            <input
              value={large}
              onChange={(event) => setLarge(event.target.value)}
              placeholder={mode === "set" ? "Unchanged" : "0"}
              inputMode="numeric"
            />
          </label>
          <label>
            Open ml
            <input
              value={open}
              onChange={(event) => setOpen(event.target.value)}
              placeholder={mode === "set" ? "Unchanged" : "0"}
              inputMode="numeric"
            />
          </label>
          <label>
            Small bottles
            <input
              value={small}
              onChange={(event) => setSmall(event.target.value)}
              placeholder={mode === "set" ? "Unchanged" : "0"}
              inputMode="numeric"
            />
          </label>
          <button type="submit" disabled={busy || [large, open, small].every((value) => value === "")}>
            {adjust.isPending ? "Saving..." : "Save"}
          </button>
        </form>
        <p className="soft-note">
          {mode === "set" ? "Only the quantities you enter will change." : "Enter a positive amount to add stock or a negative amount to remove it."}
          {sensitiveEdit ? " Master PIN required." : " Manager PIN required."}
        </p>
      </details>
    </article>
  );
}
