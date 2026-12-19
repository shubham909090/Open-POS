import { ApprovalDialog } from "./approval-dialog";
import { FormModal } from "./form-modal";
import { useEffect, useRef, useState } from "react";
import { Keyboard, ScrollView, Text, TextInput, View } from "react-native";
import { ArrowRight, Minus, Plus, StickyNote, Users } from "lucide-react-native";
import { Pressable } from "./pressable";
import { formatItemPunch, type OrderItemInput } from "@gaurav-pos/shared";

import type { HubBootstrap, HubOrder } from "../lib/hub-client";
import type { TableOrder } from "../lib/table-flow";
import { findMenuVariant, formatRupees } from "../lib/mobile-format";
import type { ConnectionState, MobileOrderStateItem, OrderStateSaveMode, PaymentMethod, PrintMode } from "../lib/mobile-types";
import { useTicketStateEditor } from "../hooks/use-ticket-state-editor";
import { useAppStyles, useInputColors, usePalette } from "../styles/app-styles";
import { EmptyState } from "./app-shell";
import { CaptainBillingPanel } from "./billing-panel";
import { MenuItemRow } from "./menu-screen";
import { TicketTransferSection } from "./ticket-transfer-section";
import { Button } from "./ui-primitives";
import { useKeyboardVisible } from "../hooks/use-keyboard-visible";

function TicketScreen({
  selectedTableName,
  selectedTableId,
  pax,
  items,
  sentItems,
  menuItems,
  tables,
  floors,
  tableOrder,
  draftTotal,
  currentOrder,
  connection,
  sending,
  canShift,
  canBill,
  onPaxChange,
  onChangeQty,
  onChangeItemNote,
  onShiftTable,
  onShiftItem,
  onGenerateBill,
  onSaveOrderState,
  onReprintBill,
  onMarkNc,
  onReviseBill,
  onSettleBill,
  onSubmit,
}: {
  selectedTableName: string | null;
  selectedTableId: string | null;
  deviceName: string;
  pax: string;
  items: OrderItemInput[];
  sentItems: HubOrder["items"];
  menuItems: HubBootstrap["menuItems"];
  tables: HubBootstrap["tables"];
  floors: HubBootstrap["floors"];
  tableOrder: TableOrder;
  draftTotal: number;
  tableTotal: number;
  currentOrder: HubOrder | null;
  connection: ConnectionState;
  sending: boolean;
  canShift: boolean;
  canBill: boolean;
  onPaxChange: (value: string) => void;
  onChangeQty: (index: number, delta: number) => void;
  onChangeItemNote: (index: number, note: string) => void;
  onShiftTable: (tableId: string) => void;
  onShiftItem: (orderItemId: string, quantity: number, toTableId: string) => void;
  onGenerateBill: (customerName?: string) => void;
  onSaveOrderState: (saveMode: OrderStateSaveMode, items: MobileOrderStateItem[], approval?: { pin: string; reason: string }) => void;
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
  onSubmit: (printMode: PrintMode) => void;
}) {
  const styles = useAppStyles();
  const palette = usePalette();
  const inputColors = useInputColors();
  const keyboardVisible = useKeyboardVisible();
  const [editingGuests, setEditingGuests] = useState(false);
  const [openDraftNotes, setOpenDraftNotes] = useState<Set<number>>(new Set());
  const canSubmit = Boolean(selectedTableName && items.length > 0 && !sending);
  const sentCount = sentItems.reduce((total, item) => total + item.quantity, 0);
  const newCount = items.reduce((total, item) => total + item.quantity, 0);
  const {
    stateItems,
    stateSearch,
    setStateSearch,
    openStateNotes,
    stateApprovalMode,
    setStateApprovalMode,
    approvalPin,
    setApprovalPin,
    approvalReason,
    setApprovalReason,
    hasStateChanges,
    isBilledState,
    hasStateReduction,
    stateTotal,
    stateMatches,
    changeStateQty,
    changeStateNote,
    showStateNote,
    addStateItem,
    requestStateSave,
    confirmStateSave,
  } = useTicketStateEditor({
    currentOrder,
    sentItems,
    menuItems,
    onSaveOrderState,
  });
  const sentById = new Map(sentItems.map((item) => [item.id, item]));
  const startSegment = items.length || !sentItems.length ? "new" : canBill ? "bill" : "sent";
  const [segment, setSegment] = useState<"new" | "sent" | "bill">(startSegment);
  const [transferOpen, setTransferOpen] = useState(false);
  // New data for the same order must not overwrite an explicit tab selection.
  useEffect(() => {
    setSegment(startSegment);
    setTransferOpen(false);
    setStateApprovalMode(null);
    setApprovalPin("");
    setOpenDraftNotes(new Set());
  }, [selectedTableId, currentOrder?.order?.id]);
  const hadDraft = useRef(items.length > 0);
  useEffect(() => {
    if (hadDraft.current && items.length === 0 && sentItems.length > 0) setSegment(canBill ? "bill" : "sent");
    hadDraft.current = items.length > 0;
  }, [items.length, sentItems.length, canBill]);
  const showDraftNote = (index: number) => {
    setOpenDraftNotes((current) => new Set(current).add(index));
  };
  const closeStateApproval = () => {
    setStateApprovalMode(null);
    setApprovalPin("");
  };
  return (
    <View style={[styles.panel, styles.ticketPanel]}>
      <View style={[styles.checkHeader, keyboardVisible && styles.checkHeaderKeyboard]}>
        {!keyboardVisible || editingGuests ? (
          <View style={styles.cardHeader}>
            <View style={styles.ticketGuestLabel}>
              <Users size={18} color={palette.tealInk} />
              <Text style={styles.sectionTitle}>Guests</Text>
            </View>
            <View style={styles.qtyControls}>
              <Pressable
                accessibilityLabel="Fewer guests"
                disabled={sending || Number(pax || 1) <= 1}
                style={styles.qtyButton}
                onPress={() => onPaxChange(String(Math.max(1, Number(pax || 1) - 1)))}
              >
                <Minus size={18} color={palette.tealInk} />
              </Pressable>
              <TextInput
                accessibilityLabel="Guests"
                {...inputColors}
                style={styles.checkGuestInput}
                value={pax}
                editable={!sending}
                onChangeText={(value) => {
                  const digits = value.replace(/\D/g, "");
                  onPaxChange(digits ? String(Math.min(99, Number(digits))) : "");
                }}
                onFocus={() => setEditingGuests(true)}
                onBlur={() => setEditingGuests(false)}
                keyboardType="number-pad"
                returnKeyType="done"
                selectTextOnFocus
              />
              <Pressable
                accessibilityLabel="More guests"
                disabled={sending || Number(pax) >= 99}
                style={styles.qtyButton}
                onPress={() => onPaxChange(String(Math.min(99, Number(pax || 1) + 1)))}
              >
                <Plus size={18} color={palette.tealInk} />
              </Pressable>
            </View>
          </View>
        ) : null}
        <View style={styles.segmentedRow} accessibilityRole="tablist">
          {(["new", "sent", "bill"] as const).map((tab) =>
            tab === "bill" && !canBill ? null : (
              <Pressable
                key={tab}
                accessibilityRole="tab"
                accessibilityState={{ selected: segment === tab }}
                style={[styles.segmentButton, segment === tab && styles.segmentButtonActive]}
                onPress={() => setSegment(tab)}
              >
                <Text style={[styles.segmentText, segment === tab && styles.segmentTextActive]}>
                  {tab === "new" ? `New · ${newCount}` : tab === "sent" ? `Sent · ${sentCount}` : "Bill"}
                </Text>
              </Pressable>
            ),
          )}
        </View>
      </View>
      {segment === "new" ? (
        <View style={styles.ticketSegment}>
          <ScrollView
            testID="new-items-scroll"
            style={styles.ticketScroll}
            contentContainerStyle={styles.checkBody}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            {items.length === 0 ? <EmptyState title="No new items" text="Add dishes from Menu." compact /> : null}
            <View style={styles.ticketList}>
              {items.map((item, index) => {
                const menuItem = menuItems.find((entry) => entry.id === item.menuItemId);
                const variant = findMenuVariant(menuItem, item.menuItemVariantId);
                const lineName =
                  item.openName ?? `${menuItem?.name ?? item.menuItemId}${variant && variant.kind !== "default" ? ` ${variant.label}` : ""}`;
                const unitPrice = item.openPricePaise ?? variant?.price_paise ?? menuItem?.price_paise ?? 0;
                return (
                  <TicketLine
                    key={`${item.menuItemId ?? item.openName ?? "open"}-${item.menuItemVariantId ?? "default"}-${index}`}
                    name={lineName}
                    unitPrice={unitPrice}
                    quantity={item.quantity}
                    note={item.note}
                    editingNote={openDraftNotes.has(index)}
                    onShowNote={() => showDraftNote(index)}
                    onChangeNote={(note) => onChangeItemNote(index, note)}
                    onChangeQty={(delta) => onChangeQty(index, delta)}
                  />
                );
              })}
            </View>
          </ScrollView>
          {keyboardVisible ? (
            <View style={styles.keyboardCommit}>
              <Button label="Done editing" tone="secondary" onPress={() => Keyboard.dismiss()} />
            </View>
          ) : items.length > 0 ? (
            <View testID="new-items-actions" style={styles.checkCommit}>
              <View style={styles.billAmountRow}>
                <Text style={styles.muted}>
                  {newCount} new {newCount === 1 ? "item" : "items"}
                </Text>
                <Text style={styles.totalText}>₹{formatRupees(draftTotal)}</Text>
              </View>
              <View style={styles.sendButtonRow}>
                {connection === "online" ? (
                  <Button label="Print + KOT" tone="secondary" disabled={!canSubmit} style={{ flex: 1 }} onPress={() => onSubmit("kot_print")} />
                ) : null}
                <Button
                  label={sending ? "Sending…" : connection === "online" ? "Send KOT" : "Save draft"}
                  tone={connection === "online" ? "kitchen" : "primary"}
                  disabled={!canSubmit}
                  style={{ flex: 1 }}
                  onPress={() => onSubmit("kot")}
                />
              </View>
            </View>
          ) : null}
        </View>
      ) : null}

      {segment === "bill" && canBill ? (
        <View style={styles.ticketSegment}>
          <CaptainBillingPanel
            keyboardVisible={keyboardVisible}
            canBill={canBill}
            sentTotalPaise={sentItems.reduce((sum, item) => sum + item.quantity * item.unit_price_paise, 0)}
            currentOrder={currentOrder}
            hasNewItems={items.length > 0}
            sending={sending}
            onGenerateBill={onGenerateBill}
            onReprintBill={onReprintBill}
            onMarkNc={onMarkNc}
            onReviseBill={onReviseBill}
            onSettleBill={onSettleBill}
          />
        </View>
      ) : null}

      {segment === "sent" ? (
        <View style={styles.ticketSegment}>
          <ScrollView
            style={styles.ticketScroll}
            contentContainerStyle={styles.checkBody}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            {selectedTableId && sentItems.length > 0 && canShift ? (
              <Button
                icon={<ArrowRight size={18} color={palette.tealInk} />}
                label="Move table or items"
                tone="secondary"
                onPress={() => setTransferOpen(true)}
              />
            ) : null}
            {sentItems.length === 0 ? (
              <EmptyState title="No sent items" text="Items appear here after you send the order." compact />
            ) : !canBill && !canShift ? (
              <View style={styles.ticketList}>
                {sentItems.map((item) => (
                  <View key={item.id} style={styles.ticketLine}>
                    <View style={styles.ticketText}>
                      <Text style={styles.ticketName} numberOfLines={2}>
                        {item.name_snapshot}
                      </Text>
                      <Text style={styles.muted}>₹{formatRupees(item.unit_price_paise)} each</Text>
                      {formatItemPunch(item) ? <Text style={styles.smallMuted}>{formatItemPunch(item)}</Text> : null}
                    </View>
                    <Text style={styles.qtyValue}>{item.quantity}x</Text>
                  </View>
                ))}
              </View>
            ) : (
              <View style={styles.stateEditor}>
                <TextInput
                  accessibilityLabel="Search to add item"
                  {...inputColors}
                  style={styles.input}
                  value={stateSearch}
                  onChangeText={setStateSearch}
                  placeholder="Search to add item"
                  autoCorrect={false}
                  returnKeyType="search"
                />
                {stateSearch.trim() ? (
                  <View style={styles.stateSearchResults}>
                    {!stateMatches.length ? <Text style={styles.muted}>No matching dishes</Text> : null}
                    {stateMatches.map((menuItem) => (
                      <MenuItemRow key={`state-add-${menuItem.id}`} menuItem={menuItem} onAddItem={addStateItem} />
                    ))}
                  </View>
                ) : null}

                <View style={styles.ticketList}>
                  {stateItems.length === 0 ? (
                    <Text style={styles.smallMuted}>Saving frees this table.</Text>
                  ) : (
                    stateItems.map((item, index) => {
                      const menuItem = menuItems.find((entry) => entry.id === item.menuItemId);
                      const variant = findMenuVariant(menuItem, item.menuItemVariantId);
                      const name =
                        item.openName ??
                        `${menuItem?.name ?? item.menuItemId}${variant && variant.kind !== "default" ? ` ${variant.label}` : ""}`;
                      const unitPrice = item.openPricePaise ?? item.unitPricePaise ?? variant?.price_paise ?? menuItem?.price_paise ?? 0;
                      const punch = formatItemPunch(sentById.get(item.orderItemId ?? ""));
                      return (
                        <TicketLine
                          key={`${item.orderItemId ?? item.menuItemId}-${item.menuItemVariantId ?? "default"}-${index}`}
                          name={name}
                          unitPrice={unitPrice}
                          quantity={item.quantity}
                          note={item.note}
                          punch={punch}
                          editingNote={openStateNotes.has(index)}
                          onShowNote={() => showStateNote(index)}
                          onChangeNote={(note) => changeStateNote(index, note)}
                          onChangeQty={(delta) => changeStateQty(index, delta)}
                        />
                      );
                    })
                  )}
                </View>
              </View>
            )}
          </ScrollView>
          {keyboardVisible ? (
            <View style={styles.keyboardCommit}>
              <Button label="Done editing" tone="secondary" onPress={() => Keyboard.dismiss()} />
            </View>
          ) : hasStateChanges && sentItems.length > 0 && (canShift || canBill) ? (
            <View style={styles.checkCommit}>
              <View style={styles.billAmountRow}>
                <Text style={styles.muted}>Edited items</Text>
                <Text style={styles.totalText}>₹{formatRupees(stateTotal)}</Text>
              </View>
              {isBilledState || hasStateReduction ? (
                <Text style={styles.dangerText}>
                  {stateItems.every((item) => !item.quantity) ? "Saving frees this table. " : ""}Manager PIN required.
                </Text>
              ) : null}
              <View style={styles.sendButtonRow}>
                <Button label="Save" tone="secondary" style={styles.sendButton} disabled={sending} onPress={() => requestStateSave("save")} />
                <Button
                  label="Save and print"
                  tone="kitchen"
                  style={styles.sendButton}
                  disabled={sending}
                  onPress={() => requestStateSave("save_print")}
                />
              </View>
            </View>
          ) : null}
        </View>
      ) : null}

      <FormModal visible={transferOpen} transparent animationType="fade" onRequestClose={() => setTransferOpen(false)}>
        <View style={styles.popupBackdrop}>
          <View style={styles.popupCard}>
            <View style={styles.cardHeader}>
              <View style={styles.flexText}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>Move table or items</Text>
                <Text style={styles.muted}>From table {selectedTableName}</Text>
              </View>
              <Button label="Close" tone="secondary" onPress={() => setTransferOpen(false)} />
            </View>
            <ScrollView keyboardShouldPersistTaps="handled">
              {selectedTableId && sentItems.length > 0 && canShift ? (
                <TicketTransferSection
                  selectedTableId={selectedTableId}
                  sentItems={sentItems}
                  tables={tables}
                  floors={floors}
                  tableOrder={tableOrder}
                  sending={sending}
                  onShiftTable={onShiftTable}
                  onShiftItem={onShiftItem}
                />
              ) : <EmptyState title="Transfer unavailable" text="Check the current order and table permissions." compact />}
            </ScrollView>
          </View>
        </View>
      </FormModal>

      <ApprovalDialog
        visible={Boolean(stateApprovalMode)}
        title="Manager approval"
        destructive={stateItems.every((item) => !item.quantity)}
        description={`${stateItems.every((item) => !item.quantity)
          ? `Remove all items and free table ${selectedTableName}.`
          : `${isBilledState ? "Change the billed order" : "Reduce or remove sent items"} on table ${selectedTableName}.`} ${stateApprovalMode === "save" ? "No kitchen update will be sent." : "Send the changes to the kitchen."}`}
        confirmLabel={stateApprovalMode === "save_print" ? "Save and print" : "Save"}
        busy={sending}
        pin={approvalPin}
        reason={approvalReason}
        onPinChange={setApprovalPin}
        onReasonChange={setApprovalReason}
        onCancel={closeStateApproval}
        onConfirm={confirmStateSave}
      />
    </View>
  );
}

function TicketLine({
  name,
  unitPrice,
  quantity,
  note,
  punch,
  editingNote,
  onShowNote,
  onChangeNote,
  onChangeQty,
}: {
  name: string;
  unitPrice: number;
  quantity: number;
  note?: string | null;
  punch?: string | null;
  editingNote: boolean;
  onShowNote: () => void;
  onChangeNote: (value: string) => void;
  onChangeQty: (delta: number) => void;
}) {
  const styles = useAppStyles();
  const palette = usePalette();
  const inputColors = useInputColors();
  const showNote = Boolean(note?.trim() || editingNote);
  return (
    <View style={styles.ticketLine}>
      <View style={styles.ticketText}>
        <Text style={[styles.ticketName, !quantity && styles.removedName]}>{name}</Text>
        {punch ? <Text style={styles.smallMuted}>{punch}</Text> : null}
        <Text style={[styles.ticketAmount, !quantity && styles.dangerText]}>
          {quantity ? `₹${formatRupees(unitPrice * quantity)}` : "Will be removed"}
        </Text>
      </View>
      <View style={styles.ticketControls}>
        {!showNote ? (
          <Pressable accessibilityLabel={`Add note to ${name}`} style={styles.itemNoteButton} onPress={onShowNote}>
            <StickyNote size={19} color={palette.tealInk} />
          </Pressable>
        ) : null}
        <View style={styles.qtyControls}>
          <Pressable
            accessibilityLabel={`Decrease ${name} quantity`}
            disabled={!quantity}
            style={[styles.qtyButton, !quantity && styles.buttonDisabled]}
            onPress={() => onChangeQty(-1)}
          >
            <Minus size={18} color={palette.tealInk} />
          </Pressable>
          <Text style={styles.qtyValue}>{quantity}</Text>
          <Pressable accessibilityLabel={`Increase ${name} quantity`} style={styles.qtyButton} onPress={() => onChangeQty(1)}>
            <Plus size={18} color={palette.tealInk} />
          </Pressable>
        </View>
      </View>
      {showNote ? (
        <TextInput
          accessibilityLabel={`Note for ${name}`}
          {...inputColors}
          style={[styles.input, styles.itemNoteInput]}
          value={note ?? ""}
          onChangeText={onChangeNote}
          maxLength={500}
          placeholder="Kitchen note"
          returnKeyType="done"
          autoFocus={editingNote && !note}
        />
      ) : null}
    </View>
  );
}

export { TicketScreen };
