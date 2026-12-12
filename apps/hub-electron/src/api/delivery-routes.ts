import { timingSafeEqual } from "node:crypto";
import type { RouteShorthandOptions } from "fastify";
import { z } from "zod";
import { deliveryChannelSchema, deliveryProviders, deliveryTransitionSchema, manualDeliverySchema } from "@gaurav-pos/shared";
import { deliveryLimits, readDeliveryConfig } from "../config/delivery.js";
import { DeliveryService } from "../delivery/service.js";
import { DomainError } from "../domain/errors.js";
import type { HeaderRequest, HubRouteContext } from "./route-context.js";

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new DomainError(result.error.issues[0]?.message ?? "Invalid order details", 400);
  return result.data;
}

export function registerDeliveryRoutes({ app, auth, input }: HubRouteContext) {
  const config = input.delivery ?? readDeliveryConfig({});
  const service = new DeliveryService(input.database.orm, config, () => input.eventBus.publish({ type: "delivery.changed" }));
  const staff = { preHandler: auth.captainOrAdmin };
  app.get("/delivery/orders", staff, async (_, reply) => {
    reply.header("Cache-Control", "no-store");
    return service.inbox();
  });
  app.get("/delivery/attention", staff, async () => ({ count: service.attentionCount() }));
  app.post("/delivery/orders", staff, async request => service.enter(parse(manualDeliverySchema, request.body)));
  app.post<{ Params: { id: string } }>("/delivery/orders/:id/status", staff, async request =>
    service.change(request.params.id, parse(deliveryTransitionSchema, request.body)));

  app.get("/settings/delivery", { preHandler: auth.adminOnly }, async () => service.settings());
  app.post<{ Params: { id: string } }>("/settings/delivery/issues/:id/acknowledge", { preHandler: auth.adminOnly }, async request =>
    service.acknowledge(request.params.id));
  app.put<{ Params: { provider: string } }>("/settings/delivery/:provider", { preHandler: auth.adminOnly }, async request =>
    service.configure(parse(z.enum(deliveryProviders), request.params.provider), parse(deliveryChannelSchema, request.body)));

  // Expose only these two POST endpoints through the HTTPS reverse proxy.
  // This credential grants no access to staff or administrative routes.
  const verifyWebhook = async (request: HeaderRequest) => {
    if (!service.webhookConfigured) throw new DomainError("Delivery integration is disabled.", 404);
    const header = request.headers["x-gaurav-delivery-key"];
    const supplied = Buffer.from(typeof header === "string" ? header : "");
    const expected = Buffer.from(config.webhookSecret);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      throw new DomainError("Invalid delivery webhook credentials.", 401);
    }
  };
  const webhook = (kind: "order" | "status"): RouteShorthandOptions => ({
    onRequest: verifyWebhook,
    bodyLimit: deliveryLimits.webhookBodyBytes,
    errorHandler(error, _request, reply) {
      // Never echo raw JSON, customer fields, parser messages or database errors.
      // Unauthenticated traffic must not create alerts on staff devices.
      const code = error.statusCode ?? 500;
      const message = error instanceof DomainError ? error.message :
        code === 413 ? "The partner payload exceeded the size limit." :
        code >= 500 ? "Hub could not save this delivery update." : "The partner sent an invalid request.";
      if (code !== 401 && code !== 404) service.reportIssue(kind, message);
      reply.status(code).send({ error: message });
    }
  });
  app.post("/integrations/urbanpiper/orders", webhook("order"), async request => service.receive(request.body));
  app.post("/integrations/urbanpiper/status", webhook("status"), async request => service.receiveStatus(request.body));
}
