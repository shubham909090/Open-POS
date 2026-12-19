import { useEffect, useState } from "react";
import { ActivityIndicator, Text, TextInput, useWindowDimensions, View } from "react-native";
import { Search, X } from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getTableDisplayState, tableDisplayLabel } from "@gaurav-pos/shared";

import type { HubBootstrap } from "../lib/hub-client";
import { filterTablesForSearch, groupTablesByFloor, type TableOrder } from "../lib/table-flow";
import { useAppStyles, useInputColors, usePalette } from "../styles/app-styles";
import { EmptyState } from "./app-shell";
import { tableElapsed } from "../lib/table-presentation";
import { formatRupees } from "../lib/mobile-format";
import { Pressable } from "./pressable";

const TABLE_ORDER_KEY = "gaurav-pos:table-order";
const TABLE_GRID_GAP = 8;
const TABLE_FILTERS = [
  ["all", "All"],
  ["free", "Free"],
  ["running", "Running"],
  ["bill_printed", "Billed"],
  ["needs_attention", "Check"],
] as const;
type TableFilter = (typeof TABLE_FILTERS)[number][0];

/** Per-phone table order. Name is the default; Custom keeps the positions set on the hub. */
export function useTableOrderPreference() {
  const [order, setOrderState] = useState<TableOrder>("name");
  useEffect(() => {
    void AsyncStorage.getItem(TABLE_ORDER_KEY).then((stored) => {
      if (stored === "custom") setOrderState("custom");
    });
  }, []);
  const setOrder = (next: TableOrder) => {
    setOrderState(next);
    void AsyncStorage.setItem(TABLE_ORDER_KEY, next);
  };
  return { tableOrder: order, setTableOrder: setOrder };
}

export function TableOrderToggle({ order, onChange }: { order: TableOrder; onChange: (order: TableOrder) => void }) {
  const styles = useAppStyles();
  return (
    <View style={styles.orderSegmented} accessibilityRole="radiogroup" accessibilityLabel="Table order">
      {(["name", "custom"] as const).map((entry) => (
        <Pressable
          key={entry}
          accessibilityRole="radio"
          accessibilityState={{ selected: order === entry }}
          style={[styles.orderSegment, order === entry && styles.orderSegmentActive]}
          onPress={() => onChange(entry)}
        >
          <Text style={[styles.orderSegmentText, order === entry && styles.orderSegmentTextActive]}>{entry === "name" ? "Name" : "Custom"}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function TablePicker({
  activeTables,
  floors,
  selectedTableId,
  loading,
  tableOrder,
  onTableOrderChange,
  onSelectTable,
}: {
  activeTables: HubBootstrap["tables"];
  floors: HubBootstrap["floors"];
  selectedTableId: string | null;
  loading: boolean;
  tableOrder: TableOrder;
  onTableOrderChange: (order: TableOrder) => void;
  onSelectTable: (tableId: string) => void;
}) {
  const styles = useAppStyles();
  const palette = usePalette();
  const inputColors = useInputColors();
  const [gridWidth, setGridWidth] = useState(0);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<TableFilter>("all");
  const { fontScale, width } = useWindowDimensions();
  const counts = { all: activeTables.length, free: 0, running: 0, bill_printed: 0, needs_attention: 0, disabled: 0 };
  for (const table of activeTables) counts[getTableDisplayState(table)]++;
  const visible = filterTablesForSearch(activeTables, query).filter((table) => filter === "all" || getTableDisplayState(table) === filter);
  const floorGroups = groupTablesByFloor(visible, floors, tableOrder);
  const showSearch = activeTables.length > 1 || Boolean(query);
  // Keep the name and amount on separate lines so neither is crowded off a small tile.
  const availableWidth = gridWidth || width - 32;
  const stackTools = showSearch && availableWidth < 310 * fontScale;
  const columns = Math.max(1, Math.min(8, Math.floor((availableWidth + TABLE_GRID_GAP) / (100 * Math.max(1, fontScale) + TABLE_GRID_GAP))));
  const tileWidth = Math.floor((availableWidth - TABLE_GRID_GAP * (columns - 1)) / columns);
  return (
    <View style={styles.tableSection} onLayout={(event) => setGridWidth(event.nativeEvent.layout.width)}>
      {activeTables.length > 0 ? (
        <View style={styles.tableFilters} accessibilityRole="radiogroup" accessibilityLabel="Table status">
          {TABLE_FILTERS.map(([key, label]) => {
            if (key === "needs_attention" && !counts[key] && filter !== key) return null;
            const selected = key === filter;
            const color =
              key === "running"
                ? palette.greenInk
                : key === "bill_printed"
                  ? palette.blueBillInk
                  : key === "needs_attention"
                    ? palette.redInk
                    : key === "free"
                      ? palette.tealInk
                      : palette.ink;
            return (
              <Pressable
                key={key}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={`${label} tables, ${counts[key]}`}
                onPress={() => setFilter(key)}
                style={[styles.tableFilter, selected && styles.tableFilterActive]}
              >
                <Text style={[styles.tableCount, { color: selected ? palette.inverseText : color }]}>{counts[key]}</Text>
                <Text style={[styles.tableFilterLabel, selected && styles.tableFilterLabelActive]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {showSearch || loading ? (
        <View style={[styles.cardHeader, stackTools && styles.tableHeaderStack]}>
          {showSearch ? (
            <View style={[styles.menuSearch, stackTools && styles.tableWideSearch]}>
              <Search size={17} color={palette.muted} />
              <TextInput
                accessibilityLabel="Find table or floor"
                placeholder="Table or floor"
                autoCorrect={false}
                {...inputColors}
                style={styles.menuSearchInput}
                value={query}
                onChangeText={setQuery}
                returnKeyType="search"
              />
              {query ? (
                <Pressable accessibilityLabel="Clear table search" style={styles.searchClear} onPress={() => setQuery("")}>
                  <X size={17} color={palette.muted} />
                </Pressable>
              ) : null}
            </View>
          ) : null}
          {loading && !activeTables.length ? <Text style={styles.muted} accessibilityLiveRegion="polite">Loading tables…</Text> : null}
          {loading ? <ActivityIndicator color={palette.tealInk} accessibilityLabel="Refreshing tables" /> : null}
          {activeTables.length > 1 ? <TableOrderToggle order={tableOrder} onChange={onTableOrderChange} /> : null}
        </View>
      ) : null}
      {activeTables.length === 0 ? (
        loading ? null : (
          <EmptyState title="No tables yet" text="Add tables on the hub." />
        )
      ) : visible.length === 0 ? (
        <Pressable
          style={styles.secondaryButton}
          onPress={() => {
            setFilter("all");
            setQuery("");
          }}
        >
          <Text style={styles.secondaryButtonText}>No matches · Show all tables</Text>
        </Pressable>
      ) : (
        <View style={styles.floorTableStack}>
          {floorGroups.map((group) => (
            <View key={group.floorId} style={styles.floorTableGroup}>
              {floors.length > 1 || floorGroups.length > 1 ? (
                <View style={styles.floorTableHeader}>
                  <Text style={styles.floorName}>{group.floorName}</Text>
                  <Text style={styles.floorCount}>
                    {group.tables.length} {group.tables.length === 1 ? "table" : "tables"}
                  </Text>
                </View>
              ) : null}
              <View style={styles.tableGrid}>
                {group.tables.map((table) => (
                  <TableTile
                    key={table.id}
                    table={table}
                    width={tileWidth}
                    selected={table.id === selectedTableId}
                    onSelectTable={onSelectTable}
                  />
                ))}
              </View>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function TableTile({
  table,
  width,
  selected,
  onSelectTable,
}: {
  table: HubBootstrap["tables"][number];
  width: number;
  selected: boolean;
  onSelectTable: (tableId: string) => void;
}) {
  const styles = useAppStyles();
  const state = getTableDisplayState(table);
  const elapsed = tableElapsed(table);
  const live = state !== "free";
  const amount = live && typeof table.current_order_total_paise === "number" ? table.current_order_total_paise : null;
  const longRunning = state === "running" && tableMinutesOpen(table) >= LONG_RUNNING_TABLE_MINUTES;
  const stateLabel = tableDisplayLabel(state);
  const label = [`Table ${table.name}`, table.floor_name, stateLabel, elapsed, amount !== null ? `₹${formatRupees(amount)}` : null]
    .filter(Boolean)
    .join(", ");
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={[
        styles.tableTile,
        { width },
        state === "running" && styles.busyTable,
        state === "bill_printed" && styles.billedTable,
        state === "needs_attention" && styles.attentionTable,
        selected && styles.selectedTable,
      ]}
      onPress={() => onSelectTable(table.id)}
    >
      <Text style={styles.tableName} numberOfLines={2}>
        {table.name}
      </Text>
      <View style={styles.tableMetrics}>
        <Text
          style={[
            styles.tableStatus,
            state === "running" && styles.tableStatusBusy,
            state === "bill_printed" && styles.tableStatusBilled,
            state === "needs_attention" && styles.tableAttention,
          ]}
        >
          {stateLabel}
        </Text>
        {elapsed ? <Text style={[styles.tableElapsed, longRunning && styles.tableElapsedLong]}>{elapsed}</Text> : null}
      </View>
      {amount !== null ? <Text style={styles.tableAmount}>₹{formatRupees(amount)}</Text> : null}
    </Pressable>
  );
}

/** A running table older than this shows a red timer so forgotten checks stand out (matches the hub). */
const LONG_RUNNING_TABLE_MINUTES = 180;

function tableMinutesOpen(table: HubBootstrap["tables"][number]): number {
  if (!table.occupied_at) return 0;
  const start = new Date(table.occupied_at).getTime();
  return Number.isFinite(start) ? Math.max(0, Math.floor((Date.now() - start) / 60_000)) : 0;
}

export { TablePicker };
