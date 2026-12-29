import type { BillDiscount } from "@gaurav-pos/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { stripPrintStyleMarkers } from "../domain/tickets.js";
import { createTestHub } from "./helpers.js";

type BillView = { items: Array<{ id: string; menu_item_id: string | null }>; bill: { discount_paise: number; final_total_paise: number; discounts: BillDiscount[] } };
const approval = { pin: "1234", reason: "Guest changed order", approvedBy: "manager" };

// Food ₹360 (2 × Dal Fry) and liquor ₹200 make a ₹560 bill.
describe("category discounts", () => {
  let hub: ReturnType<typeof createTestHub>;
  let orderId: string;
  const view = () => hub.orderService.getOrder(orderId) as BillView;
  const printed = (jobId: string) =>
    stripPrintStyleMarkers((hub.database.db.prepare("SELECT payload FROM print_jobs WHERE id = ?").get(jobId) as { payload: string }).payload);

  beforeEach(() => {
    hub = createTestHub();
    hub.orderService.setManagerPin({ newPin: "1234", updatedBy: "admin" });
    orderId = hub.orderService.submitOrder({
      tableId: "table-t1", captainId: "waiter-1", pax: 2, orderType: "dine_in",
      items: [
        { menuItemId: "item-dal-fry", quantity: 2 },
        { openName: "Whisky", openPricePaise: 20_000, saleGroupId: "sg-alcohol", productionUnitId: "unit-bar", quantity: 1 }
      ]
    }).orderId;
  });
  afterEach(() => hub.database.close());

  it("gives food, liquor and the whole bill their own discount, on the bill and in reports", () => {
    const bill = hub.orderService.generateBill(orderId, "default", {
      categoryDiscounts: [
        { saleGroupId: "sg-food", discountType: "percent", discountValue: 10 },
        { saleGroupId: "sg-alcohol", discountType: "amount", discountValue: 5_000 }
      ],
      discountType: "percent",
      discountValue: 10
    });
    // 56000 − 3600 − 5000 = 47400, then 10% of that.
    expect(bill.finalTotalPaise).toBe(42_660);
    expect(view().bill.discounts.map((line) => [line.saleGroupId, line.amountPaise])).toEqual([["sg-food", 3_600], ["sg-alcohol", 5_000], [null, 4_740]]);
    const ticket = printed(bill.printJobId);
    expect(ticket).toMatch(/Food discount 10% +-36\.00/);
    expect(ticket).toMatch(/Alcohol discount +-50\.00/);
    expect(ticket).toMatch(/\nDiscount +-47\.40/);

    hub.orderService.settleBill(bill.billId, { receivedBy: "captain", method: "cash", amountPaise: 42_660 });
    const day = hub.orderService.getCurrentBusinessDaySummary() as { discountPaise: number; finalSalesPaise: number; groupSummaries: Array<{ saleGroupId: string; finalSalesPaise: number }> };
    expect(day).toMatchObject({ discountPaise: 13_340, finalSalesPaise: 42_660 });
    // Food keeps its own 10% and its share of the bill discount; liquor the same.
    expect(Object.fromEntries(day.groupSummaries.map((group) => [group.saleGroupId, group.finalSalesPaise]))).toEqual({ "sg-food": 29_160, "sg-alcohol": 13_500 });
  });

  it("never discounts a category below zero", () => {
    const bill = hub.orderService.generateBill(orderId, "default", {
      categoryDiscounts: [{ saleGroupId: "sg-alcohol", discountType: "amount", discountValue: 99_999 }, { saleGroupId: "sg-beverage", discountType: "percent", discountValue: 50 }],
      discountType: "amount",
      discountValue: 99_999
    });
    expect(bill.finalTotalPaise).toBe(0);
    expect(view().bill.discounts.map((line) => line.amountPaise)).toEqual([20_000, 36_000]);
  });

  it("keeps percentages and drops a category's discount when its items leave the bill", () => {
    const bill = hub.orderService.generateBill(orderId, "default", {
      categoryDiscounts: [{ saleGroupId: "sg-food", discountType: "percent", discountValue: 10 }, { saleGroupId: "sg-alcohol", discountType: "amount", discountValue: 5_000 }],
      discountType: "amount",
      discountValue: 0
    });
    const dal = view().items.find((item) => item.menu_item_id === "item-dal-fry")!;
    hub.orderService.reviseBill(bill.billId, { items: [{ orderItemId: dal.id, menuItemId: "item-dal-fry", quantity: 3 }], managerApproval: approval });
    expect(view().bill).toMatchObject({ discount_paise: 5_400, final_total_paise: 48_600 });
    expect(view().bill.discounts).toHaveLength(1);
  });

  it("understands older phones, which only know one discount", () => {
    const bill = hub.orderService.generateBill(orderId, "default", {
      categoryDiscounts: [{ saleGroupId: "sg-food", discountType: "percent", discountValue: 10 }], discountType: "amount", discountValue: 0
    });
    const reprint = (discountValue: number) => hub.orderService.reprintBill(bill.billId, { requestedBy: "old phone", reason: "Copy", managerApproval: approval, discountType: "amount", discountValue });
    reprint(3_600);
    expect(view().bill).toMatchObject({ discount_paise: 3_600, discounts: [{ saleGroupId: "sg-food" }] });
    reprint(6_000);
    expect(view().bill).toMatchObject({ discount_paise: 6_000, final_total_paise: 50_000, discounts: [{ saleGroupId: null, amountPaise: 6_000 }] });
  });

  it("keeps an older phone from putting back a discount the Hub has since recalculated", () => {
    const bill = hub.orderService.generateBill(orderId, "default", { categoryDiscounts: [{ saleGroupId: "sg-food", discountType: "percent", discountValue: 10 }] });
    const [dal, whisky] = view().items;
    hub.orderService.reviseBill(bill.billId, { managerApproval: approval, items: [
      { orderItemId: dal!.id, menuItemId: "item-dal-fry", quantity: 1 },
      { orderItemId: whisky!.id, openName: "Whisky", openPricePaise: 20_000, saleGroupId: "sg-alcohol", productionUnitId: "unit-bar", quantity: 1 }
    ] });
    // The phone still shows the ₹36 discount from before the revision.
    expect(hub.orderService.settleBill(bill.billId, { receivedBy: "captain", method: "cash", amountPaise: 34_400, discountType: "amount", discountValue: 3_600 }))
      .toMatchObject({ status: "pending", finalTotalPaise: 36_200, remainingPaise: 1_800 });
  });

  it("saves a capped discount as what it takes off", () => {
    const bill = hub.orderService.generateBill(orderId, "default", { categoryDiscounts: [{ saleGroupId: "sg-food", discountType: "amount", discountValue: 30_000 }] });
    const dal = view().items.find((item) => item.menu_item_id === "item-dal-fry")!;
    hub.orderService.reviseBill(bill.billId, { items: [{ orderItemId: dal.id, menuItemId: "item-dal-fry", quantity: 1 }], managerApproval: approval });
    expect(view().bill.discounts).toMatchObject([{ saleGroupId: "sg-food", discountValue: 18_000, amountPaise: 18_000 }]);
  });

  it("drops a category's discount with its items when an older phone edits a paid bill", () => {
    hub.orderService.setMasterPin({ newPin: "9876", confirmPin: "9876", updatedBy: "owner" });
    const bill = hub.orderService.generateBill(orderId, "default", { categoryDiscounts: [{ saleGroupId: "sg-alcohol", discountType: "percent", discountValue: 25 }] });
    hub.orderService.settleBill(bill.billId, { receivedBy: "captain", method: "cash", amountPaise: 51_000 });
    const dal = view().items.find((item) => item.menu_item_id === "item-dal-fry")!;
    const edit = (amountPaise: number) => hub.orderService.editHistoryBill(bill.billId, {
      saveMode: "save", items: [{ orderItemId: dal.id, menuItemId: "item-dal-fry", quantity: 2 }],
      masterApproval: { pin: "9876", reason: "No whisky", approvedBy: "owner" }, payments: [{ method: "cash", amountPaise }]
    });
    expect(() => edit(31_000)).toThrow("must exactly match");
    edit(36_000);
    expect(view().bill).toMatchObject({ discount_paise: 0, final_total_paise: 36_000, discounts: [] });
  });

  it("reports a category that was renamed during the order as one", () => {
    hub.database.db.prepare("UPDATE sale_groups SET name = 'Kitchen' WHERE id = 'sg-food'").run();
    hub.orderService.submitOrder({ tableId: "table-t1", captainId: "waiter-1", pax: 2, orderType: "dine_in", items: [{ openName: "Special", openPricePaise: 36_000, saleGroupId: "sg-food", quantity: 1 }] });
    const bill = hub.orderService.generateBill(orderId, "default", { categoryDiscounts: [{ saleGroupId: "sg-food", discountType: "percent", discountValue: 100 }], discountType: "percent", discountValue: 10 });
    expect(bill.finalTotalPaise).toBe(18_000);
    const day = hub.orderService.getCurrentBusinessDaySummary() as { groupSummaries: Array<{ saleGroupId: string; finalSalesPaise: number }> };
    expect(Object.fromEntries(day.groupSummaries.map((group) => [group.saleGroupId, group.finalSalesPaise]))).toEqual({ "sg-food": 0, "sg-alcohol": 18_000 });
  });

  it("changes category discounts on a paid bill and records what changed", () => {
    hub.orderService.setMasterPin({ newPin: "9876", confirmPin: "9876", updatedBy: "owner" });
    const bill = hub.orderService.generateBill(orderId);
    hub.orderService.settleBill(bill.billId, { receivedBy: "captain", method: "cash", amountPaise: 56_000 });
    const items = view().items.map((item, index) => index === 0
      ? { orderItemId: item.id, menuItemId: "item-dal-fry", quantity: 2 }
      : { orderItemId: item.id, openName: "Whisky", openPricePaise: 20_000, saleGroupId: "sg-alcohol", productionUnitId: "unit-bar", quantity: 1 });
    hub.orderService.editHistoryBill(bill.billId, {
      saveMode: "save", items, masterApproval: { pin: "9876", reason: "Missed discount", approvedBy: "owner" },
      categoryDiscounts: [{ saleGroupId: "sg-alcohol", discountType: "percent", discountValue: 25 }], discountType: "amount", discountValue: 0,
      payments: [{ method: "cash", amountPaise: 51_000 }]
    });
    expect(view().bill).toMatchObject({ discount_paise: 5_000, final_total_paise: 51_000 });
    const changes = hub.database.db.prepare("SELECT diff_json FROM bill_modification_audits").get() as { diff_json: string };
    expect(JSON.parse(changes.diff_json)).toContainEqual({ kind: "discount", label: "Alcohol discount", before: "0", after: "5000" });
  });
});
