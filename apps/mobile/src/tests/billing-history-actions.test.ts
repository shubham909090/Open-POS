// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useBillingHistoryActions } from "../hooks/use-billing-history-actions";
import type { HubClient } from "../lib/hub-client";

afterEach(cleanup);

describe("billing history actions", () => {
  it("preserves explicit split payments and references when saving a paid history bill without printing", async () => {
    const historyEditBill = vi.fn().mockResolvedValue({ billId: "bill-1", revisionNumber: 2, totalPaise: 36_000, printJobIds: [], modified: true });
    const client = { historyEditBill, dailyReport: vi.fn() } as unknown as HubClient;
    const chooseBillPrinter = vi.fn();
    const operationKey = vi.fn((prefix: string) => `${prefix}-key`);
    const clearOperationKey = vi.fn();
    const refresh = vi.fn().mockResolvedValue(undefined);
    const setSending = vi.fn();
    const setMessage = vi.fn();

    const { result } = renderHook(() => useBillingHistoryActions({
      client,
      deviceName: "Owner Phone",
      chooseBillPrinter,
      operationKey,
      clearOperationKey,
      refresh,
      selectedHistoryDayId: null,
      setSelectedHistoryDayId: vi.fn(),
      setSelectedHistoryDetail: vi.fn(),
      setSending,
      setMessage,
    }));

    const payments = [{ method: "cash" as const, amountPaise: 10_000 }, { method: "upi" as const, amountPaise: 26_000, reference: "upi-original" }];
    const saved = await result.current.editHistoryBill("bill-1", [{ menuItemId: "item-dal-fry", quantity: 2 }], "  Sharma Family  ", "9876", "save", payments);

    expect(saved).toBe(true);
    expect(chooseBillPrinter).not.toHaveBeenCalled();
    expect(historyEditBill).toHaveBeenCalledWith(
      "bill-1",
      {
        saveMode: "save",
        customerName: "Sharma Family",
        masterApproval: { pin: "9876", reason: "Owner history edit", approvedBy: "Owner Phone" },
        items: [{ menuItemId: "item-dal-fry", quantity: 2 }],
        payments,
      },
      { idempotencyKey: "mobile-history-edit-key" }
    );
    expect(clearOperationKey).toHaveBeenCalledWith(
      "mobile-history-edit",
      expect.objectContaining({ billId: "bill-1", printerSlot: "default" })
    );
    expect(refresh).toHaveBeenCalledWith(false);
    expect(setMessage).toHaveBeenLastCalledWith("History bill edited.");
    expect(setSending).toHaveBeenNthCalledWith(1, true);
    expect(setSending).toHaveBeenLastCalledWith(false);
  });

  it("keeps a committed edit successful through printer and refresh failures, even on a double tap", async () => {
    const historyEditBill = vi.fn().mockResolvedValue({ processed: { printed: 0, failed: 1 } });
    const setMessage = vi.fn();
    const { result } = renderHook(() => useBillingHistoryActions({
      client: { historyEditBill } as unknown as HubClient, deviceName: "Owner", printerOutputMode: "live",
      chooseBillPrinter: vi.fn().mockResolvedValue("default"), operationKey: () => "key", clearOperationKey: vi.fn(),
      refresh: vi.fn().mockRejectedValue(new Error("No Wi-Fi")), selectedHistoryDayId: "day",
      setSelectedHistoryDayId: vi.fn(), setSelectedHistoryDetail: vi.fn(), setSending: vi.fn(), setMessage,
    }));
    const save = () => result.current.editHistoryBill("bill-1", [{ menuItemId: "dal", quantity: 1 }], "", "1234");
    expect(await Promise.all([save(), save()])).toEqual([true, false]);
    expect(historyEditBill).toHaveBeenCalledTimes(1);
    expect(setMessage).toHaveBeenCalledWith(expect.stringMatching(/edited.*Printing failed.*refresh history/));
  });

  it("discards a slow older day when the operator changes dates", async () => {
    let finish!: (value: unknown) => void;
    const dailyReport = vi.fn()
      .mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce({ id: "new" });
    const setSelectedHistoryDetail = vi.fn();
    const { result } = renderHook(() => useBillingHistoryActions({
      client: { dailyReport } as unknown as HubClient, deviceName: "Owner",
      chooseBillPrinter: vi.fn(), operationKey: vi.fn(), clearOperationKey: vi.fn(),
      refresh: vi.fn(), selectedHistoryDayId: null, setSelectedHistoryDayId: vi.fn(),
      setSelectedHistoryDetail, setSending: vi.fn(), setMessage: vi.fn(),
    }));
    const first = result.current.selectHistoryDay("old");
    await result.current.selectHistoryDay("new");
    finish({ id: "old" });
    await first;
    expect(setSelectedHistoryDetail).toHaveBeenLastCalledWith({ id: "new" });
  });
});
