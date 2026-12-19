import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, ScrollView, Text, TextInput, View } from "react-native";
import { ChevronRight, Clock3, RefreshCw, Search, ShoppingBag, X } from "lucide-react-native";
import {
  compareActiveDeliveries, deliveryActionLabel, deliveryProviderNames, deliveryProviders, deliveryStageNames,
  formatPosDateTime, paymentLabels,
  type DeliveryAction, type DeliveryOrder, type DeliveryProvider, type DeliveryStage,
} from "@gaurav-pos/shared";
import { useDeliveryInbox } from "../hooks/use-delivery-inbox";
import type { HubClient } from "../lib/hub-client";
import { formatRupees } from "../lib/mobile-format";
import { useAppStyles, useInputColors, usePalette } from "../styles/app-styles";
import type { Palette } from "../styles/app-style-tokens";
import { useDeliveryStyles } from "../styles/delivery-styles";
import { FormModal } from "./form-modal";
import { Pressable } from "./pressable";
import { Button } from "./ui-primitives";

type ProviderFilter = DeliveryProvider | "all";
const providers = ["all", ...deliveryProviders] as const;
const isHistory = ({ stage }: DeliveryOrder) => stage === "picked_up" || stage === "completed" || stage === "cancelled";
const channelColor = (palette: Palette) => ({ all: palette.tealInk, swiggy: palette.greenBold, zomato: palette.redInk });
/** [tint, ink] per stage; the ink also marks the timeline dot. */
const stageColor = (palette: Palette): Record<DeliveryStage, [string, string]> => ({
  new: [palette.greenSoft, palette.greenBold],
  preparing: [palette.blueBillSoft, palette.blueBillInk],
  ready: [palette.successSoft, palette.successInk],
  picked_up: [palette.tealSoft, palette.tealInk],
  completed: [palette.wash, palette.muted],
  cancelled: [palette.redSoft, palette.redInk],
});

function countLabel(label: string, total: number) {
  return `${label}, ${total} order${total === 1 ? "" : "s"}`;
}

function shortTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return "Time unavailable";
  return date.toLocaleString("en-IN", {
    ...(date.toDateString() === new Date().toDateString() ? {} : { day: "numeric", month: "short" }),
    hour: "numeric", minute: "2-digit", hour12: true,
  });
}

function OrderStatus({ order }: { order: DeliveryOrder }) {
  const palette = usePalette();
  const s = useDeliveryStyles();
  const [backgroundColor, color] = stageColor(palette)[order.stage];
  return (
    <View style={s.row}>
      <Text style={[s.provider, { color: channelColor(palette)[order.provider] }]}>{deliveryProviderNames[order.provider]}</Text>
      <Text style={[s.pill, { backgroundColor, color }]}>{deliveryStageNames[order.stage]}</Text>
    </View>
  );
}

function OrderRow({ order, onOpen }: { order: DeliveryOrder; onOpen: () => void }) {
  const styles = useAppStyles();
  const s = useDeliveryStyles();
  const palette = usePalette();
  const pickup = !isHistory(order) && order.pickupAt;
  const timeLabel = pickup ? "Pickup" : isHistory(order) ? "Updated" : "Placed";
  const timestamp = pickup || (isHistory(order) ? order.updatedAt : order.placedAt);
  const due = pickup && Date.parse(pickup) < Date.now();
  return (
    <Pressable style={s.card} onPress={onOpen} accessibilityHint="Opens details and available actions">
      <OrderStatus order={order} />
      <View style={s.row}>
        <Text style={[s.reference, styles.flexText]} numberOfLines={1}>#{order.reference}</Text>
        <Text style={s.amount}>₹{formatRupees(order.totalPaise)}</Text>
      </View>
      <Text style={s.summary} numberOfLines={2}>
        {order.customer ? <Text style={s.customer}>{order.customer} · </Text> : null}
        {order.items.map((item) => `${item.quantity}× ${item.name}`).join(", ")}
      </Text>
      {order.cancellationRequested ? <Text style={s.warning}>Cancellation requested</Text> : null}
      {order.possibleDuplicate ? <Text style={s.warning}>Check for a duplicate</Text> : null}
      <View style={[s.row, s.divider]}>
        <Clock3 size={15} color={due ? palette.greenBold : palette.muted} />
        <Text style={[s.meta, styles.flexText, due && s.due]}>{timeLabel} {shortTime(timestamp)}{due ? " · Due" : ""}</Text>
        <Text style={s.meta}>{order.source === "manual" ? "Manual" : paymentLabels[order.payment]}</Text>
        <ChevronRight size={16} color={palette.muted} />
      </View>
    </Pressable>
  );
}

export function DeliveryScreen({ client, revision }: { client: HubClient; revision: number }) {
  const styles = useAppStyles();
  const s = useDeliveryStyles();
  const palette = usePalette();
  const state = useDeliveryInbox(client, revision);
  const inputColors = useInputColors();
  const { inbox, refreshing, loadError, refresh } = state;
  const [history, setHistory] = useState(false);
  const [channel, setChannel] = useState<ProviderFilter>("all");
  const [orderId, setOrderId] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  useEffect(() => {
    setOrderId(null);
    setQuery("");
    setSearching(false);
  }, [client]);

  const orders = inbox?.orders ?? [];
  const section = orders.filter((order) => isHistory(order) === history);
  const count = (provider: ProviderFilter) => provider === "all" ? section.length : section.filter((order) => order.provider === provider).length;
  const selected = orderId ? orders.find((order) => order.id === orderId) : undefined;
  const term = query.trim().toLowerCase();
  const visible = section.filter((order) => (channel === "all" || order.provider === channel)
    && (!term || [`#${order.reference}`, order.customer, ...order.items.map((item) => item.name)]
      .some((value) => value?.toLowerCase().includes(term))));
  if (!history) visible.sort(compareActiveDeliveries);
  const staging = inbox?.environment === "staging" && (Boolean(inbox.connected.length) || orders.some((order) => order.source === "urbanpiper"));
  const needsSetup = inbox && (channel === "all" ? !inbox.connected.length : !inbox.connected.includes(channel));
  const connected = inbox?.connected.map((provider) => deliveryProviderNames[provider]).join(" and ");

  if (!inbox) return (
    <View style={s.center}>
      {loadError ? (
        <>
          <Text style={styles.title}>Delivery unavailable</Text>
          <Text style={s.centeredCopy} accessibilityRole="alert">{loadError}</Text>
          <Button label="Try again" busy={refreshing} onPress={() => void refresh()} />
        </>
      ) : <ActivityIndicator color={palette.tealInk} accessibilityLabel="Loading delivery orders" />}
    </View>
  );

  return (
    <View style={s.screen} accessibilityLabel="Delivery orders">
      <View style={s.row}>
        {searching ? (
          <View style={[s.row, s.searchBox]}>
            <Search size={17} color={palette.muted} />
            <TextInput autoFocus style={s.input} accessibilityLabel="Find delivery orders" autoCorrect={false}
              placeholder="Order, name or dish" {...inputColors} value={query} onChangeText={setQuery} />
            <Pressable accessibilityLabel="Close search" style={s.icon} onPress={() => { setSearching(false); setQuery(""); }}>
              <X size={20} color={palette.ink} />
            </Pressable>
          </View>
        ) : (
          <>
            <View style={s.tabs} accessibilityRole="tablist">
              {[false, true].map((isPast) => {
                const title = isPast ? "History" : "Active";
                const total = orders.filter(order => isHistory(order) === isPast && (channel === "all" || order.provider === channel)).length;
                return (
                  <Pressable key={title} accessibilityRole="tab" accessibilityState={{ selected: history === isPast }}
                    accessibilityLabel={countLabel(title, total)} style={[s.tab, history === isPast && s.selectedTab]} onPress={() => setHistory(isPast)}>
                    <Text style={[s.tabText, history === isPast && s.selectedTabText]}>{title} {total}{isPast && channel === "all" && inbox.historyTruncated ? "+" : ""}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Pressable accessibilityLabel="Search deliveries" style={s.icon} onPress={() => setSearching(true)}>
              <Search size={20} color={palette.inkSoft} />
            </Pressable>
          </>
        )}
        <Pressable accessibilityLabel="Refresh deliveries" style={s.icon} disabled={refreshing || !!state.saving} onPress={() => void refresh()}>
          {refreshing ? <ActivityIndicator size="small" color={palette.tealInk} /> : <RefreshCw size={18} color={palette.inkSoft} />}
        </Pressable>
      </View>
      <View style={s.providers}>
        {providers.map((provider) => {
          const label = provider === "all" ? "All" : deliveryProviderNames[provider];
          const active = provider === channel;
          const total = count(provider);
          return (
            <Pressable key={provider} style={[s.filter, provider === "all" && s.all, active && s.chosen]}
              accessibilityLabel={countLabel(label, total)} accessibilityState={{ selected: active }} onPress={() => setChannel(provider)}>
              <Text style={[s.filterLabel, { color: active ? palette.inverseText : channelColor(palette)[provider] }]}>{label}</Text>
              <Text style={[s.count, active && s.chosenCount]}>{total}</Text>
            </Pressable>
          );
        })}
      </View>
      {loadError ? <Text accessibilityRole="alert" style={s.warning}>Showing previous results. {loadError}</Text> : null}
      {staging ? <Text style={s.warning}>Test environment · Partner orders are for practice.</Text> : null}
      {inbox.issue ? <Text style={s.warning} accessibilityRole="alert">Hub couldn’t process a partner {inbox.issue.kind === "order" ? "order" : "status update"}. Check the partner apps.</Text> : null}
      <FlatList
        key={`${channel}-${history}`}
        style={styles.flexText}
        data={visible}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        keyExtractor={(order) => order.id}
        refreshing={refreshing}
        onRefresh={() => void refresh()}
        contentContainerStyle={s.list}
        renderItem={({ item }) => <OrderRow order={item} onOpen={() => { state.clearActionError(); setOrderId(item.id); }} />}
        ListEmptyComponent={
          <View style={s.empty}>
            <View style={s.emptyIcon}><ShoppingBag size={25} color={palette.tealInk} /></View>
            <Text style={styles.title}>{term ? "No matches" : history ? "No past orders" : "No active orders"}</Text>
            <Text style={s.centeredCopy}>{term ? "Try another order number, name or dish."
              : history ? "Picked up, completed and cancelled orders appear here."
              : needsSetup ? "Add orders manually or connect Swiggy and Zomato in the Hub’s Delivery section."
              : `New orders from ${channel === "all" ? connected : deliveryProviderNames[channel]} will appear here.`}</Text>
          </View>
        }
        ListFooterComponent={history && inbox.historyTruncated ? <Text style={s.centeredCopy}>Showing recent delivery history only.</Text> : null}
      />
      {selected && <OrderSheet key={selected.id} order={selected} state={state} onClose={() => setOrderId(null)} />}
    </View>
  );
}

function OrderSheet({ order, state, onClose }: {
  order: DeliveryOrder; state: ReturnType<typeof useDeliveryInbox>; onClose: () => void;
}) {
  const styles = useAppStyles();
  const s = useDeliveryStyles();
  const palette = usePalette();
  const { saving, loadError, actionError, change } = state;
  const [confirm, setConfirm] = useState<DeliveryAction | null>(null);
  const manual = order.source === "manual";
  const provider = deliveryProviderNames[order.provider];
  const isTest = !manual && state.inbox?.environment === "staging";
  const close = () => { if (!saving) onClose(); };
  const label = (stage: DeliveryAction) => deliveryActionLabel(order, stage);
  const action = confirm && order.actions.includes(confirm) ? confirm : null;
  useEffect(() => { setConfirm(null); }, [order.stage, order.cancellationRequested]);

  return (
    <FormModal visible transparent animationType="slide" onRequestClose={close}>
      <View style={s.modal}>
        <Pressable accessibilityLabel="Dismiss order" disabled={!!saving} onPress={close} style={s.scrim} />
        <View style={s.sheet}>
          <View style={[s.row, s.sheetHeading]}>
            <View style={styles.flexText}>
              <OrderStatus order={order} />
              <Text selectable accessibilityRole="header" style={s.reference}>#{order.reference}</Text>
            </View>
            <Pressable accessibilityLabel="Close delivery order" style={s.icon} disabled={!!saving} onPress={close}>
              <X size={22} color={palette.ink} />
            </Pressable>
          </View>
          <ScrollView style={s.scroll} contentContainerStyle={s.body}>
            {order.possibleDuplicate ? <Text style={s.warning}>A manual entry and a live order share this reference. Check both before preparing food.</Text> : null}
            {order.customer ? <Text style={styles.title}>{order.customer}</Text> : null}
            <View style={s.schedule}>
              <Text style={s.meta}>Placed {formatPosDateTime(order.placedAt)}</Text>
              {order.pickupAt ? <Text style={s.pickup}>Pickup {formatPosDateTime(order.pickupAt)}</Text> : null}
            </View>
            {order.instructions ? <Text style={s.warning}>{order.instructions}</Text> : null}
            <View>
              {order.items.map((item, index) => (
                <View key={index} style={s.lineItem}>
                  <Text style={s.quantity}>{item.quantity}×</Text>
                  <View style={styles.flexText}>
                    <Text style={s.itemTitle}>{item.name}</Text>
                    {item.options?.length ? <Text style={styles.muted}>{item.options.join(" · ")}</Text> : null}
                    {item.note ? <Text style={s.note}>{item.note}</Text> : null}
                  </View>
                  {item.totalPaise !== undefined ? <Text style={s.price}>₹{formatRupees(item.totalPaise)}</Text> : null}
                </View>
              ))}
            </View>
            <View style={s.row}>
              <View style={styles.flexText}>
                <Text style={s.itemTitle}>Order total</Text>
                <Text style={s.meta}>{paymentLabels[order.payment]}</Text>
              </View>
              <Text style={s.amount}>₹{formatRupees(order.totalPaise)}</Text>
            </View>
            {!!order.changes.length && (
              <View style={[s.timeline, s.divider]}>
                <Text style={s.itemTitle}>Order timeline</Text>
                {order.changes.map((event, index) => (
                  <View key={index} style={s.row}>
                    <View style={[s.milestone, { backgroundColor: stageColor(palette)[event.stage][1] }]} />
                    <Text style={[s.summary, styles.flexText]}>{deliveryStageNames[event.stage]}</Text>
                    <Text style={s.meta}>{shortTime(event.at)}</Text>
                  </View>
                ))}
              </View>
            )}
          </ScrollView>
          <View style={s.footer}>
            {loadError ? <Text style={s.warning} accessibilityRole="alert">Refresh the delivery list before making changes.</Text>
              : order.cancellationRequested ? <Text style={s.warning} accessibilityRole="alert">Cancellation requested. Check the {provider} partner app.</Text>
              : (
                <>
                  {manual ? <Text style={s.meta}>Manual entry · Changes stay in Hub. Update {provider} separately.</Text>
                    : isTest ? <Text style={s.warning}>Test order · Changes go to staging.</Text>
                      : !order.actions.length && !isHistory(order) ? <Text style={s.meta}>Follow this order in the {provider} partner app.</Text> : null}
                  {actionError ? <Text style={styles.dangerText} accessibilityRole="alert">{actionError}</Text> : null}
                  {action ? (
                    <>
                      <Text style={s.itemTitle}>{label(action)} {manual ? "in Hub" : isTest ? "in staging" : `on ${provider}`}?</Text>
                      <View style={s.row}>
                        <Button label="Go back" tone="secondary" style={s.action} onPress={() => setConfirm(null)} />
                        <Button label="Confirm" tone={action === "cancelled" ? "danger" : "primary"} style={s.action}
                          onPress={() => { setConfirm(null); void change(order, action); }} />
                      </View>
                    </>
                  ) : (
                    <View style={s.actions}>
                      {order.actions.map((stage) => (
                        <Button key={stage} label={label(stage)} tone={stage === "cancelled" ? "danger" : "primary"} style={s.action}
                          disabled={!!saving} busy={saving === stage} onPress={() => {
                            state.clearActionError();
                            if (!manual || stage === "cancelled") setConfirm(stage);
                            else void change(order, stage);
                          }} />
                      ))}
                    </View>
                  )}
                </>
              )}
          </View>
        </View>
      </View>
    </FormModal>
  );
}
