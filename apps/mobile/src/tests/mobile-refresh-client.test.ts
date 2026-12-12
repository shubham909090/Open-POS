// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useMobileHubRefresh } from "../hooks/use-mobile-hub-refresh";
import { useKitchenActions } from "../hooks/use-kitchen-actions";
import { HubClient, type HubBootstrap } from "../lib/hub-client";
import { getHubUrl } from "../lib/draft-store";
import { MOBILE_HEALTH_TIMEOUT_MS } from "../lib/connection-health";
import { Alert } from "react-native";

vi.mock("react-native", () => ({ Alert: { alert: vi.fn() } }));
vi.mock("../lib/draft-store", () => ({ getHubUrl: vi.fn().mockResolvedValue("http://demo"), getDeviceToken: vi.fn().mockResolvedValue("demo-token") }));
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const bootstrap: HubBootstrap = { currentBusinessDay: { id: "day", business_date: "2026-11-04", period_start_at: "", period_end_at: "", status: "active" }, floors: [], tables: [], productionUnits: [], menuItems: [] };

function refreshProps(client: HubClient) {
  const publish = vi.fn(); const loadTableOrder = vi.fn().mockResolvedValue(undefined);
  const props: Parameters<typeof useMobileHubRefresh>[0] = {
    client, initializing: false, hubUrl: "http://demo", deviceToken: "token", connection: "online", bootstrap: null,
    kitchenUnitId: "", selectedHistoryDayId: null, selectedTableId: "A", connectionFailuresRef: { current: 0 },
    hydrateDrafts: vi.fn(), loadTableOrder, notifyChime: vi.fn(), chimeForNewKdsTickets: vi.fn(),
    setInitializing: vi.fn(), setHubUrlState: vi.fn(), setDeviceTokenState: vi.fn(), setDeviceRoleState: vi.fn(), setDeviceNameState: vi.fn(),
    setConnection: vi.fn(), setLoading: vi.fn(), setMessage: vi.fn(), setBootstrap: publish, setCurrentOrder: vi.fn(),
    setCurrentSummary: vi.fn(), setDailyReports: vi.fn(), setSelectedHistoryDayId: vi.fn(), setSelectedHistoryDetail: vi.fn(), setKitchenUnitId: vi.fn(), setKdsTickets: vi.fn(),
  };
  return { props, publish, loadTableOrder };
}

it("keeps the subscription when switching tables and ignores an old date's background report", async () => {
  let finish!: (data: unknown) => void;
  const client = {
    bootstrap: vi.fn().mockResolvedValue(bootstrap), me: vi.fn().mockResolvedValue({ name: "Phone", role: "captain" }),
    subscribeRealtime: vi.fn(() => vi.fn()), readyNotifications: vi.fn().mockResolvedValue([]),
    currentBusinessDaySummary: vi.fn(), dailyReports: vi.fn().mockResolvedValue([]),
    dailyReport: vi.fn(() => new Promise((resolve) => { finish = resolve; })),
  } as unknown as HubClient;
  const { props } = refreshProps(client);
  props.selectedHistoryDayId = "first";
  const { rerender } = renderHook((input) => useMobileHubRefresh(input), { initialProps: props });
  await waitFor(() => expect(client.dailyReport).toHaveBeenCalledWith("first"));
  rerender({ ...props, selectedHistoryDayId: "second", selectedTableId: "B" });
  await act(async () => { finish({ id: "first" }); });
  expect(client.subscribeRealtime).toHaveBeenCalledOnce();
  expect(client.bootstrap).toHaveBeenCalledOnce();
  expect(props.setSelectedHistoryDetail).not.toHaveBeenCalled();
});

it("keeps the current kitchen board when a previous station returns late", async () => {
  let finish!: (data: unknown) => void;
  const kds = vi.fn().mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }))
    .mockResolvedValueOnce([{ id: "new" }]);
  const { props } = refreshProps({ kds } as unknown as HubClient);
  const { result } = renderHook(() => useKitchenActions({ ...props, setSending: vi.fn() }));
  const slow = result.current.selectKitchenUnit("old-unit");
  await result.current.selectKitchenUnit("new-unit");
  finish([{ id: "old" }]);
  await slow;
  expect(props.setKdsTickets).toHaveBeenLastCalledWith([{ id: "new" }]);
  expect(props.chimeForNewKdsTickets).toHaveBeenCalledOnce();
  expect(props.chimeForNewKdsTickets).toHaveBeenCalledWith("new-unit", [{ id: "new" }]);
});

it("commits one kitchen status tap even when the follow-up ticket read fails", async () => {
  const updateKotStatus = vi.fn().mockResolvedValue({});
  const kds = vi.fn().mockRejectedValue(new Error("Disconnected"));
  const { props } = refreshProps({ kds, updateKotStatus } as unknown as HubClient);
  const { result } = renderHook(() => useKitchenActions({ ...props, kitchenUnitId: "kitchen", setSending: vi.fn() }));
  await Promise.all([result.current.changeKotStatus("t1", "ready"), result.current.changeKotStatus("t1", "ready")]);
  expect(updateKotStatus).toHaveBeenCalledOnce();
  expect(props.setMessage).toHaveBeenLastCalledWith("Ticket marked ready. Refresh the kitchen screen.");
});

it("lets a paired phone edit its hub address when the old IP stops responding", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", undefined);
  const signals: AbortSignal[] = [];
  vi.stubGlobal("fetch", vi.fn((_url: string, options: RequestInit) => new Promise((_resolve, reject) => {
    if (!options.signal) throw new Error("Missing timeout");
    signals.push(options.signal);
    options.signal.addEventListener("abort", () => reject(new Error("aborted")));
  })));
  const { props } = refreshProps(new HubClient("http://demo", "token"));
  renderHook(() => useMobileHubRefresh(props));
  await act(async () => { await vi.advanceTimersByTimeAsync(MOBILE_HEALTH_TIMEOUT_MS); });
  expect(signals).toHaveLength(2);
  expect(signals.every((signal) => signal.aborted)).toBe(true);
  expect(props.setConnection).toHaveBeenLastCalledWith("offline");
  expect(props.setLoading).toHaveBeenLastCalledWith(false);
  expect(props.setMessage).toHaveBeenLastCalledWith(expect.stringContaining("hub address"));
});

it("leaves startup when phone storage cannot be read and never hydrates half a connection", async () => {
  vi.mocked(getHubUrl).mockRejectedValueOnce(new Error("Storage unavailable"));
  const { props } = refreshProps(new HubClient("http://demo", "token"));
  renderHook(() => useMobileHubRefresh({ ...props, initializing: true }));
  await waitFor(() => expect(props.setInitializing).toHaveBeenCalledWith(false));
  expect(props.hydrateDrafts).not.toHaveBeenCalled();
  expect(Alert.alert).toHaveBeenCalledOnce();
});

it("drops an old hub's refresh result and runs the queued refresh with the latest client", async () => {
  let resolveOld!: (value: HubBootstrap) => void;
  const oldData = { ...bootstrap, currentBusinessDay: { ...bootstrap.currentBusinessDay, id: "old-hub" } };
  const oldClient = {
    bootstrap: vi.fn(() => new Promise<HubBootstrap>((resolve) => { resolveOld = resolve; })),
    me: vi.fn().mockResolvedValue({ name: "Old phone", role: "waiter" }),
    subscribeRealtime: vi.fn(() => vi.fn()), readyNotifications: vi.fn().mockResolvedValue([]),
  } as unknown as HubClient;
  const nextClient = {
    bootstrap: vi.fn().mockResolvedValue(bootstrap), me: vi.fn().mockResolvedValue({ name: "New phone", role: "waiter" }),
    subscribeRealtime: vi.fn(() => vi.fn()), readyNotifications: vi.fn().mockResolvedValue([]),
  } as unknown as HubClient;
  const { props, publish, loadTableOrder } = refreshProps(oldClient);
  const { rerender } = renderHook((input) => useMobileHubRefresh(input), { initialProps: props });
  rerender({ ...props, client: nextClient, selectedTableId: "B" });
  await act(async () => { resolveOld(oldData); });
  await waitFor(() => expect(loadTableOrder).toHaveBeenCalledWith("B"));
  expect(publish.mock.calls).toEqual([[bootstrap]]);
  expect(loadTableOrder).not.toHaveBeenCalledWith("A");
});

it("signals delivery changes through the existing socket without fetching unrelated reports", async () => {
  const client = {
    bootstrap: vi.fn().mockResolvedValue(bootstrap), me: vi.fn().mockResolvedValue({ name: "Phone", role: "captain" }),
    subscribeRealtime: vi.fn(() => vi.fn()), readyNotifications: vi.fn().mockResolvedValue([]),
    currentBusinessDaySummary: vi.fn(), dailyReports: vi.fn().mockResolvedValue([]),
  } as unknown as HubClient;
  const { props } = refreshProps(client);
  const { result } = renderHook(() => useMobileHubRefresh(props));
  await waitFor(() => expect(client.dailyReports).toHaveBeenCalledOnce());
  const onEvent = vi.mocked(client.subscribeRealtime).mock.calls[0]![0];
  act(() => onEvent({ type: "delivery.changed" }));
  expect(result.current.deliveryRevision).toBe(1);
  expect(client.subscribeRealtime).toHaveBeenCalledOnce();
  expect(client.dailyReports).toHaveBeenCalledOnce();
});
