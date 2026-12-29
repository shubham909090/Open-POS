import { typeDiscount, WHOLE_BILL, type DiscountEntries, type DiscountRow } from "@gaurav-pos/shared";
import { useId, type Dispatch, type SetStateAction } from "react";

/** One Discount box, or a row per category plus the whole bill when the bill mixes categories. */
export function DiscountFields({ rows, setEntries, labelPrefix = "", autoFocus = false }: {
  rows: DiscountRow[];
  setEntries: Dispatch<SetStateAction<DiscountEntries>>;
  labelPrefix?: string;
  autoFocus?: boolean;
}) {
  const id = useId();
  const split = rows.length > 1;
  return (
    <div className={split ? "discount-fields split" : "discount-fields"} role="group" aria-label={`${labelPrefix}Discounts`}>
      {split ? <span className="discount-fields-title">Discount</span> : null}
      {rows.map((row, index) => {
        const name = split ? `${row.category ?? "Whole bill"} discount` : "Discount";
        const label = labelPrefix ? `${labelPrefix}${name.toLowerCase()}` : name;
        const setEntry = (text: string, discountType = row.discountType) =>
          setEntries((current) => ({ ...current, [row.key]: typeDiscount({ discountType, value: row.value }, text) }));
        return (
          <div key={row.key} className={row.key === WHOLE_BILL ? "discount-row whole-bill" : "discount-row"}>
            <label htmlFor={id + row.key}>{split ? row.category ?? "Whole bill" : "Discount"}</label>
            <span className="split-input">
              <span className="discount-type-control" role="group" aria-label={`${label} type`}>
                {(["amount", "percent"] as const).map((type) => (
                  <button
                    key={type}
                    type="button"
                    aria-pressed={row.discountType === type}
                    aria-label={`${label} type: ${type === "amount" ? "rupees" : "percent"}`}
                    onClick={() => {
                      setEntry(row.value, type);
                      document.getElementById(id + row.key)?.focus();
                    }}
                  >
                    {type === "amount" ? "₹" : "%"}
                  </button>
                ))}
              </span>
              <input id={id + row.key} autoFocus={autoFocus && index === 0} aria-label={`${label} amount`} aria-invalid={!row.valid} value={row.value} onChange={(event) => setEntry(event.target.value)} onFocus={(event) => event.currentTarget.select()} inputMode="decimal" autoComplete="off" />
            </span>
          </div>
        );
      })}
    </div>
  );
}
