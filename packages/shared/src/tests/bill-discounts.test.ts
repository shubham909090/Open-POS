import { describe, expect, it } from "vitest";
import { discountEntriesOf, listBillCategories, readDiscountEntries, typeDiscount, WHOLE_BILL } from "../bill-discounts.js";

const line = (id: string, name: string, rupees: number) => ({ sale_group_id: id, sale_group_name_snapshot: name, unit_price_paise: rupees * 100, quantity: 1 });
const mixed = listBillCategories([line("food", "Food", 300), line("bar", "Alcohol", 500), line("food", "Food", 100)]);

describe("discount boxes", () => {
  it("lists food, then liquor, whatever was ordered first", () => {
    const names = listBillCategories([line("sg-other", "Other", 10), line("sg-beverage", "Beverage", 20), line("sg-alcohol", "Alcohol", 30), line("sg-food", "Food", 40)]).map((category) => category.name);
    expect(names).toEqual(["Food", "Alcohol", "Beverage", "Other"]);
  });

  it("shows one box for a single category and one per category for a mixed bill", () => {
    expect(readDiscountEntries({}, mixed.slice(0, 1), 40_000).rows.map((row) => row.category)).toEqual([null]);
    expect(readDiscountEntries({}, mixed, 90_000).rows.map((row) => row.category)).toEqual(["Food", "Alcohol", null]);
    expect(readDiscountEntries({ food: { discountType: "percent", value: "" } }, mixed.slice(0, 1), 40_000).rows).toHaveLength(2);
  });

  it("takes the whole-bill discount off what the categories leave", () => {
    const read = readDiscountEntries({ food: { discountType: "percent", value: "10" }, bar: { discountType: "amount", value: "50" }, [WHOLE_BILL]: { discountType: "percent", value: "5" } }, mixed, 90_000);
    expect(read.discounts.map((discount) => discount.amountPaise)).toEqual([4_000, 5_000, 4_050]);
    expect(read.request).toEqual({
      categoryDiscounts: [{ saleGroupId: "food", discountType: "percent", discountValue: 10 }, { saleGroupId: "bar", discountType: "amount", discountValue: 5_000 }],
      discountType: "percent", discountValue: 5
    });
    expect(readDiscountEntries(discountEntriesOf(read.discounts), mixed, 90_000).discountPaise).toBe(read.discountPaise);
  });

  it("flags bad and oversized amounts on their own row", () => {
    const read = readDiscountEntries({ food: { discountType: "amount", value: "401" }, bar: { discountType: "amount", value: "abc" } }, mixed, 90_000);
    expect(read.rows.map((row) => [row.valid, row.tooLarge])).toEqual([[true, true], [false, false], [true, false]]);
    expect(read).toMatchObject({ valid: false, tooLarge: true, discountPaise: 40_000 });
  });

  it("switches to percent when a percent sign is typed", () => {
    expect(typeDiscount({ discountType: "amount", value: "0" }, "12.5%")).toEqual({ discountType: "percent", value: "12.5" });
    expect(typeDiscount({ discountType: "percent", value: "1" }, "15")).toEqual({ discountType: "percent", value: "15" });
  });
});
