import { describe, expect, it, vi } from "vitest";
import { isUrbanOriginConfigured, parseUrbanOrder, parseUrbanStatus, sendUrbanStatus } from "../delivery/urbanpiper.js";
import { DomainError } from "../domain/errors.js";
import { urbanOrder, urbanStatus } from "./urbanpiper-fixtures.js";

describe("UrbanPiper marketplace orders", () => {
  it.each(["swiggy", "zomato"] as const)("keeps the %s ticket, store and remote IDs distinct", provider => {
    const relay = urbanOrder(provider, 452345, "0031", "store-PN01");
    relay.order.details.ext_platforms.unshift({ name: "swiggy", id: "unrelated", kind: "delivery_partner", delivery_type: "partner" });
    const order = parseUrbanOrder(relay);
    expect(order).toMatchObject({
      remoteId: "452345",
      bizId: "324255235",
      storeRef: "store-PN01",
      placedAt: new Date(1772001000000).toISOString(),
      stage: "new",
      order: {
        provider, reference: "0031", customer: "Mira",
        pickupAt: new Date(1772002200000).toISOString(),
        instructions: "Pack chutney separately",
        totalPaise: 32975, payment: "paid",
        items: [{ name: "Paneer roll", quantity: 2, totalPaise: 31900, note: "Less spicy", options: ["2 × Cheese", "No Onion"] }]
      }
    });
    expect(JSON.stringify(order)).not.toContain("private");
  });

  it("uses pickup-specific fallback time and distinguishes an unknown total from a free order", () => {
    const { order } = urbanOrder("zomato");
    const details = { ...order.details, order_total: null, payable_amount: 0, expected_pickup_time: null };
    const parse = (orderType: string) => parseUrbanOrder({ order: { ...order, details: { ...details, order_type: orderType } } }).order;
    expect(parse("delivery").pickupAt).toBeUndefined();
    expect(parse("pickup")).toMatchObject({ totalPaise: 0, pickupAt: new Date(1772003700000).toISOString() });
    expect(() => parseUrbanOrder({ order: { ...order, details: { ...details, payable_amount: null } } })).toThrow(DomainError);
  });

  it("maps options with null quantities to the full item quantity and tolerates anonymous guests", () => {
    const { order } = urbanOrder();
    const item = { ...order.items[0], options_to_add: [{ title: "Sauce", quantity: null }], instructions: null };
    const result = parseUrbanOrder({ order: { ...order, items: [item] } });
    expect(result.order.customer).toBeUndefined();
    expect(result.order.items[0]?.options).toEqual(["2 × Sauce", "No Onion"]);
    expect(result.order.items[0]?.note).toBeUndefined();
  });

  it.each([
    { modes: ["cash"], expected: "cash" },
    { modes: ["aggregator"], expected: "platform" },
    { modes: ["cash", "wallet_credit"], expected: "mixed" },
    { modes: ["payment_gateway"], expected: "paid" },
    { modes: ["card_on_delivery"], expected: "unknown" },
    { modes: [], expected: "unknown" }
  ])("recognizes payment as $expected for $modes", ({ modes, expected }) => {
    const { order } = urbanOrder();
    const payment = modes.map(option => ({ option }));
    expect(parseUrbanOrder({ order: { ...order, payment } }).order.payment).toBe(expected);
  });

  it("rejects unrelated marketplaces, multiple sources, invalid money, invalid IDs and broken tickets", () => {
    const { order } = urbanOrder();
    const { details } = order;
    for (const invalid of [
      { ...order, details: { ...details, ext_platforms: [{ name: "unrelated", id: "other" }] } },
      { ...order, details: { ...details, ext_platforms: [{ name: "swiggy", id: "A" }, { name: "zomato", id: "B" }] } },
      { ...order, details: { ...details, order_total: -10 } },
      { ...order, details: { ...details, id: Number.MAX_SAFE_INTEGER + 1 } },
      { ...order, details: { ...details, created: 1772001000 } },
      { ...order, store: { id: 9876 } },
      { ...order, items: [{ ...order.items[0], quantity: 0 }] },
      { ...order, items: [] }
    ]) expect(() => parseUrbanOrder({ order: invalid })).toThrow(DomainError);
  });
});

describe("UrbanPiper status callbacks", () => {
  it("keeps a Zomato customer cancellation request pending until the platform confirms cancellation", () => {
    const request = parseUrbanStatus(urbanStatus("customer_cancelled", "zomato"));
    expect(request).toMatchObject({
      remoteId: "1005226", storeRef: "STR1", provider: "zomato", reference: "1189391362", cancellationRequested: true
    });
    expect(request.stage).toBeUndefined();
    expect(parseUrbanStatus(urbanStatus("Cancelled", "zomato"))).toMatchObject({ stage: "cancelled", bizId: "324255235" });
  });

  it.each([
    ["Placed", "new"], ["Acknowledged", "preparing"], ["Confirmed", "preparing"],
    ["Food Ready", "ready"], ["Dispatched", "picked_up"], ["Completed", "completed"], ["Cancelled", "cancelled"]
  ])("normalizes %s to %s", (state, stage) => {
    expect(parseUrbanStatus(urbanStatus(state))).toMatchObject({ stage, provider: "swiggy" });
  });

  it("never interprets the order merchant reference or numeric store ID as a store mapping", () => {
    const result = parseUrbanStatus({
      order_id: "123", new_state: "Dispatched", store_upipr_id: 323, store_id: 323, merchant_ref_id: "different"
    });
    expect(result.storeRef).toBeUndefined();
    expect(result.reference).toBeUndefined();
    expect(result.stage).toBe("picked_up");
    expect(() => parseUrbanStatus({ order_id: "123", new_state: "unrecognized" })).toThrow(DomainError);
  });
});

describe("UrbanPiper status API", () => {
  const config = { environment: "staging" as const, username: "fixture", apiKey: "test-key", bizId: "42" };
  it.each([["preparing", "Acknowledged"], ["ready", "Food Ready"]] as const)("sends %s for the remote order only", async (stage, status) => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ status: "success" }));
    await sendUrbanStatus(config, "12345", stage, request);
    expect(request).toHaveBeenCalledWith("https://pos-int.urbanpiper.com/external/api/v1/orders/12345/status/", {
      method: "PUT",
      headers: { Authorization: "apikey fixture:test-key", "X-UPR-Biz-Id": "42", "Content-Type": "application/json" },
      body: JSON.stringify({ new_status: status }),
      signal: expect.any(AbortSignal),
      redirect: "error"
    });
  });

  it("uses only the assigned HTTPS provider origin in production", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    const production = { ...config, environment: "production" as const };
    for (const productionOrigin of [
      undefined, "http://pos.urbanpiper.com", "https://pos-int.urbanpiper.com/", "https://pos.urbanpiper.com.example.com",
      "https://user@pos.urbanpiper.com", "https://pos.urbanpiper.com/extra", "https://pos.urbanpiper.com:8080"
    ]) {
      const candidate = { ...production, productionOrigin };
      expect(isUrbanOriginConfigured(candidate)).toBe(false);
      await expect(sendUrbanStatus(candidate, "123", "ready", request)).rejects.toMatchObject({ statusCode: 503 });
    }
    await expect(sendUrbanStatus(config, "../status", "ready", request)).rejects.toMatchObject({ statusCode: 400 });
    await expect(sendUrbanStatus({ ...config, bizId: "" }, "123", "ready", request)).rejects.toMatchObject({ statusCode: 503 });
    expect(request).not.toHaveBeenCalled();
    await sendUrbanStatus({ ...production, productionOrigin: "https://fixture.urbanpiper.com/" }, "123", "ready", request);
    expect(request.mock.calls[0]?.[0]).toBe("https://fixture.urbanpiper.com/external/api/v1/orders/123/status/");
  });

  it("does not confirm failed or malformed responses or pass raw partner errors to staff", async () => {
    for (const response of [
      Response.json({ status: "error", message: config.apiKey }),
      Response.json({ status: "error", message: config.apiKey }, { status: 401 }),
      Response.json({ status: "error", message: config.apiKey }, { status: 400 }),
      new Response("invalid JSON"),
      new Response(null, { status: 429 }),
      new Error(config.apiKey)
    ]) {
      const request = vi.fn<typeof fetch>();
      if (response instanceof Error) request.mockRejectedValue(response);
      else request.mockResolvedValue(response);
      await expect(sendUrbanStatus(config, "123", "ready", request)).rejects.toMatchObject({
        name: "DomainError", message: expect.not.stringContaining(config.apiKey)
      });
    }
  });
});
