import { Button, Field } from "./ui-primitives";
import { MenuItemRow } from "./menu-screen";
import { FormModal } from "./form-modal";
import { useMemo, useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { Minus, Pencil, Plus, Printer, Search, X } from "lucide-react-native";
import { Pressable } from "./pressable";
import {
  discountEntriesOf,
  formatPosDateTime,
  groupPaymentsForDisplay,
  listBillCategories,
  readDiscountEntries,
  type HistoryEditBillInput,
  type HistoryEditSaveMode,
  type PaymentMethod,
} from "@gaurav-pos/shared";

import type { HistoryEditDiscounts, HistoryEditPayloadItem } from "../hooks/use-billing-history-actions";
import { getBillingHistoryViewModel } from "../lib/billing-history";
import type { CurrentDaySummary, DailyReportDetail, DailyReportRow, HubBootstrap } from "../lib/hub-client";
import { amountInputToPaise, formatRupees, isValidAmountInput, paiseToRupeeInput } from "../lib/mobile-format";
import { useAppStyles, useInputColors, usePalette, type AppStyles } from "../styles/app-styles";
import { EmptyState, LabeledMoneyInput } from "./app-shell";

const HISTORY_PAGE_SIZE = 20;

function BillingHistoryPanel({
  currentSummary,
  dailyReports,
  selectedHistoryDayId,
  selectedHistoryDetail,
  menuItems,
  sending,
  actionMessage,
  onHistoryPrint,
  onHistoryEdit,
  onSelectHistoryDay,
}: {
  currentSummary: CurrentDaySummary | null;
  dailyReports: DailyReportRow[];
  selectedHistoryDayId: string | null;
  selectedHistoryDetail: DailyReportDetail | null;
  menuItems: HubBootstrap["menuItems"];
  sending: boolean;
  actionMessage: string;
  onHistoryPrint: (billId: string) => void;
  onHistoryEdit: (
    billId: string,
    items: HistoryEditPayloadItem[],
    customerName: string,
    masterPin: string,
    saveMode: HistoryEditSaveMode,
    payments: HistoryEditBillInput["payments"],
    discounts?: HistoryEditDiscounts,
  ) => Promise<boolean> | boolean;
  onSelectHistoryDay: (posDayId: string | null) => void;
}) {
  const inputColors = useInputColors();
  const styles = useAppStyles();
  const palette = usePalette();
  const history = useMemo(
    () => getBillingHistoryViewModel(currentSummary, selectedHistoryDayId, selectedHistoryDetail),
    [currentSummary, selectedHistoryDayId, selectedHistoryDetail],
  );
  const [billSearch, setBillSearch] = useState("");
  const [expandedBillId, setExpandedBillId] = useState<string | null>(null);
  const [limit, setLimit] = useState(HISTORY_PAGE_SIZE);
  const updateBillSearch = (value: string) => {
    setBillSearch(value);
    setLimit(HISTORY_PAGE_SIZE);
    setExpandedBillId(null);
  };
  const matches = useMemo(() => {
    const needle = billSearch.trim().toLowerCase();
    if (!needle) return history.bills;
    return history.bills.filter(
      (bill) =>
        [`#${bill.billNumber ?? bill.billId}`, bill.tableName, bill.customerName, bill.isNc ? "nc" : bill.status].some((value) =>
          value?.toLowerCase().includes(needle),
        ) || bill.items?.some((item) => item.name.toLowerCase().includes(needle)),
    );
  }, [billSearch, history.bills]);
  const [editingBill, setEditingBill] = useState<NonNullable<CurrentDaySummary["billSummaries"]>[number] | null>(null);
  const [editItems, setEditItems] = useState<HistoryEditItem[]>([]);
  const [search, setSearch] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [masterPin, setMasterPin] = useState("");
  const [saveFailed, setSaveFailed] = useState(false);
  const [savingMode, setSavingMode] = useState<HistoryEditSaveMode | null>(null);
  const [editPayments, setEditPayments] = useState<Array<{ method: PaymentMethod; amount: string; reference?: string }>>([]);
  const searchedMenu = search.trim()
    ? menuItems.filter((item) => item.name.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 8)
    : [];
  const itemTotal = editItems.reduce((total, item) => total + Math.max(0, item.quantity) * item.unitPricePaise, 0);
  // The saved discounts follow the edited items, the same way the Hub works them out.
  const editDiscount = editingBill?.discounts
    ? readDiscountEntries(
        discountEntriesOf(editingBill.discounts),
        listBillCategories(editItems.map((item) => ({ sale_group_id: item.saleGroupId, unit_price_paise: item.unitPricePaise, quantity: item.quantity }))),
        itemTotal,
      )
    : null;
  const editTotal = Math.max(0, itemTotal - (editDiscount?.discountPaise ?? editingBill?.discountPaise ?? 0) + (editingBill?.tipPaise ?? 0));
  const paymentTotal = editPayments.reduce((total, payment) => total + amountInputToPaise(payment.amount), 0);
  const paymentsValid = editPayments.every((payment) => isValidAmountInput(payment.amount));
  const paymentsMatch = editingBill?.isNc || (paymentsValid && paymentTotal === editTotal);
  const canSaveEdit = Boolean(
    editingBill && masterPin.trim().length >= 4 && editItems.some((item) => item.quantity > 0) && paymentsMatch && !sending && !savingMode,
  );
  const closeHistoryEdit = () => {
    if (savingMode) return;
    setEditingBill(null);
    setMasterPin("");
  };

  const openHistoryEdit = (bill: NonNullable<CurrentDaySummary["billSummaries"]>[number]) => {
    setEditingBill(bill);
    setSaveFailed(false);
    setMasterPin("");
    setSearch("");
    setCustomerName(bill.customerName ?? "");
    setEditPayments(
      bill.isNc
        ? []
        : bill.payments.map((payment) => ({
            method: payment.method,
            amount: paiseToRupeeInput(payment.amountPaise),
            ...(payment.reference ? { reference: payment.reference } : {}),
          })),
    );
    setEditItems(
      (bill.items ?? []).map((item, index) => ({
        key: item.orderItemId ?? `${bill.billId}-${index}`,
        orderItemId: item.orderItemId,
        menuItemId: item.menuItemId,
        menuItemVariantId: item.menuItemVariantId,
        saleGroupId: item.saleGroupId,
        productionUnitId: item.productionUnitId,
        name: item.name,
        quantity: item.quantity,
        unitPricePaise: item.unitPricePaise,
      })),
    );
  };

  const changeEditQty = (key: string, delta: number) => {
    setEditItems((current) =>
      current
        .map((item) => (item.key === key ? { ...item, quantity: Math.max(0, item.quantity + delta) } : item))
        .filter((item) => item.orderItemId || item.quantity > 0),
    );
  };

  const addHistoryMenuItem = (
    item: HubBootstrap["menuItems"][number],
    variant?: NonNullable<HubBootstrap["menuItems"][number]["variants"]>[number],
  ) => {
    const variantId = variant?.id ?? item.variants?.find((candidate) => candidate.kind === "default" && candidate.active)?.id ?? undefined;
    const price = variant?.price_paise ?? item.variants?.find((candidate) => candidate.id === variantId)?.price_paise ?? item.price_paise;
    const name = variant && variant.kind !== "default" ? `${item.name} ${variant.label}` : item.name;
    const key = `new-${item.id}-${variantId ?? "default"}`;
    setEditItems((current) => {
      const existing = current.find(
        (entry) => entry.key === key || (!entry.orderItemId && entry.menuItemId === item.id && entry.menuItemVariantId === variantId),
      );
      if (existing) return current.map((entry) => (entry === existing ? { ...entry, quantity: entry.quantity + 1 } : entry));
      return [
        ...current,
        {
          key,
          menuItemId: item.id,
          menuItemVariantId: variantId,
          saleGroupId: item.sale_group_id,
          productionUnitId: item.production_unit_id,
          name,
          quantity: 1,
          unitPricePaise: price,
        },
      ];
    });
  };

  const saveHistoryEdit = async (saveMode: HistoryEditSaveMode) => {
    if (!editingBill || !canSaveEdit) return;
    const submittedPin = masterPin.trim();
    setMasterPin("");
    setSavingMode(saveMode);
    setSaveFailed(false);
    try {
      const saved = await onHistoryEdit(
        editingBill.billId,
        editItems
          .filter((item) => item.quantity > 0)
          .map((item) =>
            item.menuItemId
              ? {
                  orderItemId: item.orderItemId,
                  menuItemId: item.menuItemId,
                  menuItemVariantId: item.menuItemVariantId ?? undefined,
                  quantity: item.quantity,
                }
              : {
                  orderItemId: item.orderItemId,
                  openName: item.name,
                  openPricePaise: item.unitPricePaise,
                  saleGroupId: item.saleGroupId ?? "sg-food",
                  productionUnitId: item.productionUnitId ?? null,
                  quantity: item.quantity,
                },
          ),
        customerName.trim(),
        submittedPin,
        saveMode,
        editPayments
          .map(({ amount, ...payment }) => ({ ...payment, amountPaise: amountInputToPaise(amount) }))
          .filter((payment) => payment.amountPaise > 0),
        editDiscount?.request,
      );
      if (saved !== false) setEditingBill(null);
      else setSaveFailed(true);
    } catch {
      setSaveFailed(true);
    } finally {
      setSavingMode(null);
    }
  };

  return (
    <View style={[styles.panel, styles.historyScreenPanel]}>
      <View style={styles.historyToolbar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.flexText} contentContainerStyle={styles.historyDayChips}>
          <Pressable
            accessibilityState={{ selected: !selectedHistoryDayId }}
            style={[styles.filterChip, styles.historyDayChip, !selectedHistoryDayId && styles.filterChipActive]}
            onPress={() => onSelectHistoryDay(null)}
          >
            <Text style={[styles.filterChipText, !selectedHistoryDayId && styles.filterChipTextActive]}>Today</Text>
          </Pressable>
          {dailyReports.map((report) => (
            <Pressable
              key={report.pos_day_id}
              accessibilityState={{ selected: selectedHistoryDayId === report.pos_day_id }}
              style={[styles.filterChip, styles.historyDayChip, selectedHistoryDayId === report.pos_day_id && styles.filterChipActive]}
              onPress={() => onSelectHistoryDay(report.pos_day_id)}
            >
              <Text style={[styles.filterChipText, selectedHistoryDayId === report.pos_day_id && styles.filterChipTextActive]}>
                {report.business_date}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
      {history.overview ? (
        <View style={styles.historyOverview} testID="history-settlement-overview">
          <Text style={styles.historyOverviewLabel}>
            {history.label}
            {history.overview.grossSalesPaise !== undefined ? ` · Gross ₹${formatRupees(history.overview.grossSalesPaise)}` : ""}
          </Text>
          <View style={styles.historyOverviewTotals}>
            {[
              ["Sales", `₹${formatRupees(history.overview.salesPaise)}`],
              ["Bills", String(history.overview.billCount)],
              ["Collected", `₹${formatRupees(history.overview.collectedPaise)}`],
            ].map(([label, value]) => (
              <View key={label} style={styles.historyOverviewMetric}>
                <Text style={styles.historyOverviewLabel}>{label}</Text>
                <Text style={styles.historyOverviewAmount}>{value}</Text>
              </View>
            ))}
          </View>
          <View style={styles.historyTenderGrid}>
            {history.overview.tenders.map((tender) => (
              <View key={tender.method} style={styles.historyTenderMetric}>
                <Text style={styles.historyOverviewLabel}>{tender.label}</Text>
                <Text style={styles.historyTenderAmount}>{tender.amountPaise === null ? "N/A" : `₹${formatRupees(tender.amountPaise)}`}</Text>
              </View>
            ))}
          </View>
          {history.overview.tenders.some((tender) => tender.amountPaise === null) ? (
            <Text style={styles.historyOverviewLabel}>Payment breakdown unavailable for this day.</Text>
          ) : null}
        </View>
      ) : (
        <Text style={styles.muted} accessibilityLiveRegion="polite">
          Loading history…
        </Text>
      )}

      {history.bills.length > 0 ? (
        <View style={styles.menuSearchRow}>
          <View style={styles.menuSearch}>
            <Search size={18} color={palette.muted} />
            <TextInput
              accessibilityLabel="Search bills"
              {...inputColors}
              style={styles.menuSearchInput}
              placeholder="Bill number, table, name or dish"
              value={billSearch}
              onChangeText={updateBillSearch}
              returnKeyType="search"
              autoCorrect={false}
            />
            {billSearch ? (
              <Pressable accessibilityLabel="Clear bill search" style={styles.searchClear} onPress={() => updateBillSearch("")}>
                <X size={17} color={palette.muted} />
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
      {billSearch && matches.length ? (
        <Text style={styles.muted} accessibilityLiveRegion="polite">
          {matches.length} of {history.bills.length} bills
        </Text>
      ) : null}
      <View style={styles.historyBox}>
        {!history.overview ? null : matches.length === 0 ? (
          <View style={styles.historyEmpty}>
            <EmptyState title="No bills found" text={billSearch ? "Try a different search." : "Choose another day."} compact />
          </View>
        ) : (
          matches.slice(0, limit).map((historyBill) => {
            const expanded = expandedBillId === historyBill.billId;
            const items = historyBill.items ?? [];
            const payments = groupPaymentsForDisplay(historyBill.payments);
            const outstandingPaise = Math.max(0, historyBill.finalTotalPaise - historyBill.paidPaise);
            const voided = historyBill.status === "void" || historyBill.status === "cancelled";
            const noSettlement = historyBill.isNc || voided;
            return (
              <View key={historyBill.billId} style={styles.historyRow} testID={`history-bill-${historyBill.billId}`}>
                <View style={styles.historyRowHeader}>
                  <View style={styles.historyTitleGroup}>
                    <Text style={styles.historyBillTitle}>Bill #{historyBill.billNumber ?? historyBill.billId}</Text>
                    <Text style={[styles.historyStatusTag, !historyBill.isNc && historyStatusTagStyle(styles, historyBill.status)]}>
                      {historyBill.isNc ? "NC" : historyStatusLabel(historyBill.status)}
                    </Text>
                    {historyBill.modified ? <Text style={styles.historyModifiedTag}>Modified</Text> : null}
                  </View>
                  <Text style={styles.historyAmount}>₹{formatRupees(historyBill.finalTotalPaise)}</Text>
                </View>
                <Text style={styles.historyMeta}>
                  {historyBill.customerName ? `${historyBill.customerName} · ` : ""}Table {historyBill.tableName}
                </Text>
                <Text style={styles.historySettlement}>
                  {!noSettlement &&
                  payments.length > 0 &&
                  payments.reduce((sum, payment) => sum + payment.amountPaise, 0) !== historyBill.paidPaise
                    ? `Paid ₹${formatRupees(historyBill.paidPaise)} · `
                    : ""}
                  {historyBill.isNc
                    ? "Non-chargeable"
                    : voided
                      ? "Voided"
                      : payments.length
                        ? payments.map((payment) => `${payment.label} ₹${formatRupees(payment.amountPaise)}`).join(" · ")
                        : historyBill.paidPaise > 0
                          ? `Paid ₹${formatRupees(historyBill.paidPaise)}`
                          : historyBill.finalTotalPaise === 0
                            ? "No payment due"
                            : "Unpaid"}
                  {!noSettlement && outstandingPaise > 0 ? (
                    <Text style={styles.historyOutstanding}> · ₹{formatRupees(outstandingPaise)} due</Text>
                  ) : null}
                </Text>
                <Text style={styles.historyMeta}>
                  Subtotal ₹{formatRupees(historyBill.subtotalPaise ?? Math.max(0, historyBill.totalPaise - (historyBill.taxPaise ?? 0)))} · Tax
                  ₹{formatRupees(historyBill.taxPaise ?? 0)}
                  {historyBill.discountPaise > 0 ? ` · Discount ₹${formatRupees(historyBill.discountPaise)}` : ""}
                  {historyBill.tipPaise > 0 ? ` · Tip ₹${formatRupees(historyBill.tipPaise)}` : ""}
                </Text>
                {items.length ? (
                  <Pressable
                    accessibilityLabel={`${expanded ? "Hide" : "Show"} items for bill ${historyBill.billNumber ?? historyBill.billId}`}
                    accessibilityState={{ expanded }}
                    onPress={() => setExpandedBillId(expanded ? null : historyBill.billId)}
                    style={styles.historyItemsToggle}
                  >
                    {expanded ? (
                      items.map((item, index) => (
                        <View key={item.orderItemId ?? index} style={styles.cardHeader}>
                          <Text style={[styles.historyItemsLine, styles.flexText]}>
                            {item.quantity}× {item.name}
                          </Text>
                          <Text style={styles.ticketAmount}>₹{formatRupees(item.lineTotalPaise ?? item.quantity * item.unitPricePaise)}</Text>
                        </View>
                      ))
                    ) : (
                      <Text style={styles.historyItemsLine} numberOfLines={1}>
                        {items
                          .slice(0, 2)
                          .map((item) => `${item.quantity}× ${item.name}`)
                          .join(", ")}
                      </Text>
                    )}
                    <Text style={styles.historyDetailsLabel}>
                      {expanded ? "Hide items" : `View ${items.length} ${items.length === 1 ? "line" : "lines"}`}
                    </Text>
                  </Pressable>
                ) : (
                  <Text style={styles.historyMeta}>No item details</Text>
                )}
                <View style={styles.historyFooter}>
                  <Text style={[styles.historyMeta, styles.flexText]}>
                    {historyBill.settledAt ? formatPosDateTime(historyBill.settledAt) : ""}
                  </Text>
                  <View style={styles.historyActionStack}>
                    <Pressable
                      style={[styles.secondaryButton, styles.historyPrintButton, sending && styles.buttonDisabled]}
                      disabled={sending}
                      onPress={() => onHistoryPrint(historyBill.billId)}
                    >
                      <Printer size={16} color={palette.ink} />
                      <Text style={styles.secondaryButtonText}>Print</Text>
                    </Pressable>
                    {historyBill.status === "paid" || historyBill.isNc ? (
                      <Pressable
                        style={[styles.secondaryButton, styles.historyPrintButton, sending && styles.buttonDisabled]}
                        disabled={sending}
                        onPress={() => openHistoryEdit(historyBill)}
                      >
                        <Pencil size={16} color={palette.ink} />
                        <Text style={styles.secondaryButtonText}>Edit</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              </View>
            );
          })
        )}
      </View>

      {matches.length > limit ? (
        <Pressable style={styles.secondaryButton} onPress={() => setLimit((value) => value + HISTORY_PAGE_SIZE)}>
          <Text style={styles.secondaryButtonText}>Show more bills · {matches.length - limit} left</Text>
        </Pressable>
      ) : null}

      <FormModal visible={Boolean(editingBill)} transparent animationType="fade" onRequestClose={closeHistoryEdit}>
        <View style={styles.popupBackdrop}>
          <View style={styles.popupCard}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.flexText}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>Edit bill #{editingBill?.billNumber ?? editingBill?.billId}</Text>
                <Text style={styles.muted}>₹{formatRupees(editTotal)} edited total</Text>
              </View>
              <Button label="Close" tone="secondary" disabled={Boolean(savingMode)} onPress={closeHistoryEdit} />
            </View>
            <ScrollView
              pointerEvents={savingMode ? "none" : "auto"}
              style={styles.popupScroll}
              contentContainerStyle={styles.historyEditStack}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
            >
              <Field
                label="Bill name"
                value={customerName}
                onChangeText={setCustomerName}
                placeholder="Customer name, optional"
                autoCapitalize="words"
                returnKeyType="done"
                maxLength={80}
              />
              {editItems.map((item) => (
                <View key={item.key} style={styles.historyEditLine}>
                  <View style={styles.flexText}>
                    <Text style={styles.sentName}>{item.name}</Text>
                    <Text style={styles.muted}>₹{formatRupees(item.unitPricePaise)} each</Text>
                  </View>
                  <View style={styles.qtyControls}>
                    <Pressable
                      accessibilityLabel={`Decrease ${item.name} quantity`}
                      disabled={!item.quantity}
                      style={[styles.qtyButton, !item.quantity && styles.buttonDisabled]}
                      onPress={() => changeEditQty(item.key, -1)}
                    >
                      <Minus size={18} color={palette.tealInk} />
                    </Pressable>
                    <Text style={styles.qtyValue}>{item.quantity}</Text>
                    <Pressable
                      accessibilityLabel={`Increase ${item.name} quantity`}
                      style={styles.qtyButton}
                      onPress={() => changeEditQty(item.key, 1)}
                    >
                      <Plus size={18} color={palette.tealInk} />
                    </Pressable>
                  </View>
                </View>
              ))}
              {!editItems.some((item) => item.quantity > 0) ? (
                <Text style={styles.dangerText} accessibilityLiveRegion="polite">Keep at least one item on this bill.</Text>
              ) : null}
              <Field
                label="Search item to add"
                value={search}
                onChangeText={setSearch}
                placeholder="Search dishes"
                autoCorrect={false}
                returnKeyType="search"
              />
              {search.trim() && !searchedMenu.length ? (
                <EmptyState title="No dishes found" text="Try another name." compact />
              ) : null}
              {searchedMenu.map((item) => (
                <MenuItemRow
                  key={item.id}
                  menuItem={item}
                  draftQuantity={editItems.filter((entry) => !entry.orderItemId && entry.menuItemId === item.id).reduce((sum, entry) => sum + entry.quantity, 0)}
                  onAddItem={(_, variantId) => addHistoryMenuItem(item, item.variants?.find((variant) => variant.id === variantId))}
                />
              ))}
              {!editingBill?.isNc ? (
                <View style={styles.billingStack}>
                  <Text style={styles.inputLabel}>Collected payments</Text>
                  <Text style={styles.smallMuted}>Match the amount collected.</Text>
                  {editPayments.map((payment, index) => (
                    <View key={index} style={styles.historyPaymentRow}>
                      <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterChips}>
                        {(["cash", "upi", "card", "online"] as const).map((method) => (
                          <Pressable
                            key={method}
                            accessibilityLabel={`Payment ${index + 1}: ${method}`}
                            accessibilityState={{ selected: payment.method === method }}
                            style={[styles.filterChip, payment.method === method && styles.filterChipActive]}
                            onPress={() =>
                              setEditPayments((current) =>
                                current.map((entry, entryIndex) => (entryIndex === index ? { ...entry, method } : entry)),
                              )
                            }
                          >
                            <Text style={[styles.filterChipText, payment.method === method && styles.filterChipTextActive]}>
                              {method === "upi" ? "UPI" : method.charAt(0).toUpperCase() + method.slice(1)}
                            </Text>
                          </Pressable>
                        ))}
                      </ScrollView>
                      <LabeledMoneyInput
                        label={`Payment ${index + 1} amount`}
                        value={payment.amount}
                        onChange={(amount) =>
                          setEditPayments((current) => current.map((entry, entryIndex) => (entryIndex === index ? { ...entry, amount } : entry)))
                        }
                      />
                      <Pressable
                        accessibilityLabel={`Remove payment ${index + 1}`}
                        style={styles.openItemLaunchButton}
                        onPress={() => setEditPayments((current) => current.filter((_, entryIndex) => entryIndex !== index))}
                      >
                        <Text style={styles.dangerText}>Remove payment</Text>
                      </Pressable>
                    </View>
                  ))}
                  <Pressable
                    style={styles.secondaryButton}
                    onPress={() => setEditPayments((current) => [...current, { method: "cash", amount: "0" }])}
                  >
                    <Text style={styles.secondaryButtonText}>Add payment</Text>
                  </Pressable>
                  <Text style={[styles.smallMuted, !paymentsMatch && styles.dangerText]} accessibilityLiveRegion="polite">
                    {!paymentsValid
                      ? "Enter valid payment amounts with up to two decimal places."
                      : paymentsMatch
                        ? `Payments match · ₹${formatRupees(paymentTotal)}`
                        : `Payments ₹${formatRupees(paymentTotal)} · edited total ₹${formatRupees(editTotal)}`}
                  </Text>
                </View>
              ) : (
                <Text style={styles.smallMuted}>Non-chargeable · no payment.</Text>
              )}
              <Field
                label="Master PIN"
                autoComplete="off"
                value={masterPin}
                onChangeText={(value) => {
                  setMasterPin(value);
                  setSaveFailed(false);
                }}
                secureTextEntry
                autoCorrect={false}
                autoCapitalize="none"
                maxLength={32}
                placeholder="At least 4 characters"
              />
              {saveFailed ? (
                <Text style={styles.dangerText} accessibilityLiveRegion="polite">
                  {actionMessage || "Not saved. Check your Master PIN."}
                </Text>
              ) : null}
              <View style={styles.historyEditActionRow}>
                <Button
                  label="Save + Print"
                  tone="secondary"
                  disabled={!canSaveEdit}
                  busy={savingMode === "save_print"}
                  style={styles.historyEditActionButton}
                  onPress={() => void saveHistoryEdit("save_print")}
                />
                <Button
                  label="Save"
                  disabled={!canSaveEdit}
                  busy={savingMode === "save"}
                  style={styles.historyEditActionButton}
                  onPress={() => void saveHistoryEdit("save")}
                />
              </View>
            </ScrollView>
          </View>
        </View>
      </FormModal>
    </View>
  );
}

export { BillingHistoryPanel };

type HistoryEditItem = {
  key: string;
  orderItemId?: string;
  menuItemId?: string | null;
  menuItemVariantId?: string | null;
  saleGroupId?: string;
  productionUnitId?: string | null;
  name: string;
  quantity: number;
  unitPricePaise: number;
};

// Same meaning as the hub Reports bill status: paid = settled, pending = printed but unpaid.
function historyStatusLabel(status: string): string {
  if (!status) return "Unknown";
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function historyStatusTagStyle(styles: AppStyles, status: string) {
  if (status === "paid") return styles.historyStatusPaid;
  if (status === "pending") return styles.historyStatusPending;
  if (status === "void" || status === "cancelled") return styles.historyStatusVoid;
  return null;
}
