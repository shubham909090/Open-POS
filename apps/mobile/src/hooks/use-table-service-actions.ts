import { useRef, type Dispatch, type SetStateAction } from "react";
import { Alert } from "react-native";
import { printOutcome, type OrderItemInput, type PrinterOutputMode } from "@gaurav-pos/shared";

import type { DraftOrder } from "../lib/draft-store";
import type { HubBootstrap, HubClient, HubOrder, RequestOptions } from "../lib/hub-client";
import { approvalPayload, normalisePax } from "../lib/mobile-format";
import type { ConnectionState, MobileOrderStateItem, OrderStateSaveMode, PaymentMethod, PrintMode, ViewMode } from "../lib/mobile-types";
import { buildBillRevisionItems, buildDraftOrderSummary } from "../lib/order-command-builders";
import { orderMatchesTable } from "../lib/table-selection";

type TableServiceActionsInput = {
  client: HubClient;
  printerOutputMode?: PrinterOutputMode;
  connection: ConnectionState;
  currentOrder: HubOrder | null;
  deviceName: string;
  hasNewItems: boolean;
  items: OrderItemInput[];
  menuItems: HubBootstrap["menuItems"];
  operationKey: (name: string, scope?: unknown) => string;
  clearOperationKey: (name: string, scope?: unknown) => void;
  pax: string;
  persistDraft: (nextItems?: OrderItemInput[], nextPax?: string, submission?: DraftOrder["submission"]) => Promise<DraftOrder | null>;
  clearSelectedTableDraft: () => Promise<void>;
  refresh: (showSpinner?: boolean) => Promise<void>;
  loadTableOrder: (tableId: string) => Promise<void>;
  chooseBillPrinter: (title: string) => Promise<RequestOptions["printerSlot"] | null>;
  selectedTableId: string | null;
  selectedTableName: string | null;
  isCurrentSelection: () => boolean;
  sentItems: HubOrder["items"];
  sending: boolean;
  setMessage: Dispatch<SetStateAction<string>>;
  setMode: Dispatch<SetStateAction<ViewMode>>;
  setSelectedTableId: (tableId: string) => Promise<void>;
  setSending: Dispatch<SetStateAction<boolean>>;
};

export function useTableServiceActions({
  client,
  printerOutputMode,
  connection,
  currentOrder,
  deviceName,
  hasNewItems,
  items,
  menuItems,
  operationKey,
  clearOperationKey,
  pax,
  persistDraft,
  clearSelectedTableDraft,
  refresh,
  loadTableOrder,
  chooseBillPrinter,
  selectedTableId,
  selectedTableName,
  isCurrentSelection,
  sentItems,
  sending,
  setMessage,
  setMode,
  setSelectedTableId: openTransferredTable,
  setSending,
}: TableServiceActionsInput) {
  // State alone does not guard against two taps in the same native event batch.
  const actionInFlight = useRef(false);
  const latestOrder = useRef(currentOrder);
  latestOrder.current = currentOrder;

  function beginAction() {
    if (sending || actionInFlight.current) return false;
    actionInFlight.current = true;
    setSending(true);
    return true;
  }

  function endAction() {
    actionInFlight.current = false;
    setSending(false);
  }

  async function refreshTable(tableId: string, success: string) {
    if (!isCurrentSelection()) return;
    try {
      await refresh(false);
      if (isCurrentSelection()) await loadTableOrder(tableId);
    } catch {
      success += " Refresh the table to see the latest items.";
    }
    if (isCurrentSelection()) setMessage(success);
  }

  async function finishDraft(tableId: string, success: string) {
    if (!isCurrentSelection()) return;
    try {
      await clearSelectedTableDraft();
    } catch {
      success += " Could not remove the saved phone draft. Do not send it again.";
    }
    if (!isCurrentSelection()) return;
    setMode("ticket");
    await refreshTable(tableId, success);
  }

  function canUseSelectedOrder(allowEmpty = false) {
    const latest = latestOrder.current;
    const matches = currentOrder ? orderMatchesTable(currentOrder, selectedTableId) : allowEmpty;
    if (isCurrentSelection() && matches && latest?.order.id === currentOrder?.order.id &&
        latest?.bill?.id === currentOrder?.bill?.id) return true;
    setMessage("Reload this table before continuing.");
    return false;
  }
  function orderSummary() {
    return buildDraftOrderSummary(items, menuItems);
  }

  function confirmSendKot(printMode: PrintMode): Promise<boolean> {
    return new Promise((resolve) => {
      Alert.alert(printMode === "kot" ? "Save KOT?" : "Print and KOT?", `Table ${selectedTableName}\n\n${orderSummary()}`, [
        { text: "Review", style: "cancel", onPress: () => resolve(false) },
        { text: printMode === "kot" ? "KOT" : "Print and KOT", onPress: () => resolve(true) }
      ], { cancelable: true, onDismiss: () => resolve(false) });
    });
  }

  async function submitOrder(printMode: PrintMode) {
    if (sending || actionInFlight.current) return;
    if (!isCurrentSelection()) return;
    if (!selectedTableId) {
      setMessage("Choose a table first.");
      setMode("tables");
      return;
    }
    if (!hasNewItems) {
      setMessage("Add at least one dish before sending.");
      setMode("menu");
      return;
    }
    if (connection !== "online") {
      const saved = await persistDraft();
      if (saved && isCurrentSelection()) setMessage("Draft saved on this phone. Reconnect to the hub to send these items.");
      return;
    }
    if (normalisePax(pax) > 99) {
      setMessage("Enter up to 99 guests before sending.");
      return;
    }
    if (!beginAction()) return;
    try {
      if (!(await confirmSendKot(printMode))) return;
      if (!canUseSelectedOrder(true)) return;
      const input = {
        tableId: selectedTableId,
        pax: normalisePax(pax),
        orderType: "dine_in" as const,
        printMode,
        items
      };
      const scope = { tableId: selectedTableId, items, pax: normalisePax(pax), printMode };
      const draft = await persistDraft(items, pax, { printMode, key: operationKey("mobile-order", scope) });
      if (!draft?.submission || !canUseSelectedOrder(true)) return;
      const result = await client.submitOrder(input, { idempotencyKey: draft.submission.key });
      clearOperationKey("mobile-order", scope);
      await finishDraft(selectedTableId, printMode === "kot"
        ? "KOT saved." : printOutcome("KOT saved.", result?.processed, printerOutputMode).text);
    } catch (error) {
      if (isCurrentSelection()) setMessage(error instanceof Error ? error.message : "Could not send order.");
    } finally {
      endAction();
    }
  }

  async function shiftTable(toTableId: string) {
    if (!canUseSelectedOrder()) return;
    if (!selectedTableId) {
      setMessage("Choose a running table before shifting.");
      return;
    }
    if (connection !== "online") {
      setMessage("Reconnect to the hub before shifting a table.");
      return;
    }
    if (!beginAction()) return;
    try {
      const result = await client.moveTable({
        fromTableId: selectedTableId,
        toTableId,
        reason: "Shifted from captain app"
      });
      if (!isCurrentSelection()) return;
      await refresh(false);
      if (isCurrentSelection()) await openTransferredTable(toTableId);
      if (result?.processed?.failed || result?.processed?.skipped) {
        setMessage(printOutcome("Table transferred.", result.processed, printerOutputMode).text);
      }
    } catch (error) {
      if (isCurrentSelection()) setMessage(error instanceof Error ? error.message : "Could not shift table.");
    } finally {
      endAction();
    }
  }

  async function shiftItem(orderItemId: string, quantity: number, toTableId: string) {
    if (!canUseSelectedOrder()) return;
    if (!selectedTableId) {
      setMessage("Choose a running table before shifting an item.");
      return;
    }
    if (connection !== "online") {
      setMessage("Reconnect to the hub before shifting items.");
      return;
    }
    if (!beginAction()) return;
    try {
      const result = await client.moveItems({
        fromTableId: selectedTableId,
        toTableId,
        reason: "Items shifted from captain app",
        items: [{ orderItemId, quantity }]
      });
      await refreshTable(selectedTableId, result?.processed?.failed || result?.processed?.skipped
        ? printOutcome("Items transferred.", result.processed, printerOutputMode).text : "Items transferred.");
    } catch (error) {
      if (isCurrentSelection()) setMessage(error instanceof Error ? error.message : "Could not shift item.");
    } finally {
      endAction();
    }
  }

  async function generateBillForSelectedTable(customerName?: string) {
    if (!canUseSelectedOrder()) return;
    if (!currentOrder?.order || !selectedTableId) {
      setMessage("Send items first, then generate the bill.");
      return;
    }
    if (!beginAction()) return;
    try {
      const printerSlot = await chooseBillPrinter("Print bill where?");
      if (!printerSlot) return;
      if (!canUseSelectedOrder()) return;
      const trimmedCustomerName = customerName?.trim() || undefined;
      const scope = { orderId: currentOrder.order.id, printerSlot, customerName: trimmedCustomerName };
      const result = await client.generateBill(currentOrder.order.id, { idempotencyKey: operationKey("mobile-bill-generate", scope), printerSlot, customerName: trimmedCustomerName });
      await refreshTable(selectedTableId, printOutcome("Bill generated.", result?.processed, printerOutputMode).text);
    } catch (error) {
      if (isCurrentSelection()) setMessage(error instanceof Error ? error.message : "Could not generate bill.");
    } finally {
      endAction();
    }
  }

  async function saveOrderStateForSelectedTable(
    saveMode: OrderStateSaveMode,
    stateItems: MobileOrderStateItem[],
    managerApproval?: { pin: string; reason: string }
  ) {
    if (!canUseSelectedOrder()) return;
    if (!currentOrder?.order || !selectedTableId) {
      setMessage("Choose a running or billed table first.");
      return;
    }
    if (!beginAction()) return;
    try {
      const approval = managerApproval ? approvalPayload(managerApproval.pin, managerApproval.reason, deviceName).managerApproval : undefined;
      const scope = { orderId: currentOrder.order.id, saveMode, stateItems, approval };
      const result = await client.updateOrderState(
        currentOrder.order.id,
        { saveMode, items: stateItems, ...(approval ? { managerApproval: approval } : {}) },
        { idempotencyKey: operationKey("mobile-order-state", scope) }
      );
      clearOperationKey("mobile-order-state", scope);
      await refreshTable(selectedTableId, saveMode === "save" ? "Table state saved. No KDS or print update was sent."
        : printOutcome("Table changes saved.", result?.processed, printerOutputMode).text);
    } catch (error) {
      if (isCurrentSelection()) setMessage(error instanceof Error ? error.message : "Could not save table state.");
    } finally {
      endAction();
    }
  }

  async function reprintSelectedBill(pin: string, reason: string) {
    if (!canUseSelectedOrder()) return;
    if (!currentOrder?.bill) {
      setMessage("Generate the bill before reprinting.");
      return;
    }
    if (!beginAction()) return;
    try {
      const printerSlot = await chooseBillPrinter("Reprint bill where?");
      if (!printerSlot) return;
      if (!canUseSelectedOrder()) return;
      const payload = approvalPayload(pin, reason, deviceName);
      const scope = { billId: currentOrder.bill.id, payload, printerSlot };
      const result = await client.reprintBill(currentOrder.bill.id, payload, { idempotencyKey: operationKey("mobile-bill-reprint", scope), printerSlot });
      clearOperationKey("mobile-bill-reprint", scope);
      if (isCurrentSelection()) setMessage(printOutcome("Reprint approved.", result?.processed, printerOutputMode).text);
    } catch (error) {
      if (isCurrentSelection()) setMessage(error instanceof Error ? error.message : "Could not reprint bill.");
    } finally {
      endAction();
    }
  }

  async function markSelectedBillNc(pin: string, reason: string) {
    if (!canUseSelectedOrder()) return;
    if (!currentOrder?.bill || !selectedTableId) {
      setMessage("Generate the bill before marking NC.");
      return;
    }
    if (!beginAction()) return;
    try {
      const printerSlot = await chooseBillPrinter("Print NC bill where?");
      if (!printerSlot) return;
      if (!canUseSelectedOrder()) return;
      const payload = approvalPayload(pin, reason, deviceName);
      const scope = { billId: currentOrder.bill.id, payload, printerSlot };
      const result = await client.markBillNc(currentOrder.bill.id, payload, { idempotencyKey: operationKey("mobile-bill-nc", scope), printerSlot });
      clearOperationKey("mobile-bill-nc", scope);
      await refreshTable(selectedTableId, printOutcome("NC bill saved.", result?.processed, printerOutputMode).text);
    } catch (error) {
      if (isCurrentSelection()) setMessage(error instanceof Error ? error.message : "Could not mark NC bill.");
    } finally {
      endAction();
    }
  }

  async function settleSelectedBill(input: {
    discountType: "amount" | "percent";
    discountValue: number;
    tipPaise: number;
    payments: Array<{ method: PaymentMethod; amountPaise: number; reference?: string }>;
  }) {
    if (!canUseSelectedOrder()) return;
    if (!currentOrder?.bill || !selectedTableId) {
      setMessage("Generate the bill before taking payment.");
      return;
    }
    if (!beginAction()) return;
    try {
      const scope = { billId: currentOrder.bill.id, existingPaid: currentOrder.bill.paid_paise ?? 0, input };
      await client.settleBill(currentOrder.bill.id, input, { idempotencyKey: operationKey("mobile-bill-settle", scope) });
      clearOperationKey("mobile-bill-settle", scope);
      await refreshTable(selectedTableId, "Payment saved. Table status has been refreshed.");
    } catch (error) {
      if (isCurrentSelection()) setMessage(error instanceof Error ? error.message : "Could not punch bill.");
    } finally {
      endAction();
    }
  }

  async function reviseSelectedBill(pin: string, reason: string) {
    if (!canUseSelectedOrder()) return;
    if (!currentOrder?.bill || !selectedTableId) {
      setMessage("Generate the bill before revising.");
      return;
    }
    if (!items.length && !sentItems.length) {
      setMessage("Add new dishes before revising this bill.");
      return;
    }
    if (!beginAction()) return;
    try {
      const payload = {
        ...approvalPayload(pin, reason, deviceName),
        items: buildBillRevisionItems(sentItems, items)
      };
      const scope = { billId: currentOrder.bill.id, payload };
      const result = await client.reviseBill(currentOrder.bill.id, payload, { idempotencyKey: operationKey("mobile-bill-revise", scope) });
      clearOperationKey("mobile-bill-revise", scope);
      await finishDraft(selectedTableId, printOutcome("Bill revised.", result?.processed, printerOutputMode).text);
    } catch (error) {
      if (isCurrentSelection()) setMessage(error instanceof Error ? error.message : "Could not revise bill.");
    } finally {
      endAction();
    }
  }

  return {
    submitOrder,
    shiftTable,
    shiftItem,
    generateBillForSelectedTable,
    saveOrderStateForSelectedTable,
    reprintSelectedBill,
    markSelectedBillNc,
    settleSelectedBill,
    reviseSelectedBill,
  };
}
