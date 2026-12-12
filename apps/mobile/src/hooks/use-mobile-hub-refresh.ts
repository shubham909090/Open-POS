import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import { Alert } from "react-native";

import { getDeviceToken, getHubUrl } from "../lib/draft-store";
import type {
  CurrentDaySummary,
  DailyReportDetail,
  DailyReportRow,
  HubBootstrap,
  HubClient,
  HubOrder,
  KdsTicket,
} from "../lib/hub-client";
import {
  MOBILE_REALTIME_REFRESH_DEBOUNCE_MS,
  MOBILE_REFRESH_INTERVAL_MS,
  nextConnectionAfterRefresh,
  withHubTimeout,
} from "../lib/connection-health";
import { getKitchenRefreshTarget } from "../lib/kitchen-refresh-target";
import type { ConnectionState } from "../lib/mobile-types";

type UseMobileHubRefreshInput = {
  client: HubClient;
  initializing: boolean;
  hubUrl: string;
  deviceToken: string;
  connection: ConnectionState;
  bootstrap: HubBootstrap | null;
  kitchenUnitId: string;
  selectedHistoryDayId: string | null;
  selectedTableId: string | null;
  connectionFailuresRef: MutableRefObject<number>;
  hydrateDrafts: (hubUrl: string, token: string) => void;
  loadTableOrder: (tableId: string) => Promise<void>;
  notifyChime: () => void;
  chimeForNewKdsTickets: (unitId: string, nextTickets: KdsTicket[]) => void;
  setInitializing: Dispatch<SetStateAction<boolean>>;
  setHubUrlState: Dispatch<SetStateAction<string>>;
  setDeviceTokenState: Dispatch<SetStateAction<string>>;
  setDeviceRoleState: Dispatch<SetStateAction<string>>;
  setDeviceNameState: Dispatch<SetStateAction<string>>;
  setConnection: Dispatch<SetStateAction<ConnectionState>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setMessage: Dispatch<SetStateAction<string>>;
  setBootstrap: Dispatch<SetStateAction<HubBootstrap | null>>;
  setCurrentOrder: Dispatch<SetStateAction<HubOrder | null>>;
  setCurrentSummary: Dispatch<SetStateAction<CurrentDaySummary | null>>;
  setDailyReports: Dispatch<SetStateAction<DailyReportRow[]>>;
  setSelectedHistoryDayId: Dispatch<SetStateAction<string | null>>;
  setSelectedHistoryDetail: Dispatch<SetStateAction<DailyReportDetail | null>>;
  setKitchenUnitId: Dispatch<SetStateAction<string>>;
  setKdsTickets: Dispatch<SetStateAction<KdsTicket[]>>;
};

export function useMobileHubRefresh({
  client,
  initializing,
  hubUrl,
  deviceToken,
  connection,
  bootstrap,
  kitchenUnitId,
  selectedHistoryDayId,
  selectedTableId,
  connectionFailuresRef,
  hydrateDrafts,
  loadTableOrder,
  notifyChime,
  chimeForNewKdsTickets,
  setInitializing,
  setHubUrlState,
  setDeviceTokenState,
  setDeviceRoleState,
  setDeviceNameState,
  setConnection,
  setLoading,
  setMessage,
  setBootstrap,
  setCurrentOrder,
  setCurrentSummary,
  setDailyReports,
  setSelectedHistoryDayId,
  setSelectedHistoryDetail,
  setKitchenUnitId,
  setKdsTickets,
}: UseMobileHubRefreshInput) {
  const refreshInFlightRef = useRef(false);
  const refreshQueuedRef = useRef(false);
  const connectionMessageRef = useRef("Checking hub connection...");
  const currentClient = useRef(client);
  currentClient.current = client;
  const activeDay = useRef(selectedHistoryDayId);
  const activeKitchen = useRef(kitchenUnitId);
  activeDay.current = selectedHistoryDayId;
  activeKitchen.current = kitchenUnitId;
  const latestRefresh = useRef(refresh);
  latestRefresh.current = refresh;
  const [deliveryRevision, setDeliveryRevision] = useState(0);

  function showConnectionMessage(message: string) {
    connectionMessageRef.current = message;
    setMessage(message);
  }

  useEffect(() => {
    let alive = true;
    async function hydrate() {
      try {
        const [savedHubUrl, savedToken] = await Promise.all([getHubUrl(), getDeviceToken()]);
        if (!alive) return;
        setHubUrlState(savedHubUrl);
        setDeviceTokenState(savedToken);
        hydrateDrafts(savedHubUrl, savedToken);
      } catch {
        if (!alive) return;
        Alert.alert("Couldn’t read this phone’s connection", "Check the phone’s storage and reopen the app before pairing again. No settings were changed.");
      } finally {
        if (alive) setInitializing(false);
      }
    }
    void hydrate();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (initializing) return;
    void latestRefresh.current();
    const interval = setInterval(
      () => void latestRefresh.current(false),
      MOBILE_REFRESH_INTERVAL_MS,
    );
    return () => clearInterval(interval);
  }, [client, initializing]);

  useEffect(() => {
    if (initializing || !deviceToken) return;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = client.subscribeRealtime((event) => {
      // Delivery is independent of table, kitchen and daily report data.
      if (event.type === "delivery.changed") {
        setDeliveryRevision((revision) => revision + 1);
        return;
      }
      if (refreshTimer) return;
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        void latestRefresh.current(false);
      }, MOBILE_REALTIME_REFRESH_DEBOUNCE_MS);
    });
    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      unsubscribe();
    };
  }, [client, deviceToken, initializing]);

  async function refresh(showSpinner = true) {
    if (refreshInFlightRef.current) {
      refreshQueuedRef.current = true;
      return;
    }
    refreshInFlightRef.current = true;
    try {
      await runRefresh(showSpinner);
    } finally {
      refreshInFlightRef.current = false;
      if (refreshQueuedRef.current) {
        refreshQueuedRef.current = false;
        void latestRefresh.current(false);
      }
    }
  }

  async function runRefresh(showSpinner = true) {
    if (currentClient.current !== client) return;
    if (showSpinner) setLoading(true);
    if (showSpinner && !bootstrap) setConnection("checking");
    try {
      if (!deviceToken) {
        const isOnline = await client.health();
        if (currentClient.current !== client) return;
        setConnection(isOnline ? "online" : "offline");
        showConnectionMessage(
          isOnline
            ? "Hub connected. Pair this phone to start service."
            : "Hub is not reachable. Check Wi-Fi and hub address. Drafts stay on this phone.",
        );
        return;
      }

      // A previous LAN address can silently stop responding after a router restart.
      const [nextBootstrap, session] = await withHubTimeout((signal) =>
        Promise.all([client.bootstrap(signal), client.me(signal)]),
      );
      if (currentClient.current !== client) return;
      const healthy = nextConnectionAfterRefresh({
        success: true,
        previous: connection,
        failures: connectionFailuresRef.current,
        hasBootstrap: Boolean(bootstrap),
        showSpinner,
      });
      connectionFailuresRef.current = healthy.failures;
      setConnection(healthy.connection);
      setBootstrap(nextBootstrap);
      setDeviceNameState(session.name);
      setDeviceRoleState(session.role);
      if (session.role === "kitchen") {
        if (activeKitchen.current !== kitchenUnitId) return;
        const { kdsEnabled, nextUnitId } =
          getKitchenRefreshTarget(nextBootstrap, kitchenUnitId);
        const nextTickets = nextUnitId ? await client.kds(nextUnitId) : [];
        if (currentClient.current !== client || activeKitchen.current !== kitchenUnitId) return;
        chimeForNewKdsTickets(nextUnitId, nextTickets);
        setKitchenUnitId(nextUnitId);
        setCurrentSummary(null);
        setDailyReports([]);
        setSelectedHistoryDetail(null);
        setCurrentOrder(null);
        setKdsTickets(nextTickets);
        setMessage(
          nextUnitId
            ? ""
            : kdsEnabled
              ? "No enabled kitchen screen is available. Enable KDS on the hub setup screen."
              : "KDS is off. Turn on Kitchen Display on the hub setup screen.",
        );
        return;
      }
      if (session.role === "admin" || session.role === "captain") {
        try {
          const [summary, reports] = await Promise.all([
            client.currentBusinessDaySummary(),
            client.dailyReports(),
          ]);
          if (currentClient.current !== client) return;
          setCurrentSummary(summary);
          setDailyReports(reports);
          if (selectedHistoryDayId && activeDay.current === selectedHistoryDayId) {
            try {
              const detail = await client.dailyReport(selectedHistoryDayId);
              if (currentClient.current !== client) return;
              if (activeDay.current === selectedHistoryDayId) setSelectedHistoryDetail(detail);
            } catch {
              if (currentClient.current !== client) return;
              if (activeDay.current === selectedHistoryDayId) {
                setSelectedHistoryDayId(null);
                setSelectedHistoryDetail(null);
              }
            }
          } else if (!activeDay.current) {
            setSelectedHistoryDetail(null);
          }
        } catch {
          if (currentClient.current !== client) return;
          setCurrentSummary(null);
          setDailyReports([]);
          if (activeDay.current === selectedHistoryDayId) setSelectedHistoryDetail(null);
        }
      } else {
        setCurrentSummary(null);
        setDailyReports([]);
        setSelectedHistoryDetail(null);
      }
      await checkReadyNotifications();
      if (currentClient.current !== client) return;
      // A background poll must not erase an action error (for example, an incorrect PIN).
      const connectionMessage = connectionMessageRef.current;
      setMessage((current) => current === connectionMessage ? "" : current);
      connectionMessageRef.current = "";
      if (selectedTableId) await loadTableOrder(selectedTableId);
    } catch (error) {
      if (currentClient.current !== client) return;
      const next = nextConnectionAfterRefresh({
        success: false,
        previous: connection,
        failures: connectionFailuresRef.current,
        hasBootstrap: Boolean(bootstrap),
        showSpinner,
      });
      connectionFailuresRef.current = next.failures;
      setConnection(next.connection);
      showConnectionMessage(
        next.shouldShowOfflineMessage
          ? error instanceof Error
            ? error.message
            : "Could not reach the hub."
          : "Connection hiccup. Keeping latest hub data while the phone reconnects.",
      );
    } finally {
      // Refreshes are serialized. Release this spinner even when the next client is queued.
      if (showSpinner) setLoading(false);
    }
  }

  async function checkReadyNotifications() {
    if (!deviceToken) return;
    try {
      const ready = await client.readyNotifications();
      if (currentClient.current !== client) return;
      if (ready.length === 0) return;
      notifyChime();
      Alert.alert(
        ready.length === 1 ? "Order ready" : `${ready.length} orders ready`,
        ready.map((notification) => {
          const items = notification.items.map((item) => `${item.quantity} x ${item.name}`).join(", ");
          return `Table ${notification.tableName} · ${notification.productionUnitName}\n${items}`;
        }).join("\n\n"),
      );
    } catch {
      // Non-captain devices or older hubs may not expose ready alerts; the main refresh still works.
    }
  }

  return { refresh, deliveryRevision };
}
