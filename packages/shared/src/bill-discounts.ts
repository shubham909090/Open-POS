import type { Paisa } from "./money.js";

/** `saleGroupId: null` is the discount on the whole bill. */
export interface BillDiscountInput {
  saleGroupId: string | null;
  discountType: "amount" | "percent";
  /** Paise for an amount, 0–100 for a percent. */
  discountValue: number;
}

export interface BillDiscount extends BillDiscountInput {
  name: string;
  amountPaise: Paisa;
}

export interface BillCategory {
  saleGroupId: string;
  name: string;
  totalPaise: Paisa;
}

interface CategorisedLine {
  sale_group_id?: string | null;
  sale_group_name_snapshot?: string | null;
  unit_price_paise: Paisa;
  quantity: number;
  status?: string;
}

// Food first, then liquor, so a discount box is always in the same place.
const categoryOrder = ["sg-food", "sg-alcohol", "sg-beverage"];
const categoryPlace = (id: string) => (categoryOrder.includes(id) ? categoryOrder.indexOf(id) : categoryOrder.length);

/** The sale categories on a bill, always in the same order. */
export function listBillCategories(items: CategorisedLine[]): BillCategory[] {
  const categories = new Map<string, BillCategory>();
  for (const item of items) {
    if (!item.sale_group_id || item.quantity <= 0 || item.status === "cancelled") continue;
    const category = categories.get(item.sale_group_id) ?? {
      saleGroupId: item.sale_group_id,
      name: item.sale_group_name_snapshot || "Other",
      totalPaise: 0
    };
    category.totalPaise += item.unit_price_paise * item.quantity;
    categories.set(item.sale_group_id, category);
  }
  return [...categories.values()].sort((a, b) => categoryPlace(a.saleGroupId) - categoryPlace(b.saleGroupId));
}

/**
 * Category discounts come off their own category. The whole-bill discount then comes off
 * what is left, so the discounts together can never exceed the bill.
 */
export function calculateBillDiscounts(totalPaise: Paisa, categories: BillCategory[], inputs: BillDiscountInput[]): BillDiscount[] {
  const discounts: BillDiscount[] = [];
  let remainingPaise = totalPaise;
  const add = (input: BillDiscountInput, name: string, basePaise: Paisa) => {
    const amountPaise = input.discountType === "percent"
      ? Math.round((basePaise * Math.min(100, input.discountValue)) / 100)
      : Math.min(basePaise, Math.round(input.discountValue));
    if (amountPaise <= 0) return;
    remainingPaise -= amountPaise;
    discounts.push({ ...input, discountValue: input.discountType === "percent" ? input.discountValue : amountPaise, name, amountPaise });
  };
  for (const category of categories) {
    const input = inputs.find((entry) => entry.saleGroupId === category.saleGroupId);
    if (input) add(input, category.name, category.totalPaise);
  }
  const wholeBill = inputs.find((entry) => entry.saleGroupId === null);
  if (wholeBill) add(wholeBill, "", remainingPaise);
  return discounts;
}

export function totalDiscountPaise(discounts: BillDiscount[]): Paisa {
  return discounts.reduce((total, discount) => total + discount.amountPaise, 0);
}

/** "Food discount 10%", or "Discount" for the whole bill. */
export function billDiscountLabel(discount: Pick<BillDiscount, "saleGroupId" | "name" | "discountType" | "discountValue">): string {
  if (discount.saleGroupId === null) return "Discount";
  return `${discount.name} discount${discount.discountType === "percent" ? ` ${discount.discountValue}%` : ""}`;
}

/** What is typed in one discount box. */
export interface DiscountEntry {
  discountType: "amount" | "percent";
  value: string;
}

/** Typed discounts by sale group id, with WHOLE_BILL for the bill itself. */
export type DiscountEntries = Record<string, DiscountEntry>;
export const WHOLE_BILL = "whole-bill";

export interface DiscountRow extends DiscountEntry {
  key: string;
  /** Null for the whole bill. */
  category: string | null;
  valid: boolean;
  /** More than what it is taken from. The Hub caps it. */
  tooLarge: boolean;
}

export function discountEntriesOf(saved: BillDiscountInput[]): DiscountEntries {
  return Object.fromEntries(saved.map(({ saleGroupId, discountType, discountValue }) => [
    saleGroupId ?? WHOLE_BILL,
    { discountType, value: String(discountType === "percent" ? discountValue : discountValue / 100) }
  ]));
}

/** Typing "10%" is quicker than switching the box to percent first. */
export function typeDiscount(entry: DiscountEntry, text: string): DiscountEntry {
  return text.trim().endsWith("%") ? { discountType: "percent", value: text.replace(/%/g, "").trim() } : { ...entry, value: text };
}

/**
 * Turns the typed boxes into the rows to show, what they take off, and the fields to send.
 * A bill with one category only needs the whole-bill box, unless that category already has its own.
 */
export function readDiscountEntries(entries: DiscountEntries, categories: BillCategory[], totalPaise: Paisa) {
  const shown = categories.length > 1 ? categories : categories.filter((category) => entries[category.saleGroupId]);
  const rows: DiscountRow[] = [];
  const read = (key: string, category: BillCategory | null, basePaise: Paisa): BillDiscountInput => {
    const entry = entries[key] ?? { discountType: "amount", value: "0" };
    const typed = Number(entry.value || 0);
    const valid = /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})?$/.test(entry.value.trim()) && Number.isSafeInteger(Math.round(typed * 100));
    const discountValue = !valid ? 0 : entry.discountType === "percent" ? typed : Math.round(typed * 100);
    rows.push({ ...entry, key, category: category?.name ?? null, valid, tooLarge: discountValue > (entry.discountType === "percent" ? 100 : basePaise) });
    return { saleGroupId: category?.saleGroupId ?? null, discountType: entry.discountType, discountValue: entry.discountType === "percent" ? Math.min(100, discountValue) : discountValue };
  };
  const categoryInputs = shown.map((category) => read(category.saleGroupId, category, category.totalPaise));
  const leftPaise = totalPaise - totalDiscountPaise(calculateBillDiscounts(totalPaise, categories, categoryInputs));
  const wholeBill = read(WHOLE_BILL, null, leftPaise);
  const discounts = calculateBillDiscounts(totalPaise, categories, [...categoryInputs, wholeBill]);
  return {
    rows,
    discounts,
    discountPaise: totalDiscountPaise(discounts),
    valid: rows.every((row) => row.valid),
    tooLarge: rows.some((row) => row.tooLarge),
    request: {
      categoryDiscounts: categoryInputs
        .filter((input) => input.discountValue > 0)
        .map((input) => ({ ...input, saleGroupId: input.saleGroupId! })),
      discountType: wholeBill.discountType,
      discountValue: wholeBill.discountValue
    }
  };
}
