import { ChefHat, Plus, Printer } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { hubApi, type Bootstrap, type ProductionUnit } from "../../hub-api.js";
import type { NoticeSetter } from "../../lib/format.js";
import { EditableRecordList } from "./editable-record-list.js";
import { SetupCard } from "./setup-card.js";
import { openHubSection } from "./settings-workspace.js";
import { UnitEditForm } from "./unit-edit-form.js";

type SaveCallback = () => Promise<void>;

function printerTarget(unit: ProductionUnit) {
  if (unit.printer_mode === "network") {
    return unit.printer_host ? `LAN · ${unit.printer_host}:${unit.printer_port ?? 9100}` : null;
  }
  return unit.printer_name ? `PC · ${unit.printer_name}` : null;
}

export function KitchensCountersCard({
  bootstrap,
  unitName,
  setUnitName,
  createUnitPending,
  onCreateUnit,
  invalidate,
  setNotice,
}: {
  bootstrap: Bootstrap;
  unitName: string;
  setUnitName: Dispatch<SetStateAction<string>>;
  createUnitPending: boolean;
  onCreateUnit: () => void;
  invalidate: SaveCallback;
  setNotice: NoticeSetter;
}) {
  const active = bootstrap.productionUnits.filter((unit) => unit.active);
  const routed = active.filter(printerTarget).length;
  const kdsEnabled = bootstrap.setup?.kdsEnabled !== false;
  return (
    <SetupCard
      title="Kitchens and counters"
      done={active.length > 0}
      icon={<ChefHat size={20} />}
      summary={`${active.length} active kitchens/counters`}
    >
      <div className="catalog-create-actions">
        <details className="create-disclosure">
          <summary>
            <Plus size={15} /> Add station
          </summary>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (unitName.trim() && !createUnitPending) onCreateUnit();
            }}
          >
            <label>
              Kitchen or counter name
              <input
                value={unitName}
                onChange={(event) => setUnitName(event.target.value)}
                placeholder="Main kitchen"
              />
            </label>
            <button disabled={!unitName.trim() || createUnitPending} type="submit">
              {createUnitPending ? "Adding…" : "Add"}
            </button>
          </form>
        </details>
        <span className="catalog-overview">
          <Printer size={16} />
          Printer assigned to {routed} of {active.length} active stations
        </span>
        <button type="button" className="secondary-button" onClick={() => openHubSection("printers")}>
          Check printers
        </button>
      </div>
      {!kdsEnabled && (
        <p className="soft-note">The kitchen display is off in General. Station printing is independent.</p>
      )}
      <EditableRecordList
        setNotice={setNotice}
        searchLabel="Search stations by name, printer or IP"
        emptyMessage="Add a station to route kitchen tickets."
        rows={bootstrap.productionUnits.map((unit) => {
          const printer = printerTarget(unit);
          const displayed = unit.active && kdsEnabled && unit.kds_enabled !== false && unit.kds_enabled !== 0;
          return {
            id: unit.id,
            title: unit.name,
            meta: `${printer ? printer + " · " : ""}${displayed ? "Kitchen display on" : "Kitchen display off"}`,
            status: printer ? undefined : { text: "No printer", tone: "warning" },
            active: unit.active,
            onToggle: () => hubApi.updateUnit(unit.id, { active: !unit.active }).then(invalidate),
            onDelete: () => hubApi.deleteUnit(unit.id).then(invalidate),
            editForm: (close: () => void) => (
              <UnitEditForm
                unit={unit}
                onSaved={async () => {
                  close();
                  await invalidate();
                }}
                setNotice={setNotice}
              />
            ),
          };
        })}
      />
    </SetupCard>
  );
}
