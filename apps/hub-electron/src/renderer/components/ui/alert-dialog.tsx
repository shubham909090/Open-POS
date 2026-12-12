import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog";
import { type ReactNode } from "react";
import { Button, type ButtonProps } from "./button.js";
import { useDialogFocus } from "./dialog.js";

export function AlertDialog({
  open,
  onOpenChange,
  title,
  description,
  cancel = "Cancel",
  confirm,
  confirmVariant = "danger",
  onConfirm,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  cancel?: string;
  confirm: string;
  confirmVariant?: ButtonProps["variant"];
  onConfirm: () => void;
  children?: ReactNode;
}) {
  const { content, restoreFocus } = useDialogFocus(open);
  return (
    <AlertDialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Overlay className="dialog-overlay" />
        <AlertDialogPrimitive.Content
          ref={content}
          onCloseAutoFocus={restoreFocus}
          className={confirmVariant === "danger" ? "dialog-surface decision-dialog dialog-danger" : "dialog-surface decision-dialog"}
        >
          <AlertDialogPrimitive.Title className="dialog-title">
            {title}
          </AlertDialogPrimitive.Title>
          {description ? (
            <AlertDialogPrimitive.Description className="dialog-copy">
              {description}
            </AlertDialogPrimitive.Description>
          ) : null}
          {children}
          <div className="decision-actions">
            <AlertDialogPrimitive.Cancel asChild>
              <Button type="button" variant="secondary">{cancel}</Button>
            </AlertDialogPrimitive.Cancel>
            <AlertDialogPrimitive.Action asChild>
              <Button type="button" variant={confirmVariant} onClick={onConfirm}>{confirm}</Button>
            </AlertDialogPrimitive.Action>
          </div>
        </AlertDialogPrimitive.Content>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  );
}
