import { afterEach, describe, expect, it, vi } from "vitest";
import type { DeliveryInbox, DeliveryOrder, DeliveryProvider } from "@gaurav-pos/shared";
import { createTestServer } from "./api-server-helpers.js";
import { urbanOrder, urbanStatus } from "./urbanpiper-fixtures.js";
import { realtimeEventForRole } from "../api/realtime-visibility.js";
import { getRealtimeInvalidationKeys } from "../renderer/realtime.js";
import { readDeliveryConfig, type DeliveryConfig } from "../config/delivery.js";
import { DeliveryService } from "../delivery/service.js";

const admin = { "x-device-token": "test-admin-token" };
const config: DeliveryConfig = {
  environment: "staging", username: "demo-user", apiKey: "demo-key", bizId: "324255235",
  webhookSecret: "test-only-webhook-key-with-32-characters"
};
const webhook = { "x-gaurav-delivery-key": config.webhookSecret };
const manual = {
  provider: "swiggy", reference: "78419", payment: "paid", totalPaise: 23450,
  items: [{ name: "Tandoori roti", quantity: 4 }]
};
const servers: ReturnType<typeof createTestServer>[] = [];
function setup(delivery?: DeliveryConfig) {
  const server = createTestServer({ delivery });
  servers.push(server);
  const { app, authService } = server;
  const pair = (role: "captain" | "waiter" | "kitchen") => {
    const { code } = authService.createPairingCode({ role, deviceName: role, expiresInMinutes: 5 });
    return { "x-device-token": authService.exchangePairingCode({ code, deviceName: role }).token };
  };
  const list = async () => (await app.inject({ url: "/delivery/orders", headers: admin })).json<DeliveryInbox>();
  const configure = (provider: DeliveryProvider = "swiggy", enabled = true, storeRef = "STR1") =>
    app.inject({ method: "PUT", url: "/settings/delivery/" + provider, headers: admin, payload: { enabled, storeRef } });
  const post = (url: string, payload: object, headers: Record<string, string> = admin) =>
    app.inject({ url, method: "POST", headers, payload });
  const relay = (payload = urbanOrder(), headers: Record<string, string> = webhook) =>
    post("/integrations/urbanpiper/orders", payload, headers);
  const event = (payload: ReturnType<typeof urbanStatus>) => post("/integrations/urbanpiper/status", payload, webhook);
  const change = (id: string, expectedStage: string, stage: string) =>
    post(`/delivery/orders/${id}/status`, { expectedStage, stage });
  return { ...server, pair, list, configure, post, relay, event, change };
}

afterEach(async () => {
  vi.unstubAllGlobals();
  for (const server of servers.splice(0)) {
    await server.app.close();
    server.database.close();
  }
});

describe("delivery orders", () => {
  it("works without an account and never touches restaurant bills, tables, or remote services", async () => {
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    const { list, post, app, relay, configure, database, change } = setup();
    expect(await list()).toMatchObject({ orders: [], connected: [] });
    expect((await relay()).statusCode).toBe(404);
    expect((await configure()).statusCode).toBe(409);
    expect((await configure("swiggy", false)).statusCode).toBe(200);
    const result = await post("/delivery/orders", manual);
    expect(result.statusCode).toBe(200);
    const { id } = result.json<DeliveryOrder>();
    expect((await post("/delivery/orders", manual)).statusCode).toBe(409);
    expect((await post("/delivery/orders", { ...manual, provider: "zomato" })).statusCode).toBe(200);
    expect((await list()).orders).toHaveLength(2);
    expect((await app.inject({ url: "/delivery/attention", headers: admin })).json()).toEqual({ count: 2 });
    expect((await change(id, "new", "completed")).statusCode).toBe(409);
    for (const [from, to] of [["new", "preparing"], ["preparing", "ready"], ["ready", "picked_up"], ["picked_up", "completed"]] as const) {
      expect((await change(id, from, to)).json()).toMatchObject({ stage: to, source: "manual" });
    }
    expect((await change(id, "new", "cancelled")).statusCode).toBe(409);
    const completed = (await list()).orders.find(order => order.id === id);
    expect(completed?.actions).toEqual([]);
    expect(completed?.changes.map(change => change.stage)).toEqual(["new", "preparing", "ready", "picked_up", "completed"]);
    expect(network).not.toHaveBeenCalled();
    expect(database.db.prepare("SELECT count(*) n FROM orders").get()).toEqual({ n: 0 });
    expect(database.db.prepare("SELECT count(*) n FROM bills").get()).toEqual({ n: 0 });
  });

  it("limits orders to captains and admins, and settings to admins", async () => {
    const { pair, app, post } = setup(config);
    expect((await app.inject({ url: "/delivery/orders" })).statusCode).toBe(401);
    const captain = pair("captain");
    expect((await app.inject({ url: "/delivery/orders", headers: captain })).statusCode).toBe(200);
    expect((await app.inject({ url: "/settings/delivery", headers: captain })).statusCode).toBe(403);
    expect((await app.inject({ method: "PUT", url: "/settings/delivery/swiggy", headers: captain, payload: { enabled: true, storeRef: "STR1" } })).statusCode).toBe(403);
    for (const role of ["waiter", "kitchen"] as const) {
      const headers = pair(role);
      expect((await app.inject({ url: "/delivery/orders", headers })).statusCode).toBe(403);
      expect((await app.inject({ url: "/delivery/attention", headers })).statusCode).toBe(403);
      expect((await post("/delivery/orders", manual, headers)).statusCode).toBe(403);
      expect(realtimeEventForRole({ type: "delivery.changed" }, role)).toBeNull();
    }
    expect(getRealtimeInvalidationKeys({ type: "delivery.changed" })).toContainEqual(["delivery-orders"]);
    const settings = await app.inject({ url: "/settings/delivery", headers: admin });
    expect(settings.body).not.toContain(config.webhookSecret);
    expect(settings.body).not.toContain(config.apiKey);
    expect(settings.body).not.toContain(config.username);
    expect((await app.inject({ url: "/delivery/orders", headers: webhook })).statusCode).toBe(401);
  });

  it("rejects invalid input, disabled channels, wrong business, outlet and webhook key", async () => {
    const { configure, relay, list, post } = setup(config);
    expect((await post("/delivery/orders", { ...manual, items: [] })).statusCode).toBe(400);
    expect((await post("/delivery/orders", { ...manual, totalPaise: -1 })).statusCode).toBe(400);
    expect((await configure("swiggy", true, " ")).statusCode).toBe(400);
    expect((await relay()).statusCode).toBe(403);
    expect((await configure()).statusCode).toBe(200);
    expect((await relay(urbanOrder(), admin)).statusCode).toBe(401);
    expect((await relay(urbanOrder(), { "x-gaurav-delivery-key": "x".repeat(config.webhookSecret.length) })).statusCode).toBe(401);
    expect((await relay(urbanOrder("zomato"))).statusCode).toBe(403);
    expect((await relay(urbanOrder("swiggy", 456, "wrong", "other"))).statusCode).toBe(403);
    const wrong = urbanOrder();
    wrong.order.details.biz_id += 1;
    expect((await relay(wrong)).statusCode).toBe(403);
    expect(await list()).toMatchObject({ orders: [], connected: ["swiggy"] });
  });

  it("deduplicates retries, supports replacement orders and ignores stale stages", async () => {
    const { configure, list, relay, event, app } = setup(config);
    await configure();
    await configure("zomato");
    const first = await relay();
    expect(first.statusCode).toBe(200);
    expect((await relay()).json()).toEqual(first.json());
    expect((await relay(urbanOrder("zomato"))).statusCode).toBe(409);
    expect((await relay(urbanOrder("zomato", 21900))).statusCode).toBe(200);
    expect((await event(urbanStatus("Food Ready"))).statusCode).toBe(200);
    await event(urbanStatus("Confirmed"));
    await event(urbanStatus("Food Ready"));
    await relay();
    expect((await event(urbanStatus("Completed", "zomato"))).statusCode).toBe(409);
    const inbox = await list();
    expect(inbox.orders).toHaveLength(2);
    const row = inbox.orders.find(order => order.provider === "swiggy");
    expect(row).toMatchObject({ id: first.json().order_ref_id, source: "urbanpiper", stage: "ready", actions: [], totalPaise: 32975 });
    expect(row?.changes).toHaveLength(2);
    expect(JSON.stringify(inbox)).not.toContain("private");
    const settings = (await app.inject({ url: "/settings/delivery", headers: admin })).json();
    expect(settings.channels.swiggy.lastReceivedAt).toBeTruthy();
    await event(urbanStatus("Cancelled"));
    await event(urbanStatus("Dispatched"));
    await relay(urbanOrder("swiggy", 21901));
    expect((await list()).orders.filter(o => o.provider === "swiggy").map(o => o.stage)).toEqual(["new", "cancelled"]);
  });

  it("shows safe webhook failures to staff and lets only admins clear the latest warning", async () => {
    const { relay, list, app, pair, event } = setup(config);
    await relay(urbanOrder(), admin);
    expect((await list()).issue).toBeUndefined();
    const bad = await app.inject({
      method: "POST", url: "/integrations/urbanpiper/orders", headers: { ...webhook, "content-type": "application/json" },
      payload: '{"private": invalid'
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.body).not.toContain("private");
    const first = (await list()).issue;
    expect(first?.kind).toBe("order");
    expect(JSON.stringify(first)).not.toContain("private");
    await event(urbanStatus("Completed"));
    const latest = (await list()).issue;
    expect(latest?.kind).toBe("status");
    const acknowledge = (id: string, headers = admin) =>
      app.inject({ method: "POST", url: `/settings/delivery/issues/${id}/acknowledge`, headers });
    expect((await acknowledge(first!.id)).statusCode).toBe(409);
    expect((await acknowledge(latest!.id, pair("captain"))).statusCode).toBe(403);
    expect((await list()).issue).toEqual(latest);
    expect((await acknowledge(latest!.id)).statusCode).toBe(200);
    expect((await list()).issue).toBeUndefined();
  });

  it("allows incoming orders without write credentials, and isolates staging data", async () => {
    const { configure, list, relay, change, database } = setup({ ...config, apiKey: "" });
    await configure();
    const id = (await relay()).json().order_ref_id;
    expect((await list()).orders[0]?.actions).toEqual([]);
    expect((await change(id, "new", "preparing")).statusCode).toBe(409);
    const production = new DeliveryService(database.orm, { ...config, environment: "production" }, vi.fn());
    expect(production.inbox()).toMatchObject({ orders: [], connected: [] });
    expect(production.settings().actionsConfigured).toBe(false);
  });

  it("only advances after provider success, keeps a failed order actionable, and blocks duplicate and unsupported writes", async () => {
    const network = vi.fn().mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ status: "success" })).mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", network);
    const { configure, list, relay, change } = setup(config);
    await configure();
    const id = (await relay()).json().order_ref_id;
    expect((await change(id, "new", "cancelled")).statusCode).toBe(409);
    expect((await change(id, "new", "preparing")).statusCode).toBe(502);
    expect((await list()).orders[0]).toMatchObject({ stage: "new", actions: ["preparing"] });
    expect((await change(id, "new", "preparing")).json()).toMatchObject({ stage: "preparing", actions: ["ready"] });
    expect((await change(id, "new", "preparing")).statusCode).toBe(409);
    expect((await change(id, "preparing", "ready")).json()).toMatchObject({ stage: "ready", actions: [] });
    expect(network).toHaveBeenCalledTimes(3);
    expect(network.mock.calls[2]?.[0]).toContain("/1005226/status/");
  });

  it("lets a partner cancellation win over an in-flight acceptance", async () => {
    let finish!: (response: Response) => void;
    const network = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
    vi.stubGlobal("fetch", network);
    const { configure, relay, event, change } = setup(config);
    await configure();
    const id = (await relay()).json().order_ref_id;
    const accepting = change(id, "new", "preparing").then(response => response.json());
    await vi.waitFor(() => expect(network).toHaveBeenCalledOnce());
    expect((await change(id, "new", "preparing")).statusCode).toBe(409);
    await event(urbanStatus("Cancelled"));
    finish(Response.json({ status: "success" }));
    expect(await accepting).toMatchObject({ stage: "cancelled", actions: [] });
  });

  it("distinguishes a customer request from confirmed cancellation and honors channel pause", async () => {
    const { configure, list, relay, event } = setup(config);
    await configure("zomato");
    await relay(urbanOrder("zomato"));
    await event(urbanStatus("customer_cancelled", "zomato"));
    expect((await list()).orders[0]).toMatchObject({ stage: "new", cancellationRequested: true, actions: [] });
    await event(urbanStatus("Cancelled", "zomato"));
    expect((await list()).orders[0]).toMatchObject({ stage: "cancelled", cancellationRequested: false });
    await configure("zomato", false);
    expect((await relay(urbanOrder("zomato", 82672))).statusCode).toBe(403);
    expect((await list()).connected).toEqual([]);
  });

  it("preserves references prepared before credentials are added without silently enabling the channel", async () => {
    const { configure, database } = setup(readDeliveryConfig({}));
    await configure("swiggy", false);
    const restarted = new DeliveryService(database.orm, config, vi.fn());
    expect(restarted.settings().channels.swiggy).toMatchObject({ storeRef: "STR1", enabled: false });
  });

  it("flags a late live order matching a manual ticket without automatically preparing or cancelling either", async () => {
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    const { configure, relay, list, post, change } = setup({ ...config, environment: "production" });
    await configure();
    const { id } = (await post("/delivery/orders", manual)).json<DeliveryOrder>();
    await post("/delivery/orders", { ...manual, provider: "zomato" });
    await relay(urbanOrder("swiggy", 1005226, manual.reference));
    const inbox = await list();
    expect(inbox.orders.filter(o => o.possibleDuplicate).map(o => o.source).sort()).toEqual(["manual", "urbanpiper"]);
    expect((await change(id, "new", "cancelled")).statusCode).toBe(200);
    const updated = await list();
    expect(updated.orders.some(o => o.possibleDuplicate)).toBe(false);
    expect(updated.orders.find(o => o.source === "urbanpiper")?.stage).toBe("new");
    expect(network).not.toHaveBeenCalled();
  });
});
