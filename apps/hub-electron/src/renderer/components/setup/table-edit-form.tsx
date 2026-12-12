import { useState } from "react";
import type { NoticeSetter } from "../../lib/format.js";
import { hubApi, type Floor, type Table } from "../../hub-api.js";
import { LocationEditForm } from "./location-edit-form.js";

export function TableEditForm({
  table,
  floors,
  onSaved,
  setNotice,
}: {
  table: Table;
  floors: Floor[];
  onSaved: () => Promise<void>;
  setNotice: NoticeSetter;
}) {
  const [floorId, setFloorId] = useState(table.floor_id);
  const destination = floors.find((floor) => floor.id === floorId);
  const moving = destination && destination.id !== table.floor_id;

  return (
    <LocationEditForm
      kind="table"
      originalName={table.name}
      save={(name) => hubApi.updateTable(table.id, { name, ...(moving ? { floorId } : {}) })}
      onSaved={onSaved}
      setNotice={setNotice}
      move={moving ? { from: table.floor_name, to: destination.name, reset: () => setFloorId(table.floor_id) } : undefined}
    >
      <label>
        Floor
        <select
          value={destination?.id ?? table.floor_id}
          onChange={(event) => setFloorId(event.target.value)}
        >
          {!floors.some((floor) => floor.id === table.floor_id) && (
            <option value={table.floor_id}>{table.floor_name} (disabled)</option>
          )}
          {floors.map((floor) => (
            <option key={floor.id} value={floor.id}>{floor.name}</option>
          ))}
        </select>
      </label>
    </LocationEditForm>
  );
}
