import { getTableDisplayState, tableDisplayLabel } from "@gaurav-pos/shared";
import { Layers3, Plus, Users } from "lucide-react";
import { useState, type Dispatch, type SetStateAction } from "react";
import { hubApi, type Bootstrap } from "../../hub-api.js";
import type { NoticeSetter } from "../../lib/format.js";
import { EditableRecordList } from "./editable-record-list.js";
import { FloorEditForm } from "./floor-edit-form.js";
import { SetupCard } from "./setup-card.js";
import { TableEditForm } from "./table-edit-form.js";
import { sortTables } from "../../lib/table-order.js";
import { useHubStore } from "../../store.js";

type SaveCallback = () => Promise<void>;

export function FloorsTablesCard({
  bootstrap,
  activeFloors,
  firstFloorId,
  floorName,
  setFloorName,
  tableName,
  setTableName,
  tableFloorId,
  setTableFloorId,
  createFloorPending,
  createTablePending,
  onCreateFloor,
  onCreateTable,
  invalidate,
  setNotice,
}: {
  bootstrap: Bootstrap;
  activeFloors: Bootstrap["floors"];
  firstFloorId: string;
  floorName: string;
  setFloorName: Dispatch<SetStateAction<string>>;
  tableName: string;
  setTableName: Dispatch<SetStateAction<string>>;
  tableFloorId: string;
  setTableFloorId: Dispatch<SetStateAction<string>>;
  createFloorPending: boolean;
  createTablePending: boolean;
  onCreateFloor: () => void;
  onCreateTable: () => void;
  invalidate: SaveCallback;
  setNotice: NoticeSetter;
}) {
  const [tableSearch, setTableSearch] = useState("");
  const drafts = useHubStore((state) => state.drafts);
  const tableOrderMode = useHubStore((state) => state.tableOrderMode);
  const setTableOrderMode = useHubStore((state) => state.setTableOrderMode);
  const orderedFloors = bootstrap.floors;
  const activeTableCount = bootstrap.tables.filter((table) => table.active).length;
  const floorIndexById = new Map(orderedFloors.map((floor, index) => [floor.id, index]));
  const tablesByFloor = new Map<string, Bootstrap["tables"]>();
  for (const table of bootstrap.tables) {
    const floorTables = tablesByFloor.get(table.floor_id) ?? [];
    floorTables.push(table);
    tablesByFloor.set(table.floor_id, floorTables);
  }

  const tableNeedle = tableSearch.trim().toLowerCase();
  const matchesSearch = (tableName: string, floorName: string) =>
    `${floorName} ${tableName}`.toLowerCase().includes(tableNeedle);
  const hasSearchMatches = orderedFloors.some((floor) =>
    (tablesByFloor.get(floor.id) ?? []).some((table) => matchesSearch(table.name, floor.name)),
  );

  const tableIndexKey = (tableId: string, floorId: string) => {
    const floorTables = sortTables(tablesByFloor.get(floorId) ?? [], "custom");
    const index = floorTables.findIndex((table) => table.id === tableId);
    return { floorTables, index };
  };

  const persistFloorOrder = async (nextFloors: Bootstrap["floors"]) => {
    await Promise.all(nextFloors.map((floor, index) => hubApi.updateFloor(floor.id, { sortOrder: index })));
    await invalidate();
  };

  const moveFloor = async (floorId: string, direction: -1 | 1) => {
    const index = floorIndexById.get(floorId) ?? -1;
    const targetIndex = index + direction;
    if (index < 0 || targetIndex < 0 || targetIndex >= orderedFloors.length) return;
    const nextFloors = [...orderedFloors];
    const currentFloor = nextFloors[index];
    const targetFloor = nextFloors[targetIndex];
    if (!currentFloor || !targetFloor) return;
    nextFloors[index] = targetFloor;
    nextFloors[targetIndex] = currentFloor;
    await persistFloorOrder(nextFloors);
  };

  const persistTableOrder = async (nextTables: Bootstrap["tables"]) => {
    await Promise.all(nextTables.map((table, index) => hubApi.updateTable(table.id, { sortOrder: index })));
    await invalidate();
  };

  const moveTable = async (tableId: string, floorId: string, direction: -1 | 1) => {
    const { floorTables, index } = tableIndexKey(tableId, floorId);
    const targetIndex = index + direction;
    if (index < 0 || targetIndex < 0 || targetIndex >= floorTables.length) return;
    const nextTables = [...floorTables];
    const currentTable = nextTables[index];
    const targetTable = nextTables[targetIndex];
    if (!currentTable || !targetTable) return;
    nextTables[index] = targetTable;
    nextTables[targetIndex] = currentTable;
    await persistTableOrder(nextTables);
  };

  return (
    <SetupCard
      title="Floors & tables"
      done={activeTableCount > 0}
      icon={<Users size={20} />}
      summary={`${activeTableCount} active tables`}
    >
      <div className="catalog-create-actions">
        <details className="create-disclosure">
          <summary>
            <Plus size={15} /> Add table
          </summary>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (firstFloorId && tableName.trim() && !createTablePending) onCreateTable();
            }}
          >
            <label>
              Floor
              <select value={tableFloorId} onChange={(event) => setTableFloorId(event.target.value)}>
                {activeFloors.map((floor) => (
                  <option key={floor.id} value={floor.id}>
                    {floor.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Table name
              <input value={tableName} onChange={(event) => setTableName(event.target.value)} placeholder="T1" />
            </label>
            <button disabled={!firstFloorId || !tableName.trim() || createTablePending} type="submit">
              {createTablePending ? "Adding…" : "Add table"}
            </button>
          </form>
        </details>
        <details className="create-disclosure">
          <summary>
            <Plus size={15} /> Add floor
          </summary>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (floorName.trim() && !createFloorPending) onCreateFloor();
            }}
          >
            <label>
              Floor name
              <input value={floorName} onChange={(event) => setFloorName(event.target.value)} placeholder="Main hall" />
            </label>
            <button disabled={!floorName.trim() || createFloorPending} type="submit">
              {createFloorPending ? "Adding…" : "Add floor"}
            </button>
          </form>
        </details>
        <span className="catalog-overview">
          <Layers3 size={16} /> {activeFloors.length} active {activeFloors.length === 1 ? "floor" : "floors"} ·{" "}
          {activeTableCount} active {activeTableCount === 1 ? "table" : "tables"}
        </span>
      </div>
      {!firstFloorId && <p className="soft-note">Add or enable a floor before adding tables.</p>}
      <div className="table-order-bar">
        <div className="setup-search-row">
          <input
            aria-label="Search tables"
            placeholder="Search tables across floors"
            value={tableSearch}
            onChange={(event) => setTableSearch(event.target.value)}
          />
          {tableSearch && (
            <button type="button" className="quiet-button" onClick={() => setTableSearch("")}>
              Clear
            </button>
          )}
        </div>
        <h3 id="table-order-label">Table order</h3>
        <div className="segmented-row" role="radiogroup" aria-labelledby="table-order-label">
          {(["name", "custom"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={tableOrderMode === mode}
              className={tableOrderMode === mode ? "active" : ""}
              onClick={() => setTableOrderMode(mode)}
            >
              {mode === "name" ? "Name" : "Custom order"}
            </button>
          ))}
        </div>
      </div>
      {tableOrderMode === "custom" && (
        <p className="soft-note">
          Use the arrows to move a table one position within its floor. Positions include tables hidden by search.
        </p>
      )}
      {tableNeedle && !hasSearchMatches ? <p className="plain-state">No tables match this search.</p> : null}
      {orderedFloors.map((floor) => {
        const floorTables = tablesByFloor.get(floor.id) ?? [];
        if (!floorTables.length) return null;
        const shownTables = sortTables(floorTables, tableOrderMode);
        const matchedTables = shownTables.filter((table) => matchesSearch(table.name, floor.name));
        if (!matchedTables.length) return null;
        return (
          <section className="floor-record-group" key={floor.id} aria-label={`${floor.name} tables`}>
            <header>
              <h3>{floor.name}</h3>
              <span>
                {tableNeedle ? `${matchedTables.length} of ` : ""}
                {floorTables.length} {floorTables.length === 1 ? "table" : "tables"}
              </span>
              {!floor.active && <span className="record-status disabled">Floor disabled</span>}
            </header>
            <EditableRecordList
              setNotice={setNotice}
              layout="tiles"
              hideSearch
              rows={matchedTables.map((table) => {
                const index = shownTables.indexOf(table);
                const state = getTableDisplayState(table);
                const unsent = Object.keys(drafts[table.id] ?? {}).length > 0;
                const activity = unsent && state === "free" ? "Unsent" : tableDisplayLabel(state);
                return {
                  id: table.id,
                  title: table.name,
                  meta: tableOrderMode === "custom" ? `${index + 1} · ${activity}` : activity,
                  tone:
                    state === "bill_printed"
                      ? "billed"
                      : state === "needs_attention"
                        ? "attention"
                        : state === "running" || unsent
                          ? "running"
                          : "muted",
                  active: table.active,
                  ...(tableOrderMode === "custom"
                    ? {
                        onMoveUp: () => moveTable(table.id, table.floor_id, -1),
                        onMoveDown: () => moveTable(table.id, table.floor_id, 1),
                        moveUpDisabled: index <= 0,
                        moveDownDisabled: index >= shownTables.length - 1,
                      }
                    : {}),
                  onToggle: () => hubApi.updateTable(table.id, { active: !table.active }).then(invalidate),
                  onDelete: () => hubApi.deleteTable(table.id).then(invalidate),
                  editForm: (close: () => void) => (
                    <TableEditForm
                      table={table}
                      floors={activeFloors}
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
          </section>
        );
      })}
      <section className="floor-record-group" aria-label="Floors">
        <header>
          <h3>Floors</h3>
          <span>Floors always use the positions below</span>
        </header>
        <EditableRecordList
          setNotice={setNotice}
          rows={orderedFloors.map((floor) => {
            const index = floorIndexById.get(floor.id) ?? -1;
            return {
              id: floor.id,
              title: floor.name,
              meta: `Position ${index + 1} · ${floor.active ? "Floor active" : "Floor disabled"}`,
              active: floor.active,
              onMoveUp: () => moveFloor(floor.id, -1),
              onMoveDown: () => moveFloor(floor.id, 1),
              moveUpDisabled: index <= 0,
              moveDownDisabled: index < 0 || index >= orderedFloors.length - 1,
              onToggle: () => hubApi.updateFloor(floor.id, { active: !floor.active }).then(invalidate),
              onDelete: () => hubApi.deleteFloor(floor.id).then(invalidate),
              editForm: (close: () => void) => (
                <FloorEditForm
                  floor={floor}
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
      </section>
    </SetupCard>
  );
}
