import { useCallback, useEffect, useRef, useState } from "react";
import { managerApprovalSchema, type ManagerApprovalInput } from "@gaurav-pos/shared";
import { KeyRound, ShieldCheck } from "lucide-react";
import { Dialog } from "../components/ui/dialog.js";
import { Button } from "../components/ui/button.js";
import { Input } from "../components/ui/input.js";

export type ManagerApproval = ManagerApprovalInput;
const { pin: pinRule, reason: reasonRule } = managerApprovalSchema.shape;

export type ManagerApprovalRequest = (options: {
  title: string;
  message?: string;
  defaultReason?: string;
  reasonLabel?: string;
  pinLabel?: string;
  requireReason?: boolean;
  confirmLabel?: string;
  danger?: boolean;
  approvedBy?: string;
}) => Promise<ManagerApproval>;

export type ManagerApprovalState = {
  open: boolean;
  title: string;
  message?: string;
  reason: string;
  defaultReason?: string;
  reasonLabel: string;
  pinLabel: string;
  requireReason: boolean;
  confirmLabel: string;
  danger: boolean;
  approvedBy: string;
  pin: string;
  resolve?: (approval: ManagerApproval) => void;
  reject?: () => void;
};

export function useManagerApproval() {
  const pending = useRef<(() => void) | null>(null);
  useEffect(() => () => pending.current?.(), []);
  const [state, setState] = useState<ManagerApprovalState>({
    open: false,
    title: "",
    reason: "",
    reasonLabel: "Reason",
    pinLabel: "Manager PIN",
    requireReason: true,
    confirmLabel: "Approve",
    danger: false,
    approvedBy: "manager",
    pin: "",
  });

  const request = useCallback<ManagerApprovalRequest>((options) =>
    new Promise((resolve, reject) => {
      // A second shortcut or double click must never replace a PIN prompt in progress.
      if (pending.current) {
        reject();
        return;
      }
      const cancel = () => {
        pending.current = null;
        reject();
      };
      pending.current = cancel;
      setState({
        open: true,
        title: options.title,
        message: options.message,
        reason: options.defaultReason ?? "",
        defaultReason: options.defaultReason,
        reasonLabel: options.reasonLabel ?? "Reason",
        pinLabel: options.pinLabel ?? "Manager PIN",
        requireReason: options.requireReason ?? true,
        confirmLabel: options.confirmLabel ?? "Approve",
        danger: Boolean(options.danger),
        approvedBy: options.approvedBy ?? "manager",
        pin: "",
        resolve: (approval) => {
          pending.current = null;
          resolve(approval);
        },
        reject: cancel,
      });
    }), []);

  return { state, setState, request };
}

export function ManagerApprovalModal({
  state,
  setState,
}: {
  state: ManagerApprovalState;
  setState: (
    updater:
      | ManagerApprovalState
      | ((state: ManagerApprovalState) => ManagerApprovalState),
  ) => void;
}) {
  if (!state.open) return null;
  const finish = (approval?: ManagerApproval) => {
    if (approval) state.resolve?.(approval);
    else state.reject?.();
    setState({
      ...state,
      open: false,
      pin: "",
      reason: "",
      defaultReason: undefined,
      resolve: undefined,
      reject: undefined,
    });
  };
  const pin = state.pin.trim();
  const defaultReason = state.requireReason ? "" : state.defaultReason?.trim() || state.title;
  const reason = state.reason.trim() || defaultReason;
  const reasonValid = reasonRule.safeParse(reason).success;
  const canSubmit = reasonValid && pinRule.safeParse(pin).success;
  const ownerApproval = ["master", "owner"].includes(state.approvedBy) || state.pinLabel.toLowerCase().includes("master");
  const AccessIcon = ownerApproval ? ShieldCheck : KeyRound;
  const reasonInput = (
    <Input
      label={state.reasonLabel}
      value={state.reason}
      onChange={(event) => setState((current) => ({ ...current, reason: event.target.value }))}
      placeholder={defaultReason || "Why is this needed?"}
      autoComplete="off"
      maxLength={reasonRule.maxLength ?? undefined}
      required={state.requireReason}
      hint={!reasonValid ? `Use ${reasonRule.minLength} to ${reasonRule.maxLength} characters.` : undefined}
    />
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) finish();
      }}
      title={state.title}
      description={state.message}
      context={
        <div className="approval-access-note">
          <AccessIcon size={15} aria-hidden />
          {ownerApproval ? "Owner approval" : "Manager approval"}
        </div>
      }
      danger={state.danger}
      className="approval-dialog"
    >
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!canSubmit) return;
          finish({ pin, reason, approvedBy: state.approvedBy });
        }}
      >
        <input
          className="sr-only"
          name="username"
          tabIndex={-1}
          autoComplete="username"
          value={ownerApproval ? "owner" : "manager"}
          readOnly
          aria-hidden="true"
        />
        <Input
          label={state.pinLabel}
          value={state.pin}
          onChange={(event) =>
            setState((current) => ({ ...current, pin: event.target.value }))
          }
          type="password"
          autoComplete="current-password"
          maxLength={pinRule.maxLength ?? undefined}
          required
          hint={`${pinRule.minLength} to ${pinRule.maxLength} characters`}
          data-autofocus
        />
        {state.requireReason ? reasonInput : (
          <details className="approval-optional-reason">
            <summary>
              <span>{state.reasonLabel}</span>
              <span className="approval-reason-preview">{reasonValid ? reason : "Check the reason"}</span>
            </summary>
            {reasonInput}
          </details>
        )}
        <div className="decision-actions">
          <Button type="button" variant="secondary" onClick={() => finish()}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant={state.danger ? "danger" : "accent"}
            disabled={!canSubmit}
          >
            {state.confirmLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
