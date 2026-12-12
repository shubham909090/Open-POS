import { z } from "zod";

export const deliveryProviders = ["swiggy", "zomato"] as const;
export type DeliveryProvider = typeof deliveryProviders[number];
export const deliveryProviderNames = { swiggy: "Swiggy", zomato: "Zomato" } as const;
export const deliveryStages = ["new", "preparing", "ready", "picked_up", "completed", "cancelled"] as const;
export type DeliveryStage = typeof deliveryStages[number];
export const deliveryStageNames: Record<DeliveryStage, string> = {
  new: "New", preparing: "Preparing", ready: "Ready", picked_up: "Picked up", completed: "Completed", cancelled: "Cancelled"
};
export const paymentLabels = { paid: "Prepaid", platform: "Platform handled", cash: "Cash on delivery", mixed: "Split payment", unknown: "Payment unknown" } as const;
export const deliveryActionLabels = {
  preparing: "Accept order", ready: "Mark ready", picked_up: "Mark picked up", completed: "Mark completed", cancelled: "Cancel order"
} as const;
export type DeliveryAction = keyof typeof deliveryActionLabels;

const amount = z.number().int().nonnegative().max(999_999_999);
const reference = z.string().trim().min(1).max(80);
export const deliveryItemSchema = z.object({
  name: z.string().trim().min(1).max(300),
  quantity: z.number().int().min(1).max(999),
  note: z.string().trim().max(1000).optional(),
  totalPaise: amount.optional(),
  options: z.array(z.string().trim().min(1).max(300)).max(100).optional()
});
export type DeliveryItem = z.infer<typeof deliveryItemSchema>;
export const manualDeliverySchema = z.object({
  provider: z.enum(deliveryProviders),
  reference,
  customer: z.string().trim().max(160).optional(),
  instructions: z.string().trim().max(1500).optional(),
  payment: z.enum(["paid", "platform", "cash", "mixed", "unknown"]),
  totalPaise: amount,
  items: z.array(deliveryItemSchema).min(1).max(200),
  pickupAt: z.string().datetime().optional()
});
export type ManualDelivery = z.infer<typeof manualDeliverySchema>;
export interface DeliveryOrder extends ManualDelivery {
  id: string;
  source: "manual" | "urbanpiper";
  stage: DeliveryStage;
  placedAt: string;
  updatedAt: string;
  actions: DeliveryAction[];
  cancellationRequested?: boolean;
  possibleDuplicate?: boolean;
  changes: { stage: DeliveryStage; at: string }[];
}

export function deliveryActionLabel(order: DeliveryOrder, stage: DeliveryAction) {
  return order.source === "manual" && stage === "preparing" ? "Start preparing" : deliveryActionLabels[stage];
}

export function compareActiveDeliveries(left: DeliveryOrder, right: DeliveryOrder) {
  const priority = (order: DeliveryOrder) => order.cancellationRequested ? 0 : order.stage === "new" ? 1 : 2;
  return priority(left) - priority(right) ||
    (left.pickupAt ?? "z").localeCompare(right.pickupAt ?? "z") || left.placedAt.localeCompare(right.placedAt);
}
export interface DeliveryIssue {
  id: string;
  at: string;
  kind: "order" | "status";
  message: string;
}
export interface DeliveryInbox {
  orders: DeliveryOrder[];
  issue?: DeliveryIssue;
  connected: DeliveryProvider[];
  environment: "staging" | "production";
  historyTruncated: boolean;
}
export const deliveryTransitionSchema = z.object({
  stage: z.enum(["preparing", "ready", "picked_up", "completed", "cancelled"]),
  expectedStage: z.enum(deliveryStages)
});
export type DeliveryTransition = z.infer<typeof deliveryTransitionSchema>;
export const deliveryChannelSchema = z.object({
  enabled: z.boolean(),
  storeRef: z.string().trim().max(128)
}).refine((c) => !c.enabled || c.storeRef.length > 0, "Enter a store reference to enable order sync.");
export type DeliveryChannel = z.infer<typeof deliveryChannelSchema>;
export interface DeliverySettings {
  issue?: DeliveryIssue;
  channels: Record<DeliveryProvider, DeliveryChannel & {lastReceivedAt: string | null}>;
  webhookConfigured: boolean;
  actionsConfigured: boolean;
  environment: "staging" | "production";
}
