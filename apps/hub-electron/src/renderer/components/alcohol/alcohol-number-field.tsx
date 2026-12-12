import { type InputHTMLAttributes, useId } from "react";
import "./alcohol-number-field.css";

export function AlcoholNumberField({ label, unit, onFocus, ...input }: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  unit: "ml" | "₹";
}) {
  const hintId = useId();
  const price = unit === "₹";
  const signed = Number(input.min) < 0;
  const pattern = price ? /(?:\d+\.?\d{0,2}|\.\d{1,2})/ : signed ? /-?\d+/ : /0*[1-9]\d*/;
  const value = String(input.value ?? "");
  const invalid = Boolean(value && !new RegExp(`^${pattern.source}$`).test(value));
  const hint = price ? "Enter rupees with up to two decimal places." : signed ? "Use whole millilitres." : "Use whole millilitres above zero.";
  return (
    <label className="alcohol-number-field">
      {label}
      <span className={`unit-input${price ? " prefix" : ""}`}>
        {price ? <i aria-hidden="true">₹</i> : null}
        <input
          pattern={pattern.source}
          title={hint}
          autoComplete="off"
          {...input}
          inputMode={signed ? "text" : input.inputMode ?? (price ? "decimal" : "numeric")}
          aria-label={input["aria-label"] ?? label}
          aria-describedby={[input["aria-describedby"], hintId].filter(Boolean).join(" ")}
          aria-invalid={invalid || input["aria-invalid"]}
          onFocus={(event) => {
            onFocus?.(event);
            if (!event.defaultPrevented) event.currentTarget.select();
          }}
        />
        {!price ? <i aria-hidden="true">ml</i> : null}
      </span>
      <small id={hintId} className={invalid ? "field-error" : "sr-only"}>
        {invalid ? hint : price ? "Indian rupees" : "Millilitres"}
      </small>
    </label>
  );
}
