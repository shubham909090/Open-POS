import {
  calculateBillDiscounts,
  listBillCategories,
  totalDiscountPaise,
  type BillAdjustmentInput,
  type BillDiscount,
  type BillDiscountInput
} from "@gaurav-pos/shared";
import type { BillRow, OrderItemRow } from "./types.js";

type SavedDiscounts = Pick<BillRow, "discount_paise" | "discounts_json" | "revision_number">;
export type AppliedDiscounts = { discountPaise: number; discountsJson: string };

export function readBillDiscounts(bill: SavedDiscounts): BillDiscount[] {
  const discounts = JSON.parse(bill.discounts_json || "[]") as BillDiscount[];
  if (discounts.length > 0 || bill.discount_paise <= 0) return discounts;
  // Bills from before category discounts saved one amount for the whole bill.
  return [{ saleGroupId: null, name: "", discountType: "amount", discountValue: bill.discount_paise, amountPaise: bill.discount_paise }];
}

/** Use the discounts in a request. Without any, the bill keeps what it has. */
export function applyRequestedDiscounts(
  bill: SavedDiscounts | undefined,
  items: OrderItemRow[],
  totalPaise: number,
  request: BillAdjustmentInput
): AppliedDiscounts {
  const kept = { discountPaise: bill?.discount_paise ?? 0, discountsJson: bill?.discounts_json ?? "[]" };
  const saved = bill ? readBillDiscounts(bill) : [];
  const byCategory = saved.some((discount) => discount.saleGroupId !== null);
  const { categoryDiscounts } = request;
  const wholeBill: BillDiscountInput[] = request.discountValue === undefined
    ? []
    : [{ saleGroupId: null, discountType: request.discountType ?? "amount", discountValue: request.discountValue }];
  if (categoryDiscounts) {
    return calculate(items, totalPaise, [...categoryDiscounts, ...(wholeBill.length ? wholeBill : saved.filter((discount) => discount.saleGroupId === null))]);
  }
  // A category's discount leaves with its items, even when an older phone edits the bill.
  if (!wholeBill.length) return byCategory ? calculate(items, totalPaise, saved) : kept;
  if (request.discountType !== "percent" && bill) {
    // Phones that predate category discounts show and send back the full discount as one amount.
    if (Math.round(request.discountValue ?? 0) === bill.discount_paise) return kept;
    // Their amount is out of date once a revision has changed a discount that follows the items.
    if ((bill.revision_number ?? 1) > 1 && (byCategory || saved.some((discount) => discount.discountType === "percent"))) return kept;
  }
  return calculate(items, totalPaise, wholeBill);
}

/** The items changed: percentages follow the new totals and amounts stay within them. */
export function recalculateDiscounts(bill: SavedDiscounts, items: OrderItemRow[], totalPaise: number): AppliedDiscounts {
  return calculate(items, totalPaise, readBillDiscounts(bill));
}

function calculate(items: OrderItemRow[], totalPaise: number, inputs: BillDiscountInput[]): AppliedDiscounts {
  const discounts = calculateBillDiscounts(totalPaise, listBillCategories(items), inputs);
  return { discountPaise: totalDiscountPaise(discounts), discountsJson: JSON.stringify(discounts) };
}
