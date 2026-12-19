import { FormModal } from "./form-modal";
import { useEffect, useMemo, useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { Minus, Plus, Search, X } from "lucide-react-native";
import { Pressable } from "./pressable";
import { getTableDisplayState, isTransferTargetTable, tableDisplayLabel } from "@gaurav-pos/shared";

import type { HubBootstrap, HubOrder } from "../lib/hub-client";
import {
  clampTransferQuantity,
  filterTablesForSearch,
  groupTablesByFloor,
  normaliseTransferQuantityInput,
  stepTransferQuantity,
  type TableOrder,
} from "../lib/table-flow";
import { useAppStyles, useInputColors, usePalette } from "../styles/app-styles";
import { EmptyState } from "./app-shell";
import { Button } from "./ui-primitives";

function TicketTransferSection({
  selectedTableId,
  sentItems,
  tables,
  floors,
  tableOrder,
  sending,
  onShiftTable,
  onShiftItem,
}: {
  selectedTableId: string;
  sentItems: HubOrder["items"];
  tables: HubBootstrap["tables"];
  floors: HubBootstrap["floors"];
  tableOrder: TableOrder;
  sending: boolean;
  onShiftTable: (tableId: string) => void;
  onShiftItem: (orderItemId: string, quantity: number, toTableId: string) => void;
}) {
  const styles = useAppStyles();
  const palette = usePalette();
  const inputColors = useInputColors();
  const [mode, setMode] = useState<"full" | "items">("full");
  const [targetId, setTargetId] = useState("");
  const [itemShiftQty, setItemShiftQty] = useState<Record<string, string>>({});
  const [pickerOpen, setPickerOpen] = useState(false);
  const [targetSearch, setTargetSearch] = useState("");
  const shiftTargets = useMemo(
    () => tables.filter((table) => table.id !== selectedTableId && isTransferTargetTable(table)),
    [selectedTableId, tables],
  );
  const visibleShiftTargets = useMemo(() => filterTablesForSearch(shiftTargets, targetSearch), [shiftTargets, targetSearch]);
  const visibleShiftTargetGroups = useMemo(
    () => groupTablesByFloor(visibleShiftTargets, floors, tableOrder),
    [floors, tableOrder, visibleShiftTargets],
  );
  const target = shiftTargets.find((table) => table.id === targetId);
  const merging = target && (getTableDisplayState(target) === "running" || Boolean(target.current_order_id));

  useEffect(() => {
    if (targetId && !target) setTargetId("");
  }, [targetId, target]);

  if (!shiftTargets.length) {
    return <EmptyState title="No available table" text="Only free and running tables can accept a transfer." compact />;
  }

  return (
    <View style={styles.formStack}>
      <View style={styles.segmentedRow} accessibilityRole="tablist">
        {(["full", "items"] as const).map((value) => (
          <Pressable
            key={value}
            accessibilityRole="tab"
            accessibilityState={{ selected: mode === value }}
            disabled={sending}
            style={[styles.segmentButton, mode === value && styles.segmentButtonActive]}
            onPress={() => {
              if (mode !== value) {
                setMode(value);
                setTargetId("");
              }
            }}
          >
            <Text style={[styles.segmentText, mode === value && styles.segmentTextActive]}>
              {value === "full" ? "Whole table" : "Selected items"}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.shiftActionCard}>
        <View style={styles.cardHeader}>
          <View style={styles.flexText}>
            <Text style={styles.inputLabel}>Destination</Text>
            <Text style={styles.actionTitle}>{target ? `${target.name} · ${target.floor_name}` : "Not selected"}</Text>
          </View>
          <Button
            label={target ? "Change" : "Choose table"}
            tone="secondary"
            disabled={sending}
            onPress={() => {
              setTargetSearch("");
              setPickerOpen(true);
            }}
          />
        </View>
        {merging ? (
          <Text style={styles.transferNotice} accessibilityLiveRegion="polite">
            {mode === "full" ? "All sent items" : "Moved items"} will join the running order on {target.name}.
          </Text>
        ) : null}
      </View>

      {mode === "full" ? (
        <Button
          label={sending ? "Moving…" : merging ? "Merge orders" : "Transfer table"}
          disabled={!target || sending}
          onPress={() => target && onShiftTable(target.id)}
        />
      ) : (
        sentItems.map((item) => {
          const quantity = clampTransferQuantity(itemShiftQty[item.id], item.quantity);
          const step = (delta: number) =>
            setItemShiftQty((current) => ({
              ...current,
              [item.id]: stepTransferQuantity(current[item.id], delta, item.quantity),
            }));
          return (
            <View key={item.id} style={styles.itemShiftRow}>
              <View style={styles.cardHeader}>
                <Text style={[styles.sentName, styles.flexText]}>{item.name_snapshot}</Text>
                <Text style={styles.muted}>{item.quantity} sent</Text>
              </View>
              <View style={styles.itemShiftActions}>
                <View style={styles.transferQtyStepper}>
                  <Pressable
                    accessibilityLabel={`Move fewer ${item.name_snapshot}`}
                    style={[styles.transferQtyButton, quantity <= 1 && styles.buttonDisabled]}
                    disabled={quantity <= 1 || sending}
                    onPress={() => step(-1)}
                  >
                    <Minus size={18} color={palette.tealInk} />
                  </Pressable>
                  <TextInput
                    accessibilityLabel={`Transfer quantity of ${item.name_snapshot}`}
                    {...inputColors}
                    style={styles.shiftQtyInput}
                    value={itemShiftQty[item.id] === "" ? "" : String(quantity)}
                    onChangeText={(value) =>
                      setItemShiftQty((current) => ({ ...current, [item.id]: normaliseTransferQuantityInput(value, item.quantity) }))
                    }
                    keyboardType="number-pad"
                    editable={!sending}
                    selectTextOnFocus
                  />
                  <Pressable
                    accessibilityLabel={`Move more ${item.name_snapshot}`}
                    style={[styles.transferQtyButton, quantity >= item.quantity && styles.buttonDisabled]}
                    disabled={quantity >= item.quantity || sending}
                    onPress={() => step(1)}
                  >
                    <Plus size={18} color={palette.tealInk} />
                  </Pressable>
                </View>
                <Button
                  label={`Move ${quantity}`}
                  accessibilityLabel={`Move ${quantity} ${item.name_snapshot}`}
                  style={styles.itemShiftMove}
                  disabled={!target || sending || itemShiftQty[item.id] === "" || !quantity}
                  onPress={() => target && onShiftItem(item.id, quantity, target.id)}
                />
              </View>
            </View>
          );
        })
      )}

      <FormModal visible={pickerOpen} transparent animationType="fade" onRequestClose={() => setPickerOpen(false)}>
        <View style={styles.popupBackdrop}>
          <View style={styles.popupCard}>
            <View style={styles.cardHeader}>
              <View style={styles.flexText}>
                <Text accessibilityRole="header" style={styles.actionTitle}>{mode === "full" ? "Transfer table to" : "Transfer items to"}</Text>
                <Text style={styles.actionMeta} accessibilityLiveRegion="polite">{visibleShiftTargets.length} of {shiftTargets.length} available</Text>
              </View>
              <Button label="Close" tone="secondary" onPress={() => setPickerOpen(false)} />
            </View>
            <View style={styles.menuSearchRow}>
              <View style={styles.menuSearch}>
                <Search size={18} color={palette.muted} />
                <TextInput
                  accessibilityLabel="Search table or floor"
                  {...inputColors}
                  style={styles.menuSearchInput}
                  value={targetSearch}
                  onChangeText={setTargetSearch}
                  placeholder="Search table or floor"
                  autoCorrect={false}
                  returnKeyType="search"
                />
                {targetSearch ? (
                  <Pressable accessibilityLabel="Clear destination search" style={styles.searchClear} onPress={() => setTargetSearch("")}>
                    <X size={17} color={palette.muted} />
                  </Pressable>
                ) : null}
              </View>
            </View>
            <ScrollView style={styles.popupScroll} contentContainerStyle={styles.floorTableStack} keyboardShouldPersistTaps="always">
              {visibleShiftTargetGroups.length === 0 ? (
                <EmptyState title="No matching tables" text="Clear search or check active tables on the hub." compact />
              ) : (
                visibleShiftTargetGroups.map((group) => (
                  <View key={`picker-${group.floorId}`} style={styles.floorTableGroup}>
                    <View style={styles.floorTableHeader}>
                      <Text style={styles.floorName}>{group.floorName}</Text>
                      <Text style={styles.smallMuted}>{group.tables.length}</Text>
                    </View>
                    <View style={styles.targetPickerList}>
                      {group.tables.map((table) => {
                        const state = getTableDisplayState(table);
                        const selected = table.id === targetId;
                        return (
                          <Pressable
                            key={table.id}
                            accessibilityState={{ selected }}
                            accessibilityLabel={`Table ${table.name}, ${group.floorName}, ${tableDisplayLabel(state)}`}
                            style={[styles.targetPickerRow, state === "running" && styles.busyTable, selected && styles.shiftButtonActive]}
                            onPress={() => {
                              setTargetId(table.id);
                              setPickerOpen(false);
                            }}
                          >
                            <Text style={styles.shiftButtonText} numberOfLines={1}>
                              {table.name}
                            </Text>
                            <Text
                              style={[
                                styles.shiftButtonMeta,
                                state === "running" && styles.tableStatusBusy,
                                state === "bill_printed" && styles.tableStatusBilled,
                              ]}
                            >
                              {tableDisplayLabel(state)}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </FormModal>
    </View>
  );
}

export { TicketTransferSection };
