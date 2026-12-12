import { LoaderCircle } from "lucide-react";
import { Dialog } from "./dialog.js";
import { Button } from "./button.js";

export function ConfirmationDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel = "Cancel",
  danger = false,
  busy = false,
  onCancel,
  onConfirm
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;

  return (
    <Dialog
      open
      onOpenChange={(nextOpen) => { if (!nextOpen) onCancel(); }}
      title={title}
      description={message}
      danger={danger}
      busy={busy}
      className="decision-dialog"
    >
      <div className="decision-actions">
        <Button type="button" variant="secondary" onClick={onCancel} disabled={busy} data-autofocus>
          {cancelLabel}
        </Button>
        <Button type="button" variant={danger ? "danger" : "accent"} onClick={onConfirm} disabled={busy}>
          {busy && <LoaderCircle size={16} className="motion-safe:animate-spin" aria-hidden />}
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
