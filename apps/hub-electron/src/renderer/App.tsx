import {
  QueryClientProvider,
  useMutation,
  useQuery,
} from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ArrowRight, LockKeyhole, RefreshCw, Store, Unplug, X } from "lucide-react";
import { feedbackTiming, managerPinSchema } from "@gaurav-pos/shared";
import { Button } from "./components/ui/button.js";
import {
  HubLoading,
  HubNavigation,
  WorkspaceStatus,
  hubNavigation,
} from "./components/hub-navigation.js";
import { Dialog } from "./components/ui/dialog.js";
import { Input } from "./components/ui/input.js";
import { Notice } from "./components/ui/notice.js";
import { deliveryLimits } from "../config/delivery.js";
import { DeliveryView } from "./components/delivery/delivery-view.js";
import { updateHandoffTiming } from "../config/update-handoff.js";
import { openHubSection } from "./components/setup/settings-workspace.js";
import { UpdateProgressOverlay } from "./components/advanced/update-progress-overlay.js";
import {
  clearAuthToken,
  getAuthToken,
  hubApi,
  setAuthToken,
} from "./hub-api.js";
import { useHubStore } from "./store.js";
import { useAppearance } from "./hooks/use-appearance.js";
import { connectHubRealtime, getRealtimeInvalidationKeys } from "./realtime.js";
import {
  useManagerApproval,
  ManagerApprovalModal,
} from "./hooks/use-manager-approval.js";
import { messageOf } from "./lib/format.js";
import { createHubQueryClient } from "./lib/query-client.js";

import { SetupView } from "./components/setup/setup-view.js";
import { OrdersView } from "./components/orders/orders-view.js";
import { EventModeStrip } from "./components/events/event-mode-strip.js";
import { EventsView } from "./components/events/events-view.js";
import { AlcoholView } from "./components/alcohol/alcohol-view.js";
import { KitchenView } from "./components/kitchen/kitchen-view.js";
import { ReportsView } from "./components/reports/reports-view.js";
import { AdvancedView } from "./components/advanced/advanced-view.js";

import "./styles/tokens.css";
import "./styles/globals.css";
import "./styles/hub-shell.css";
import "./styles/layout-primitives.css";
import "./styles/row-primitives.css";
import "./styles/action-primitives.css";
import "./styles.css";
import "./styles/setup.css";
import "./styles/records.css";
import "./styles/orders.css";
import "./styles/order-table-map.css";
import "./styles/order-billing.css";
import "./styles/order-revision.css";
import "./styles/order-state-editor.css";
import "./styles/order-transfer.css";
import "./styles/order-workspace.css";
import "./styles/printer.css";
import "./styles/print-layout.css";
import "./styles/pairing.css";
import "./styles/app-update.css";
import "./styles/components.css";
import "./styles/alcohol.css";
import "./styles/kitchen.css";
import "./styles/reports.css";
import "./styles/report-history.css";
import "./styles/report-stock-movements.css";
import "./styles/responsive.css";

const seenUpdateFailureKey = "hub-update-failure-seen";
const pinRule = managerPinSchema.shape.newPin;
const queryClient = createHubQueryClient();

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <HubShell />
    </QueryClientProvider>
  );
}

function sessionRejected(error: Error | null) {
  return error !== null && "status" in error && error.status === 401;
}

function HubShell() {
  useAppearance();
  const [pin, setPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [unlockModalOpen, setUnlockModalOpen] = useState(false);
  const [lockedHere, setLockedHere] = useState(false);
  const [notice, setNotice] = useState<{
    tone: "good" | "bad";
    text: string;
    update?: boolean;
  } | null>(null);
  useEffect(() => {
    if (notice?.tone !== "good") return;
    const timer = setTimeout(() => {
      setNotice((current) => current === notice ? null : current);
    }, feedbackTiming.successNoticeMs);
    return () => clearTimeout(timer);
  }, [notice]);
  const managerApproval = useManagerApproval();
  const view = useHubStore((s) => s.view);
  const setView = useHubStore((s) => s.setView);
  const selectedTableId = useHubStore((s) => s.selectedTableId);
  const updating = useHubStore((s) => s.updating);
  const sessionStatus = useQuery({
    queryKey: ["admin-session-status"],
    queryFn: hubApi.adminSessionStatus,
  });
  const bootstrap = useQuery({
    queryKey: ["bootstrap"],
    queryFn: hubApi.bootstrap,
    retry: (count, error) => !sessionRejected(error) && count < 1,
  });
  // A failed refetch may leave the last restaurant data in the query cache.
  const locked = lockedHere || sessionRejected(bootstrap.error);
  const workspace = locked ? undefined : bootstrap.data;
  const hubUnlocked = Boolean(workspace);
  const deliveryAttention = useQuery({
    queryKey: ["delivery-attention"],
    queryFn: hubApi.deliveryAttention,
    enabled: hubUnlocked,
    retry: false,
    refetchInterval: deliveryLimits.refreshMs,
  });
  const [checkedRestart, setCheckedRestart] = useState(false);
  const update = useQuery({
    queryKey: ["app-update-status"],
    queryFn: hubApi.updateStatus,
    enabled: hubUnlocked && (!checkedRestart || updating),
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: updating ? updateHandoffTiming.progressPollMs : false,
  });
  useEffect(() => {
    if (checkedRestart || !hubUnlocked || update.isPending || updating) return;
    setCheckedRestart(true);
    const online = update.data?.online;
    if (online?.status === "error") {
      // One reminder per failed attempt. App updates keeps the details until it is retried.
      const attempt = `${online.availableVersion ?? online.message}|${online.lastBackupFileName ?? ""}`;
      if (localStorage.getItem(seenUpdateFailureKey) === attempt) return;
      localStorage.setItem(seenUpdateFailureKey, attempt);
      setNotice({
        tone: "bad",
        text: `The update${online.availableVersion ? ` to ${online.availableVersion}` : ""} did not finish. Hub ${online.currentVersion} is working normally.`,
        update: true,
      });
    } else if (online?.status === "idle" && online.message) {
      setNotice({ tone: "good", text: online.message });
    }
  }, [checkedRestart, hubUnlocked, update.data, update.isPending, updating]);
  const managerPinConfigured =
    bootstrap.data?.setup?.managerPinConfigured ??
    sessionStatus.data?.managerPinConfigured ??
    true;
  const firstRunNeedsPin = sessionStatus.data?.managerPinConfigured === false;

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [view]);

  useEffect(() => {
    const handleFocusRepair = (event: KeyboardEvent) => {
      if (!event.ctrlKey || !event.shiftKey || event.key.toLowerCase() !== "f")
        return;
      event.preventDefault();
      void window.gauravPos?.repairFocus?.();
    };
    window.addEventListener("keydown", handleFocusRepair);
    return () => window.removeEventListener("keydown", handleFocusRepair);
  }, []);

  useEffect(() => {
    if (!hubUnlocked) return;
    const pendingKeys = new Map<string, readonly unknown[]>();
    let invalidateTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = connectHubRealtime({
      token: getAuthToken(),
      onEvent: (event) => {
        for (const queryKey of getRealtimeInvalidationKeys(event)) {
          pendingKeys.set(JSON.stringify(queryKey), queryKey);
        }
        if (invalidateTimer) return;
        invalidateTimer = setTimeout(() => {
          invalidateTimer = null;
          const keys = [...pendingKeys.values()];
          pendingKeys.clear();
          for (const queryKey of keys) {
            void queryClient.invalidateQueries({ queryKey });
          }
        }, 250);
      },
    });
    return () => {
      if (invalidateTimer) clearTimeout(invalidateTimer);
      unsubscribe();
    };
  }, [hubUnlocked]);

  const createPin = useMutation({
    mutationFn: () => hubApi.setManagerPin({ newPin, updatedBy: "admin" }),
    onSuccess: async () => {
      setNotice({
        tone: "good",
        text: "Manager PIN created. Use it to unlock the hub.",
      });
      setNewPin("");
      await queryClient.invalidateQueries({
        queryKey: ["admin-session-status"],
      });
    },
    onError: (err) => setNotice({ tone: "bad", text: messageOf(err) }),
  });

  const unlock = useMutation({
    mutationFn: () => hubApi.unlockAdminSession(pin),
    onSuccess: async (result) => {
      setAuthToken(result.token);
      setPin("");
      await queryClient.invalidateQueries();
      setLockedHere(false);
      setNotice({ tone: "good", text: "Hub unlocked." });
    },
  });

  function openUnlock() {
    unlock.reset();
    setPin("");
    setUnlockModalOpen(true);
  }

  async function lockHub() {
    try {
      await hubApi.lockAdminSession();
    } catch {
      /* noop */
    }
    setLockedHere(true);
    clearAuthToken();
    await queryClient.invalidateQueries();
    setNotice(null);
  }

  /* ─── First run: create PIN ─── */
  if (firstRunNeedsPin) {
    return (
      <main className="pin-setup">
        <section className="pin-setup-content" aria-labelledby="pin-setup-title">
          <header className="pin-setup-heading">
            <span className="session-symbol"><Store size={25} aria-hidden /></span>
            <h1 id="pin-setup-title">Create manager PIN</h1>
            <p>Use this PIN to unlock the hub and approve reprints, cancellations and settings changes.</p>
          </header>
          {notice ? (
            <Notice variant={notice.tone === "good" ? "success" : "error"}>
              <span className="flex-1">{notice.text}</span>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Dismiss notification"
                onClick={() => setNotice(null)}
              >
                <X size={14} />
              </Button>
            </Notice>
          ) : null}
          <form
            className="pin-setup-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (pinRule.safeParse(newPin).success && !createPin.isPending) createPin.mutate();
            }}
          >
            <input
              className="sr-only"
              name="username"
              tabIndex={-1}
              autoComplete="username"
              value="manager"
              readOnly
              aria-hidden="true"
            />
            <Input
              label="Manager PIN"
              className="pin-setup-input"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value)}
              type="password"
              autoComplete="new-password"
              autoFocus
              minLength={pinRule.minLength ?? undefined}
              maxLength={pinRule.maxLength ?? undefined}
              required
              aria-describedby="pin-setup-hint"
            />
            <small id="pin-setup-hint" aria-live="polite" className={newPin && !pinRule.safeParse(newPin).success ? "pin-setup-hint warn" : "pin-setup-hint"}>
              {newPin && !pinRule.safeParse(newPin).success ? `Enter ${pinRule.minLength} to ${pinRule.maxLength} characters.` : `Use at least ${pinRule.minLength} characters.`}
            </small>
            <Button
              type="submit"
              variant="accent"
              size="touch"
              disabled={!pinRule.safeParse(newPin).success || createPin.isPending}
            >
              {createPin.isPending ? "Creating…" : "Create PIN"}
              <ArrowRight size={17} aria-hidden />
            </Button>
          </form>
        </section>
      </main>
    );
  }

  /* ─── Main layout ─── */
  return (
    <main className="hub-shell">
      <a className="skip-link" href="#workspace-content">
        Skip to content
      </a>
      <HubNavigation
        view={view}
        onChange={setView}
        unlocked={hubUnlocked}
        deliveryCount={hubUnlocked ? deliveryAttention.data?.count : 0}
        managerPinConfigured={managerPinConfigured}
        onUnlock={openUnlock}
        onLock={() => void lockHub()}
      />

      {/* ─── Main content ─── */}
      <section className={workspace?.activeMenuEvent ? "hub-main event-on" : "hub-main"} id="workspace-content" tabIndex={-1}>
        {workspace?.activeMenuEvent ? <EventModeStrip event={workspace.activeMenuEvent} setNotice={setNotice} /> : null}
        <header className="topbar">
          <div>
            <h1 className="workspace-page-title">
              {hubNavigation.find((item) => item.view === view)?.label}
            </h1>
          </div>
          <div className="workspace-toolbar">
            {workspace && <WorkspaceStatus bootstrap={workspace} />}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="topbar-icon-button"
              onClick={() => {
                if (!bootstrap.isFetching) void bootstrap.refetch();
              }}
              disabled={bootstrap.isFetching}
              aria-label="Refresh"
              title="Refresh workspace"
            >
              <RefreshCw
                size={16}
                className={bootstrap.isFetching ? "refreshing" : undefined}
              />
            </Button>
          </div>
        </header>

        {notice && !(view === "orders" && selectedTableId) ? (
          <Notice variant={notice.tone === "good" ? "success" : "error"}>
            <span className="flex-1">{notice.text}</span>
            {notice.update ? (
              <Button variant="secondary" onClick={() => {
                setNotice(null);
                openHubSection("updates");
              }}>
                Review update
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Dismiss notification"
              onClick={() => setNotice(null)}
            >
              <X size={14} />
            </Button>
          </Notice>
        ) : null}
        {workspace && bootstrap.error ? (
          <Notice variant="error">{messageOf(bootstrap.error)}</Notice>
        ) : null}
        {!workspace && (locked || bootstrap.error) ? (
          <section className="workspace-message" aria-labelledby="workspace-message-title">
            <span className="session-symbol">
              {locked ? <LockKeyhole size={24} aria-hidden /> : <Unplug size={24} aria-hidden />}
            </span>
            <h2 id="workspace-message-title">{locked ? "Hub locked" : "Couldn’t load the hub"}</h2>
            {locked ? (
              <>
                <p>Enter the manager PIN to continue on this device.</p>
                <Button variant="accent" size="touch" onClick={openUnlock}>Enter PIN</Button>
              </>
            ) : (
              <>
                <p role="alert">{messageOf(bootstrap.error)}</p>
                <Button
                  variant="secondary"
                  disabled={bootstrap.isFetching}
                  onClick={() => void bootstrap.refetch()}
                >
                  <RefreshCw size={15} aria-hidden /> {bootstrap.isFetching ? "Retrying…" : "Try again"}
                </Button>
              </>
            )}
          </section>
        ) : bootstrap.isLoading ? <HubLoading /> : null}

        {workspace ? (
          <>
            {view === "setup" ? (
              <SetupView
                bootstrap={workspace}
                setNotice={setNotice}
                requestManagerApproval={managerApproval.request}
              />
            ) : null}
            {view === "orders" ? (
              <OrdersView
                bootstrap={workspace}
                setNotice={setNotice}
                operationNotice={notice}
                requestManagerApproval={managerApproval.request}
              />
            ) : null}
            {view === "deliveries" ? <DeliveryView /> : null}
            {view === "alcohol" ? (
              <AlcoholView
                bootstrap={workspace}
                setNotice={setNotice}
                requestManagerApproval={managerApproval.request}
              />
            ) : null}
            {view === "events" ? (
              <EventsView
                bootstrap={workspace}
                setNotice={setNotice}
                requestManagerApproval={managerApproval.request}
              />
            ) : null}
            {view === "kitchen" ? (
              <KitchenView bootstrap={workspace} setNotice={setNotice} />
            ) : null}
            {view === "reports" ? (
              <ReportsView requestManagerApproval={managerApproval.request} />
            ) : null}
            {view === "advanced" ? (
              <AdvancedView
                bootstrap={workspace}
                setNotice={setNotice}
                requestManagerApproval={managerApproval.request}
                onLocked={lockHub}
              />
            ) : null}
          </>
        ) : null}
      </section>

      {/* ─── Modals ─── */}
      <UnlockSetupModal
        open={unlockModalOpen}
        pin={pin}
        setPin={setPin}
        pending={unlock.isPending}
        error={unlock.error ? messageOf(unlock.error) : undefined}
        onClose={() => {
          setPin("");
          setUnlockModalOpen(false);
        }}
        onSubmit={() =>
          unlock.mutate(undefined, {
            onSuccess: () => setUnlockModalOpen(false),
          })
        }
      />
      <ManagerApprovalModal
        state={managerApproval.state}
        setState={managerApproval.setState}
      />
      <UpdateProgressOverlay open={updating} online={update.data?.online} />
    </main>
  );
}

/* ─── Unlock modal ─── */

function UnlockSetupModal({
  open,
  pin,
  setPin,
  pending,
  error,
  onClose,
  onSubmit,
}: {
  open: boolean;
  pin: string;
  setPin: (pin: string) => void;
  pending: boolean;
  error?: string;
  onClose: () => void;
  onSubmit: () => void;
}) {
  if (!open) return null;
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      title="Unlock setup"
      description="Enter your manager PIN to access this Hub."
      busy={pending}
      className="approval-dialog"
    >
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (pinRule.safeParse(pin).success && !pending) onSubmit();
        }}
      >
        <input
          className="sr-only"
          name="username"
          tabIndex={-1}
          autoComplete="username"
          value="manager"
          readOnly
          aria-hidden="true"
        />
        <Input
          label="Manager PIN"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          type="password"
          autoComplete="current-password"
          error={error}
          maxLength={pinRule.maxLength ?? undefined}
          disabled={pending}
          autoFocus
          data-autofocus
        />
        <div className="flex items-center justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="accent"
            disabled={!pinRule.safeParse(pin).success || pending}
          >
            {pending ? "Unlocking..." : "Unlock setup"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
