import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { Clock3, Check, CookingPot } from "lucide-react-native";
import { Pressable } from "./pressable";
import type { HubBootstrap, KdsTicket } from "../lib/hub-client";
import { useAppStyles, usePalette } from "../styles/app-styles";
import { EmptyState } from "./app-shell";
import {
  kitchenItemPresentation,
  kitchenTicketAge,
  kitchenTicketNeedsAcknowledgment,
  kitchenTicketPresentation,
} from "./kitchen-ticket-presentation";

function KitchenScreen({
  units,
  selectedUnitId,
  tickets,
  loading,
  sending,
  onSelectUnit,
  onStatusChange,
}: {
  units: HubBootstrap["productionUnits"];
  selectedUnitId: string;
  tickets: KdsTicket[];
  loading: boolean;
  sending: boolean;
  onSelectUnit: (unitId: string) => void;
  onStatusChange: (kotId: string, status: "preparing" | "ready" | "served") => void;
}) {
  const styles = useAppStyles();
  const palette = usePalette();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const singleStation = units.length === 1 ? units[0]?.name : undefined;
  const heading = singleStation && singleStation.toLowerCase() !== "kitchen"
    ? singleStation
    : tickets.length ? `${tickets.length} active ticket${tickets.length === 1 ? "" : "s"}` : null;
  const { width, fontScale } = useWindowDimensions();
  // Kitchen screens are often tablets: lay tickets out in columns so a rush fits on screen.
  const [listWidth, setListWidth] = useState(0);
  const boardWidth = (listWidth || width - 32) / Math.max(fontScale, 1);
  const columns = boardWidth >= 900 ? 3 : boardWidth >= 600 ? 2 : 1;
  const queued = tickets.filter((ticket) => ticket.status === "queued").length;
  const preparing = tickets.filter((ticket) => ticket.status === "preparing").length;
  const ready = tickets.filter((ticket) => ticket.status === "ready").length;
  const ticketWidth = columns > 1 && listWidth > 0 ? Math.floor((listWidth - KOT_GRID_GAP * (columns - 1)) / columns) : undefined;
  const renderTicket = (ticket: KdsTicket) => {
    const kind = kitchenTicketPresentation(ticket.type);
    const acknowledgeOnly = kitchenTicketNeedsAcknowledgment(ticket.type, ticket.items);
    const age = kitchenTicketAge(ticket.created_at, now);
    const isReady = ticket.status === "ready";
    const isPreparing = ticket.status === "preparing";
    const served = ticket.status === "served";
    const statusText = acknowledgeOnly
      ? served
        ? "Acknowledged"
        : "Needs acknowledgment"
      : ticket.status.charAt(0).toUpperCase() + ticket.status.slice(1);
    return (
      <View
        key={ticket.id}
        style={[
          styles.kotCard,
          isReady && styles.kotCardReady,
          isPreparing && styles.kotCardPreparing,
          served && styles.kotCardServed,
          kind.cancellation && styles.kotCardCancellation,
        ]}
      >
        <View style={styles.kotHeader}>
          <Text style={styles.kotTable}>Table {ticket.table_name}</Text>
          {age ? (
            <View style={styles.kotAge}>
              <Clock3 size={15} color={palette.muted} />
              <Text style={styles.kotAgeText}>{age}</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.kotHeader}>
          <Text style={[styles.kotType, kind.cancellation && styles.kotRemovalText]}>
            KOT #{ticket.sequence} · {kind.label}
          </Text>
          <View
            style={[
              styles.kotStatusPill,
              isReady && styles.kotStatusReady,
              isPreparing && styles.kotStatusPreparing,
              acknowledgeOnly && styles.kotStatusReview,
            ]}
          >
            <Text
              style={[
                styles.kotStatusText,
                isReady && styles.kotStatusTextReady,
                isPreparing && styles.kotStatusTextPreparing,
                acknowledgeOnly && styles.kotRemovalText,
              ]}
            >
              {statusText}
            </Text>
          </View>
        </View>
        <View style={styles.kotItems}>
          {ticket.note ? <Text style={styles.kotNote}>Note: {ticket.note}</Text> : null}
          {ticket.items.map((item, index) => {
            const change = kitchenItemPresentation(item.quantity_delta, item.note_snapshot, ticket.type);
            const removing = change.kind === "remove";
            return (
              <View key={index} style={styles.kotItemRow}>
                <View style={styles.kotChangeQuantity}>
                  <Text style={[styles.kotQty, removing && styles.kotRemovalText]}>{change.quantity}</Text>
                  {change.kind !== "add" ? (
                    <Text style={[styles.kotChangeAction, removing && styles.kotRemovalText]}>{change.action}</Text>
                  ) : null}
                </View>
                <View style={styles.flexText}>
                  <Text style={[styles.kotItemName, removing && styles.kotRemovalText]}>{item.name_snapshot}</Text>
                  {item.note_snapshot ? <Text style={styles.kotItemNote}>{item.note_snapshot}</Text> : null}
                </View>
              </View>
            );
          })}
        </View>
        <View style={styles.kotActions}>
          {acknowledgeOnly ? (
            <Pressable
              accessibilityLabel={`Acknowledge ticket ${ticket.sequence}`}
              style={[styles.secondaryButton, styles.kotActionButton, (sending || served) && styles.buttonDisabled]}
              disabled={sending || served}
              onPress={() => onStatusChange(ticket.id, "served")}
            >
              <Text style={styles.secondaryButtonText}>Acknowledge</Text>
            </Pressable>
          ) : !served ? (
            <>
              {ticket.status === "queued" ? (
                <Pressable
                  style={[styles.secondaryButton, styles.kotActionButton, styles.kotStartButton, sending && styles.buttonDisabled]}
                  disabled={sending}
                  onPress={() => onStatusChange(ticket.id, "preparing")}
                >
                  <CookingPot size={18} color={palette.greenBold} />
                  <Text style={styles.kotStartButtonText}>Start</Text>
                </Pressable>
              ) : null}
              <Pressable
                style={[styles.primaryButton, styles.kotActionButton, !isReady && styles.kotReadyButton, sending && styles.buttonDisabled]}
                disabled={sending}
                onPress={() => onStatusChange(ticket.id, isReady ? "served" : "ready")}
              >
                <Check size={19} color={palette.inverseText} />
                <Text style={styles.primaryButtonText}>{isReady ? "Served" : "Ready"}</Text>
              </Pressable>
            </>
          ) : null}
        </View>
      </View>
    );
  };
  return (
    <View style={[styles.panel, styles.kitchenPanel]}>
      {heading || loading ? <View style={styles.cardHeader}>
        <View style={styles.flexText}>
          {heading ? <Text accessibilityRole="header" style={styles.kotStationName}>{heading}</Text> : null}
          {loading && !tickets.length ? <Text style={styles.muted} accessibilityLiveRegion="polite">Loading kitchen tickets…</Text> : null}
          {tickets.length ? (
            <View style={styles.kotCounts}>
              <Text style={styles.kotCount}>{queued} queued</Text>
              <Text style={[styles.kotCount, styles.kotStatusTextPreparing]}>{preparing} preparing</Text>
              <Text style={[styles.kotCount, styles.kotStatusTextReady]}>{ready} ready</Text>
            </View>
          ) : null}
        </View>
        {loading ? <ActivityIndicator color={palette.tealInk} accessibilityLabel="Refreshing kitchen tickets" /> : null}
      </View> : null}

      {units.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterChips}>
          {units.map((unit) => (
            <Pressable
              key={unit.id}
              accessibilityState={{ selected: selectedUnitId === unit.id }}
              style={[styles.filterChip, selectedUnitId === unit.id && styles.filterChipActive]}
              onPress={() => onSelectUnit(unit.id)}
            >
              <Text style={[styles.filterChipText, selectedUnitId === unit.id && styles.filterChipTextActive]}>{unit.name}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {loading && !tickets.length ? null : units.length === 0 ? (
        <EmptyState title="No kitchen screen enabled" text="Enable a kitchen screen on the hub." />
      ) : tickets.length === 0 ? (
        <EmptyState title="No active tickets" text="New KOTs appear here." />
      ) : (
        <View style={columns > 1 ? styles.kotGrid : styles.kotList} onLayout={(event) => setListWidth(event.nativeEvent.layout.width)}>
          {columns === 1 || !ticketWidth
            ? tickets.map(renderTicket)
            : ticketColumns(tickets, columns).map((column, index) => (
                <View key={index} style={[styles.kotList, { width: ticketWidth }]}>
                  {column.map(renderTicket)}
                </View>
              ))}
        </View>
      )}
    </View>
  );
}

/** Oldest first, dealt left to right, so each column stacks without holes under short tickets. */
function ticketColumns(tickets: KdsTicket[], count: number): KdsTicket[][] {
  const columns: KdsTicket[][] = Array.from({ length: count }, () => []);
  tickets.forEach((ticket, index) => columns[index % count]!.push(ticket));
  return columns;
}

/** Matches styles.kotGrid gap. */
const KOT_GRID_GAP = 10;

export { KitchenScreen };
