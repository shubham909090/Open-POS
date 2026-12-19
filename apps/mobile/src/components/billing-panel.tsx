import { ApprovalDialog } from "./approval-dialog";
import { useEffect, useState } from "react";
import { Keyboard, ScrollView, Text, TextInput, useWindowDimensions, View } from "react-native";
import { Banknote, CreditCard, Globe, Printer, QrCode, ReceiptText } from "lucide-react-native";
import { Pressable } from "./pressable";

import type { HubOrder } from "../lib/hub-client";
import { amountInputToPaise, formatRupees, isValidAmountInput, paiseToRupeeInput } from "../lib/mobile-format";
import type { PaymentMethod } from "../lib/mobile-types";
import { useAppStyles, useInputColors, usePalette } from "../styles/app-styles";
import { Button } from "./ui-primitives";
import { UncontrolledInput } from "./app-shell";

export { BillingHistoryPanel } from "./billing-history-panel";

const METHODS = [
  { method: "cash", label: "Cash", icon: Banknote },
  { method: "upi", label: "UPI", icon: QrCode },
  { method: "card", label: "Card", icon: CreditCard },
  { method: "online", label: "Online", icon: Globe },
] as const;

function CaptainBillingPanel({
  canBill,
  keyboardVisible = false,
  sentTotalPaise = 0,
  currentOrder,
  hasNewItems,
  sending,
  onGenerateBill,
  onReprintBill,
  onMarkNc,
  onReviseBill,
  onSettleBill,
}: {
  canBill: boolean;
  keyboardVisible?: boolean;
  sentTotalPaise?: number;
  currentOrder: HubOrder | null;
  hasNewItems: boolean;
  sending: boolean;
  onGenerateBill: (customerName?: string) => void;
  onReprintBill: (pin: string, reason: string) => void;
  onMarkNc: (pin: string, reason: string) => void;
  onReviseBill: (pin: string, reason: string) => void;
  onSettleBill: (input: {
    discountType: "amount" | "percent";
    discountValue: number;
    tipPaise: number;
    payments: Array<{
      method: PaymentMethod;
      amountPaise: number;
      reference?: string;
    }>;
  }) => void;
}) {
  const inputColors = useInputColors();
  const styles = useAppStyles();
  const palette = usePalette();
  const { width, fontScale } = useWindowDimensions();
  const bill = currentOrder?.bill ?? null;
  const payments = currentOrder?.payments ?? [];
  const [discountType, setDiscountType] = useState<"amount" | "percent">("amount");
  const [discountValue, setDiscountValue] = useState("0");
  const [tipValue, setTipValue] = useState("0");
  const [reference, setReference] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [paymentInputs, setPaymentInputs] = useState<Record<PaymentMethod, string>>({ cash: "0", upi: "0", card: "0", online: "0" });
  const [managerPin, setManagerPin] = useState("");
  const [managerReason, setManagerReason] = useState("");
  const [approvalAction, setApprovalAction] = useState<"reprint" | "nc" | "revise" | null>(null);

  useEffect(() => {
    setCustomerName(bill?.customer_name ?? "");
    setReference("");
    setDiscountType("amount");
    setDiscountValue(paiseToRupeeInput(bill?.discount_paise ?? 0));
    setTipValue(paiseToRupeeInput(bill?.tip_paise ?? 0));
    setPaymentInputs({ cash: "0", upi: "0", card: "0", online: "0" });
    setApprovalAction(null);
    setManagerPin("");
    setManagerReason("");
  }, [currentOrder?.order?.id, bill?.id]);

  if (!canBill) return null;

  const existingPaidPaise = bill?.paid_paise ?? payments.reduce((total, payment) => total + payment.amount_paise, 0);
  const discountTooLarge = discountType === "percent"
    ? Number(discountValue) > 100
    : Boolean(bill && amountInputToPaise(discountValue) > bill.total_paise);
  const amountsValid =
    !discountTooLarge && isValidAmountInput(discountValue) && isValidAmountInput(tipValue) && Object.values(paymentInputs).every(isValidAmountInput);
  const rawDiscount = !discountTooLarge && isValidAmountInput(discountValue) ? Math.max(0, Number(discountValue || 0)) : 0;
  const discountPaise = bill
    ? discountType === "percent"
      ? Math.round((bill.total_paise * Math.min(rawDiscount, 100)) / 100)
      : Math.round(rawDiscount * 100)
    : 0;
  const tipPaise = amountInputToPaise(tipValue);
  const finalTotalPaise = bill ? Math.max(0, bill.total_paise - discountPaise + tipPaise) : 0;
  const balancePaise = Math.max(0, finalTotalPaise - existingPaidPaise);
  const newPaymentPaise = METHODS.reduce((total, { method }) => total + amountInputToPaise(paymentInputs[method]), 0);
  const remainingPaise = balancePaise - newPaymentPaise;
  const canPunch = Boolean(bill && amountsValid && newPaymentPaise > 0 && remainingPaise === 0 && !sending);
  const paymentStatus = !amountsValid
    ? "Check amounts"
    : remainingPaise < 0
      ? `Over by ₹${formatRupees(-remainingPaise)}`
      : remainingPaise > 0
        ? `Remaining ₹${formatRupees(remainingPaise)}`
        : "Balance matched";
  const unusedMethods = METHODS.filter(({ method }) => !amountInputToPaise(paymentInputs[method]));
  const hasApproval = managerPin.trim().length >= 4 && managerReason.trim().length >= 3;
  const approvalTitle = approvalAction === "reprint" ? "Reprint bill" : approvalAction === "nc" ? "NC bill" : "Revise bill";

  const fillFullPayment = (method: PaymentMethod) => {
    setPaymentInputs({
      cash: "0",
      upi: "0",
      card: "0",
      online: "0",
      [method]: paiseToRupeeInput(balancePaise),
    });
  };
  const selectApprovalAction = (action: "reprint" | "nc" | "revise") => {
    setApprovalAction(approvalAction === action ? null : action);
    setManagerPin("");
    setManagerReason("");
  };
  const closeApproval = () => {
    setApprovalAction(null);
    setManagerPin("");
    setManagerReason("");
  };
  const confirmApprovalAction = () => {
    if (!approvalAction || sending || !hasApproval) return;
    const pin = managerPin.trim();
    const reason = managerReason.trim();
    if (approvalAction === "reprint") onReprintBill(pin, reason);
    if (approvalAction === "nc") onMarkNc(pin, reason);
    if (approvalAction === "revise") onReviseBill(pin, reason);
    setApprovalAction(null);
    setManagerPin("");
    setManagerReason("");
  };

  return (
    <View style={styles.ticketSegment}>
      <ScrollView
        testID="bill-details-scroll"
        style={styles.ticketScroll}
        contentContainerStyle={[styles.checkBody, styles.billingStack]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        {!currentOrder?.order ? (
          <Text style={styles.smallMuted}>Send items for this table before billing.</Text>
        ) : !bill ? (
          <>
            {hasNewItems ? <Text style={styles.transferNotice}>New items aren’t included.</Text> : null}
            <UncontrolledInput
              inputKey={`bill-name-${currentOrder.order.id}`}
              label="Bill name"
              defaultValue={customerName}
              onChangeText={(value) => setCustomerName(value.slice(0, 80))}
              placeholder="Customer name, optional"
              autoCapitalize="words"
              autoCorrect={false}
              returnKeyType="done"
            />
            <View style={styles.billPreview}>
              <View style={styles.billPreviewTitle}>
                <ReceiptText size={18} color={palette.tealInk} />
                <Text style={styles.sectionTitle}>Sent items</Text>
              </View>
              {currentOrder.items
                .filter((item) => item.status !== "cancelled" && item.quantity > 0)
                .map((item) => (
                  <View key={item.id} style={styles.sentLine}>
                    <Text style={[styles.sentName, styles.flexText]}>
                      {item.quantity}× {item.name_snapshot}
                    </Text>
                    <Text style={styles.ticketAmount}>₹{formatRupees(item.quantity * item.unit_price_paise)}</Text>
                  </View>
                ))}
            </View>
          </>
        ) : (
          <>
            {hasNewItems && existingPaidPaise === 0 ? (
              <>
                <Text style={styles.transferNotice}>Include new items in a revised bill. Manager approval is required.</Text>
                <Button label="Revise bill" disabled={sending} onPress={() => selectApprovalAction("revise")} />
              </>
            ) : (
              <>
                {hasNewItems ? <Text style={styles.transferNotice}>Current bill · new items excluded.</Text> : null}
                <View style={styles.billTotals}>
                  {bill.revision_number && bill.revision_number > 1 ? (
                    <Text style={styles.smallMuted}>Revision {bill.revision_number}</Text>
                  ) : null}
                  {bill.customer_name ? <Text style={styles.muted}>{bill.customer_name}</Text> : null}
                  {discountPaise > 0 || tipPaise > 0 || existingPaidPaise > 0 ? (
                    <View style={styles.billAmountRow}>
                      <Text style={styles.muted}>Items</Text>
                      <Text style={styles.muted}>₹{formatRupees(bill.total_paise)}</Text>
                    </View>
                  ) : null}
                  {discountPaise > 0 ? (
                    <View style={styles.billAmountRow}>
                      <Text style={styles.muted}>Discount</Text>
                      <Text style={styles.muted}>− ₹{formatRupees(discountPaise)}</Text>
                    </View>
                  ) : null}
                  {tipPaise > 0 ? (
                    <View style={styles.billAmountRow}>
                      <Text style={styles.muted}>Tip</Text>
                      <Text style={styles.muted}>₹{formatRupees(tipPaise)}</Text>
                    </View>
                  ) : null}
                  {existingPaidPaise > 0 ? (
                    <View style={styles.billAmountRow}>
                      <Text style={styles.muted}>Already paid</Text>
                      <Text style={styles.muted}>₹{formatRupees(existingPaidPaise)}</Text>
                    </View>
                  ) : null}
                  <View style={styles.billAmountRow}>
                    <Text style={styles.sectionTitle}>Balance</Text>
                    <Text style={styles.billBalance}>₹{formatRupees(balancePaise)}</Text>
                  </View>
                </View>

                <Text style={styles.muted}>Tap a method for full payment, or enter a split.</Text>
                <View style={styles.paymentGrid}>
                  {METHODS.map(({ method, label, icon: Icon }) => {
                    const valid = isValidAmountInput(paymentInputs[method]);
                    const selected = valid && amountInputToPaise(paymentInputs[method]) > 0;
                    return (
                      <View
                        key={method}
                        style={[styles.tenderRow, width / fontScale < 375 && styles.tenderRowWide, selected && styles.tenderSelected, !valid && styles.invalidAmount]}
                      >
                        <Pressable
                          accessibilityLabel={label}
                          accessibilityState={{ selected }}
                          accessibilityHint="Use this method for the full balance"
                          style={[styles.quickPayButton, selected && styles.quickPaySelected]}
                          onPress={() => fillFullPayment(method)}
                        >
                          <Icon size={17} color={selected ? palette.inverseText : palette.tealInk} />
                          <Text style={[styles.quickPayText, selected && styles.quickPayTextSelected]}>{label}</Text>
                        </Pressable>
                        <TextInput
                          accessibilityLabel={`${method.toUpperCase()} amount`}
                          {...inputColors}
                          style={styles.tenderInput}
                          value={paymentInputs[method]}
                          onChangeText={(value) =>
                            setPaymentInputs((current) => ({ ...current, [method]: value }))
                          }
                          keyboardType="decimal-pad"
                          selectTextOnFocus
                          returnKeyType="done"
                        />
                      </View>
                    );
                  })}
                </View>
                {amountsValid && newPaymentPaise > 0 && remainingPaise > 0 && unusedMethods.length ? (
                  <View style={styles.splitActions}>
                    <Text style={styles.inputLabel}>Put the remaining ₹{formatRupees(remainingPaise)} on</Text>
                    <View style={styles.quickPayGrid}>
                      {unusedMethods.map(({ method, label }) => (
                        <Pressable
                          key={method}
                          accessibilityLabel={`Put remaining amount on ${label}`}
                          style={styles.filterChip}
                          onPress={() => setPaymentInputs({ ...paymentInputs, [method]: paiseToRupeeInput(remainingPaise) })}
                        >
                          <Text style={styles.filterChipText}>{label}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                ) : null}
                <View style={[styles.paymentGrid, { alignItems: "flex-end" }]}>
                  <View style={styles.moneyInputWrap}>
                    <View style={styles.adjustmentFieldHeader}>
                      <Text style={styles.inputLabel}>Discount</Text>
                      <View style={styles.discountUnits}>
                        {(["amount", "percent"] as const).map((type) => (
                          <Pressable
                            key={type}
                            accessibilityLabel={type === "amount" ? "₹ off" : "% off"}
                            accessibilityState={{ selected: discountType === type }}
                            style={[styles.discountUnit, discountType === type && styles.discountUnitSelected]}
                            onPress={() => setDiscountType(type)}
                          >
                            <Text style={[styles.segmentText, discountType === type && styles.segmentTextActive]}>
                              {type === "amount" ? "₹" : "%"}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    </View>
                    <TextInput
                      accessibilityLabel="Discount"
                      {...inputColors}
                      value={discountValue}
                      onChangeText={setDiscountValue}
                      style={[styles.input, (!isValidAmountInput(discountValue) || discountTooLarge) && styles.invalidAmount]}
                      selectTextOnFocus
                      keyboardType="decimal-pad"
                      returnKeyType="done"
                    />
                  </View>
                  <View style={styles.moneyInputWrap}>
                    <View style={styles.adjustmentFieldHeader}>
                      <Text style={styles.inputLabel}>Tip</Text>
                    </View>
                    <TextInput
                      accessibilityLabel="Tip"
                      {...inputColors}
                      value={tipValue}
                      onChangeText={setTipValue}
                      style={[styles.input, !isValidAmountInput(tipValue) && styles.invalidAmount]}
                      selectTextOnFocus
                      keyboardType="decimal-pad"
                      returnKeyType="done"
                    />
                  </View>
                </View>
                <UncontrolledInput
                  inputKey={`payment-reference-${bill.id}`}
                  label="Reference"
                  defaultValue={reference}
                  onChangeText={setReference}
                  placeholder="UPI/card note, optional"
                  returnKeyType="done"
                />
                {!amountsValid ? (
                  <Text style={styles.dangerText} accessibilityLiveRegion="polite">
                    {discountTooLarge
                      ? discountType === "percent" ? "Discount can’t exceed 100%." : "Discount can’t exceed the bill amount."
                      : "Enter valid amounts with up to two decimal places."}
                  </Text>
                ) : null}

                <View style={styles.quickPayGrid}>
                  <Pressable
                    style={[
                      styles.secondaryButton,
                      approvalAction === "reprint" && styles.approvalActionActive,
                      sending && styles.buttonDisabled,
                    ]}
                    disabled={sending}
                    onPress={() => selectApprovalAction("reprint")}
                  >
                    <Text style={styles.secondaryButtonText}>Reprint</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.dangerSmallButton, (sending || existingPaidPaise > 0) && styles.buttonDisabled]}
                    disabled={sending || existingPaidPaise > 0}
                    onPress={() => selectApprovalAction("nc")}
                  >
                    <Text style={styles.dangerSmallButtonText}>NC bill</Text>
                  </Pressable>
                </View>
              </>
            )}
            {existingPaidPaise > 0 ? <Text style={styles.smallMuted}>Reverse payments on the hub to revise or mark NC.</Text> : null}

            <ApprovalDialog
              visible={Boolean(approvalAction)}
              title={approvalTitle}
              description={approvalAction === "nc"
                ? `Make this ₹${formatRupees(bill.total_paise)} bill non-chargeable. No payment will be collected.`
                : approvalAction === "revise"
                  ? "Include the new items in a revised bill."
                  : "Send another copy of this bill to the printer."}
              confirmLabel={approvalTitle}
              destructive={approvalAction === "nc"}
              busy={sending}
              pin={managerPin}
              reason={managerReason}
              reasonRequired
              onPinChange={setManagerPin}
              onReasonChange={setManagerReason}
              onCancel={closeApproval}
              onConfirm={confirmApprovalAction}
            />
          </>
        )}
      </ScrollView>
      {keyboardVisible ? (
        <View style={styles.keyboardCommit}>
          {bill && !approvalAction && !(hasNewItems && !existingPaidPaise) ? (
            <Text style={[styles.paymentStatus, styles.flexText, (remainingPaise < 0 || !amountsValid) && styles.dangerText]}>
              {paymentStatus}
            </Text>
          ) : null}
          <Button label="Done editing" tone="secondary" onPress={() => Keyboard.dismiss()} />
        </View>
      ) : currentOrder?.order && !bill ? (
        <View testID="bill-actions" style={styles.checkCommit}>
          <View style={styles.billAmountRow}>
            <Text style={styles.muted}>Items subtotal</Text>
            <Text style={styles.totalText}>₹{formatRupees(sentTotalPaise)}</Text>
          </View>
          <Pressable
            style={[styles.primaryButton, styles.heroSendButton, styles.generateBillButton, sending && styles.buttonDisabled]}
            disabled={sending}
            onPress={() => onGenerateBill(customerName)}
          >
            <Printer size={18} color={palette.inverseText} />
            <Text style={styles.primaryButtonText}>{sending ? "Printing…" : "Print bill"}</Text>
          </Pressable>
        </View>
      ) : bill && !(hasNewItems && existingPaidPaise === 0) ? (
        <View testID="bill-actions" style={styles.checkCommit}>
          <View style={styles.billAmountRow}>
            <Text style={[styles.paymentStatus, (remainingPaise < 0 || !amountsValid) && styles.dangerText]} accessibilityLiveRegion="polite">
              {newPaymentPaise || !amountsValid ? paymentStatus : "Choose payment"}
            </Text>
            <Text style={styles.totalText}>₹{formatRupees(balancePaise)}</Text>
          </View>
          <Button
            label={sending ? "Saving payment…" : `Record ₹${formatRupees(balancePaise)}`}
            tone="money"
            disabled={!canPunch}
            style={styles.heroSendButton}
            onPress={() =>
              onSettleBill({
                discountType,
                discountValue: discountType === "percent" ? rawDiscount : discountPaise,
                tipPaise,
                payments: METHODS.map(({ method }) => ({
                  method,
                  amountPaise: amountInputToPaise(paymentInputs[method]),
                  reference: reference.trim() || undefined,
                })).filter((payment) => payment.amountPaise > 0),
              })
            }
          />
        </View>
      ) : null}
    </View>
  );
}

export { CaptainBillingPanel };
