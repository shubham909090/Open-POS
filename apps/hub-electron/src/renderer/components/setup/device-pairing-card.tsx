import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Check, ChefHat, QrCode, RefreshCw, Smartphone, UserRoundCheck, X, type LucideIcon } from "lucide-react";
import { formatPosDateTime } from "@gaurav-pos/shared";
import { type NoticeSetter, messageOf } from "../../lib/format.js";
import type { ManagerApprovalRequest } from "../../hooks/use-manager-approval.js";
import { hubApi, type LocalDevice, type PairingCodeResult, type Role } from "../../hub-api.js";
import { SetupCard } from "./setup-card.js";
import { openHubSection } from "./settings-workspace.js";
import { StaffDeviceList } from "./staff-device-list.js";
import { ConfirmationDialog } from "../ui/confirmation-dialog.js";

const roleOptions: Array<{
  role: Role;
  title: string;
  icon: LucideIcon;
  permissions: string;
}> = [
  {
    role: "captain",
    title: "Captain",
    icon: UserRoundCheck,
    permissions: "Orders, billing, transfers and payment QR",
  },
  {
    role: "waiter",
    title: "Waiter",
    icon: Smartphone,
    permissions: "Tables, menu, KOT and payment QR display",
  },
  {
    role: "kitchen",
    title: "Kitchen",
    icon: ChefHat,
    permissions: "Kitchen tickets and payment QR display",
  },
];

export function DevicePairingCard({
  devices,
  loading,
  loadFailed = false,
  setNotice,
  requestManagerApproval,
  onChanged,
  onRefresh,
}: {
  devices: LocalDevice[];
  loading: boolean;
  loadFailed?: boolean;
  setNotice: NoticeSetter;
  requestManagerApproval: ManagerApprovalRequest;
  onChanged: () => Promise<void>;
  onRefresh?: () => void;
}) {
  const [deviceName, setDeviceName] = useState("");
  const [role, setRole] = useState<Role>("waiter");
  const [pairing, setPairing] = useState<PairingCodeResult | null>(null);
  const [pairingRole, setPairingRole] = useState<Role>("waiter");
  const [adding, setAdding] = useState<boolean | null>(null);
  const [revoking, setRevoking] = useState<LocalDevice | null>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const restoreCreateFocus = useRef(false);

  const activeDevices = devices.filter((device) => device.id !== "device-local-admin" && device.status === "active");
  const staff = activeDevices.filter((device) => device.role !== "admin");
  const admins = activeDevices.filter((device) => device.role === "admin");
  const connected = staff.filter((device) => device.connected).length;
  const hasPresence = staff.every((device) => typeof device.connected === "boolean");
  const showPairing = adding ?? staff.length === 0;

  useEffect(() => {
    if (!pairing) return;
    const expiry = setTimeout(() => setPairing(null), Math.max(0, Date.parse(pairing.expiresAt) - Date.now()));
    return () => clearTimeout(expiry);
  }, [pairing]);

  const createPairing = useMutation({
    mutationFn: async () => {
      const managerApproval = await requestManagerApproval({
        title: "Approve Device Pairing",
        message:
          role === "captain"
            ? "Captain phones can bill, settle payments, and shift running tables. Only create this QR when the phone is in front of you."
            : "This creates a one-time QR code that lets a phone join this hub.",
        defaultReason: `Pair ${deviceName.trim() || `${role} device`}`,
        confirmLabel: "Create QR",
      }).catch(() => null);
      if (!managerApproval) {
        restoreCreateFocus.current = true;
        return null;
      }
      return hubApi.createPairingCode({
        deviceName: deviceName.trim() || `${role} device`,
        role,
        expiresInMinutes: 10,
        managerApproval,
      });
    },
    onSuccess: async (result) => {
      if (!result) return;
      setAdding(true);
      setPairing(result);
      setPairingRole(role);
      setNotice({
        tone: "good",
        text: "QR code created. Scan it from the phone app within 10 minutes.",
      });
      await onChanged();
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });

  useEffect(() => {
    if (createPairing.isPending || !restoreCreateFocus.current) return;
    restoreCreateFocus.current = false;
    createButton.current?.focus();
  }, [createPairing.isPending]);

  const revoke = useMutation({
    mutationFn: hubApi.revokeDevice,
    onSuccess: async () => {
      setRevoking(null);
      setNotice({ tone: "good", text: "Device revoked." });
      await onChanged();
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });

  return (
    <SetupCard
      title="Pair phones and devices"
      done={staff.length > 0}
      icon={<QrCode size={20} />}
      summary={`${staff.length} paired devices`}
    >
      <div className="device-overview">
        <div className="device-counts" role="status">
          {loadFailed ? (
            "Device status unavailable"
          ) : (
            <>
              <span>
                <strong>{staff.length}</strong> paired
              </span>
              {hasPresence && (
                <span className="device-live">
                  <strong>{connected}</strong> connected
                </span>
              )}
            </>
          )}
        </div>
        <div className="row-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={onRefresh ?? (() => void onChanged())}
            disabled={loading}
          >
            <RefreshCw size={15} /> Refresh
          </button>
          <button
            type="button"
            aria-expanded={showPairing}
            aria-controls="pairing-create"
            disabled={createPairing.isPending}
            onClick={() => setAdding(!showPairing)}
          >
            {showPairing ? <X size={16} /> : <QrCode size={16} />}
            {showPairing ? "Hide pairing" : "Pair a new phone"}
          </button>
        </div>
      </div>
      <section
        id="pairing-create"
        className="pairing-create"
        aria-labelledby="pairing-create-title"
        hidden={!showPairing}
        onFocus={() => setAdding(true)}
      >
        <h3 id="pairing-create-title">Pair a new phone</h3>
        <div className="role-card-grid" role="group" aria-label="Staff device role">
          {roleOptions.map((option) => (
            <button
              key={option.role}
              type="button"
              className={`role-card ${role === option.role ? "active" : ""}`}
              aria-pressed={role === option.role}
              disabled={createPairing.isPending}
              onClick={() => setRole(option.role)}
            >
              <strong>
                <option.icon size={16} aria-hidden="true" />
                {option.title}
                {role === option.role && <Check size={16} aria-hidden="true" />}
              </strong>
              <small>{option.permissions}</small>
            </button>
          ))}
        </div>
        <form
          className="pairing-form pairing-create-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!createPairing.isPending) createPairing.mutate();
          }}
        >
          <label>
            Device name
            <input
              value={deviceName}
              disabled={createPairing.isPending}
              onChange={(event) => setDeviceName(event.target.value)}
              placeholder={`${roleOptions.find((option) => option.role === role)?.title} phone 1`}
            />
          </label>
          <button ref={createButton} type="submit" disabled={createPairing.isPending}>
            <QrCode size={16} /> {createPairing.isPending ? "Creating…" : "Create QR code"}
          </button>
        </form>
        {pairing ? (
          <section className="pairing-card">
            <div className="pairing-qr-panel">
              <img src={pairing.qrDataUrl} alt="Device pairing QR code" />
              <div className="pairing-code">
                <strong>Code {pairing.code}</strong>
                <span>Expires {formatPosDateTime(pairing.expiresAt)}</span>
              </div>
            </div>
            <div className="pairing-side">
              <div className="pairing-address">
                <span>Hub address for this code</span>
                <strong>{pairing.pairingPayload.hubUrl}</strong>
              </div>
              <ol className="pairing-steps">
                <li>
                  On the same network, open Gaurav POS on the phone. If already paired, choose{" "}
                  <strong>Settings → Edit</strong>.
                </li>
                <li>
                  Tap <strong>Scan pairing QR</strong>, or enter the hub address above and code{" "}
                  <strong>{pairing.code}</strong>.
                </li>
                <li>
                  The phone opens as{" "}
                  <strong>{roleOptions.find((option) => option.role === pairingRole)?.title ?? pairingRole}</strong>{" "}
                  once paired.
                </li>
              </ol>
              <p className="soft-note">
                Wrong address?{" "}
                <button type="button" className="settings-jump" onClick={() => openHubSection("cloud")}>
                  Edit the hub public URL
                </button>{" "}
                and create a new code.
              </p>
              <details className="pairing-payload-panel">
                <summary>Pair without scanning</summary>
                <span>Use this payload only if QR scanning is unavailable.</span>
                <textarea aria-label="Manual pairing payload" readOnly value={pairing.pairingPayloadText} />
              </details>
            </div>
          </section>
        ) : null}
      </section>
      {(devices.length > 0 || !loadFailed) && (
        <StaffDeviceList
          staff={staff}
          admins={admins}
          showPresence={!loadFailed && hasPresence}
          busy={revoke.isPending}
          onRevoke={setRevoking}
        />
      )}
      <ConfirmationDialog
        open={Boolean(revoking)}
        title={`Revoke ${revoking?.name ?? "device"}?`}
        message={
          revoking?.role === "admin"
            ? "This admin session will lose access to the hub."
            : "This phone will lose access to the hub. To use it again, create a new pairing code."
        }
        confirmLabel={revoke.isPending ? "Revoking…" : "Revoke device"}
        danger
        busy={revoke.isPending}
        onCancel={() => {
          if (!revoke.isPending) setRevoking(null);
        }}
        onConfirm={() => {
          if (revoking && !revoke.isPending) revoke.mutate(revoking.id);
        }}
      />
    </SetupCard>
  );
}
