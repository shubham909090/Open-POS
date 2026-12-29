import { useRef, type Dispatch, type SetStateAction } from "react";
import { printOutcome, type HistoryEditBillInput, type HistoryEditSaveMode, type PrinterOutputMode } from "@gaurav-pos/shared";

import type { DailyReportDetail, HubClient } from "../lib/hub-client";
import type { BillPrinterSlot } from "../lib/mobile-types";

export type HistoryEditPayloadItem =
  | { orderItemId?: string; menuItemId: string; menuItemVariantId?: string; quantity: number }
  | { orderItemId?: string; openName: string; openPricePaise: number; saleGroupId: string; productionUnitId?: string | null; quantity: number };

export type HistoryEditDiscounts = Pick<HistoryEditBillInput, "categoryDiscounts" | "discountType" | "discountValue">;

type UseBillingHistoryActionsInput = {
  client: HubClient;
  printerOutputMode?: PrinterOutputMode;
  deviceName: string;
  chooseBillPrinter: (title: string) => Promise<BillPrinterSlot | null>;
  operationKey: (prefix: string, scope: unknown) => string;
  clearOperationKey: (prefix: string, scope: unknown) => void;
  refresh: (showSpinner?: boolean) => Promise<void>;
  selectedHistoryDayId: string | null;
  setSelectedHistoryDayId: Dispatch<SetStateAction<string | null>>;
  setSelectedHistoryDetail: Dispatch<SetStateAction<DailyReportDetail | null>>;
  setSending: Dispatch<SetStateAction<boolean>>;
  setMessage: Dispatch<SetStateAction<string>>;
};

export function useBillingHistoryActions({
  client,
  printerOutputMode,
  deviceName,
  chooseBillPrinter,
  operationKey,
  clearOperationKey,
  refresh,
  selectedHistoryDayId,
  setSelectedHistoryDayId,
  setSelectedHistoryDetail,
  setSending,
  setMessage,
}: UseBillingHistoryActionsInput) {
  const saving = useRef(false);
  const dayRequest = useRef(0);
  const currentClient = useRef(client);
  currentClient.current = client;

  async function printHistoryBill(billId: string) {
    if (saving.current) return;
    saving.current = true;
    try {
      setSending(true);
      const printerSlot = await chooseBillPrinter("Print bill where?");
      if (!printerSlot || currentClient.current !== client) return;
      const scope = { billId, printerSlot };
      const result = await client.historyReprintBill(billId, { idempotencyKey: operationKey("mobile-history-reprint", scope), printerSlot });
      clearOperationKey("mobile-history-reprint", scope);
      setMessage(printOutcome("Bill copy requested.", result.processed, printerOutputMode).text);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not print history bill.");
    } finally {
      saving.current = false;
      setSending(false);
    }
  }

  async function editHistoryBill(
    billId: string,
    items: HistoryEditPayloadItem[],
    customerName: string,
    masterPin: string,
    saveMode: HistoryEditSaveMode = "save_print",
    payments?: HistoryEditBillInput["payments"],
    discounts?: HistoryEditDiscounts,
  ): Promise<boolean> {
    if (saving.current) return false;
    saving.current = true;
    try {
      setSending(true);
      const printerSlot = saveMode === "save_print" ? await chooseBillPrinter("Print edited bill where?") : null;
      if ((saveMode === "save_print" && !printerSlot) || currentClient.current !== client) return false;
      const payload = {
        saveMode,
        customerName: customerName.trim(),
        masterApproval: { pin: masterPin, reason: "Owner history edit", approvedBy: deviceName || "owner" },
        items,
        ...discounts,
        ...(payments === undefined ? {} : { payments }),
      };
      const scope = { billId, payload, printerSlot: printerSlot ?? "default" };
      const result = await client.historyEditBill(billId, payload, { idempotencyKey: operationKey("mobile-history-edit", scope), ...(printerSlot ? { printerSlot } : {}) });
      clearOperationKey("mobile-history-edit", scope);
      let message = saveMode === "save_print" ? printOutcome("History bill edited.", result.processed, printerOutputMode).text : "History bill edited.";
      // The edit is committed. A subsequent refresh failure must not offer to save it again.
      try {
        await refresh(false);
        if (selectedHistoryDayId && currentClient.current === client) {
          const detail = await client.dailyReport(selectedHistoryDayId);
          if (currentClient.current === client) setSelectedHistoryDetail(detail);
        }
      } catch {
        setSelectedHistoryDetail(null);
        message += " Reopen the day to refresh history.";
      }
      if (currentClient.current === client) setMessage(message);
      return true;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not edit history bill.");
      return false;
    } finally {
      saving.current = false;
      setSending(false);
    }
  }

  async function selectHistoryDay(posDayId: string | null) {
    if (saving.current) return;
    const request = ++dayRequest.current;
    setSelectedHistoryDayId(posDayId);
    setSelectedHistoryDetail(null);
    if (!posDayId) {
      setSending(false);
      return;
    }
    try {
      setSending(true);
      const detail = await client.dailyReport(posDayId);
      if (request === dayRequest.current && currentClient.current === client) setSelectedHistoryDetail(detail);
    } catch (error) {
      if (request !== dayRequest.current || currentClient.current !== client) return;
      setMessage(error instanceof Error ? error.message : "Could not load order history for that day.");
    } finally {
      if (request === dayRequest.current) setSending(false);
    }
  }

  return { printHistoryBill, editHistoryBill, selectHistoryDay };
}
