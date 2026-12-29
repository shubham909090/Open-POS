import { formatInr, searchMenuItems } from "@gaurav-pos/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardList, FileUp, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import type { ManagerApprovalRequest } from "../../hooks/use-manager-approval.js";
import { hubApi, type Bootstrap, type CsvImportResult, type MenuItem } from "../../hub-api.js";
import { messageOf, rupeesToPaise, type NoticeSetter } from "../../lib/format.js";
import { NormalMenuNote } from "../events/normal-menu-note.js";
import { CsvImportBox } from "../ui/csv-import-box.js";
import { Notice } from "../ui/notice.js";
import { DishEditForm } from "./dish-edit-form.js";
import { EditableRecordList } from "./editable-record-list.js";
import { SetupCard } from "./setup-card.js";
import { Segmented } from "../ui/segmented.js";

const DISH_IMPORT_TEMPLATE = [
  "name,price,kitchen_or_counter,sale_category,active",
  "Veg Fried Rice,180,Kitchen,Food,true",
  "Sweet Lassi,90,Bar,Beverage,true",
].join("\n");

const noDishes: MenuItem[] = [];

/** Dishes of the normal menu, or of one event's menu. */
export function DishesCard({
  bootstrap,
  eventId = null,
  setNotice,
  requestManagerApproval,
}: {
  bootstrap: Bootstrap;
  eventId?: string | null;
  setNotice: NoticeSetter;
  requestManagerApproval: ManagerApprovalRequest;
}) {
  const queryClient = useQueryClient();
  const menu = useQuery({
    queryKey: ["menu", eventId ?? "normal"],
    queryFn: () => hubApi.menuItems(eventId),
  });
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [unit, setUnit] = useState("");
  const [groupId, setGroupId] = useState("sg-food");
  const [search, setSearch] = useState("");
  const [importResult, setImportResult] = useState<CsvImportResult | null>(null);
  const saleGroups = bootstrap.saleGroups.filter((group) => group.active && group.kind !== "alcohol");
  const group = saleGroups.some((entry) => entry.id === groupId) ? groupId : saleGroups[0]?.id ?? "sg-food";
  // The shared search index is cached by array identity.
  const dishes = useMemo(
    () => menu.data?.filter((item) => item.sale_group_kind !== "alcohol") ?? noDishes,
    [menu.data],
  );
  const searched = useMemo(() => searchMenuItems(dishes, search, { includeInactive: true }), [dishes, search]);
  const pricePaise = rupeesToPaise(price);
  const invalidate = async () => {
    await Promise.all(
      [["menu"], ["bootstrap"], ["menu-events"]].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
  };
  const createDish = useMutation({
    mutationFn: () => hubApi.createDish({ name, pricePaise, productionUnitId: unit || null, saleGroupId: group, active: true, eventId }),
    onSuccess: async () => {
      setName("");
      setPrice("");
      setUnit("");
      setGroupId("sg-food");
      await invalidate();
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });
  const importDishes = useMutation({
    mutationFn: (csv: string) => hubApi.importDishesCsv(csv, eventId),
    onSuccess: async (result) => {
      setImportResult(result);
      await invalidate();
      setNotice({
        tone: result.failed ? "bad" : "good",
        text: `${result.created} dishes added, ${result.updated} updated.${result.failed ? ` ${result.failed} rows need fixing.` : ""}`,
      });
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });
  const [status, setStatus] = useState<"active" | "disabled">("active");
  const [station, setStation] = useState("");
  const [deleting, setDeleting] = useState(false);
  const defaultStations = new Map(bootstrap.saleGroups.map((group) => [group.id, group.default_production_unit_id]));
  const stationNames = new Map(bootstrap.productionUnits.map((unit) => [unit.id, unit.name]));
  const stationFor = (item: MenuItem) => item.production_unit_id ?? defaultStations.get(item.sale_group_id);
  const matched = station
    ? searched.filter((item) => (stationFor(item) || "unassigned") === station)
    : searched;
  const activeCount = matched.filter((item) => item.active).length;
  const visibleItems = matched.filter((item) => Boolean(item.active) === (status === "active"));
  const validDish = Boolean(name.trim()) && Number.isSafeInteger(pricePaise) && pricePaise > 0;
  const deleteAllDishes = async () => {
    const approval = await requestManagerApproval({
      title: "Delete all dishes",
      message:
        `This affects ${eventId ? "every dish on this event’s menu" : "the entire dish menu"}, including hidden results. Unused dishes will be deleted. Used dishes will be disabled so old bills remain safe.`,
      defaultReason: "Bulk delete dishes",
      confirmLabel: "Delete dishes",
      danger: true,
    }).catch(() => null);
    if (!approval) return;
    setDeleting(true);
    try {
      const result = await hubApi.bulkDeleteDishes({ ...approval, approvedBy: "manager" }, eventId);
      await invalidate();
      setNotice({
        tone: result.failed ? "bad" : "good",
        text: `${result.deleted} dishes deleted, ${result.disabled} disabled${result.failed ? `, ${result.failed} failed` : ""}.`,
      });
    } catch (error) {
      setNotice({ tone: "bad", text: messageOf(error) });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <SetupCard
      title="Dishes"
      done={dishes.some((item) => item.active)}
      icon={<ClipboardList size={20} />}
      summary={`${dishes.filter((item) => item.active).length} active dishes`}
    >
      {eventId ? null : <NormalMenuNote bootstrap={bootstrap} />}
      {menu.isPending ? <p role="status" className="soft-note">Loading menu…</p> : null}
      {menu.error ? (
        <Notice variant="error">
          <span className="flex-1">{messageOf(menu.error)}</span>
          <button type="button" className="secondary-button compact" disabled={menu.isFetching} onClick={() => void menu.refetch()}>
            {menu.isFetching ? "Retrying…" : "Retry"}
          </button>
        </Notice>
      ) : null}
      <div className="catalog-create-actions">
        <details className="create-disclosure">
          <summary>
            <Plus size={15} /> Add dish
          </summary>
          <form
            className="dish-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (validDish && !createDish.isPending) createDish.mutate();
            }}
          >
            <label>
              Dish name
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Paneer tikka"
              />
            </label>
            <label>
              Price
              <input
                value={price}
                onChange={(event) => setPrice(event.target.value)}
                inputMode="decimal"
                placeholder="220"
              />
            </label>
            <label>
              Kitchen
              <select value={unit} onChange={(event) => setUnit(event.target.value)}>
                <option value="">Use category default</option>
                {bootstrap.productionUnits
                  .filter((entry) => entry.active)
                  .map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Group
              <select value={group} onChange={(event) => setGroupId(event.target.value)}>
                {saleGroups.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </select>
            </label>
            <button disabled={!validDish || createDish.isPending} type="submit">
              {createDish.isPending ? "Adding…" : "Add dish"}
            </button>
          </form>
        </details>
        <details className="create-disclosure csv-import-details">
          <summary>
            <FileUp size={15} /> <span>Import dishes from CSV</span>
          </summary>
          <CsvImportBox
            title="Dish menu CSV"
            templateName="dish-menu-template.csv"
            templateCsv={DISH_IMPORT_TEMPLATE}
            busy={importDishes.isPending}
            result={importResult}
            onImport={(csv) => importDishes.mutate(csv)}
          />
        </details>
        <details className="create-disclosure catalog-bulk">
          <summary>Bulk actions</summary>
          <div className="settings-info-row">
            <p>Applies to every dish, even when filters are on. Requires manager approval.</p>
            <button
              type="button"
              className="danger-link"
              disabled={deleting || dishes.length === 0}
              onClick={() => void deleteAllDishes()}
            >
              <Trash2 size={15} /> {deleting ? "Deleting…" : "Delete all dishes"}
            </button>
          </div>
        </details>
      </div>
      <div className="setup-search-row">
        <Segmented
          className="catalog-status-filter"
          value={status}
          onChange={setStatus}
          options={[
            { value: "active", label: `Active (${activeCount})` },
            { value: "disabled", label: `Disabled (${matched.length - activeCount})` },
          ]}
        />
        <input
          aria-label="Search saved dishes"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search saved dishes"
        />
        <select
          aria-label="Filter dishes by station"
          value={station}
          onChange={(event) => setStation(event.target.value)}
        >
          <option value="">All stations</option>
          {bootstrap.productionUnits.map((unit) => (
            <option key={unit.id} value={unit.id}>
              {unit.name}
            </option>
          ))}
          <option value="unassigned">No station assigned</option>
        </select>
        {(search || station) && (
          <button
            type="button"
            className="quiet-button"
            onClick={() => {
              setSearch("");
              setStation("");
            }}
          >
            Clear
          </button>
        )}
      </div>
      {menu.data ? <EditableRecordList
        key={status}
        setNotice={setNotice}
        hideSearch
        emptyMessage={`No ${status} dishes${search.trim() || station ? " match these filters" : ""}.`}
        rows={visibleItems.map((item) => ({
          id: item.id,
          title: item.name,
          meta: `${item.sale_group_name} · ${item.production_unit_name ?? stationNames.get(stationFor(item) ?? "") ?? "No kitchen assigned"}`,
          aside: formatInr(item.price_paise),
          active: item.active,
          deleteApproval: true,
          onToggle: () => hubApi.updateDish(item.id, { active: !item.active }).then(invalidate),
          onDelete: async () => {
            const approval = await requestManagerApproval({
              title: `Delete ${item.name}`,
              message: "Unused dishes are deleted. Used dishes are disabled so old bills remain safe.",
              defaultReason: "Delete dish",
              confirmLabel: "Delete dish",
              danger: true,
            });
            await hubApi.deleteDish(item.id, { ...approval, approvedBy: "manager" });
            await invalidate();
          },
          editForm: (close: () => void) => (
            <DishEditForm
              item={item}
              units={bootstrap.productionUnits.filter((unit) => unit.active)}
              saleGroups={bootstrap.saleGroups.filter((group) => group.active)}
              onSaved={async () => {
                close();
                await invalidate();
              }}
              setNotice={setNotice}
            />
          ),
        }))}
      /> : null}
    </SetupCard>
  );
}
