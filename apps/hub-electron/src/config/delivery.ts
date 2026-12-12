export type DeliveryConfig = {
  environment: "staging" | "production";
  webhookSecret: string;
  bizId: string;
  username: string;
  apiKey: string;
  productionOrigin?: string;
};

export function readDeliveryConfig(source: Record<string, string | undefined>): DeliveryConfig {
  return {
    environment: source.HUB_URBANPIPER_ENVIRONMENT === "production" ? "production" : "staging",
    webhookSecret: source.HUB_URBANPIPER_WEBHOOK_SECRET?.trim() ?? "",
    bizId: source.HUB_URBANPIPER_BIZ_ID?.trim() ?? "",
    username: source.HUB_URBANPIPER_USERNAME?.trim() ?? "",
    apiKey: source.HUB_URBANPIPER_API_KEY?.trim() ?? "",
    productionOrigin: source.HUB_URBANPIPER_PRODUCTION_ORIGIN?.trim()
  };
}

export const deliveryLimits = {
  minimumSecretLength: 32,
  recentHistory: 100,
  webhookBodyBytes: 1024 * 1024,
  statusTimeoutMs: 8_000,
  refreshMs: 30_000
};
