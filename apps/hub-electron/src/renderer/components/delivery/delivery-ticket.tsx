import {
  deliveryActionLabel, deliveryProviderNames, deliveryStageNames, formatCompactInr, formatPosDateTime, paymentLabels,
  type DeliveryAction, type DeliveryOrder, type DeliveryProvider, type DeliveryStage,
} from "@gaurav-pos/shared";
import { ArrowLeft, Check, ChevronRight, Clock3, History, NotebookPen, ShoppingBag, Timer } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../ui/button.js";
import { ConfirmationDialog } from "../ui/confirmation-dialog.js";
import { Notice } from "../ui/notice.js";

const time = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });
const datedTime = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });

export function isHistory(stage: DeliveryStage) {
  return stage === "picked_up" || stage === "completed" || stage === "cancelled";
}

function localTime(value: string, now: number) {
  const date = new Date(value);
  return (date.toDateString() === new Date(now).toDateString() ? time : datedTime).format(date);
}

function pickup(order: DeliveryOrder, now: number) {
  if (!order.pickupAt || isHistory(order.stage)) return null;
  const remaining = new Date(order.pickupAt).getTime() - now;
  const minutes = Math.floor(Math.abs(remaining) / 60_000);
  const clock = localTime(order.pickupAt, now);
  const late = remaining <= -60_000;
  const relative = minutes >= 60 ? (late ? `${Math.floor(minutes / 60)} hr late` : null) :
    minutes < 1 ? "Pickup now" : late ? `${minutes} min late` : `Pickup in ${minutes} min`;
  return {
    late,
    text: relative ?? `Pickup ${clock}`,
    detail: relative ? `${relative} · ${clock}` : `Pickup ${clock}`
  };
}

export function ChannelName({ provider }: { provider: DeliveryProvider }) {
  return <span className="delivery-channel" data-provider={provider}>{deliveryProviderNames[provider]}</span>;
}

function Stage({ order }: { order: DeliveryOrder }) {
  return <span className="delivery-stage" data-stage={order.cancellationRequested ? "cancelled" : order.stage}>
    {order.cancellationRequested ? "Review cancellation" : deliveryStageNames[order.stage]}
  </span>;
}

function quantity(order: DeliveryOrder) {
  const units = order.items.reduce((sum, item) => sum + item.quantity, 0);
  return `${units} item${units === 1 ? "" : "s"}`;
}

export function DeliveryRow({ order, now, selected, onSelect }: {
  order: DeliveryOrder; now: number; selected: boolean; onSelect: () => void;
}) {
  const due = pickup(order, now);
  return (
    <button className="delivery-row" type="button" aria-pressed={selected} tabIndex={selected ? 0 : -1} onClick={onSelect}>
      <span className="delivery-row-top">
        <ChannelName provider={order.provider} />
        <strong>#{order.reference}</strong>
        <Stage order={order} />
      </span>
      <span className="delivery-row-summary">
        {order.customer && <b>{order.customer} · </b>}{order.items.map((i) => i.name).join(", ")}
      </span>
      {order.possibleDuplicate && <strong className="delivery-late">Check for a duplicate</strong>}
      <span className="delivery-row-bottom">
        {order.source === "manual" && <NotebookPen size={13} aria-label="Manual order" />}
        <span className={due?.late ? "delivery-late" : undefined}>
          {due?.text ?? localTime(isHistory(order.stage) ? order.updatedAt : order.placedAt, now)}
        </span>
        <span>{quantity(order)}</span>
        <b>{formatCompactInr(order.totalPaise)}</b>
      </span>
    </button>
  );
}

export function DeliveryTicket({ order, now, staging, busy, disabled, onChange, onBack }: {
  order: DeliveryOrder;
  now: number;
  staging: boolean;
  busy: boolean;
  disabled: boolean;
  onChange: (stage: DeliveryAction) => void;
  onBack: () => void;
}) {
  const [confirm, setConfirm] = useState<DeliveryAction>();
  const due = pickup(order, now);
  const manual = order.source === "manual";
  const closed = order.stage === "completed" || order.stage === "cancelled";
  const actions = order.cancellationRequested || closed ? [] : order.actions;
  const canCancel = manual && actions.includes("cancelled");
  const pending = confirm && actions.includes(confirm) && !disabled ? confirm : undefined;
  const cancelling = pending === "cancelled";
  const destination = staging ? "UrbanPiper staging" : deliveryProviderNames[order.provider];
  useEffect(() => {
    if (!pending) setConfirm(undefined);
  }, [pending]);
  return (
    <article className="delivery-ticket" aria-label={`Order #${order.reference}`}>
      <header className="delivery-ticket-head">
        <Button className="delivery-return" type="button" variant="ghost" onClick={onBack}>
          <ArrowLeft size={16} aria-hidden /> Back to orders
        </Button>
        <div className="delivery-byline">
          <ChannelName provider={order.provider} />
          <span>{manual ? "Manual entry" : "Via UrbanPiper"}</span>
          <Stage order={order} />
        </div>
        <h2>#{order.reference}</h2>
        {order.customer && <p>{order.customer}</p>}
        <div className="delivery-times">
          <span><Clock3 size={15} aria-hidden />Placed {localTime(order.placedAt, now)}</span>
          {due && order.pickupAt &&
            <strong className={due.late ? "delivery-late" : undefined}>
              <Timer size={16} aria-hidden />{due.detail}
            </strong>}
        </div>
      </header>
      <div className="delivery-paper" tabIndex={0} role="region" aria-label="Items and updates">
        {order.cancellationRequested && <Notice variant="warning">Review the cancellation request in the {deliveryProviderNames[order.provider]} partner app before continuing.</Notice>}
        {order.possibleDuplicate && <Notice variant="warning">A manual entry and a live order share this reference. Check both before preparing food. If they match, cancel only the manual ticket on Hub.</Notice>}
        {order.instructions && <div className="delivery-notes"><strong>Order instructions</strong><p>{order.instructions}</p></div>}
        <h3><ShoppingBag size={16} aria-hidden /> {quantity(order)}</h3>
        <ul className="delivery-items">
          {order.items.map((item, index) => (
            <li key={index}>
              <span className="delivery-qty">{item.quantity}×</span>
              <div>
                <strong>{item.name}</strong>
                {item.options?.length ? <p>{item.options.join(" · ")}</p> : null}
                {item.note && <p className="delivery-item-note">{item.note}</p>}
              </div>
              {item.totalPaise != null && <span>{formatCompactInr(item.totalPaise)}</span>}
            </li>
          ))}
        </ul>
        <div className="delivery-total">
          <div><strong>Order total</strong><p>{paymentLabels[order.payment]}</p></div>
          <b>{formatCompactInr(order.totalPaise)}</b>
        </div>
        {order.changes.length > 0 && <details className="delivery-history">
          <summary><History size={15} aria-hidden />Order activity</summary>
          <ol>{order.changes.map((change, index) => <li key={index}>
            <span>{deliveryStageNames[change.stage]}</span>
            <time dateTime={change.at}>{formatPosDateTime(change.at)}</time>
          </li>)}</ol>
        </details>}
      </div>
      {!closed && !order.cancellationRequested && (
        <footer className="delivery-ticket-foot">
          <span>{manual ? "Only updates this Hub. Manage the original order in the partner app." :
            actions.length ? `Updates will be sent to ${destination}.` :
            order.stage === "ready" || order.stage === "picked_up" ? "Waiting for delivery partner updates." :
            "Manage this order in the partner app."}</span>
          {(canCancel || actions.some((action) => action !== "cancelled")) && <div>
            {canCancel && <Button type="button" variant="ghost" className="delivery-cancel" disabled={disabled}
              onClick={() => setConfirm("cancelled")}>Cancel order</Button>}
            {actions.map((action) => action === "cancelled" ? null : (
              <Button key={action} type="button" size="touch" variant={action === "preparing" ? "accent" : "default"}
                disabled={disabled} onClick={(event) => {
                  if (event.detail > 1) return;
                  if (manual) onChange(action);
                  else setConfirm(action);
                }}>
                {busy ? "Updating…" : deliveryActionLabel(order, action)}
                {action === "completed" ? <Check size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
              </Button>
            ))}
          </div>}
        </footer>
      )}
      {pending && <ConfirmationDialog open danger={cancelling}
        title={cancelling ? `Cancel #${order.reference} on this Hub?` :
          pending === "preparing" ? `Accept #${order.reference}?` : `Mark #${order.reference} ready?`}
        message={cancelling ? `This moves the manual ticket to history. The order on ${deliveryProviderNames[order.provider]} stays unchanged.` :
          `This sends the status update to ${destination}.`}
        cancelLabel={cancelling ? "Keep order" : "Go back"} confirmLabel={cancelling ? "Cancel on Hub" : "Confirm"}
        onCancel={() => setConfirm(undefined)}
        onConfirm={() => { setConfirm(undefined); onChange(pending); }} />}
    </article>
  );
}
