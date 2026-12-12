import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useEffect, useRef, type KeyboardEventHandler, type ReactNode, type RefObject } from "react";
import { cn } from "../../lib/utils.js";
import { Button } from "./button.js";
import "./dialog-interactions.css";

/** Most Hub dialogs are opened by an action outside the Radix trigger tree. */
export function useDialogFocus(
  open: boolean,
  returnFocusRef?: RefObject<HTMLElement | null>,
  onCloseAutoFocus?: (event: Event) => void,
) {
  const returnFocus = useRef<HTMLElement | null>(document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) return;
    const rememberFocus = () => {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== document.body && !content.current?.contains(active)) {
        returnFocus.current = active;
      }
    };
    document.addEventListener("focusin", rememberFocus);
    return () => document.removeEventListener("focusin", rememberFocus);
  }, [open]);

  function restoreFocus(event: Event) {
    onCloseAutoFocus?.(event);
    const target = returnFocusRef?.current ?? returnFocus.current;
    if (!event.defaultPrevented && target?.isConnected && !target.closest("[hidden], [inert], :disabled")) {
      event.preventDefault();
      target.focus({ preventScroll: true });
    }
  }

  return { content, restoreFocus };
}

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  context,
  children,
  danger = false,
  busy = false,
  size = "default",
  onKeyDown,
  onCloseAutoFocus,
  returnFocusRef,
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  context?: ReactNode;
  children: ReactNode;
  danger?: boolean;
  busy?: boolean;
  size?: "default" | "wide";
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
  onCloseAutoFocus?: (event: Event) => void;
  /** Explicit origin for chained dialogs whose previous dialog unmounts during the handoff. */
  returnFocusRef?: RefObject<HTMLElement | null>;
  className?: string;
}) {
  const { content, restoreFocus } = useDialogFocus(open, returnFocusRef, onCloseAutoFocus);
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => { if (next || !busy) onOpenChange(next); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="dialog-overlay" />
        <DialogPrimitive.Content
          ref={content}
          aria-busy={busy || undefined}
          {...(description ? {} : { "aria-describedby": undefined })}
          className={cn(
            "dialog-surface",
            size === "wide" && "dialog-wide",
            danger && "dialog-danger",
            className,
          )}
          onKeyDown={onKeyDown}
          onOpenAutoFocus={(event) => {
            // Start where the work is (a PIN or search field), not on the Close button.
            const target = content.current?.querySelector<HTMLElement>("[data-autofocus]:not(:disabled)");
            if (!target || target.closest("[hidden], [inert]")) return;
            event.preventDefault();
            target.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={restoreFocus}
        >
          <div className="dialog-heading">
            <DialogPrimitive.Title className="dialog-title">
              {title}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close"
                disabled={busy}
              >
                <X size={18} />
              </Button>
            </DialogPrimitive.Close>
          </div>
          {context}
          {description && (
            <DialogPrimitive.Description className="dialog-copy">
              {description}
            </DialogPrimitive.Description>
          )}
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
