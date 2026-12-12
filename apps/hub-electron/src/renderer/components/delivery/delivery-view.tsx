import {
  compareActiveDeliveries, deliveryProviderNames, deliveryProviders, deliveryStageNames, deliveryStages, feedbackTiming,
  type DeliveryAction, type DeliveryInbox, type DeliveryOrder, type DeliveryProvider, type DeliveryStage,
} from "@gaurav-pos/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Inbox, LoaderCircle, PackageCheck, Plus, RefreshCw, Search, Settings2, ShoppingBag, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { deliveryLimits } from "../../../config/delivery.js";
import { hubApi } from "../../hub-api.js";
import { messageOf } from "../../lib/format.js";
import { openHubSection } from "../setup/settings-workspace.js";
import { Button } from "../ui/button.js";
import { EmptyState } from "../ui/empty-state.js";
import { Notice } from "../ui/notice.js";
import { Segmented } from "../ui/segmented.js";
import { ChannelName, DeliveryRow, DeliveryTicket, isHistory } from "./delivery-ticket.js";
import { ManualDeliveryDialog } from "./manual-delivery.js";
import "./delivery-view.css";

const inboxKey = ["delivery-orders"] as const;
const emptyOrders: DeliveryOrder[] = [];

function matches(order: DeliveryOrder, query: string) {
  if (!query) return true;
  return [order.reference, order.customer, ...order.items.map((item) => item.name)]
    .some((text) => text?.toLowerCase().includes(query));
}

export function DeliveryView() {
  const client = useQueryClient();
  const inbox = useQuery({ queryKey: inboxKey, queryFn: hubApi.deliveryOrders, staleTime: 0, refetchInterval: deliveryLimits.refreshMs });
  const orders = inbox.data?.orders ?? emptyOrders;
  const [provider, setProvider] = useState<"all" | DeliveryProvider>("all");
  const [period, setPeriod] = useState<"active" | "history">("active");
  const [stage, setStage] = useState<"all" | DeliveryStage>("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [showTicket, setShowTicket] = useState(false);
  const [adding, setAdding] = useState(false);
  const [now, setNow] = useState(Date.now);
  const lock = useRef(false);
  const queue = useRef<HTMLDivElement>(null);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string; history?: DeliveryOrder }>();
  const isPast = period === "history";
  const { list, counts, activeCount, historyCount } = useMemo(() => {
    const counts = { all: 0, swiggy: 0, zomato: 0 };
    let activeCount = 0, historyCount = 0;
    const query = search.trim().toLowerCase().replace(/^#/, "");
    const list = orders.filter((order) => {
      const forProvider = provider === "all" || provider === order.provider;
      const past = isHistory(order.stage);
      if (forProvider) {
        if (past) historyCount++;
        else activeCount++;
      }
      if (past !== isPast) return false;
      counts.all++;
      counts[order.provider]++;
      return forProvider && (stage === "all" || stage === order.stage) && matches(order, query);
    });
    list.sort(isPast ? (a, b) => b.updatedAt.localeCompare(a.updatedAt) : compareActiveDeliveries);
    return { list, counts, activeCount, historyCount };
  }, [orders, provider, isPast, search, stage]);
  const selected = list.find((order) => order.id === selectedId) ?? list[0];

  function moveInQueue(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || !selected) return;
    const index = list.indexOf(selected);
    const next = event.key === "Home" ? 0 : event.key === "End" ? list.length - 1 :
      event.key === "ArrowDown" ? index + 1 : event.key === "ArrowUp" ? index - 1 : null;
    if (next === null) return;
    event.preventDefault();
    const order = list[next];
    if (!order) return;
    setSelectedId(order.id);
    queue.current?.querySelectorAll<HTMLButtonElement>(".delivery-row")[next]?.focus();
  }

  function focusSelected() {
    queue.current?.querySelector<HTMLButtonElement>('.delivery-row[aria-pressed="true"]')?.focus();
  }

  // A new arrival must not switch the ticket under a staff member's pointer.
  useEffect(() => {
    if (selected?.id !== selectedId) {
      setSelectedId(selected?.id ?? "");
      setShowTicket(false);
    }
  }, [selected?.id, selectedId]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), deliveryLimits.refreshMs);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!feedback || feedback.error || feedback.history) return;
    const timer = window.setTimeout(() => setFeedback(undefined), feedbackTiming.successNoticeMs);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  function switchPeriod(next: typeof period) {
    setPeriod(next);
    setStage("all");
    setShowTicket(false);
  }

  function clearFilters() {
    setSearch("");
    setStage("all");
  }

  function updateCache(order: DeliveryOrder) {
    client.setQueryData<DeliveryInbox>(inboxKey, (current) => {
      if (!current) return current;
      const saved = current.orders.find((row) => row.id === order.id);
      if (saved && saved.updatedAt > order.updatedAt) return current;
      return { ...current, orders: [order, ...current.orders.filter((row) => row.id !== order.id)] };
    });
    void client.invalidateQueries({ queryKey: inboxKey });
    void client.invalidateQueries({ queryKey: ["delivery-attention"] });
  }

  const transition = useMutation({
    mutationFn: ({ order, next }: { order: DeliveryOrder; next: DeliveryAction }) =>
      hubApi.changeDelivery(order.id, { stage: next, expectedStage: order.stage }),
    onSuccess: (updated, { order }) => {
      updateCache(updated);
      const moved = !isHistory(order.stage) && isHistory(updated.stage);
      setFeedback({ error: false, text: `#${updated.reference} · ${deliveryStageNames[updated.stage]}${moved ? " · Moved to history" : ""}`, history: moved ? updated : undefined });
    },
    onError: (error, { order }) => {
      setFeedback({ error: true, text: `#${order.reference} · ${messageOf(error)}` });
      void client.invalidateQueries({ queryKey: inboxKey });
    },
    onSettled: () => { lock.current = false; }
  });

  function changeOrder(next: DeliveryAction) {
    if (!selected || !selected.actions.includes(next) || lock.current || inbox.isError) return;
    lock.current = true;
    setFeedback(undefined);
    transition.mutate({ order: selected, next });
  }

  function created(order: DeliveryOrder) {
    updateCache(order);
    setAdding(false);
    clearFilters();
    setPeriod("active");
    if (provider !== "all") setProvider(order.provider);
    setSelectedId(order.id);
    setShowTicket(true);
    setFeedback(undefined);
  }

  const connected = inbox.data?.connected ?? [];
  const staging = inbox.data?.environment === "staging" && (connected.length > 0 || orders.some((order) => order.source === "urbanpiper"));
  const automatic = provider === "all" ? connected : connected.filter((key) => key === provider);
  const filtered = search.trim() !== "" || stage !== "all";
  const empty = !orders.length && inbox.isSuccess;
  const channel = provider === "all" ? "" : `${deliveryProviderNames[provider]} `;

  return (
    <section className="delivery-view" aria-label="Delivery orders">
      <header className="delivery-tools">
        <div className="delivery-tabs" role="group" aria-label="Delivery channel">
          {(["all", ...deliveryProviders] as const).map((choice) => (
            <button type="button" key={choice} aria-pressed={provider === choice}
              aria-label={`${choice === "all" ? "All" : deliveryProviderNames[choice]} ${counts[choice]}`}
              onClick={() => { setProvider(choice); clearFilters(); setShowTicket(false); }}>
              {choice === "all" ? "All" : <ChannelName provider={choice} />}
              <span className="delivery-count">{counts[choice]}</span>
            </button>
          ))}
        </div>
        <div className="delivery-tool-actions">
          <Button type="button" variant="secondary" onClick={() => openHubSection("delivery")}>
            <Settings2 size={16} aria-hidden />{connected.length ? "Channels" : "Set up sync"}
          </Button>
          <Button type="button" onClick={() => setAdding(true)} disabled={!inbox.data || inbox.isError}>
            <Plus size={17} aria-hidden />Add order
          </Button>
        </div>
      </header>
      {staging && <Notice variant="warning">Test environment · Partner orders and updates use UrbanPiper staging.</Notice>}
      {inbox.data?.issue && <Notice variant="warning">
        <span>Hub couldn’t process a partner {inbox.data.issue.kind === "order" ? "order" : "status update"}. Check the partner apps.</span>
        <Button type="button" variant="secondary" size="sm" onClick={() => openHubSection("delivery")}>Review issue</Button>
      </Notice>}
      {inbox.isError && <Notice variant="error">
        <span>Couldn’t refresh delivery orders. {messageOf(inbox.error)}</span>
        <Button type="button" variant="secondary" size="sm" disabled={inbox.isFetching} onClick={() => void inbox.refetch()}>Retry</Button>
      </Notice>}
      {feedback && <Notice variant={feedback.error ? "error" : "success"}>
        <span>{feedback.text}</span>
        {feedback.history && !isPast && <Button type="button" size="sm" variant="secondary"
          onClick={() => {
            if (!feedback.history) return;
            clearFilters();
            if (provider !== "all") setProvider(feedback.history.provider);
            setPeriod("history");
            setSelectedId(feedback.history.id);
            setShowTicket(true);
            setFeedback(undefined);
          }}>Show history</Button>}
        <Button variant="ghost" type="button" size="icon-sm" aria-label="Dismiss update" onClick={() => setFeedback(undefined)}><X size={15} aria-hidden /></Button>
      </Notice>}
      {inbox.isPending && <EmptyState className="delivery-blank" icon={<LoaderCircle className="refreshing" size={24} />} title="Loading delivery orders…" />}
      {empty ? (
        <div className="delivery-blank">
          <div className="delivery-blank-mark"><ShoppingBag size={37} strokeWidth={1.6} aria-hidden /></div>
          <h2>{automatic.length ? `Waiting for ${channel}orders` : provider === "all" ? "Your delivery queue" : `${channel}orders`}</h2>
          <p>{automatic.length
            ? `Orders from ${automatic.map((key) => deliveryProviderNames[key]).join(" and ")} will appear here as they arrive.`
            : provider !== "all"
              ? `Add an order by hand or connect ${deliveryProviderNames[provider]} for automatic updates.`
              : "Track Swiggy and Zomato orders separately from tables. Add a ticket by hand or connect a channel for automatic updates."}</p>
          <Button type="button" variant="secondary" onClick={() => setAdding(true)}><Plus size={16} aria-hidden />Add manually</Button>
        </div>
      ) : inbox.data && (
        <div className="delivery-board" data-detail={showTicket && Boolean(selected)}>
          <section className="delivery-queue" aria-label="Order queue">
            <div className="delivery-filters">
              <div>
                <Segmented value={period} onChange={switchPeriod}
                  options={[{ value: "active", label: `Active · ${activeCount}` }, { value: "history", label: `History · ${historyCount}` }]} />
                <Button type="button" variant="ghost" size="icon" aria-label="Refresh deliveries" disabled={inbox.isFetching}
                  onClick={() => void inbox.refetch()}><RefreshCw size={15} className={inbox.isFetching ? "refreshing" : ""} aria-hidden /></Button>
              </div>
              <div>
                <label className="delivery-search">
                  <Search size={15} aria-hidden />
                  <input type="search" aria-label="Find orders" placeholder="Order, name or dish" value={search}
                    onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => {
                      if (event.key !== "ArrowDown" || !selected) return;
                      event.preventDefault();
                      focusSelected();
                    }} />
                </label>
                <select aria-label="Order status" value={stage} onChange={(event) => setStage(event.target.value as typeof stage)}>
                  <option value="all">All stages</option>
                  {deliveryStages.filter((key) => isHistory(key) === isPast).map((key) =>
                    <option key={key} value={key}>{deliveryStageNames[key]}</option>)}
                </select>
              </div>
              {isPast && inbox.data.historyTruncated && <small>Showing recent history only.</small>}
            </div>
            <div className="delivery-list" ref={queue} onKeyDown={moveInQueue}>
              {list.map((order) => <DeliveryRow key={order.id} order={order} now={now} selected={selected?.id === order.id}
                onSelect={() => { setSelectedId(order.id); setShowTicket(true); }} />)}
              {!list.length && <EmptyState icon={<Inbox size={24} />} title={filtered ? "No matching orders" : isPast ? `No ${channel}history yet` : `No active ${channel}orders`}
                action={filtered ? <Button type="button" variant="secondary" onClick={clearFilters}>Clear filters</Button> :
                  <Button type="button" variant="secondary" onClick={() => switchPeriod(isPast ? "active" : "history")}>{isPast ? "View active orders" : "View history"}</Button>} />}
            </div>
          </section>
          {selected ? (
            <DeliveryTicket key={selected.id} order={selected} now={now} staging={staging}
              busy={transition.isPending && transition.variables?.order.id === selected.id}
              disabled={transition.isPending || inbox.isError} onChange={changeOrder} onBack={() => { setShowTicket(false); requestAnimationFrame(focusSelected); }} />
          ) : <EmptyState className="delivery-no-ticket" icon={<PackageCheck size={32} />} title="No order selected"
            description="Choose an order from the queue to see its items, pickup time and activity." />}
        </div>
      )}
      {adding && <ManualDeliveryDialog initialProvider={provider === "all" ? "swiggy" : provider}
        onClose={() => setAdding(false)} onSaved={created} />}
    </section>
  );
}
