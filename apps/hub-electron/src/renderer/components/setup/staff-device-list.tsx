import { formatPosDateTime } from "@gaurav-pos/shared";
import { Monitor, Smartphone } from "lucide-react";
import { useState } from "react";
import type { LocalDevice } from "../../hub-api.js";
import { EmptyState } from "../ui/empty-state.js";
import { Segmented } from "../ui/segmented.js";

type ConnectionFilter = "all" | "connected" | "disconnected";

export function StaffDeviceList({
  staff,
  admins,
  showPresence,
  busy,
  onRevoke,
}: {
  staff: LocalDevice[];
  admins: LocalDevice[];
  showPresence: boolean;
  busy: boolean;
  onRevoke: (device: LocalDevice) => void;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<ConnectionFilter>("all");
  const needle = search.trim().toLowerCase();
  const visibleStaff = staff.filter((device) => {
    if (showPresence && filter !== "all" && device.connected !== (filter === "connected")) return false;
    return [device.name, device.role, device.status].some((part) => part.toLowerCase().includes(needle));
  });

  function deviceRow(device: LocalDevice) {
    return (
      <article key={device.id} className="record-row device-row">
        <div className="record-row-main">
          {device.role === "admin" ? <Monitor size={16} /> : <Smartphone size={16} />}
          <strong>{device.name}</strong>
          <span className="role-pill">{device.role}</span>
          {device.status !== "active" && <span>{device.status}</span>}
        </div>
        <div className="device-presence">
          {showPresence && typeof device.connected === "boolean" && (
            <span className={device.connected ? "record-status active" : "record-status"}>
              {device.connected ? "Connected" : "Disconnected"}
            </span>
          )}
          <span className="device-seen">
            {device.last_seen_at ? `Seen ${formatPosDateTime(device.last_seen_at)}` : "Never seen"}
          </span>
        </div>
        <button
          type="button"
          className="record-action danger"
          onClick={() => onRevoke(device)}
          disabled={busy}
          aria-label={`Revoke ${device.name}`}
        >
          Revoke
        </button>
      </article>
    );
  }

  return (
    <div className="record-list">
      {staff.length === 0 ? (
        <EmptyState title="No phones paired yet" description="Create a QR code, then scan it from the Android app." />
      ) : (
        <>
          <div className="device-filters">
            {showPresence && (
              <Segmented<ConnectionFilter>
                value={filter}
                onChange={setFilter}
                options={[
                  { value: "all", label: "All" },
                  { value: "connected", label: "Connected" },
                  { value: "disconnected", label: "Disconnected" },
                ]}
              />
            )}
            <input
              value={search}
              aria-label="Search paired devices"
              placeholder="Find a name or role"
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          {visibleStaff.length > 0 ? (
            <div className="record-rows device-rows">{visibleStaff.map(deviceRow)}</div>
          ) : (
            <EmptyState
              title="No devices match"
              action={
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    setSearch("");
                    setFilter("all");
                  }}
                >
                  Clear filters
                </button>
              }
            />
          )}
        </>
      )}
      {admins.length > 0 && (
        <details className="device-admin-sessions">
          <summary>Admin sessions ({admins.length})</summary>
          <div className="record-rows device-rows">{admins.map(deviceRow)}</div>
        </details>
      )}
    </div>
  );
}
