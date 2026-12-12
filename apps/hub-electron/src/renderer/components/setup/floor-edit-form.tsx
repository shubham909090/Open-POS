import type { NoticeSetter } from "../../lib/format.js";
import { hubApi, type Floor } from "../../hub-api.js";
import { LocationEditForm } from "./location-edit-form.js";

export function FloorEditForm({
  floor,
  onSaved,
  setNotice,
}: {
  floor: Floor;
  onSaved: () => Promise<void>;
  setNotice: NoticeSetter;
}) {
  return (
    <LocationEditForm
      kind="floor"
      originalName={floor.name}
      save={(name) => hubApi.updateFloor(floor.id, { name })}
      onSaved={onSaved}
      setNotice={setNotice}
    />
  );
}
