import { useCallback, useEffect, useMemo, useState } from "react";
import { AppState } from "react-native";
import type { DeliveryAction, DeliveryInbox, DeliveryOrder } from "@gaurav-pos/shared";
import { MOBILE_DELIVERY_BADGE_REFRESH_MS, MOBILE_REALTIME_REFRESH_DEBOUNCE_MS, MOBILE_REFRESH_INTERVAL_MS } from "../lib/connection-health";
import { isHubHttpError, type HubClient } from "../lib/hub-client";

function lostAccess(error: unknown) {
  return isHubHttpError(error) && [401, 402, 403].includes(error.status);
}

/** The tab only needs a count. Avoid fetching customer information while working at a table. */
export function useDeliveryAttention(client: HubClient, enabled: boolean, revision: number) {
  const [latest, setLatest] = useState<{ client: HubClient; count: number } | null>(null);
  useEffect(() => {
    if (!enabled) {
      setLatest(null);
      return;
    }
    let active = true;
    let reading = false;
    const update = async () => {
      if (reading || AppState.currentState === "background") return;
      reading = true;
      try {
        const { count } = await client.deliveryAttention();
        if (active) setLatest({ client, count });
      } catch {
        if (active) setLatest(null);
      } finally {
        reading = false;
      }
    };
    const timer = setTimeout(update, MOBILE_REALTIME_REFRESH_DEBOUNCE_MS);
    // Recover any missed notifications after a silent socket reconnect.
    const fallback = setInterval(update, MOBILE_DELIVERY_BADGE_REFRESH_MS);
    const subscription = AppState.addEventListener("change", (state) => { if (state === "active") update(); });
    return () => {
      active = false;
      clearTimeout(timer);
      clearInterval(fallback);
      subscription.remove();
    };
  }, [client, enabled, revision]);
  return enabled && latest?.client === client ? latest.count : 0;
}

/** Only mounted on Delivery. Reuse the paired phone's socket and keep writes serialized. */
export function useDeliveryInbox(client: HubClient, revision: number) {
  const [snapshot, setSnapshot] = useState<{ client: HubClient; inbox: DeliveryInbox } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [saving, setSaving] = useState<DeliveryAction | null>(null);
  const scope = useMemo(() => ({ active: true, reading: false, queued: false, writing: false, version: 0 }), [client]);
  const inbox = snapshot?.client === client ? snapshot.inbox : null;

  const refresh = useCallback(async function load() {
    if (!scope.active || AppState.currentState === "background") return;
    if (scope.reading || scope.writing) {
      scope.queued = true;
      return;
    }
    scope.reading = true;
    scope.queued = false;
    setRefreshing(true);
    const version = scope.version;
    try {
      const result = await client.deliveryOrders();
      if (!scope.active || version !== scope.version) return;
      setSnapshot({ client, inbox: result });
      setLoadError("");
    } catch (error) {
      if (!scope.active || version !== scope.version) return;
      if (lostAccess(error)) setSnapshot(null);
      setLoadError(isHubHttpError(error) && error.status === 404
        ? "Update the Hub to view delivery orders on this phone."
        : error instanceof Error ? error.message : "Couldn’t load delivery orders.");
    } finally {
      scope.reading = false;
      if (scope.active) {
        setRefreshing(false);
        if (scope.queued) void load();
      }
    }
  }, [client, scope]);

  useEffect(() => {
    scope.active = true;
    setSnapshot(null);
    setSaving(null);
    setLoadError("");
    setActionError("");
    void refresh();
    const timer = setInterval(() => void refresh(), MOBILE_REFRESH_INTERVAL_MS);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void refresh();
    });
    return () => {
      scope.active = false;
      clearInterval(timer);
      subscription.remove();
    };
  }, [refresh, scope]);

  useEffect(() => {
    if (!revision) return;
    const timer = setTimeout(() => void refresh(), MOBILE_REALTIME_REFRESH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [revision, refresh]);

  async function change(order: DeliveryOrder, stage: DeliveryAction) {
    if (!scope.active || scope.writing || loadError || !order.actions.includes(stage)) return;
    scope.writing = true;
    scope.version += 1; // A previous read may return after this write.
    setSaving(stage);
    setActionError("");
    try {
      const updated = await client.changeDelivery(order.id, { stage, expectedStage: order.stage });
      if (!scope.active) return;
      setSnapshot((previous) => previous?.client === client ? {
        client, inbox: { ...previous.inbox, orders: previous.inbox.orders.map((entry) => entry.id === order.id ? updated : entry) }
      } : previous);
    } catch (error) {
      if (!scope.active) return;
      if (lostAccess(error)) setSnapshot(null);
      setActionError(error instanceof Error ? error.message : "Couldn’t confirm the status. Check the order before trying again.");
    } finally {
      scope.writing = false;
      if (scope.active) {
        setSaving(null);
        void refresh();
      }
    }
  }

  return { inbox, loadError, actionError, refreshing, saving, change, refresh, clearActionError: () => setActionError("") };
}
