import { formatInr } from "@gaurav-pos/shared";
import { ClipboardList, FileUp, Plus, Trash2 } from "lucide-react";
import { useState, type Dispatch, type SetStateAction } from "react";
import type { ManagerApprovalRequest } from "../../hooks/use-manager-approval.js";
import { hubApi, type Bootstrap, type CsvImportResult, type MenuItem } from "../../hub-api.js";
import { messageOf, type NoticeSetter } from "../../lib/format.js";
import { CsvImportBox } from "../ui/csv-import-box.js";
import { DishEditForm } from "./dish-edit-form.js";
import { EditableRecordList } from "./editable-record-list.js";
import { SetupCard } from "./setup-card.js";
import { Segmented } from "../ui/segmented.js";

const DISH_IMPORT_TEMPLATE = [
  "name,price,kitchen_or_counter,sale_category,active",
  "Veg Fried Rice,180,Kitchen,Food,true",
  "Sweet Lassi,90,Bar,Beverage,true",
].join("\n");

type SaveCallback = () => Promise<void>;

export function DishesCard({
  bootstrap,
  rawSetupDishItems,
  setupDishItems,
  dishListSearch,
  setDishListSearch,
  dishName,
  setDishName,
  dishPrice,
  setDishPrice,
  dishUnit,
  setDishUnit,
  dishGroup,
  setDishGroup,
  dishSaleGroups,
  dishPricePaise,
  createDishPending,
  importDishesPending,
  dishImportResult,
  onCreateDish,
  onImportDishes,
  invalidate,
  setNotice,
  requestManagerApproval,
}: {
  bootstrap: Bootstrap;
  rawSetupDishItems: MenuItem[];
  setupDishItems: MenuItem[];
  dishListSearch: string;
  setDishListSearch: Dispatch<SetStateAction<string>>;
  dishName: string;
  setDishName: Dispatch<SetStateAction<string>>;
  dishPrice: string;
  setDishPrice: Dispatch<SetStateAction<string>>;
  dishUnit: string;
  setDishUnit: Dispatch<SetStateAction<string>>;
  dishGroup: string;
  setDishGroup: Dispatch<SetStateAction<string>>;
  dishSaleGroups: Bootstrap["saleGroups"];
  dishPricePaise: number;
  createDishPending: boolean;
  importDishesPending: boolean;
  dishImportResult: CsvImportResult | null;
  onCreateDish: () => void;
  onImportDishes: (csv: string) => void;
  invalidate: SaveCallback;
  setNotice: NoticeSetter;
  requestManagerApproval: ManagerApprovalRequest;
}) {
  const [status, setStatus] = useState<"active" | "disabled">("active");
  const [station, setStation] = useState("");
  const [deleting, setDeleting] = useState(false);
  const defaultStations = new Map(bootstrap.saleGroups.map((group) => [group.id, group.default_production_unit_id]));
  const stationNames = new Map(bootstrap.productionUnits.map((unit) => [unit.id, unit.name]));
  const stationFor = (item: MenuItem) => item.production_unit_id ?? defaultStations.get(item.sale_group_id);
  const matched = station
    ? setupDishItems.filter((item) => (stationFor(item) || "unassigned") === station)
    : setupDishItems;
  const activeCount = matched.filter((item) => item.active).length;
  const visibleItems = matched.filter((item) => Boolean(item.active) === (status === "active"));
  const validDish = Boolean(dishName.trim()) && Number.isSafeInteger(dishPricePaise) && dishPricePaise > 0;
  const deleteAllDishes = async () => {
    const approval = await requestManagerApproval({
      title: "Delete all dishes",
      message:
        "This affects the entire dish menu, including hidden results. Unused dishes will be deleted. Used dishes will be disabled so old bills remain safe.",
      defaultReason: "Bulk delete dishes",
      confirmLabel: "Delete dishes",
      danger: true,
    }).catch(() => null);
    if (!approval) return;
    setDeleting(true);
    try {
      const result = await hubApi.bulkDeleteDishes({ ...approval, approvedBy: "manager" });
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
      done={rawSetupDishItems.some((item) => item.active)}
      icon={<ClipboardList size={20} />}
      summary={`${rawSetupDishItems.filter((item) => item.active).length} active dishes`}
    >
      <div className="catalog-create-actions">
        <details className="create-disclosure">
          <summary>
            <Plus size={15} /> Add dish
          </summary>
          <form
            className="dish-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (validDish && !createDishPending) onCreateDish();
            }}
          >
            <label>
              Dish name
              <input
                value={dishName}
                onChange={(event) => setDishName(event.target.value)}
                placeholder="Paneer tikka"
              />
            </label>
            <label>
              Price
              <input
                value={dishPrice}
                onChange={(event) => setDishPrice(event.target.value)}
                inputMode="decimal"
                placeholder="220"
              />
            </label>
            <label>
              Kitchen
              <select value={dishUnit} onChange={(event) => setDishUnit(event.target.value)}>
                <option value="">Use category default</option>
                {bootstrap.productionUnits
                  .filter((unit) => unit.active)
                  .map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {unit.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Group
              <select value={dishGroup} onChange={(event) => setDishGroup(event.target.value)}>
                {dishSaleGroups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
              </select>
            </label>
            <button disabled={!validDish || createDishPending} type="submit">
              {createDishPending ? "Adding…" : "Add dish"}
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
            busy={importDishesPending}
            result={dishImportResult}
            onImport={onImportDishes}
          />
        </details>
        <details className="create-disclosure catalog-bulk">
          <summary>Bulk actions</summary>
          <div className="settings-info-row">
            <p>Applies to every dish, even when filters are on. Requires manager approval.</p>
            <button
              type="button"
              className="danger-link"
              disabled={deleting || rawSetupDishItems.length === 0}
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
          value={dishListSearch}
          onChange={(event) => setDishListSearch(event.target.value)}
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
        {(dishListSearch || station) && (
          <button
            type="button"
            className="quiet-button"
            onClick={() => {
              setDishListSearch("");
              setStation("");
            }}
          >
            Clear
          </button>
        )}
      </div>
      <EditableRecordList
        key={status}
        setNotice={setNotice}
        hideSearch
        emptyMessage={`No ${status} dishes${dishListSearch.trim() || station ? " match these filters" : ""}.`}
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
      />
    </SetupCard>
  );
}
