import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import {
  deliveryProviders, deliveryStages, type DeliveryAction, type DeliveryChannel, type DeliveryInbox, type DeliveryIssue,
  type DeliveryOrder, type DeliveryProvider, type DeliverySettings, type DeliveryStage,
  type DeliveryTransition, type ManualDelivery
} from "@gaurav-pos/shared";
import { deliveryLimits, type DeliveryConfig } from "../config/delivery.js";
import type { HubOrm } from "../db/database.js";
import { deliveryChannels as channels, deliveryOrders as orders } from "../db/drizzle-schema.js";
import { DomainError } from "../domain/errors.js";
import { isUrbanOriginConfigured, parseUrbanOrder, parseUrbanStatus, sendUrbanStatus } from "./urbanpiper.js";

type Row = typeof orders.$inferSelect;
const active = ["new", "preparing", "ready"] satisfies DeliveryStage[];
const history = ["picked_up", "completed", "cancelled"] satisfies DeliveryStage[];
const manualActions: Record<DeliveryStage, DeliveryAction[]> = {
  new: ["preparing", "cancelled"],
  preparing: ["ready", "cancelled"],
  ready: ["picked_up", "cancelled"],
  picked_up: ["completed"],
  completed: [],
  cancelled: []
};

export class DeliveryService {
  private readonly scope: string;
  private readonly pending = new Set<string>();
  private issue?: DeliveryIssue;

  constructor(private readonly db: HubOrm, private readonly config: DeliveryConfig, private readonly changed: () => void) {
    this.scope = `${config.environment}:${config.bizId}`;
  }

  get webhookConfigured() {
    return this.config.webhookSecret.length >= deliveryLimits.minimumSecretLength && /^\d+$/.test(this.config.bizId);
  }

  reportIssue(kind: DeliveryIssue["kind"], message: string) {
    this.issue = { id: randomUUID(), at: new Date().toISOString(), kind, message };
    this.changed();
  }

  acknowledge(id: string) {
    if (this.issue && this.issue.id !== id) throw new DomainError("Another update failed. Review the latest warning.", 409);
    this.issue = undefined;
    this.changed();
    return this.settings();
  }

  settings(): DeliverySettings {
    const { username, apiKey, environment } = this.config;
    const blank = { storeRef: "", enabled: false, lastReceivedAt: null };
    const settings: DeliverySettings = {
      environment, issue: this.issue,
      webhookConfigured: this.webhookConfigured,
      actionsConfigured: this.webhookConfigured && !!username && !!apiKey && isUrbanOriginConfigured(this.config),
      channels: { swiggy: blank, zomato: blank }
    };
    // References entered before the first credentials are drafts. They may prefill
    // a new business in this environment, but never turn on a live connection.
    const draftScope = `${environment}:`;
    const records = this.db.select().from(channels).where(inArray(channels.scope, [draftScope, this.scope])).all();
    for (const draft of records.filter(c => c.scope === draftScope)) {
      settings.channels[draft.provider] = { ...blank, storeRef: draft.storeRef };
    }
    for (const channel of records.filter(c => c.scope === this.scope)) {
      const { enabled, storeRef, lastReceivedAt } = channel;
      settings.channels[channel.provider] = { enabled, storeRef, lastReceivedAt };
    }
    return settings;
  }

  configure(provider: DeliveryProvider, input: DeliveryChannel) {
    if (input.enabled && !this.webhookConfigured) throw new DomainError("Set the business ID and webhook secret on this Hub before enabling live orders.", 409);
    const old = this.settings().channels[provider];
    const lastReceivedAt = old.storeRef === input.storeRef ? old.lastReceivedAt : null;
    const values = { ...input, lastReceivedAt };
    this.db.insert(channels).values({ scope: this.scope, provider, ...values })
      .onConflictDoUpdate({ target: [channels.scope, channels.provider], set: values }).run();
    this.changed();
    return this.settings();
  }

  private actions(row: Row, settings: DeliverySettings): DeliveryAction[] {
    if (row.scope === "manual") return manualActions[row.stage];
    const channel = settings.channels[row.provider];
    if (!settings.actionsConfigured || !channel.enabled || channel.storeRef !== row.storeRef || row.cancellationRequested) return [];
    if (row.stage === "new") return ["preparing"];
    if (row.stage === "preparing") return ["ready"];
    return [];
  }

  private present(row: Row, settings: DeliverySettings): DeliveryOrder {
    const { id, provider, reference, stage, placedAt, updatedAt, changes, cancellationRequested } = row;
    return {
      ...row.details, id, provider, reference, stage, placedAt, updatedAt, changes, cancellationRequested,
      source: row.scope === "manual" ? "manual" : "urbanpiper",
      actions: this.actions(row, settings)
    };
  }

  private visible() {
    return inArray(orders.scope, ["manual", this.scope]);
  }

  attentionCount() {
    return this.db.select({ count: sql<number>`count(*)` }).from(orders)
      .where(and(this.visible(), or(eq(orders.stage, "new"), eq(orders.cancellationRequested, true)))).get()!.count;
  }

  inbox(): DeliveryInbox {
    const settings = this.settings();
    const open = this.db.select().from(orders).where(and(this.visible(), inArray(orders.stage, active)))
      .orderBy(orders.placedAt).all();
    const recent = this.db.select().from(orders).where(and(this.visible(), inArray(orders.stage, history)))
      .orderBy(desc(orders.updatedAt)).limit(deliveryLimits.recentHistory + 1).all();
    const tickets = open.map(row => this.present(row, settings));
    // A late relay can match a ticket typed during an outage. Keep both records
    // intact until staff check the contents. A manual action must stay local.
    if (settings.environment === "production") {
      const key = (order: DeliveryOrder) => order.provider + ":" + order.reference;
      const manual = new Map(tickets.filter(order => order.source === "manual").map(order => [key(order), order]));
      for (const ticket of tickets) {
        if (ticket.source !== "urbanpiper") continue;
        const match = manual.get(key(ticket));
        if (match) ticket.possibleDuplicate = match.possibleDuplicate = true;
      }
    }
    return {
      orders: [...tickets, ...recent.slice(0, deliveryLimits.recentHistory).map(row => this.present(row, settings))],
      issue: this.issue,
      connected: deliveryProviders.filter(p => settings.webhookConfigured && settings.channels[p].enabled),
      environment: settings.environment, historyTruncated: recent.length > deliveryLimits.recentHistory
    };
  }

  private create(order: ManualDelivery, stage: DeliveryStage, placedAt: string, relay?: { remoteId: string; storeRef: string }) {
    const { provider, reference, ...details } = order;
    return this.db.insert(orders).values({
      scope: relay ? this.scope : "manual", id: randomUUID(), provider, reference, details, stage, placedAt,
      storeRef: relay?.storeRef, remoteId: relay?.remoteId, updatedAt: new Date().toISOString(),
      changes: [{ stage, at: placedAt }]
    }).returning().get();
  }

  enter(order: ManualDelivery): DeliveryOrder {
    const existing = this.db.select({ id: orders.id }).from(orders)
      .where(and(this.visible(), eq(orders.provider, order.provider), eq(orders.reference, order.reference))).get();
    if (existing) throw new DomainError("This order already exists. Search the queue or history for its reference.", 409);
    const created = this.create(order, "new", new Date().toISOString());
    this.changed();
    return this.present(created, this.settings());
  }

  private assertStore(provider: DeliveryProvider, storeRef: string, bizId?: string) {
    const channel = this.settings().channels[provider];
    if (bizId && bizId !== this.config.bizId) throw new DomainError("Business does not match this Hub.", 403);
    if (!channel.enabled || channel.storeRef !== storeRef) throw new DomainError("This outlet is not enabled on this Hub.", 403);
  }

  private findRemote(remoteId: string) {
    return this.db.select().from(orders).where(and(eq(orders.scope, this.scope), eq(orders.remoteId, remoteId))).get();
  }

  receive(payload: unknown) {
    const relay = parseUrbanOrder(payload);
    const { order, remoteId, storeRef, placedAt, stage, bizId } = relay;
    this.assertStore(order.provider, storeRef, bizId);
    const existing = this.findRemote(remoteId);
    if (existing) {
      if (existing.reference !== order.reference || existing.provider !== order.provider || existing.storeRef !== storeRef) {
        throw new DomainError("Conflicting order reference.", 409);
      }
      return { order_ref_id: existing.id };
    }

    // Webhook retries are keyed by UrbanPiper ID. An edited replacement can have
    // the same marketplace reference as an older, cancelled order.
    const created = this.db.transaction(() => {
      const row = this.create(order, stage, placedAt, { remoteId, storeRef });
      this.db.update(channels).set({ lastReceivedAt: row.updatedAt })
        .where(and(eq(channels.scope, this.scope), eq(channels.provider, order.provider))).run();
      return row;
    });
    this.changed();
    return { order_ref_id: created.id };
  }

  receiveStatus(payload: unknown) {
    const event = parseUrbanStatus(payload);
    const row = this.findRemote(event.remoteId);
    // A status callback can race order relay. Ask the sender to retry it.
    if (!row) throw new DomainError("Order relay has not arrived yet.", 409);
    this.assertStore(row.provider, row.storeRef!, event.bizId);
    if ((event.provider && event.provider !== row.provider) || (event.reference && event.reference !== row.reference)
      || (event.storeRef && event.storeRef !== row.storeRef)) throw new DomainError("Order details do not match this outlet.", 409);
    this.advance(row, event.stage, event.cancellationRequested);
    return { order_ref_id: row.id };
  }

  private get(id: string) {
    const row = this.db.select().from(orders).where(and(this.visible(), eq(orders.id, id))).get();
    if (!row) throw new DomainError("Delivery order not found.", 404);
    return row;
  }

  private advance(row: Row, stage?: DeliveryStage, requested?: boolean): Row {
    if (row.stage === "completed" || row.stage === "cancelled") return row;
    if (stage && deliveryStages.indexOf(stage) < deliveryStages.indexOf(row.stage)) return row;
    const next = stage ?? row.stage;
    const cancellationRequested = next === "cancelled" || next === "completed" || next === "picked_up"
      ? false : requested ?? row.cancellationRequested;
    if (next === row.stage && cancellationRequested === row.cancellationRequested) return row;
    const updatedAt = new Date().toISOString();
    const updated = this.db.update(orders).set({
      stage: next, cancellationRequested, updatedAt,
      changes: next === row.stage ? row.changes : [...row.changes, { stage: next, at: updatedAt }]
    }).where(eq(orders.id, row.id)).returning().get();
    this.changed();
    return updated;
  }

  async change(id: string, { expectedStage, stage }: DeliveryTransition) {
    const row = this.get(id);
    if (row.stage !== expectedStage || this.pending.has(id)) throw new DomainError("This order has changed. Refresh the queue before continuing.", 409);
    const settings = this.settings();
    if (!this.actions(row, settings).includes(stage)) throw new DomainError("This action is unavailable. Check the current order status.", 409);
    if (row.scope === "manual") return this.present(this.advance(row, stage), settings);
    if (!row.remoteId || (stage !== "preparing" && stage !== "ready")) throw new DomainError("Update this order in the partner app.", 409);

    this.pending.add(id);
    try {
      await sendUrbanStatus(this.config, row.remoteId, stage);
      // A cancellation or pickup webhook may have arrived during the API call.
      return this.present(this.advance(this.get(id), stage), this.settings());
    } finally {
      this.pending.delete(id);
    }
  }
}
