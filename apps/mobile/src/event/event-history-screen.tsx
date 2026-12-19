import { useMemo, useState } from "react";
import { Alert, FlatList, Text, View } from "react-native";
import { ChevronDown, ChevronUp, Printer, ReceiptText } from "lucide-react-native";
import { Pressable } from "../components/pressable";
import { Button } from "../components/ui-primitives";
import { usePalette } from "../styles/theme";
import { summariseItemSales } from "./event-export";
import { eventDayKey, eventDayLabel, formatEventAmount, formatEventTime } from "./event-format";
import { EventSearch } from "./event-search";
import { useEventStyles } from "./event-styles";
import { lineTotalPaise, type EventBill } from "./event-types";

type Row =
  | { kind: "day"; key: string; label: string; count: number; totalPaise: number }
  | { kind: "bill"; key: string; bill: EventBill; first: boolean; last: boolean };

export function EventHistoryScreen({
  bills,
  busyBillIds,
  exporting,
  notice,
  onReprint,
  onDelete,
  onExport,
}: {
  bills: EventBill[];
  busyBillIds: ReadonlySet<string>;
  exporting: boolean;
  notice: React.ReactNode;
  onReprint: (bill: EventBill) => void;
  onDelete: (bill: EventBill) => Promise<boolean>;
  onExport: () => void;
}) {
  const ev = useEventStyles();
  const palette = usePalette();
  const [search, setSearch] = useState("");
  const [unprintedOnly, setUnprintedOnly] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [itemsOpen, setItemsOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const remove = async (bill: EventBill) => {
    if (deletingId || busyBillIds.has(bill.id)) return;
    setDeletingId(bill.id);
    try {
      if (await onDelete(bill)) setOpenId((current) => current === bill.id ? null : current);
    } finally {
      setDeletingId(null);
    }
  };
  const query = search.trim().toLowerCase();
  const filtered = useMemo(() => bills.filter((bill) => {
    if (unprintedOnly && bill.printCount > 0) return false;
    return !query || bill.code.toLowerCase().includes(query) || bill.customerName.toLowerCase().includes(query) || String(bill.number) === query;
  }), [bills, query, unprintedOnly]);
  const todayKey = eventDayKey(Date.now());
  const { todayCount, todayPaise, totalPaise, unprinted, printCount } = useMemo(() => {
    const totals = { todayCount: 0, todayPaise: 0, totalPaise: 0, unprinted: 0, printCount: 0 };
    for (const bill of bills) {
      totals.totalPaise += bill.totalPaise;
      if (!bill.printCount) totals.unprinted += 1;
      else totals.printCount += bill.printCount;
      if (eventDayKey(bill.createdAt) === todayKey) {
        totals.todayCount += 1;
        totals.todayPaise += bill.totalPaise;
      }
    }
    return totals;
  }, [bills, todayKey]);
  const itemSales = useMemo(() => (itemsOpen ? summariseItemSales(bills) : []), [bills, itemsOpen]);

  const rows = useMemo(() => {
    const result: Row[] = [];
    let current: Extract<Row, { kind: "day" }> | null = null;
    filtered.forEach((bill, index) => {
      const day = eventDayKey(bill.createdAt);
      if (!current || current.key !== `day-${day}`) {
        if (result.length) { const previous = result[result.length - 1]; if (previous?.kind === "bill") previous.last = true; }
        current = { kind: "day", key: `day-${day}`, label: eventDayLabel(bill.createdAt), count: 0, totalPaise: 0 };
        result.push(current);
        result.push({ kind: "bill", key: bill.id, bill, first: true, last: false });
      } else {
        result.push({ kind: "bill", key: bill.id, bill, first: false, last: false });
      }
      current.count += 1;
      current.totalPaise += bill.totalPaise;
      if (index === filtered.length - 1) { const last = result[result.length - 1]; if (last?.kind === "bill") last.last = true; }
    });
    return result;
  }, [filtered]);

  const header = (
    <View style={{ gap: 12 }}>
      {notice}
      <View style={ev.card}>
        <View style={ev.statRow}>
          <View style={ev.stat}>
            <Text style={ev.small}>Today</Text>
            <Text style={[ev.statValue, ev.statCurrent]}>₹{formatEventAmount(todayPaise)}</Text>
            <Text style={ev.small}>{todayCount} bill{todayCount === 1 ? "" : "s"}</Text>
          </View>
          <View style={ev.stat}>
            <Text style={ev.small}>All saved</Text>
            <Text style={ev.statValue}>₹{formatEventAmount(totalPaise)}</Text>
            <Text style={ev.small}>{bills.length} bill{bills.length === 1 ? "" : "s"}</Text>
          </View>
        </View>
        {bills.length > 0 ? (
          <View style={ev.row}>
            <Printer size={16} color={palette.tealInk} />
            <Text style={[ev.small, ev.flex]}>{printCount} receipt{printCount === 1 ? "" : "s"} sent for {bills.length - unprinted} of {bills.length} bills</Text>
          </View>
        ) : null}
        <View style={ev.row}>
          <Button label={itemsOpen ? "Hide items sold" : "Items sold"} tone="secondary" onPress={() => setItemsOpen((value) => !value)} disabled={bills.length === 0} style={ev.half} />
          <Button label="Share all (CSV)" tone="secondary" onPress={onExport} busy={exporting} disabled={bills.length === 0} style={ev.half} />
        </View>
        {itemsOpen ? (
          <View style={{ gap: 2 }}>
            <Text style={ev.sectionLabel}>Items sold across all saved bills</Text>
            {itemSales.map((row) => (
              <View key={row.name} style={ev.billDetailLine}>
                <Text style={ev.billDetailName} numberOfLines={1}>{row.name}</Text>
                <Text style={ev.billDetailQty}>×{row.quantity}</Text>
                <Text style={ev.billDetailAmount}>₹{formatEventAmount(row.amountPaise)}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
      {bills.length > 0 ? (
        <>
          <EventSearch label="Search bills" value={search} onChange={setSearch} placeholder="Bill number or customer" />
          <View style={ev.segment} accessibilityRole="radiogroup">
            <Pressable accessibilityRole="radio" accessibilityState={{ checked: !unprintedOnly }} onPress={() => setUnprintedOnly(false)} style={[ev.segmentOption, !unprintedOnly && ev.segmentOptionActive]}>
              <Text style={[ev.segmentText, !unprintedOnly && ev.segmentTextActive]}>All · {bills.length}</Text>
            </Pressable>
            <Pressable accessibilityRole="radio" accessibilityState={{ checked: unprintedOnly }} onPress={() => setUnprintedOnly(true)} style={[ev.segmentOption, unprintedOnly && ev.segmentOptionActive]}>
              <Text style={[ev.segmentText, unprintedOnly && ev.segmentTextActive]}>Unprinted · {unprinted}</Text>
            </Pressable>
          </View>
        </>
      ) : null}
      {bills.length === 0 ? (
        <View style={ev.card}>
          <ReceiptText size={23} color={palette.tealInk} />
          <Text style={ev.cardTitle}>No bills yet</Text>
          <Text style={ev.muted}>Bills you save show up here. They stay on this phone until you delete them.</Text>
        </View>
      ) : filtered.length === 0 ? (
        <View style={ev.card}>
          <Text style={ev.muted} accessibilityLiveRegion="polite">{query ? `No bills match “${search}”.` : "No unprinted bills."}</Text>
          <Button label="Show all bills" tone="secondary" onPress={() => { setSearch(""); setUnprintedOnly(false); }} />
        </View>
      ) : null}
    </View>
  );

  return (
    <FlatList
      style={ev.screen}
      contentContainerStyle={[ev.content, { gap: 0 }]}
      data={rows}
      keyExtractor={(row) => row.key}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      ListHeaderComponent={header}
      initialNumToRender={20}
      renderItem={({ item: row }) => row.kind === "day" ? (
        <View style={ev.dayHeader}>
          <Text style={ev.sectionLabel}>{row.label}</Text>
          <Text style={ev.small}>{row.count} bill{row.count === 1 ? "" : "s"} · ₹{formatEventAmount(row.totalPaise)}</Text>
        </View>
      ) : (
        <BillRow
          row={row}
          open={openId === row.bill.id}
          busy={busyBillIds.has(row.bill.id)}
          deleting={deletingId === row.bill.id}
          deleteDisabled={Boolean(deletingId) || exporting}
          onToggle={() => setOpenId((value) => (value === row.bill.id ? null : row.bill.id))}
          onReprint={() => onReprint(row.bill)}
          onDelete={() => Alert.alert(`Delete bill ${row.bill.code}?`, `₹${formatEventAmount(row.bill.totalPaise)}${row.bill.customerName ? ` · ${row.bill.customerName}` : ""}. This cannot be undone.`, [
            { text: "Cancel", style: "cancel" },
            { text: "Delete", style: "destructive", onPress: () => void remove(row.bill) },
          ])}
        />
      )}
    />
  );
}

function BillRow({
  row,
  open,
  busy,
  deleting,
  deleteDisabled,
  onToggle,
  onReprint,
  onDelete,
}: {
  row: Extract<Row, { kind: "bill" }>;
  open: boolean;
  busy: boolean;
  deleting: boolean;
  deleteDisabled: boolean;
  onToggle: () => void;
  onReprint: () => void;
  onDelete: () => void;
}) {
  const ev = useEventStyles();
  const palette = usePalette();
  const { bill } = row;
  const count = bill.items.reduce((sum, item) => sum + item.quantity, 0);
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <View style={{
      backgroundColor: palette.paper,
      borderLeftWidth: 1,
      borderRightWidth: 1,
      borderColor: palette.line,
      borderTopWidth: 1,
      borderBottomWidth: row.last ? 1 : 0,
      borderTopLeftRadius: row.first ? 12 : 0,
      borderTopRightRadius: row.first ? 12 : 0,
      borderBottomLeftRadius: row.last ? 12 : 0,
      borderBottomRightRadius: row.last ? 12 : 0,
      overflow: "hidden",
    }}>
      <Pressable
        accessibilityLabel={`Bill ${bill.code}, ₹${formatEventAmount(bill.totalPaise)}, ${bill.printCount ? "printed" : "unprinted"}`}
        accessibilityState={{ expanded: open }}
        onPress={onToggle}
        style={[ev.listRow, ev.listRowFirst, open && ev.listRowActive]}
      >
        <View style={ev.flex}>
          <View style={ev.rowWrap}>
            <Text style={ev.billCode}>{bill.code}</Text>
            <Text style={ev.small}>{formatEventTime(bill.createdAt)}</Text>
          </View>
          <Text style={ev.small} numberOfLines={1}>{bill.customerName || "Walk-in"} · {count} item{count === 1 ? "" : "s"}</Text>
          <View style={ev.rowWrap}>
            <Printer size={13} color={bill.printCount ? palette.tealInk : palette.amberBold} />
            <Text style={[ev.badgeText, !bill.printCount && ev.noPrinterText]}>
              {busy ? "Printing…" : bill.printCount ? `Printed${bill.printCount > 1 ? ` ×${bill.printCount}` : ""}` : "Unprinted"}
            </Text>
          </View>
        </View>
        <Text style={ev.amount}>₹{formatEventAmount(bill.totalPaise)}</Text>
        <Chevron size={18} color={palette.muted} />
      </Pressable>
      {open ? (
        <View style={ev.billDetail}>
          {bill.eventName ? <Text style={[ev.sectionLabel, { paddingTop: 10 }]}>{bill.eventName}</Text> : null}
          {bill.items.map((item, index) => (
            <View key={`${item.name}-${index}`} style={ev.billDetailLine}>
              <View style={ev.flex}>
                <Text style={ev.itemName}>{item.name}</Text>
                {item.quantity > 1 ? <Text style={ev.small}>₹{formatEventAmount(item.pricePaise)} each</Text> : null}
              </View>
              <Text style={ev.billDetailQty}>×{item.quantity}</Text>
              <Text style={ev.billDetailAmount}>₹{formatEventAmount(lineTotalPaise(item))}</Text>
            </View>
          ))}
          <View style={[ev.row, { paddingTop: 6 }]}>
            <Button label="Delete" tone="danger" onPress={onDelete} disabled={busy || deleteDisabled} busy={deleting} style={{ paddingHorizontal: 16 }} />
            <View style={ev.flex} />
            <Button label={bill.printCount > 0 ? "Reprint" : "Print"} onPress={onReprint} busy={busy} disabled={deleting} style={{ paddingHorizontal: 22 }} />
          </View>
        </View>
      ) : null}
    </View>
  );
}
