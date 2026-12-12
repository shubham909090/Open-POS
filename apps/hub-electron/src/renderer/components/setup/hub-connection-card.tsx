import { useMutation } from "@tanstack/react-query";
import { Cloud, CloudOff, CloudUpload, KeyRound, LockKeyhole, Settings } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { hubApi, type Bootstrap } from "../../hub-api.js";
import type { ManagerApprovalRequest } from "../../hooks/use-manager-approval.js";
import { messageOf, type NoticeSetter } from "../../lib/format.js";
import { SetupCard } from "./setup-card.js";

export function HubConnectionCard({
  bootstrap,
  setNotice,
  requestManagerApproval,
  onSaved,
}: {
  bootstrap: Bootstrap;
  setNotice: NoticeSetter;
  requestManagerApproval: ManagerApprovalRequest;
  onSaved: () => Promise<unknown> | unknown;
}) {
  const [cloudUrl, setCloudUrl] = useState(bootstrap.setup?.hubConnection?.cloudUrl ?? "");
  const [installationId, setInstallationId] = useState(bootstrap.setup?.hubConnection?.installationId ?? "");
  const [syncSecret, setSyncSecret] = useState(bootstrap.setup?.hubConnection?.syncSecret ?? "");
  const [hubPublicUrl, setHubPublicUrl] = useState(bootstrap.setup?.hubConnection?.hubPublicUrl ?? "");
  const [setupKey, setSetupKey] = useState("");
  const [connectionEditing, setConnectionEditing] = useState(!bootstrap.setup?.hubConnection?.configured);
  const connectionConfigured = Boolean(bootstrap.setup?.hubConnection?.configured);
  const addressChanged = hubPublicUrl.trim() !== (bootstrap.setup?.hubConnection?.hubPublicUrl ?? "");
  const cloudBackupEnabled = Boolean(bootstrap.setup?.cloudBackupEnabled);
  const masterPinConfigured = Boolean(bootstrap.setup?.masterPinConfigured);
  const license = bootstrap.setup?.license;
  const edited = useRef(false);

  useEffect(() => {
    const connection = bootstrap.setup?.hubConnection;
    if (!connection || edited.current) return;
    setCloudUrl(connection.cloudUrl);
    setInstallationId(connection.installationId);
    setSyncSecret(connection.syncSecret);
    setHubPublicUrl(connection.hubPublicUrl);
  }, [bootstrap.setup?.hubConnection]);

  const revealHubConnection = useMutation({
    mutationFn: (pin: string) => hubApi.hubConnection(pin),
    onSuccess: (result) => {
      edited.current = true;
      setCloudUrl(result.cloudUrl);
      setInstallationId(result.installationId);
      setSyncSecret(result.syncSecret);
      setHubPublicUrl(result.hubPublicUrl);
      setConnectionEditing(true);
      setNotice({ tone: "good", text: "Cloud connection details shown." });
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });

  const saveHubConnection = useMutation({
    mutationFn: (pin: string) => hubApi.updateHubConnection({ cloudUrl, installationId, syncSecret, hubPublicUrl }, pin),
    onSuccess: async () => {
      edited.current = false;
      await onSaved();
      setConnectionEditing(false);
      setNotice({ tone: "good", text: "Cloud connection saved." });
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });

  const testHubConnection = useMutation({
    mutationFn: (pin: string) => hubApi.testHubConnection(pin),
    onSuccess: (result) => setNotice({ tone: result.status === "connected" ? "good" : "bad", text: result.message }),
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });

  const activateLicense = useMutation({
    mutationFn: () => hubApi.activateLicense({ cloudUrl, setupKey, hubLabel: "Main hub" }),
    onSuccess: async (result) => {
      setSetupKey("");
      await onSaved();
      setConnectionEditing(false);
      setNotice({ tone: result?.status === "locked" ? "bad" : "good", text: result?.message ?? "License activated." });
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });

  const checkLicense = useMutation({
    mutationFn: () => hubApi.checkLicense(),
    onSuccess: async (result) => {
      await onSaved();
      setNotice({ tone: result?.status === "locked" ? "bad" : "good", text: result?.message ?? "License checked." });
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });

  const updateCloudBackup = useMutation({
    mutationFn: ({ enabled, masterApproval }: { enabled: boolean; masterApproval: { pin: string; reason: string; approvedBy: string } }) =>
      hubApi.updateCloudBackup({ enabled, masterApproval }),
    onSuccess: async (result) => {
      await onSaved();
      setNotice({ tone: "good", text: result.enabled ? "Cloud Backup enabled." : "Cloud Backup disabled." });
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });

  const approveConnectionAction = async (title: string, defaultReason: string) =>
    requestManagerApproval({ title, defaultReason, confirmLabel: "Continue" }).catch(() => null);

  const toggleCloudBackup = async () => {
    const enabled = !cloudBackupEnabled;
    const approval = await requestManagerApproval({
      title: enabled ? "Enable Cloud Backup" : "Disable Cloud Backup",
      defaultReason: enabled ? "Enable cloud backup" : "Disable cloud backup",
      message: enabled
        ? "Cloud Backup will start sending local backup rows to cloud storage."
        : "Cloud Backup will stop sending backup rows to cloud storage. License checks and app updates will continue.",
      pinLabel: "Master PIN",
      approvedBy: "owner",
      confirmLabel: enabled ? "Turn On" : "Turn Off",
      danger: !enabled
    }).catch(() => null);
    if (approval) updateCloudBackup.mutate({ enabled, masterApproval: approval });
  };

  return (
    <SetupCard
      title="Hub connection and security"
      done={connectionConfigured}
      icon={<Settings size={20} />}
      summary={connectionConfigured ? "Cloud connection saved" : "Add cloud connection"}
    >
      {connectionConfigured && !connectionEditing ? (
        <>
          <section className="cloud-details">
            <h3 className="settings-section-title"><Cloud size={20} /> Saved connection</h3>
            <dl className="cloud-fields">
              <div>
                <dt>Cloud URL</dt>
                <dd>{bootstrap.setup?.hubConnection?.cloudUrl}</dd>
              </div>
              <div>
                <dt>Hub connection ID</dt>
                <dd>{bootstrap.setup?.hubConnection?.installationId}</dd>
              </div>
              <div>
                <dt>Hub public URL</dt>
                <dd>{bootstrap.setup?.hubConnection?.hubPublicUrl || "Use automatic address"}</dd>
              </div>
              <div>
                <dt>Sync secret</dt>
                <dd><LockKeyhole size={14} /> Hidden</dd>
              </div>
            </dl>
            <div className="row-actions">
              <button
                type="button"
                onClick={async () => {
                  const approval = await approveConnectionAction("Test cloud connection", "Test hub cloud connection");
                  if (approval) testHubConnection.mutate(approval.pin);
                }}
                disabled={testHubConnection.isPending}
              >
                {testHubConnection.isPending ? "Testing…" : "Test cloud connection"}
              </button>
              <button type="button" className="secondary-button" onClick={() => setConnectionEditing(true)}>
                Edit
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={async () => {
                  const approval = await approveConnectionAction("Show cloud connection secrets", "Reveal saved hub cloud connection");
                  if (approval) revealHubConnection.mutate(approval.pin);
                }}
                disabled={revealHubConnection.isPending}
              >
                Show saved details
              </button>
            </div>
          </section>
          <section className="settings-info-row cloud-option">
            <div>
              <h3 className="settings-section-title"><KeyRound size={18} /> License
                <span className={`record-status ${license?.status === "active" ? "active" : license?.status === "locked" ? "danger" : "warning"}`}>
                  {license?.status ?? "missing"}
                </span>
              </h3>
              {license?.message && <p>{license.message}</p>}
              {license?.licenseValidUntil && <p>Valid until {license.licenseValidUntil.slice(0, 10)}</p>}
              {license?.hoursUntilOfflineLock !== undefined && <p>Offline lock in {license.hoursUntilOfflineLock}h</p>}
            </div>
            <button type="button" className="secondary-button" onClick={() => checkLicense.mutate()} disabled={checkLicense.isPending}>
              {checkLicense.isPending ? "Checking…" : "Check license"}
            </button>
          </section>
          <section className="settings-info-row cloud-option">
            <div>
              <h3 className="settings-section-title"><CloudUpload size={18} /> Cloud Backup</h3>
              <p>Cloud Backup {cloudBackupEnabled ? "On" : "Off"} · License checks and app updates stay active</p>
              {!masterPinConfigured && <p className="branding-lock"><LockKeyhole size={14} />Create Master PIN first to change Cloud Backup.</p>}
            </div>
            <button
              type="button"
              className="secondary-button"
              onClick={() => void toggleCloudBackup()}
              disabled={!masterPinConfigured || updateCloudBackup.isPending}
            >
              {cloudBackupEnabled ? <CloudOff size={16} /> : <CloudUpload size={16} />}
              {cloudBackupEnabled ? "Turn Off Cloud Backup" : "Turn On Cloud Backup"}
            </button>
          </section>
        </>
      ) : (
        <>
          <h3 className="settings-section-title"><Cloud size={20} /> {connectionConfigured ? "Edit connection" : "Connect this hub"}</h3>
          <p className="soft-note">Activate with a cloud URL and setup key, or save the connection ID and secret from an existing installation.</p>
          <form className="template-form hub-connection-form" onSubmit={(event) => event.preventDefault()}>
            <input className="sr-only" name="username" tabIndex={-1} autoComplete="username" value="hub-sync" readOnly aria-hidden="true" />
            <label>
              Cloud URL
              <input value={cloudUrl} onChange={(event) => { edited.current = true; setCloudUrl(event.target.value); }} placeholder="https://your-deployment.convex.site" autoComplete="off" />
            </label>
            <label>
              Setup key
              <input value={setupKey} onChange={(event) => { edited.current = true; setSetupKey(event.target.value); }} placeholder="GAV-..." autoComplete="off" />
            </label>
            <label>
              Hub connection ID
              <input value={installationId} onChange={(event) => { edited.current = true; setInstallationId(event.target.value); }} autoComplete="off" />
            </label>
            <label>
              Sync secret
              <input value={syncSecret} onChange={(event) => { edited.current = true; setSyncSecret(event.target.value); }} type="password" autoComplete="current-password" />
            </label>
            <label className="hub-public-address">
              Hub public URL
              <input aria-describedby="hub-address-note" value={hubPublicUrl} onChange={(event) => { edited.current = true; setHubPublicUrl(event.target.value); }} placeholder="http://192.168.1.20:3737" autoComplete="off" />
              <small id="hub-address-note" className="field-help">Pairing codes use this address. Leave blank to let the hub choose one.</small>
            </label>
            <div className="row-actions hub-connection-actions">
              <button
                type="button"
                className="secondary-button"
                disabled={activateLicense.isPending || !cloudUrl.trim() || !setupKey.trim()}
                onClick={() => activateLicense.mutate()}
              >
                Activate license
              </button>
              <button
                type="button"
                disabled={saveHubConnection.isPending || (!connectionConfigured && !addressChanged && !cloudUrl.trim() && !installationId.trim() && !syncSecret.trim())}
                onClick={async () => {
                  const approval = await approveConnectionAction("Save cloud connection", "Save hub cloud connection");
                  if (approval) saveHubConnection.mutate(approval.pin);
                }}
              >
                {saveHubConnection.isPending ? "Saving…" : "Save connection"}
              </button>
              {connectionConfigured ? (
                <button type="button" className="secondary-button" onClick={() => {
                  edited.current = false;
                  const connection = bootstrap.setup?.hubConnection;
                  if (connection) {
                    setCloudUrl(connection.cloudUrl);
                    setInstallationId(connection.installationId);
                    setSyncSecret(connection.syncSecret);
                    setHubPublicUrl(connection.hubPublicUrl);
                  }
                  setSetupKey("");
                  setConnectionEditing(false);
                }}>
                  Cancel
                </button>
              ) : null}
              <button
                type="button"
                className="secondary-button"
                onClick={async () => {
                  const approval = await approveConnectionAction("Test cloud connection", "Test hub cloud connection");
                  if (approval) testHubConnection.mutate(approval.pin);
                }}
                disabled={testHubConnection.isPending}
              >
                {testHubConnection.isPending ? "Testing…" : "Test cloud connection"}
              </button>
            </div>
          </form>
        </>
      )}
    </SetupCard>
  );
}
