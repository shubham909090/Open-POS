// @vitest-environment jsdom
import { createElement } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { DeliveryInbox, DeliveryOrder } from "@gaurav-pos/shared";
import { DeliveryScreen } from "../components/delivery-screen";
import { useDeliveryAttention } from "../hooks/use-delivery-inbox";
import { ModeTabs } from "../components/app-shell";
import { HubClient, HubHttpError } from "../lib/hub-client";
import { MOBILE_DELIVERY_BADGE_REFRESH_MS, MOBILE_REALTIME_REFRESH_DEBOUNCE_MS } from "../lib/connection-health";

vi.mock("react-native", () => ({
  View: ({ children }: any) => createElement("div", null, children),
  Text: ({ children }: any) => createElement("span", null, children),
  ScrollView: ({ children }: any) => createElement("div", null, children),
  TextInput: ({ accessibilityLabel, value, onChangeText }: any) => createElement("input", {
    "aria-label": accessibilityLabel, value, onChange: (event: any) => onChangeText(event.target.value),
  }),
  FlatList: ({ data, renderItem, ListEmptyComponent, ListFooterComponent }: any) => createElement("div", null,
    data.length ? data.map((item: DeliveryOrder) => createElement("div", { key: item.id }, renderItem({ item }))) : ListEmptyComponent, ListFooterComponent),
  AppState: { currentState: "active", addEventListener: () => ({ remove: vi.fn() }) },
  ActivityIndicator: () => null, StyleSheet: { create: (value: unknown) => value },
  Platform: { OS: "android" }, StatusBar: { currentHeight: 0 },
}));
vi.mock("../components/pressable", () => ({ Pressable: ({ children, onPress, disabled, accessibilityLabel, accessibilityRole, accessibilityState }: any) =>
  createElement("button", { onClick: onPress, disabled, "aria-label": accessibilityLabel, role: accessibilityRole, "aria-selected": accessibilityState?.selected }, children) }));
vi.mock("../components/form-modal", () => ({ FormModal: ({ visible, children }: any) => visible ? createElement("section", { role: "dialog" }, children) : null }));
vi.mock("../components/brand-mark", () => ({ BrandMark: () => null, brandDisplayName: () => "Restaurant" }));
vi.mock("../styles/app-styles", () => ({ styles: {}, palette: {} }));
vi.mock("lucide-react-native", () => ({
  ChevronRight: () => null, Clock3: () => null, RefreshCw: () => null, Search: () => null, ShoppingBag: () => null, X: () => null,
  Table2: () => null, Utensils: () => null, ReceiptText: () => null, History: () => null,
}));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

const placedAt = "2026-12-13T14:23:00.000Z";
const order: DeliveryOrder = {
  id: "s1", provider: "swiggy", reference: "6403", source: "urbanpiper", stage: "new", payment: "paid",
  customer: "Riya", instructions: "No cutlery", totalPaise: 27550, placedAt, updatedAt: placedAt,
  items: [{ name: "Veg biryani", quantity: 1, note: "Less spicy", options: ["Extra raita"] }],
  changes: [{ at: placedAt, stage: "new" }], actions: ["preparing"], pickupAt: "2026-12-13T14:43:00.000Z",
};
const manual: DeliveryOrder = {
  ...order, id: "z1", reference: "9987", provider: "zomato", source: "manual", stage: "ready", actions: ["picked_up", "cancelled"],
};

function fixture(orders: DeliveryOrder[], overrides: Partial<DeliveryInbox> = {}) {
  const inbox: DeliveryInbox = { orders, connected: ["swiggy"], environment: "production", historyTruncated: false, ...overrides };
  const client = new HubClient("http://hub.local:3737", "paired");
  const get = vi.spyOn(client, "deliveryOrders").mockResolvedValue(inbox);
  const post = vi.spyOn(client, "changeDelivery").mockRejectedValue(new Error("Unexpected update"));
  const view = render(<DeliveryScreen client={client} revision={0} />);
  return { ...view, get, post, client, inbox };
}

it("limits the new tab to the same paired roles that can view billing history", () => {
  const select = vi.fn();
  const { rerender } = render(<ModeTabs mode="tables" onModeChange={select} newItemCount={2} />);
  expect(screen.queryByText("Delivery")).toBeNull();
  rerender(<ModeTabs mode="tables" onModeChange={select} newItemCount={2} showHistory deliveryAttention={1} />);
  fireEvent.click(screen.getByRole("tab", { name: "Delivery, 1 order needs attention" }));
  expect(select).toHaveBeenCalledWith("delivery");
});

it("filters the queue by channel, and places picked-up orders in recent history", async () => {
  fixture([order, manual, { ...manual, id: "z2", reference: "6521", stage: "picked_up", actions: ["completed"] }], { historyTruncated: true });
  fireEvent.click(await screen.findByRole("button", { name: "Zomato, 1 order" }));
  expect(screen.getByRole("tab", { name: "Active, 1 order" })).toBeTruthy();
  expect(screen.getByText("#9987")).toBeTruthy();
  expect(screen.queryByText("#6403")).toBeNull();
  fireEvent.click(screen.getByRole("tab", { name: "History, 1 order" }));
  expect(screen.queryByText("#9987")).toBeNull();
  expect(screen.getByText("Showing recent delivery history only.")).toBeTruthy();
  fireEvent.click(screen.getByText("#6521"));
  const detail = within(screen.getByRole("dialog"));
  expect(detail.getByText(/Changes stay in Hub/)).toBeTruthy();
  expect(detail.getByRole("button", { name: "Mark completed" })).toBeTruthy();
  expect(detail.queryByText("Accept order")).toBeNull();
});

it("shows full instructions and only sends a live change after confirmation", async () => {
  const { post, inbox } = fixture([order]);
  fireEvent.click(await screen.findByText("#6403"));
  const detail = within(screen.getByRole("dialog"));
  for (const text of ["Extra raita", "Less spicy", "No cutlery", "₹275.50", "Order timeline", "Prepaid"]) expect(detail.getByText(text)).toBeTruthy();
  expect(detail.getByText(/^Pickup /)).toBeTruthy();
  expect(detail.queryByText("Cancel order")).toBeNull();
  fireEvent.click(detail.getByText("Accept order"));
  expect(detail.getByText("Accept order on Swiggy?")).toBeTruthy();
  expect(post).not.toHaveBeenCalled();
  const accepted: DeliveryOrder = { ...order, stage: "preparing", actions: ["ready"] };
  inbox.orders = [accepted];
  post.mockResolvedValueOnce(accepted);
  fireEvent.click(detail.getByText("Confirm"));
  expect(await detail.findByText("Mark ready")).toBeTruthy();
  expect(post).toHaveBeenCalledOnce();
  expect(post).toHaveBeenCalledWith("s1", { stage: "preparing", expectedStage: "new" });
});

it("never submits a pending cancellation or a manual cancellation on the first tap", async () => {
  const { post } = fixture([manual, { ...order, cancellationRequested: true }]);
  fireEvent.click(await screen.findByText("#9987"));
  fireEvent.click(screen.getByText("Cancel order"));
  expect(screen.getByText("Cancel order in Hub?")).toBeTruthy();
  fireEvent.click(screen.getByText("Go back"));
  fireEvent.click(screen.getByRole("button", { name: "Close delivery order" }));
  fireEvent.click(screen.getByText("#6403"));
  const detail = within(screen.getByRole("dialog"));
  expect(detail.getByText(/Check the Swiggy partner app/)).toBeTruthy();
  expect(detail.queryByText("Accept order")).toBeNull();
  expect(post).not.toHaveBeenCalled();
});

it("loads on realtime changes and removes a cached ticket on access loss", async () => {
  vi.useFakeTimers();
  const { get, client, rerender } = fixture([order]);
  await act(async () => {});
  fireEvent.click(screen.getByText("#6403"));
  get.mockRejectedValueOnce(new HubHttpError("Access revoked", 403));
  rerender(<DeliveryScreen client={client} revision={1} />);
  await act(async () => { await vi.advanceTimersByTimeAsync(MOBILE_REALTIME_REFRESH_DEBOUNCE_MS); });
  expect(screen.queryByText("#6403")).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByText("Access revoked")).toBeTruthy();
});

it("explains setup without inserting fake orders and recovers an unavailable Hub", async () => {
  const { get, client, rerender } = fixture([], { connected: [] });
  expect(await screen.findByText(/Add orders manually/)).toBeTruthy();
  const older = new HubClient("http://other.local", "new-device");
  const oldRead = vi.spyOn(older, "deliveryOrders").mockRejectedValueOnce(new HubHttpError("No route", 404))
    .mockResolvedValue({ connected: ["swiggy"], environment: "staging", historyTruncated: false, orders: [order] });
  rerender(<DeliveryScreen client={older} revision={0} />);
  expect(await screen.findByText(/Update the Hub/)).toBeTruthy();
  fireEvent.click(screen.getByText("Try again"));
  await waitFor(() => expect(oldRead).toHaveBeenCalledTimes(2));
  expect(await screen.findByText(/Test environment/)).toBeTruthy();
  expect(get).toHaveBeenCalledOnce();
});

it("fetches only a count off the delivery tab and clears the badge when authorization ends", async () => {
  vi.useFakeTimers();
  const client = new HubClient("http://hub.local:3737", "paired");
  const count = vi.spyOn(client, "deliveryAttention").mockResolvedValue({ count: 3 });
  const orders = vi.spyOn(client, "deliveryOrders");
  const { result, rerender } = renderHook((enabled) => useDeliveryAttention(client, enabled, 0), { initialProps: false });
  await act(async () => { await vi.advanceTimersByTimeAsync(MOBILE_REALTIME_REFRESH_DEBOUNCE_MS); });
  expect(count).not.toHaveBeenCalled();
  rerender(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(MOBILE_REALTIME_REFRESH_DEBOUNCE_MS); });
  expect(result.current).toBe(3);
  count.mockResolvedValue({ count: 4 });
  await act(async () => { await vi.advanceTimersByTimeAsync(MOBILE_DELIVERY_BADGE_REFRESH_MS); });
  expect(result.current).toBe(4);
  expect(orders).not.toHaveBeenCalled();
  rerender(false);
  await act(async () => { await vi.advanceTimersByTimeAsync(MOBILE_DELIVERY_BADGE_REFRESH_MS); });
  expect(count).toHaveBeenCalledTimes(2);
  expect(result.current).toBe(0);
});

it("keeps a failed status update visible and reads the current order before retrying", async () => {
  const { post, get } = fixture([manual]);
  post.mockRejectedValueOnce(new HubHttpError("Order status has changed", 409));
  fireEvent.click(await screen.findByText("#9987"));
  fireEvent.click(screen.getByRole("button", { name: "Mark picked up" }));
  expect(await screen.findByText("Order status has changed")).toBeTruthy();
  expect(get).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledTimes(1);
});
