// @vitest-environment jsdom
import type { DeliveryInbox, DeliveryOrder } from "@gaurav-pos/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DeliveryView } from "../renderer/components/delivery/delivery-view.js";
import * as settings from "../renderer/components/setup/settings-workspace.js";
import { hubApi } from "../renderer/hub-api.js";

function order(fields: Partial<DeliveryOrder> = {}): DeliveryOrder {
  return {
    id: "inbox-1", provider: "swiggy", reference: "1359", stage: "new", payment: "paid", customer: "Manu",
    placedAt: "2026-11-14T13:50:00.000Z", updatedAt: "2026-11-14T13:51:00.000Z",
    pickupAt: new Date(Date.now() + 12 * 60000).toISOString(), source: "urbanpiper", actions: ["preparing"],
    instructions: "Pack chutney separately", changes: [{ stage: "new", at: "2026-11-14T13:50:00.000Z" }],
    items: [{ name: "Masala dosa", quantity: 2, options: ["Extra butter"], totalPaise: 18000, note: "No onions" }],
    totalPaise: 19450, ...fields,
  };
}

function mount(orders: DeliveryOrder[], overrides?: Partial<DeliveryInbox>) {
  const data: DeliveryInbox = { orders, environment: "production", connected: [], historyTruncated: false, ...overrides };
  const list = vi.spyOn(hubApi, "deliveryOrders").mockResolvedValue(data);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}><DeliveryView /></QueryClientProvider>);
  return { data, client, list };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("separates platforms, keeps historical tickets out of service and searches dishes and references", async () => {
  mount([order(), order({ id: "2", reference: "2356", provider: "zomato", stage: "ready", actions: [],
    customer: "Leela", items: [{ name: "Chole", quantity: 1 }] }),
    order({ id: "3", provider: "zomato", reference: "8668", stage: "completed", actions: [] })],
  { connected: ["zomato", "swiggy"], historyTruncated: true });
  const first = within(await screen.findByRole("article", { name: "Order #1359" }));
  expect(first.getByText(/Pickup in \d+ min/)).toBeTruthy();
  expect(first.getByText("₹194.50")).toBeTruthy();
  expect(first.getByText("Extra butter")).toBeTruthy();
  expect(first.getByText("No onions")).toBeTruthy();
  expect(first.getByText("Pack chutney separately")).toBeTruthy();
  expect(screen.queryByText("#8668")).toBeNull();
  const queue = within(screen.getByRole("region", { name: "Order queue" }));
  fireEvent.keyDown(screen.getByRole("searchbox", { name: "Find orders" }), { key: "ArrowDown" });
  expect(document.activeElement).toBe(queue.getByRole("button", { name: /#1359/ }));
  fireEvent.keyDown(queue.getByRole("button", { name: /#1359/ }), { key: "ArrowDown" });
  expect(document.activeElement).toBe(queue.getByRole("button", { name: /#2356/ }));
  fireEvent.click(screen.getByRole("button", { name: "Zomato 1" }));
  expect(screen.getByRole("article", { name: "Order #2356" })).toBeTruthy();
  const query = screen.getByRole("searchbox", { name: "Find orders" });
  fireEvent.change(query, { target: { value: "dosa" } });
  expect(screen.getByText("No matching orders")).toBeTruthy();
  fireEvent.change(query, { target: { value: "#2356" } });
  expect(screen.getByRole("article", { name: "Order #2356" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "History · 1" }));
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(screen.getByRole("article", { name: "Order #8668" })).toBeTruthy();
  expect(screen.getByText(/recent history only/)).toBeTruthy();
});

it("keeps the selected ticket when an incoming order takes priority and suppresses actions during a cancellation request", async () => {
  const ready = order({ stage: "ready", actions: [] });
  const { client, data } = mount([ready], { connected: ["swiggy"], environment: "staging" });
  await screen.findByRole("article", { name: "Order #1359" });
  expect(screen.getByText(/Test environment/)).toBeTruthy();
  const incoming = order({ id: "2", reference: "1234", cancellationRequested: true });
  act(() => { client.setQueryData(["delivery-orders"], { ...data, orders: [incoming, ready] }); });
  const queue = within(screen.getByRole("region", { name: "Order queue" }));
  const row = await queue.findByRole("button", { name: /#1234/ });
  expect(screen.getByRole("article", { name: "Order #1359" })).toBeTruthy();
  fireEvent.click(row);
  expect(screen.getByText(/Review the cancellation request in the Swiggy partner app/)).toBeTruthy();
  expect(screen.queryByText("Accept order")).toBeNull();
});

it("provides a setup route and accepts manual orders without sync, preserving the draft after failing validation", async () => {
  const route = vi.spyOn(settings, "openHubSection").mockImplementation(() => {});
  const { data } = mount([]);
  const create = vi.spyOn(hubApi, "createDelivery").mockImplementation(async (input) => {
    const saved = order({ ...input, source: "manual" });
    data.orders = [saved];
    return saved;
  });
  await screen.findByText("Your delivery queue");
  fireEvent.click(screen.getByRole("button", { name: "Set up sync" }));
  expect(route).toHaveBeenCalledWith("delivery");
  fireEvent.click(screen.getByRole("button", { name: "Zomato 0" }));
  fireEvent.click(screen.getByRole("button", { name: "Add order" }));
  const form = within(screen.getByRole("dialog", { name: "Add delivery order" }));
  fireEvent.change(form.getByLabelText("Order reference"), { target: { value: " Z88 " } });
  fireEvent.change(form.getByLabelText("Item 1"), { target: { value: "Idli" } });
  fireEvent.change(form.getByLabelText("Item 1 quantity"), { target: { value: "3" } });
  fireEvent.change(form.getByLabelText("Order total (₹)"), { target: { value: "-91" } });
  fireEvent.click(form.getByRole("button", { name: "Save order" }));
  expect(form.getByRole("alert").textContent).toContain("order total");
  expect(create).not.toHaveBeenCalled();
  fireEvent.change(form.getByLabelText("Order total (₹)"), { target: { value: "91.75" } });
  fireEvent.click(form.getByRole("button", { name: "Save order" }));
  await screen.findByRole("article", { name: "Order #Z88" });
  expect(screen.getByRole("button", { name: "Start preparing" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Accept order" })).toBeNull();
  expect(create).toHaveBeenCalledOnce();
  expect(create.mock.calls[0]?.[0]).toMatchObject({
    provider: "zomato", reference: "Z88", totalPaise: 9175, items: [{ quantity: 3, name: "Idli" }]
  });
});

it("asks before cancelling a manual order, guards duplicate clicks and moves it into history", async () => {
  const manual = order({ source: "manual", actions: ["preparing", "cancelled"] });
  const { data } = mount([manual]);
  let resolve!: (order: DeliveryOrder) => void;
  const change = vi.spyOn(hubApi, "changeDelivery").mockImplementation(() => new Promise((done) => { resolve = done; }));
  const cancel = await screen.findByRole("button", { name: "Cancel order" });
  fireEvent.click(cancel);
  fireEvent.click(screen.getByRole("button", { name: "Keep order" }));
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(cancel);
  fireEvent.click(screen.getByRole("button", { name: "Cancel on Hub" }));
  await waitFor(() => expect(change).toHaveBeenCalledOnce());
  expect(change).toHaveBeenCalledWith(manual.id, { expectedStage: "new", stage: "cancelled" });
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Updating…" }).disabled).toBe(true);
  const cancelled = order({ source: "manual", stage: "cancelled", actions: [] });
  data.orders = [cancelled];
  await act(async () => resolve(cancelled));
  fireEvent.click(await screen.findByRole("button", { name: "Show history" }));
  expect(screen.getByRole("article", { name: "Order #1359" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Cancel order" })).toBeNull();
});

it("keeps a partner ticket unchanged after a failed acknowledgement", async () => {
  mount([order()]);
  const change = vi.spyOn(hubApi, "changeDelivery").mockRejectedValue(new Error("Channel unavailable"));
  fireEvent.click(await screen.findByRole("button", { name: "Accept order" }));
  expect(change).not.toHaveBeenCalled();
  expect(screen.getByText("This sends the status update to Swiggy.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
  expect((await screen.findByRole("alert")).textContent).toContain("Channel unavailable");
  expect(screen.getByRole("button", { name: "Accept order" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Mark ready" })).toBeNull();
});
