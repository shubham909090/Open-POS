import { z } from "zod";
import {
  deliveryItemSchema,
  manualDeliverySchema,
  type DeliveryProvider,
  type DeliveryStage,
  type ManualDelivery
} from "@gaurav-pos/shared";
import { deliveryLimits, type DeliveryConfig } from "../config/delivery.js";
import { DomainError } from "../domain/errors.js";

// UrbanPiper Order Relay and Order Status Update send different identifiers.
// Only order.details.id / order_id may be used in an outbound status URL.
const numericId = z.union([z.number().int().positive().safe(), z.string().trim().regex(/^[1-9]\d{0,24}$/)]).transform(String);
const externalId = z.union([z.number().int().nonnegative().safe(), z.string().trim().min(1).max(80)]).transform(String);
const storeRef = z.string().trim().min(1).max(128);
const timestamp = z.number().int().min(1_000_000_000_000).max(9_999_999_999_999);
const rupees = z.number().finite().nonnegative().transform(value => Math.round(value * 100));
const optionList = z.array(z.object({
  title: z.string().trim().min(1),
  quantity: z.number().int().positive().nullish()
})).max(100).nullish();
const item = z.object({
  title: deliveryItemSchema.shape.name,
  quantity: deliveryItemSchema.shape.quantity,
  instructions: z.string().trim().nullish(),
  total: rupees.nullish(),
  options_to_add: optionList,
  options_to_remove: optionList
}).transform(line => {
  const options: string[] = [];
  for (const option of line.options_to_add ?? []) {
    const quantity = option.quantity ?? line.quantity;
    options.push(quantity === 1 ? option.title : `${quantity} × ${option.title}`);
  }
  for (const option of line.options_to_remove ?? []) options.push(`No ${option.title}`);
  return {
    name: line.title,
    quantity: line.quantity,
    note: line.instructions || undefined,
    totalPaise: line.total ?? undefined,
    options: options.length ? options : undefined
  };
});

const relay = z.object({
  customer: z.object({ name: z.string().trim().nullish() }).nullish(),
  order: z.object({
    store: z.object({ merchant_ref_id: storeRef }),
    details: z.object({
      id: numericId,
      biz_id: numericId.nullish(),
      ext_platforms: z.array(z.object({
        kind: z.string().nullish(),
        name: z.string().trim().toLowerCase(),
        id: externalId.nullish()
      })),
      created: timestamp,
      order_type: z.string().nullish(),
      order_state: z.string().nullish(),
      state: z.string().nullish(),
      expected_pickup_time: timestamp.nullish(),
      delivery_datetime: timestamp.nullish(),
      order_total: rupees.nullish(),
      payable_amount: rupees.nullish(),
      instructions: z.string().trim().nullish()
    }),
    items: z.array(item).min(1).max(200),
    payment: z.array(z.object({ option: z.string().trim().toLowerCase() })).nullish()
  })
});

function paymentType(payments: z.infer<typeof relay>["order"]["payment"]): ManualDelivery["payment"] {
  if (!payments?.length) return "unknown";
  if (payments.length > 1) return "mixed";
  switch (payments[0]?.option) {
    case "cash": return "cash";
    case "aggregator": return "platform";
    case "prepaid":
    case "payment_gateway":
    case "paytm":
    case "wallet_credit":
    case "simpl": return "paid";
    default: return "unknown";
  }
}

function parseStage(value: string): DeliveryStage {
  switch (value.trim().toLowerCase()) {
    case "placed": return "new";
    case "acknowledged":
    case "confirmed": return "preparing";
    case "food ready": return "ready";
    case "dispatched": return "picked_up";
    case "completed": return "completed";
    case "cancelled": return "cancelled";
    default: throw new DomainError("Unknown UrbanPiper order status.", 422);
  }
}

export function parseUrbanOrder(payload: unknown) {
  const parsed = relay.safeParse(payload);
  if (!parsed.success) throw new DomainError("Invalid UrbanPiper order relay.", 400);
  const { customer, order: { details, store, items, payment } } = parsed.data;
  // A delivery partner may be listed alongside the marketplace that took the order.
  const channels = details.ext_platforms.filter(platform =>
    (!platform.kind || platform.kind === "food_aggregator") && manualDeliverySchema.shape.provider.safeParse(platform.name).success
  );
  const channel = channels[0];
  if (channels.length !== 1 || !channel?.id) {
    throw new DomainError("Expected one Swiggy or Zomato order reference.", 422);
  }
  const pickup = details.expected_pickup_time ?? (details.order_type === "pickup" ? details.delivery_datetime : undefined);
  const order = manualDeliverySchema.safeParse({
    provider: channel.name,
    reference: channel.id,
    customer: customer?.name || undefined,
    instructions: details.instructions || undefined,
    items,
    totalPaise: details.order_total ?? details.payable_amount,
    payment: paymentType(payment),
    pickupAt: pickup ? new Date(pickup).toISOString() : undefined
  });
  if (!order.success) throw new DomainError("UrbanPiper order details are incomplete or out of range.", 422);
  return {
    order: order.data,
    remoteId: details.id,
    bizId: details.biz_id ?? undefined,
    storeRef: store.merchant_ref_id,
    placedAt: new Date(details.created).toISOString(),
    stage: parseStage(details.order_state ?? details.state ?? "Placed")
  };
}

const statusUpdate = z.object({
  order_id: numericId,
  new_state: z.string().trim().toLowerCase(),
  biz_id: numericId.nullish(),
  // store_upipr_id is the internal store ID. The merchant reference is store_id.
  store_id: z.union([storeRef, z.number().int().transform(() => undefined)]).nullish(),
  additional_info: z.object({
    external_channel: z.object({
      name: z.string().trim().toLowerCase().pipe(manualDeliverySchema.shape.provider).nullish(),
      order_id: externalId.nullish()
    }).nullish()
  }).nullish()
});

export function parseUrbanStatus(payload: unknown): {
  remoteId: string;
  storeRef?: string;
  bizId?: string;
  provider?: DeliveryProvider;
  reference?: string;
  stage?: DeliveryStage;
  cancellationRequested?: boolean;
} {
  const parsed = statusUpdate.safeParse(payload);
  if (!parsed.success) throw new DomainError("Invalid UrbanPiper status update.", 400);
  const { order_id, store_id, biz_id, new_state, additional_info } = parsed.data;
  const channel = additional_info?.external_channel;
  // Zomato's customer_cancelled is a request for the restaurant to review.
  // Only a subsequent Cancelled event confirms that the order is cancelled.
  return {
    remoteId: order_id,
    storeRef: store_id ?? undefined,
    bizId: biz_id ?? undefined,
    provider: channel?.name ?? undefined,
    reference: channel?.order_id ?? undefined,
    ...(new_state === "customer_cancelled" ? { cancellationRequested: true } : { stage: parseStage(new_state) })
  };
}

type OriginConfig = Pick<DeliveryConfig, "environment" | "productionOrigin">;
const stagingOrigin = "https://pos-int.urbanpiper.com";

function urbanOrigin(config: OriginConfig): string | undefined {
  if (config.environment === "staging") return stagingOrigin;
  // Production is assigned at certification. A configured URL must still be
  // an UrbanPiper origin, since it will receive the business API key.
  const origin = config.productionOrigin?.trim().toLowerCase();
  if (!origin || !/^https:\/\/(?:[a-z0-9-]+\.)+urbanpiper\.com\/?$/.test(origin)) return;
  const normalized = origin.replace(/\/$/, "");
  return normalized === stagingOrigin ? undefined : normalized;
}

export function isUrbanOriginConfigured(config: OriginConfig): boolean {
  return Boolean(urbanOrigin(config));
}

export async function sendUrbanStatus(
  config: OriginConfig & Pick<DeliveryConfig, "username" | "apiKey" | "bizId">,
  remoteId: string,
  stage: "preparing" | "ready",
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  const origin = urbanOrigin(config);
  if (!origin || !config.username.trim() || !config.apiKey.trim() || !config.bizId.trim()) {
    throw new DomainError("Complete UrbanPiper setup before updating orders.", 503);
  }
  const id = numericId.safeParse(remoteId);
  if (!id.success) throw new DomainError("Invalid UrbanPiper order ID.", 400);
  const failure = new DomainError("UrbanPiper did not confirm the update. Check the order before retrying.", 502);
  try {
    const response = await fetchImpl(`${origin}/external/api/v1/orders/${id.data}/status/`, {
      method: "PUT",
      headers: {
        Authorization: `apikey ${config.username}:${config.apiKey}`,
        "X-UPR-Biz-Id": config.bizId,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ new_status: stage === "preparing" ? "Acknowledged" : "Food Ready" }),
      redirect: "error",
      signal: AbortSignal.timeout(deliveryLimits.statusTimeoutMs)
    });
    if (response.status === 401 || response.status === 403) {
      throw new DomainError("UrbanPiper denied access. Check the business ID and API credentials.", 502);
    }
    if (response.status === 429) throw new DomainError("UrbanPiper is busy. Try again in a minute.", 429);
    if (!response.ok) throw failure;
    if (response.status === 204) return;
    const body: unknown = await response.json();
    if (!body || typeof body !== "object" || !("status" in body) || body.status !== "success") throw failure;
  } catch (error) {
    // Do not forward provider messages, URLs, headers or networking errors.
    if (error instanceof DomainError) throw error;
    throw failure;
  }
}
