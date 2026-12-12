import { forwardRef, useId, type TextareaHTMLAttributes, type ReactNode } from "react";
import { cn } from "../../lib/utils.js";

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: ReactNode;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, label, error, id, "aria-describedby": describedBy, ...props }, ref) => {
    const generatedId = useId();
    const fieldId = id ?? generatedId;
    const errorId = `${fieldId}-error`;
    const textarea = (
      <textarea
        id={fieldId}
        aria-invalid={error ? true : undefined}
        aria-describedby={[describedBy, error && errorId].filter(Boolean).join(" ") || undefined}
        ref={ref}
        className={cn(
          "w-full min-w-0 rounded-md border border-line bg-panel px-3 py-2 text-sm text-ink shadow-sm transition disabled:cursor-not-allowed disabled:bg-wash disabled:text-muted",
          error && "border-danger",
          className
        )}
        {...props}
      />
    );

    if (!label && !error) return textarea;

    return (
      <div className="ui-field">
        {label ? <label htmlFor={fieldId}>{label}</label> : null}
        {textarea}
        {error ? <span id={errorId} role="alert" className="ui-field-error">{error}</span> : null}
      </div>
    );
  }
);

Textarea.displayName = "Textarea";
