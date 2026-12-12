import { printNotice } from "../../lib/print-queue.js";
import { formatInr } from "@gaurav-pos/shared";
import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { Printer, ReceiptText, Wallet } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { hubApi, type BillAdjustmentPayload, type BillPrinterSlot, type MenuItem, type TableOrder } from "../../hub-api.js";
import { isKeyboardScopeActive } from "../../lib/keyboard-scope.js";
import { messageOf, type NoticeSetter } from "../../lib/format.js";
import type { ManagerApproval, ManagerApprovalRequest } from "../../hooks/use-manager-approval.js";
import { useOperationKeys } from "../../hooks/use-operation-keys.js";
import { EmptyState } from "../ui/empty-state.js";
import { BillPrinterChooser } from "./bill-printer-chooser.js";
import { DiscountTypeControl, PaymentFields } from "./payment-fields.js";
import { BillRevisionEditor } from "./bill-revision-editor.js";

type SettlePayload = {
  discountType: "amount" | "percent";
  discountValue: number;
  tipPaise: number;
  payments: Array<{ method: "cash" | "upi" | "card" | "online"; amountPaise: number; reference?: string }>;
};

function isHotkeyTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest("input,select,textarea,button,a,[contenteditable='true'],[role='button']"));
}

type BillingPanelProps = {
  tableOrder?: TableOrder | null;
  tableName?: string;
  menuItems: MenuItem[];
  sentTotal: number;
  generateBill: (adjustments: BillAdjustmentPayload) => void;
  generating: boolean;
  onSettled: () => Promise<void>;
  setNotice: NoticeSetter;
  requestManagerApproval: ManagerApprovalRequest;
  printTestMode?: boolean;
};

export function BillingPanel(props: BillingPanelProps) {
  const { order, bill } = props.tableOrder ?? {};
  // Do not carry cash, references or manager approval over to a replacement bill.
  return <BillForm key={JSON.stringify([order?.id, bill?.id, bill?.revision_number])} {...props} />;
}

function BillForm({
  tableOrder,
  tableName,
  menuItems,
  sentTotal,
  generateBill,
  generating,
  onSettled,
  setNotice,
  requestManagerApproval,
  printTestMode = false,
}: BillingPanelProps) {
  const bill = tableOrder?.bill;
  const queryClient = useQueryClient();
  const paymentScope = useRef<HTMLDivElement>(null);
  const reprintTrigger = useRef<HTMLButtonElement>(null);
  const ncTrigger = useRef<HTMLButtonElement>(null);
  const discountId = useId();
  const [discountType, setDiscountType] = useState<"amount" | "percent">("amount");
  const [discount, setDiscount] = useState(String((bill?.discount_paise ?? 0) / 100));
  const [tip, setTip] = useState(String((bill?.tip_paise ?? 0) / 100));
  const [customerName, setCustomerName] = useState(bill?.customer_name ?? "");
  const [receivedAmount, setReceivedAmount] = useState("");
  const [reference, setReference] = useState("");
  const [payments, setPayments] = useState({ cash: "0", upi: "0", card: "0", online: "0" });
  const [pendingReprintApproval, setPendingReprintApproval] = useState<ManagerApproval | null>(null);
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [revisionEditing, setRevisionEditing] = useState(false);
  const [pendingNcApproval, setPendingNcApproval] = useState<ManagerApproval | null>(null);
  const operationKeys = useOperationKeys();
  const pendingScopes = useRef<Record<string, unknown>>({});
  const billActionKey = ["bill-action", bill?.id];
  const busy = useIsMutating({ mutationKey: billActionKey }) > 0;
  const closed = Boolean(bill?.is_nc || bill?.status === "paid");
  const billActionBlocked = busy || approvalOpen || Boolean(pendingReprintApproval || pendingNcApproval);
  const existingPaid = bill?.paid_paise ?? (tableOrder?.payments ?? []).reduce((total, payment) => total + payment.amount_paise, 0);
  const billBaseTotal = bill?.total_paise ?? sentTotal;
  const discountPaise = discountType === "percent"
    ? Math.round((billBaseTotal * Math.min(100, Number(discount || 0))) / 100)
    : Math.round(Number(discount || 0) * 100);
  const tipPaise = Math.round(Number(tip || 0) * 100);
  const validDiscount = Number.isFinite(Number(discount)) && Number(discount) >= 0 && Number.isFinite(discountPaise);
  const validTip = Number.isFinite(tipPaise) && Number(tip) >= 0;
  const validAdjustments = validDiscount && validTip;
  const appliedDiscount = Math.min(discountPaise, billBaseTotal);
  const finalTotal = Math.max(0, billBaseTotal - appliedDiscount + tipPaise);
  const newPaid = Object.values(payments).reduce((total, value) => total + Math.round(Number(value || 0) * 100), 0);
  const remaining = Math.max(0, finalTotal - existingPaid - newPaid);
  const overpaid = Math.max(0, existingPaid + newPaid - finalTotal);
  const nonCashPaid = [payments.upi, payments.card, payments.online]
    .reduce((total, value) => total + Math.round(Number(value || 0) * 100), 0);
  const cashStillRequired = Math.max(0, finalTotal - existingPaid - nonCashPaid);
  const receivedPaise = Math.round(Number(receivedAmount || 0) * 100);
  const validReceived = Number.isFinite(receivedPaise) && receivedPaise >= 0;
  const validTenders = Object.values(payments).every((value) => Number.isFinite(Number(value || 0)) && Number(value || 0) >= 0);
  const changeDuePaise = validReceived && validTenders && validAdjustments && Number.isFinite(cashStillRequired)
    ? Math.max(0, receivedPaise - cashStillRequired)
    : null;

  const validPaymentState = validTenders && validAdjustments && Number.isFinite(finalTotal);
  const paymentStatus = !validPaymentState ? "Enter valid amounts" : overpaid > 0 ? `${formatInr(overpaid)} over` : remaining > 0 ? `${formatInr(remaining)} left` : newPaid > 0 ? "Fully covered" : "";
  const actionStatus = !validPaymentState ? "check amounts" : overpaid > 0 ? `${formatInr(overpaid)} over` : remaining > 0 ? `${formatInr(remaining)} left` : newPaid > 0 ? "paid" : "enter payment";

  const billAdjustments = useCallback(
    (): BillAdjustmentPayload => ({
      discountType,
      discountValue: discountType === "percent" ? Number(discount || 0) : discountPaise,
      tipPaise,
      customerName: customerName.trim() || undefined
    }),
    [discountType, discount, discountPaise, tipPaise, customerName]
  );

  const settle = useMutation({
    mutationKey: billActionKey,
    mutationFn: (payload: SettlePayload) => {
      if (!bill) throw new Error("Generate the bill before taking payment.");
      const scope = { billId: bill.id, existingPaid, payload };
      pendingScopes.current["bill-settle"] = scope;
      return hubApi.settleBill(bill.id, payload, operationKeys.keyFor("bill-settle", scope));
    },
    onSuccess: async () => {
      if (pendingScopes.current["bill-settle"]) operationKeys.clear("bill-settle", pendingScopes.current["bill-settle"]);
      await onSettled();
      await queryClient.invalidateQueries({ queryKey: ["dailyReports"] });
      setPayments({ cash: "0", upi: "0", card: "0", online: "0" });
      setReference("");
      setReceivedAmount("");
      setNotice({ tone: "good", text: "Bill punched. Table state refreshed from the hub." });
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) })
  });

  function requestSettle() {
    if (!canPunchBill || queryClient.isMutating({ mutationKey: billActionKey })) return;
    const rows = (Object.entries(payments) as Array<[keyof typeof payments, string]>)
      .map(([method, value]) => ({ method, amountPaise: Math.round(Number(value || 0) * 100), reference: reference || undefined }))
      .filter((row) => row.amountPaise > 0);
    const payload = { discountType, discountValue: discountType === "percent" ? Number(discount || 0) : discountPaise, tipPaise, payments: rows };
    settle.mutate(payload);
  }
  const canPunchBill = Boolean(bill && !closed && !revisionEditing && !billActionBlocked && validPaymentState && newPaid > 0 && remaining === 0 && overpaid === 0);
  const reprintBill = useMutation({
    mutationKey: billActionKey,
    mutationFn: (input: { approval: ManagerApproval; printerSlot: BillPrinterSlot }) => {
      if (!bill) throw new Error("Generate the bill first.");
      const payload = { managerApproval: input.approval, ...billAdjustments() };
      const scope = { billId: bill.id, payload, printerSlot: input.printerSlot };
      pendingScopes.current["bill-reprint"] = scope;
      return hubApi.reprintBill(bill.id, payload, operationKeys.keyFor("bill-reprint", scope), input.printerSlot);
    },
    onSuccess: (result) => {
      if (pendingScopes.current["bill-reprint"]) operationKeys.clear("bill-reprint", pendingScopes.current["bill-reprint"]);
      setNotice(printNotice("Reprint approved.", result?.processed, printTestMode ? "test" : "live"));
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) })
  });
  const canRequestReprint = Boolean(bill && validAdjustments && !revisionEditing && !billActionBlocked);
  const requestReprint = useCallback(async () => {
    if (!canRequestReprint) return;
    setApprovalOpen(true);
    const approval = await requestManagerApproval({
      title: "Approve bill reprint",
      defaultReason: "Bill reprint",
      confirmLabel: reprintBill.isPending ? "Queueing..." : "Reprint bill"
    }).catch(() => null);
    setApprovalOpen(false);
    if (approval) setPendingReprintApproval(approval);
  }, [canRequestReprint, reprintBill.isPending, requestManagerApproval]);
  const markNc = useMutation({
    mutationKey: billActionKey,
    mutationFn: (input: { approval: ManagerApproval; printerSlot: BillPrinterSlot }) => {
      if (!bill) throw new Error("Generate the bill first.");
      const payload = { managerApproval: input.approval, ...billAdjustments() };
      const scope = { billId: bill.id, payload, printerSlot: input.printerSlot };
      pendingScopes.current["bill-nc"] = scope;
      return hubApi.markBillNc(bill.id, payload, operationKeys.keyFor("bill-nc", scope), input.printerSlot);
    },
    onSuccess: async (result) => {
      if (pendingScopes.current["bill-nc"]) operationKeys.clear("bill-nc", pendingScopes.current["bill-nc"]);
      await onSettled();
      setNotice(printNotice("NC bill excluded from sales totals.", result?.processed, printTestMode ? "test" : "live"));
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) })
  });
  function fillFull(method: keyof typeof payments) {
    if (!validAdjustments) return;
    setPayments({ cash: "0", upi: "0", card: "0", online: "0", [method]: String(Math.max(0, finalTotal - existingPaid) / 100) });
  }

  function fillRemaining(method: keyof typeof payments) {
    const otherTotal = (Object.entries(payments) as Array<[keyof typeof payments, string]>)
      .filter(([key]) => key !== method)
      .reduce((total, [, value]) => total + Math.round(Number(value || 0) * 100), 0);
    if (!validAdjustments || !Number.isFinite(otherTotal)) return;
    const rest = Math.max(0, finalTotal - existingPaid - otherTotal);
    setPayments((current) => ({ ...current, [method]: String(rest / 100) }));
  }

  const paymentEntries = (["cash", "upi", "card", "online"] as const)
    .map((method) => ({ method, paise: Math.round(Number(payments[method] || 0) * 100) }))
    .filter((entry) => Number.isFinite(entry.paise) && entry.paise > 0);

  useEffect(() => {
    if (!canPunchBill) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || !isKeyboardScopeActive(paymentScope.current)) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key !== "F8") return;
      event.preventDefault();
      requestSettle();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [canPunchBill, discountType, discountPaise, tipPaise, payments, reference, remaining, overpaid]);

  useEffect(() => {
    if (!canRequestReprint) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || !isKeyboardScopeActive(paymentScope.current)) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key !== "Enter" || isHotkeyTypingTarget(event.target)) return;
      event.preventDefault();
      void requestReprint();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [canRequestReprint, requestReprint]);

  if (!tableOrder?.order) {
    return <EmptyState title="No active order" description="Add dishes and send them before generating a bill." />;
  }

  const billLines = (tableOrder.items ?? []).filter((item) => item.status !== "cancelled" && item.quantity > 0);
  const balancePaise = Math.max(0, finalTotal - existingPaid);

  const adjustmentControls = (
    <section className="bill-adjustments" aria-label="Bill adjustments">
      <div className="bill-adjust-field">
        <label htmlFor={discountId}>Discount</label>
        <span className="split-input">
          <DiscountTypeControl value={discountType} onChange={setDiscountType} />
          <input id={discountId} aria-invalid={!validDiscount} aria-label="Discount amount" value={discount} onChange={(event) => setDiscount(event.target.value)} onFocus={(event) => event.currentTarget.select()} inputMode="decimal" />
        </span>
      </div>
      <label className="bill-adjust-field">
        Tip
        <input aria-invalid={!validTip} aria-label="Tip amount" value={tip} onChange={(event) => setTip(event.target.value)} onFocus={(event) => event.currentTarget.select()} inputMode="decimal" />
      </label>
      {validAdjustments && (discountPaise > billBaseTotal || (discountType === "percent" && Number(discount) > 100)) && (
        <p className="bill-adjustment-note">Discount capped at the subtotal.</p>
      )}
      {!validAdjustments && <p className="payment-overpaid" role="alert">Enter a valid discount and tip of zero or more.</p>}
    </section>
  );

  const billNameControl = (
    <section className="bill-name-field">
      <label>
        Name on bill
        <input
          aria-label="Name on bill"
          value={customerName}
          onChange={(event) => setCustomerName(event.target.value.slice(0, 80))}
          placeholder="Optional"
        />
      </label>
    </section>
  );

  const receiptLines = (
    <ul className="bill-receipt-lines" aria-label="Bill items">
      {billLines.map((item) => (
        <li key={item.id}>
          <span className="bill-receipt-qty">{item.quantity}</span>
          <span className="bill-receipt-name">{item.name_snapshot}</span>
          <span className="bill-receipt-amount">{formatInr(item.unit_price_paise * item.quantity)}</span>
        </li>
      ))}
    </ul>
  );

  if (!bill) {
    return (
      <div className="bill-start bill-start-with-adjustments bill-layout">
        <section className="bill-receipt" aria-label="Items to bill">
          <header className="bill-receipt-head">
            <strong>{tableName ?? "Table"}</strong>
            <span>Not billed yet</span>
          </header>
          {receiptLines}
          <div className="bill-receipt-totals">
            <div className="bill-subtotal"><span>Sent items subtotal</span><strong>{formatInr(sentTotal)}</strong></div>
            {validDiscount && appliedDiscount > 0 ? <div><span>Discount</span><span>−{formatInr(appliedDiscount)}</span></div> : null}
            {validTip && tipPaise > 0 ? <div><span>Tip</span><span>+{formatInr(tipPaise)}</span></div> : null}
          </div>
        </section>
        <section className="bill-settle" aria-label="Prepare bill">
          <h3 className="bill-prepare-title"><ReceiptText size={17} aria-hidden="true" /> Prepare bill</h3>
          {billNameControl}
          {adjustmentControls}
          <div className="bill-action-bar">
            <div className="bill-action-total">
              <span>Final bill</span>
              <strong>{validAdjustments ? formatInr(finalTotal) : "—"}</strong>
            </div>
            <button type="button" className="action-bill" disabled={sentTotal <= 0 || generating || !validAdjustments} onClick={() => generateBill(billAdjustments())}>
              <Printer size={17} aria-hidden="true" /> {generating ? "Generating…" : "Generate bill"}
            </button>
          </div>
        </section>
      </div>
    );
  }


  return (
    <div ref={paymentScope} className={`billing-panel bill-layout${revisionEditing ? " revising" : ""}`}>
      {!revisionEditing ? (
        <section className={`bill-receipt${bill.is_nc ? " nc" : ""}`} aria-label="Bill details">
          <header className="bill-receipt-head">
            <strong>{tableName ?? "Bill"}</strong>
            <span>
              {bill.revision_number && bill.revision_number > 1 ? `Revision ${bill.revision_number}` : "Bill generated"}
              {bill.is_nc ? ` · NC${bill.nc_reason ? `: ${bill.nc_reason}` : ""}` : ""}
            </span>
            {bill.customer_name ? <span className="bill-receipt-customer">Name: {bill.customer_name}</span> : null}
          </header>
          {receiptLines}
          <div className="bill-receipt-totals">
            <div><span>Subtotal</span><span>{formatInr(billBaseTotal)}</span></div>
            {validDiscount && appliedDiscount > 0 ? <div><span>Discount</span><span>−{formatInr(appliedDiscount)}</span></div> : null}
            {validTip && tipPaise > 0 ? <div><span>Tip</span><span>+{formatInr(tipPaise)}</span></div> : null}
            <div className="bill-receipt-grand"><span>Bill total</span><strong>{validAdjustments ? formatInr(finalTotal) : "—"}</strong></div>
            {existingPaid > 0 ? <div><span>Already paid</span><span>{formatInr(existingPaid)}</span></div> : null}
            {existingPaid > 0 ? <div className="bill-receipt-balance"><span>Balance</span><strong>{validAdjustments ? formatInr(balancePaise) : "—"}</strong></div> : null}
          </div>
        </section>
      ) : null}
      {!revisionEditing && closed ? (
        <section className="bill-settle" role="status">
          <h3 className="bill-prepare-title">{bill.is_nc ? "No charge" : "Bill paid"}</h3>
          <p>No payment is due.</p>
        </section>
      ) : null}
      {!revisionEditing && !closed ? (
        <section className="bill-settle" aria-label="Take payment" aria-busy={busy} inert={busy}>
          {adjustmentControls}
          <section className="bill-payment-section" aria-label="Payment">
            <div className="mini-title">
              <strong><Wallet size={16} aria-hidden="true" /> Payment</strong>
              <span aria-live="polite" className={validPaymentState && overpaid === 0 && remaining === 0 && newPaid > 0 ? "settled" : ""}>{paymentStatus}</span>
            </div>
            <PaymentFields payments={payments} setPayments={setPayments} fillFull={fillFull} fillRemaining={fillRemaining} autoFocus />
            {paymentEntries.length > 1 ? (
              <div className="split-summary" aria-label="Split payment breakdown">
                Split: {paymentEntries.map((entry) => `${entry.method.toUpperCase()} ${formatInr(entry.paise)}`).join(" + ")}
              </div>
            ) : null}
            {overpaid > 0 ? <p className="payment-overpaid">Payment is {formatInr(overpaid)} more than the balance.</p> : null}
          </section>
          <section className={`change-helper ${(changeDuePaise ?? 0) > 0 ? "good" : ""}`} aria-label="Change">
            <label>
              Cash received
              <input aria-label="Received amount" aria-invalid={!validReceived} value={receivedAmount} onChange={(event) => setReceivedAmount(event.target.value)} inputMode="decimal" placeholder="0" />
            </label>
            <strong>{changeDuePaise === null ? "Return —" : `Return ${formatInr(changeDuePaise)}`}</strong>
            {changeDuePaise === null ? <span className="change-helper-error">Enter valid amounts to calculate change.</span> : null}
          </section>
          <label className="payment-note-field">
            Payment note
            <input maxLength={120} value={reference} onChange={(event) => setReference(event.target.value)} placeholder="UPI ref, card slip" />
          </label>
          <div className="bill-settle-bar">
            <div><span>Payment entered</span><strong>{validTenders ? formatInr(newPaid) : "—"}</strong></div>
            <button type="button" className="punch-button" disabled={!canPunchBill} onClick={requestSettle}>
              <span>{settle.isPending ? "Punching..." : `Punch bill · ${actionStatus}`}</span>
              <kbd>F8</kbd>
            </button>
          </div>
        </section>
      ) : null}
      <div className="bill-receipt-actions">
        {!revisionEditing ? (
          <button
            type="button"
            ref={reprintTrigger}
            className="secondary-button reprint-bill-button"
            aria-label="Reprint bill"
            aria-keyshortcuts="Enter"
            disabled={!canRequestReprint}
            onClick={() => { void requestReprint(); }}
          >
            <Printer size={15} aria-hidden="true" /><span>{reprintBill.isPending ? "Queueing..." : "Reprint bill"}</span>
            <kbd>Enter</kbd>
          </button>
        ) : null}
        <BillRevisionEditor
          tableOrder={tableOrder}
          printTestMode={printTestMode}
          menuItems={menuItems}
          existingPaid={existingPaid}
          onSettled={onSettled}
          setNotice={setNotice}
          requestManagerApproval={requestManagerApproval}
          onEditingChange={setRevisionEditing}
          disabled={closed || billActionBlocked}
        />
        {!revisionEditing ? <button
          type="button"
          ref={ncTrigger}
          className="danger-link"
          disabled={closed || existingPaid > 0 || billActionBlocked || !validAdjustments}
          title={existingPaid > 0 ? "Bills with recorded payments cannot be marked NC" : undefined}
          onClick={async () => {
            setApprovalOpen(true);
            const approval = await requestManagerApproval({
              title: "Approve NC bill",
              defaultReason: "NC bill",
              message: "NC bills print normally, but their money is excluded from sales totals.",
              confirmLabel: markNc.isPending ? "Marking..." : "Mark NC bill",
              danger: true
            }).catch(() => null);
            setApprovalOpen(false);
            if (approval) setPendingNcApproval(approval);
          }}
        >
          {markNc.isPending ? "Marking NC..." : "Mark NC bill"}
        </button> : null}
      </div>
      <BillPrinterChooser
        printTestMode={printTestMode}
        open={Boolean(pendingReprintApproval)}
        title="Reprint bill where?"
        returnFocusRef={reprintTrigger}
        busy={reprintBill.isPending}
        onClose={() => setPendingReprintApproval(null)}
        onChoose={(printerSlot) => {
          if (!pendingReprintApproval) return;
          const approval = pendingReprintApproval;
          setPendingReprintApproval(null);
          reprintBill.mutate({ approval, printerSlot });
        }}
      />
      <BillPrinterChooser
        printTestMode={printTestMode}
        open={Boolean(pendingNcApproval)}
        title="Print NC bill where?"
        returnFocusRef={ncTrigger}
        busy={markNc.isPending}
        onClose={() => setPendingNcApproval(null)}
        onChoose={(printerSlot) => {
          if (!pendingNcApproval) return;
          const approval = pendingNcApproval;
          setPendingNcApproval(null);
          markNc.mutate({ approval, printerSlot });
        }}
      />
    </div>
  );
}
