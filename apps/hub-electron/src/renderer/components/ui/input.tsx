import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from "react";
import { cn } from "../../lib/utils.js";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: ReactNode;
  error?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, hint, error, id, "aria-describedby": describedBy, ...props }, ref) => {
    const generatedId = useId();
    const inputId = id ?? generatedId;
    const descriptionId = `${inputId}-help`;
    const input = (
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={[describedBy, (error || hint) && descriptionId].filter(Boolean).join(" ") || undefined}
        ref={ref}
        className={cn(
          "ui-input",
          error && "ui-input-invalid",
          className
        )}
        {...props}
      />
    );

    if (!label && !hint && !error) return input;

    return (
      <div className="ui-field">
        {label ? <label htmlFor={inputId}>{label}</label> : null}
        {input}
        {error ? <span id={descriptionId} role="alert" className="ui-field-error">{error}</span> : hint ? <span id={descriptionId} className="ui-field-help">{hint}</span> : null}
      </div>
    );
  }
);

Input.displayName = "Input";
