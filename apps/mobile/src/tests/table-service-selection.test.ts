// @vitest-environment jsdom
import { Alert } from "react-native";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useTableServiceActions } from "../hooks/use-table-service-actions";
import type { HubClient, HubOrder } from "../lib/hub-client";

vi.mock("react-native", () => ({ Alert: { alert: vi.fn() } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const orderA: HubOrder = {
  order: { id: "order-A", table_id: "A", status: "billed", pax: 2 }, items: [],
  bill: { id: "bill-A", total_paise: 10000, final_total_paise: 10000, status: "pending" },
};

function inputs() {
  const methods = { generateBill: vi.fn(), updateOrderState: vi.fn(), reprintBill: vi.fn(), markBillNc: vi.fn(), settleBill: vi.fn(), reviseBill: vi.fn(), moveTable: vi.fn(), moveItems: vi.fn(), submitOrder: vi.fn() };
  const props: Parameters<typeof useTableServiceActions>[0] = {
    client: methods as unknown as HubClient, connection: "online", currentOrder: orderA, deviceName: "Captain",
    hasNewItems: true, items: [{ menuItemId: "dish-B", quantity: 1 }], menuItems: [], operationKey: () => "key", clearOperationKey: vi.fn(), pax: "2",
    persistDraft: vi.fn(), clearSelectedTableDraft: vi.fn(), refresh: vi.fn(), loadTableOrder: vi.fn(),
    chooseBillPrinter: vi.fn().mockResolvedValue("default"), selectedTableId: "B", selectedTableName: "B", isCurrentSelection: () => true,
    sentItems: [], sending: false, setMessage: vi.fn(), setMode: vi.fn(), setSelectedTableId: vi.fn(), setSending: vi.fn(),
  };
  return { methods, props };
}

it("blocks all financial and sent-order mutations when the loaded order belongs to another table", async () => {
  const { methods, props } = inputs();
  const { result } = renderHook(() => useTableServiceActions(props));
  await act(async () => {
    await result.current.generateBillForSelectedTable();
    await result.current.saveOrderStateForSelectedTable("save", []);
    await result.current.reprintSelectedBill("1234", "test reason");
    await result.current.markSelectedBillNc("1234", "test reason");
    await result.current.settleSelectedBill({ discountType: "amount", discountValue: 0, tipPaise: 0, payments: [{ method: "cash", amountPaise: 10000 }] });
    await result.current.reviseSelectedBill("1234", "test reason");
    await result.current.shiftTable("C");
    await result.current.shiftItem("A-item", 1, "C");
  });
  for (const method of Object.values(methods)) expect(method).not.toHaveBeenCalled();
  expect(props.chooseBillPrinter).not.toHaveBeenCalled();
  expect(props.setMessage).toHaveBeenCalledWith("Reload this table before continuing.");
});

it("rechecks ownership after an async printer choice before generating a bill", async () => {
  const { methods, props } = inputs();
  let current = true;
  let choose!: (slot: "default") => void;
  props.selectedTableId = "A"; props.isCurrentSelection = () => current;
  props.chooseBillPrinter = vi.fn(() => new Promise<"default">((resolve) => { choose = resolve; }));
  const { result } = renderHook(() => useTableServiceActions(props));
  let pending!: Promise<void>;
  act(() => { pending = result.current.generateBillForSelectedTable(); });
  current = false;
  await act(async () => { choose("default"); await pending; });
  expect(methods.generateBill).not.toHaveBeenCalled();
});

it("blocks a second transfer before the first tap has rendered and restores the destination once", async () => {
  const { methods, props } = inputs();
  props.selectedTableId = "A";
  const { result } = renderHook(() => useTableServiceActions(props));
  await act(async () => { await Promise.all([result.current.shiftTable("B"), result.current.shiftTable("C")]); });
  expect(methods.moveTable).toHaveBeenCalledTimes(1);
  expect(props.setSelectedTableId).toHaveBeenCalledTimes(1);
  expect(props.setSelectedTableId).toHaveBeenCalledWith("B");
});

it("rejects an earlier printer selection if a new bill has replaced it at the same table", async () => {
  const { props, methods } = inputs();
  props.selectedTableId = "A";
  let choose!: (slot: "default") => void;
  props.chooseBillPrinter = vi.fn(() => new Promise<"default">((resolve) => { choose = resolve; }));
  const { result, rerender } = renderHook((input) => useTableServiceActions(input), { initialProps: props });
  let pending!: Promise<void>;
  act(() => { pending = result.current.reprintSelectedBill("1234", "Customer copy"); });
  rerender({ ...props, currentOrder: { ...orderA, bill: { ...orderA.bill!, id: "replacement-bill" } } });
  await act(async () => { choose("default"); await pending; });
  expect(methods.reprintBill).not.toHaveBeenCalled();
  expect(props.setMessage).toHaveBeenCalledWith("Reload this table before continuing.");
});

it("does not report an offline save or send a KOT when the draft write failed", async () => {
  const { props, methods } = inputs();
  props.currentOrder = null;
  props.persistDraft = vi.fn().mockResolvedValue(null);
  props.connection = "offline";
  const { result, rerender } = renderHook((input) => useTableServiceActions(input), { initialProps: props });
  await act(async () => { await result.current.submitOrder("kot"); });
  expect(props.setMessage).not.toHaveBeenCalled();
  rerender({ ...props, connection: "online" });
  vi.mocked(Alert.alert).mockImplementationOnce((_title, _message, buttons) => buttons?.[1]?.onPress?.());
  await act(async () => { await result.current.submitOrder("kot"); });
  expect(props.persistDraft).toHaveBeenCalledTimes(2);
  expect(methods.submitOrder).not.toHaveBeenCalled();
  expect(props.clearSelectedTableDraft).not.toHaveBeenCalled();
});

it("clears an accepted KOT and reports a print failure without resubmitting the order", async () => {
  const { props, methods } = inputs();
  props.currentOrder = null;
  props.printerOutputMode = "live";
  props.persistDraft = vi.fn().mockResolvedValue({ submission: { printMode: "kot_print", key: "order-key" } });
  methods.submitOrder.mockResolvedValue({ orderId: "order-1", processed: { printed: 0, failed: 1 } });
  vi.mocked(Alert.alert).mockImplementationOnce((_title, _message, buttons) => buttons?.[1]?.onPress?.());
  const { result } = renderHook(() => useTableServiceActions(props));
  await act(async () => { await result.current.submitOrder("kot_print"); });
  expect(props.clearSelectedTableDraft).toHaveBeenCalledOnce();
  expect(methods.submitOrder).toHaveBeenCalledOnce();
  expect(props.setMessage).toHaveBeenLastCalledWith(expect.stringMatching(/KOT saved.*Printing failed.*queue/));
});

it("uses the saved KOT key after a restart and distinguishes accepted orders from cleanup errors", async () => {
  const { props, methods } = inputs();
  props.currentOrder = null;
  props.persistDraft = vi.fn().mockResolvedValue({
    tableId: "B", items: props.items, pax: 2, updatedAt: "now", submission: { printMode: "kot", key: "original-key" },
  });
  props.clearSelectedTableDraft = vi.fn().mockRejectedValue(new Error("storage error"));
  vi.mocked(Alert.alert).mockImplementationOnce((_title, _message, buttons) => buttons?.[1]?.onPress?.());
  const { result } = renderHook(() => useTableServiceActions(props));
  await act(async () => { await result.current.submitOrder("kot"); });
  expect(methods.submitOrder).toHaveBeenCalledWith(expect.objectContaining({ tableId: "B" }), { idempotencyKey: "original-key" });
  expect(props.loadTableOrder).toHaveBeenCalledWith("B");
  expect(props.setMessage).toHaveBeenLastCalledWith(expect.stringContaining("KOT saved. Could not remove"));
});

it("requires fresh confirmation when the table gets a different order during the KOT prompt", async () => {
  const { props, methods } = inputs();
  props.selectedTableId = "A";
  const { result, rerender } = renderHook((input) => useTableServiceActions(input), { initialProps: props });
  let pending!: Promise<void>;
  act(() => { pending = result.current.submitOrder("kot"); });
  rerender({ ...props, currentOrder: { ...orderA, order: { ...orderA.order, id: "new-order-A" } } });
  await act(async () => {
    vi.mocked(Alert.alert).mock.calls.at(-1)?.[2]?.[1]?.onPress?.();
    await pending;
  });
  expect(methods.submitOrder).not.toHaveBeenCalled();
  expect(props.persistDraft).not.toHaveBeenCalled();
});
