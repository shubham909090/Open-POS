import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, CloudDownload, DatabaseBackup, ReceiptText, Server, Wifi, type LucideIcon } from "lucide-react";
import { useContext } from "react";

import { hubApi } from "../../hub-api.js";
import type { OnlineUpdateStateStatus } from "../../hub-api-types.js";
import { messageOf, type NoticeSetter } from "../../lib/format.js";
import { SettingsPageActiveContext } from "../setup/setup-card.js";
import { useHubStore } from "../../store.js";

const unsentUpdateMessage = "Send or discard unsent items before updating.";
function unsentQuantity(drafts: ReturnType<typeof useHubStore.getState>["drafts"]) {
  return Object.values(drafts).reduce((total, items) => total + Object.values(items).reduce((count, item) => count + Math.max(0, item.quantity), 0), 0);
}

export function AppUpdatePanel({ setNotice }: { setNotice: NoticeSetter }) {
  const queryClient = useQueryClient();
  const active = useContext(SettingsPageActiveContext);
  const unsentItems = useHubStore((state) => unsentQuantity(state.drafts));
  const updateStatus = useQuery({
    queryKey: ["app-update-status"],
    queryFn: hubApi.updateStatus,
    enabled: active,
    retry: false,
  });
  const installOnlineUpdate = useMutation({
    mutationFn: () => {
      if (unsentQuantity(useHubStore.getState().drafts) > 0) throw new Error(unsentUpdateMessage);
      return hubApi.installOnlineUpdate();
    },
    onMutate: () => useHubStore.getState().setUpdating(true),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["app-update-status"] });
      if ("installing" in result) {
        setNotice({
          tone: "good",
          text: `Update downloaded. Backup created: ${result.backup.fileName}. Installing now.`,
        });
      } else {
        useHubStore.getState().setUpdating(false);
        setNotice({
          tone: "good",
          text: `Hub is up to date: ${result.currentVersion}`,
        });
      }
    },
    onError: (error) => {
      useHubStore.getState().setUpdating(false);
      void queryClient.invalidateQueries({ queryKey: ["app-update-status"] });
      setNotice({ tone: "bad", text: messageOf(error) });
    },
  });

  const status = updateStatus.data;
  const online = status?.online;
  const activeOrderCount = status?.activeOrderCount ?? 0;
  const busy = installOnlineUpdate.isPending || (online &&
    ["checking", "available", "downloading", "downloaded", "installing"].includes(online.status));
  const updateDisabled = busy || !status || !online?.enabled || unsentItems > 0 || updateStatus.isError;
  const failed = online?.status === "error";
  const previousAttempt = failed && status?.pending;
  const backupName = online?.lastBackupFileName ?? status?.previous?.preUpdateBackupFileName;
  const rollbackReady = status?.rollbackAvailable || status?.baselineRegistered;

  return (
    <section className="panel app-update-panel" aria-label="Hub update">
      <header className="update-version">
        <Server size={21} aria-hidden />
        <div>
          <strong>Gaurav POS Hub</strong>
          <p role="status">{status ? `App ${status.appVersion} · DB ${status.dbSchemaVersion}` :
            updateStatus.isError ? "Update status unavailable" : "Loading update status…"}</p>
        </div>
      </header>
      {failed && (
        <section role="alert" className="update-recovery">
          <CircleAlert size={18} aria-hidden />
          <div>
            <strong>{previousAttempt ? `Version ${previousAttempt.version} did not install` : "Update interrupted"}</strong>
            <p>{online.message ?? "Check your connection and try again."}</p>
            {previousAttempt && <details>
              <summary>Installer and backup details</summary>
              <p>Downloaded installer</p>
              <code>{previousAttempt.installerPath}</code>
              {backupName && <>
                <p>Pre-update backup</p>
                <code>{backupName}</code>
              </>}
            </details>}
          </div>
        </section>
      )}
      {status && online && <div className="update-status-grid">
        <UpdateRow icon={Wifi} title="Online updater" ready={online.enabled && !failed}
          badge={failed ? "Needs attention" : !online.enabled ? "Unavailable" : busy ? "Working" : "Ready"}
          detail={failed ? `Running version ${status.appVersion}` :
            onlineStatusText(online.status, online.availableVersion, online.downloadPercent)} />
        <UpdateRow icon={ReceiptText} title="Running orders" ready={activeOrderCount === 0}
          badge={activeOrderCount ? "Blocked" : "Clear"}
          detail={activeOrderCount === 0 ? "All orders are closed" :
            `Close or settle ${activeOrderCount} running order${activeOrderCount === 1 ? "" : "s"} before updating.`} />
        <UpdateRow icon={DatabaseBackup} title="Rollback" ready={Boolean(rollbackReady)}
          badge={rollbackReady ? "Ready" : "Backup only"} detail={rollbackStatusText(status)} />
      </div>}
      {status && <div className="update-action-card">
        {unsentItems > 0 && <p className="warning-text" role="status">{unsentUpdateMessage} {unsentItems} unsent item{unsentItems === 1 ? "" : "s"}.</p>}
        <div className="update-action-row">
          <p>Hub saves a backup and closes for Windows setup. Keep this PC on until Hub reopens.</p>
          <button
            type="button"
            className="primary-button"
            data-update-trigger
            disabled={updateDisabled}
            onClick={() => {
              if (unsentQuantity(useHubStore.getState().drafts) > 0) {
                setNotice({ tone: "bad", text: unsentUpdateMessage });
                return;
              }
              if (updateDisabled) return;
              if (activeOrderCount > 0) {
                setNotice({
                  tone: "bad",
                  text: `Close or settle ${activeOrderCount} running order(s) before updating.`,
                });
                return;
              }
              installOnlineUpdate.mutate();
            }}
          >
            <CloudDownload size={18} aria-hidden /> {busy ? "Updating…" : failed ? "Retry update" : "Update app"}
          </button>
        </div>
        {!failed && online?.message && <p className="soft-note">{online.message}</p>}
      </div>}
      {updateStatus.error ? (
        <div role="alert" className="settings-info-row">
          <p className="warning-text">{messageOf(updateStatus.error)}</p>
          <button
            type="button"
            className="secondary-button"
            disabled={updateStatus.isFetching}
            onClick={() => void updateStatus.refetch()}
          >
            Retry status check
          </button>
        </div>
      ) : null}
    </section>
  );
}

function UpdateRow({ icon: Icon, title, ready, badge, detail }: {
  icon: LucideIcon; title: string; ready: boolean; badge: string; detail: string;
}) {
  return (
    <article className={`update-status-card ${ready ? "ready" : "warning"}`}>
      <Icon size={17} aria-hidden />
      <div><strong>{title}</strong><span>{detail}</span></div>
      <span className={`record-status ${ready ? "active" : "warning"}`}>{badge}</span>
    </article>
  );
}

function rollbackStatusText(status?: {
  rollbackAvailable: boolean;
  baselineRegistered: boolean;
}): string {
  if (!status) return "Loading";
  if (status.rollbackAvailable) return "Installer rollback available";
  if (status.baselineRegistered) return "Baseline ready for next update";
  return "First update creates DB backup only";
}

function onlineStatusText(
  status: OnlineUpdateStateStatus,
  availableVersion: string | null,
  downloadPercent: number | null,
): string {
  if (status === "checking") return "Checking latest release";
  if (status === "available")
    return availableVersion
      ? `Update ${availableVersion} available`
      : "Update available";
  if (status === "downloading")
    return `Downloading${downloadPercent === null ? "" : ` ${downloadPercent}%`}`;
  if (status === "downloaded") return "Downloaded";
  if (status === "installing") return "Installing";
  if (status === "up_to_date") return "Up to date";
  if (status === "error") return "Needs attention";
  if (status === "disabled") return "Unavailable";
  return "Checks for a newer version before installing";
}
