import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stockedLiquors } from "../renderer/components/alcohol/alcohol-edit-model.js";
import { ConvexSyncBridge } from "../sync/convex-sync.js";
import { createTestHub } from "./helpers.js";

type Item = { id: string; name: string; active: number; event_id: string | null; price_paise: number; variants: Array<{ id: string; kind: string }> };
type Bar = { items: Array<{ id: string; name: string; stock_item_id: string | null; large_bottle_ml: number; variants: Array<{ kind: string; label: string; volume_ml: number }>; sealed_large_count: number; recipeIngredients: Array<{ liquor_menu_item_id: string }> }>; storage: Array<{ id: string; sealed_large_count: number; open_large_ml: number; pending_large_ml: number }> };
const managerApproval = { pin: "1234", reason: "Event over", approvedBy: "manager" };
const shot = { label: "30 ml", kind: "shot" as const, pricePaise: 10_000, volumeMl: 30, inventoryAction: "large_ml" as const };

describe("menu events", () => {
  let hub: ReturnType<typeof createTestHub>;
  const boot = () => hub.orderService.bootstrap() as { menuItems: Item[]; activeMenuEvent: { id: string; name: string } | null };
  const menu = (eventId: string | null) => hub.orderService.listMenuItems(true, eventId) as Item[];
  const bar = (eventId?: string) => hub.orderService.listAlcoholCatalog(eventId) as Bar;
  const order = (menuItemId: string, tableId = "table-t1", menuItemVariantId?: string) =>
    hub.orderService.submitOrder({ tableId, captainId: "waiter-1", pax: 2, orderType: "dine_in", items: [{ menuItemId, menuItemVariantId, quantity: 1 }] });

  beforeEach(() => {
    hub = createTestHub();
    hub.orderService.setManagerPin({ newPin: "1234", updatedBy: "admin" });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    hub.database.close();
  });

  it("switches the menu in use and back without touching the normal menu", () => {
    const before = menu(null);
    const { id } = hub.orderService.createMenuEvent({ name: "Diwali Night" });
    expect(() => hub.orderService.setActiveMenuEvent(id)).toThrow("Add at least one item to the Diwali Night menu");
    const thali = hub.orderService.createMenuItem({ name: "Dal Fry", pricePaise: 90_000, eventId: id });
    hub.orderService.setActiveMenuEvent(id);
    expect(boot().activeMenuEvent).toEqual({ id, name: "Diwali Night" });
    expect(boot().menuItems.map((item) => item.id)).toEqual([thali.id]);
    expect(menu(null)).toEqual(before);
    expect(() => order("item-dal-fry")).toThrow("Dal Fry is not on the Diwali Night menu now in use");

    const { orderId } = order(thali.id);
    const bill = hub.orderService.generateBill(orderId);
    hub.orderService.settleBill(bill.billId, { receivedBy: "captain", method: "cash", amountPaise: 90_000 });
    hub.orderService.setActiveMenuEvent(null);
    expect(boot()).toMatchObject({ activeMenuEvent: null });
    expect(boot().menuItems.map((item) => item.id).sort()).toEqual(before.map((item) => item.id).sort());
    expect(() => order(thali.id)).toThrow("not on the normal menu now in use");
    // Event sales are part of the day's normal sales.
    expect(hub.orderService.getCurrentBusinessDaySummary()).toMatchObject({ finalSalesPaise: 90_000, paidBills: 1 });
  });

  it("lets a table that was already open finish with what it ordered", () => {
    const { orderId } = order("item-dal-fry");
    const { id } = hub.orderService.createMenuEvent({ name: "Wedding" });
    const starter = hub.orderService.createMenuItem({ name: "Starter", pricePaise: 5_000, eventId: id });
    hub.orderService.setActiveMenuEvent(id);
    const carried = boot().menuItems.find((item) => item.id === "item-dal-fry");
    expect(carried).toMatchObject({ name: "Dal Fry", active: 0 });
    order("item-dal-fry");
    order(starter.id);
    expect((hub.orderService.getOrder(orderId) as { items: Array<{ name_snapshot: string; quantity: number }> }).items.map((item) => [item.name_snapshot, item.quantity])).toEqual([["Dal Fry", 2], ["Starter", 1]]);
    expect(() => order("item-dal-fry", "table-t2")).toThrow("not on the Wedding menu");
  });

  it("copies a menu so that changing the copy leaves the original alone", () => {
    const first = hub.orderService.createMenuEvent({ name: "Navratri", copyFrom: { menu: "normal" } });
    const normal = menu(null).filter((item) => item.active);
    const copy = menu(first.id);
    expect(copy.map((item) => [item.name, item.price_paise, item.variants.length])).toEqual(normal.map((item) => [item.name, item.price_paise, item.variants.length]));
    const dal = copy.find((item) => item.name === "Dal Fry")!;
    hub.orderService.updateMenuItem(dal.id, { pricePaise: 77_700 });
    const again = hub.orderService.createMenuEvent({ name: "Navratri 2027", copyFrom: { menu: "event", eventId: first.id } });
    expect(menu(again.id).find((item) => item.name === "Dal Fry")).toMatchObject({ price_paise: 77_700 });
    expect(menu(null).find((item) => item.id === "item-dal-fry")!.price_paise).toBe(18_000);
    expect(() => hub.orderService.createMenuEvent({ name: "navratri" })).toThrow("already an event called navratri");
  });

  it("imports a CSV into the event only, even when names match the normal menu", () => {
    const { id } = hub.orderService.createMenuEvent({ name: "Brunch" });
    const count = menu(null).length;
    expect(hub.orderService.importMenuItemsFromCsv("name,price\nDal Fry,250\nPancakes,300", id)).toMatchObject({ created: 2, updated: 0, failed: 0 });
    expect(hub.orderService.importMenuItemsFromCsv("name,price\nPancakes,350", id)).toMatchObject({ created: 0, updated: 1 });
    expect(menu(null)).toHaveLength(count);
    expect(hub.orderService.bulkRemoveMenuItems("dish", { eventId: id, managerApproval })).toMatchObject({ deleted: 2 });
    expect(menu(null)).toHaveLength(count);
  });

  it("pours event drinks from the bar's own bottles", () => {
    const whisky = hub.orderService.createAlcoholItem({ type: "plain_liquor", name: "Test Whisky", largeBottleMl: 750, sealedLargeCount: 2, variants: [shot] });
    hub.orderService.createAlcoholItem({
      type: "prepared_product", name: "Test Sour", variants: [{ label: "Regular", kind: "default", pricePaise: 30_000, inventoryAction: "none" }], recipeIngredients: [{ liquorMenuItemId: whisky.id, mlPerUnit: 60 }]
    });
    const { id } = hub.orderService.createMenuEvent({ name: "Cocktail Night", copyFrom: { menu: "normal" } });
    // A liquor typed in again by name shares the same bottles; its opening stock is not counted twice.
    const second = hub.orderService.createMenuEvent({ name: "Bar Night" });
    hub.orderService.createAlcoholItem({ eventId: second.id, type: "plain_liquor", name: "test whisky", sealedLargeCount: 9, variants: [shot] });
    expect(bar(second.id).items[0]).toMatchObject({ stock_item_id: whisky.id, sealed_large_count: 2 });
    expect(bar().storage.filter((item) => item.sealed_large_count > 0)).toHaveLength(1);

    hub.orderService.setActiveMenuEvent(id);
    const copy = bar(id).items.find((item) => item.name === "Test Whisky")!;
    const sour = bar(id).items.find((item) => item.name === "Test Sour")!;
    order(copy.id);
    const { orderId } = order(sour.id);
    expect(bar().storage.find((item) => item.id === whisky.id)).toMatchObject({ pending_large_ml: 90 });
    const bill = hub.orderService.generateBill(orderId);
    hub.orderService.settleBill(bill.billId, { receivedBy: "captain", method: "cash", amountPaise: 40_000 });
    expect(bar().storage.find((item) => item.id === whisky.id)).toMatchObject({ sealed_large_count: 1, open_large_ml: 660, pending_large_ml: 0 });
  });

  it("keeps the bar's bottle size and never counts the same liquor twice", () => {
    const rum = hub.orderService.createAlcoholItem({ type: "plain_liquor", name: "Test Rum", largeBottleMl: 1_000, sealedLargeCount: 2, variants: [shot] });
    const { id } = hub.orderService.createMenuEvent({ name: "Rum Night" });
    const csv = "name,shot_price,large_price\nTest Rum,100,2500";
    for (const outcome of [{ created: 1 }, { updated: 1 }]) {
      expect(hub.orderService.importAlcoholItemsFromCsv(csv, "plain_liquor", id)).toMatchObject(outcome);
      const copy = bar(id).items[0]!;
      expect(copy).toMatchObject({ stock_item_id: rum.id, large_bottle_ml: 1_000 });
      expect(copy.variants.find((variant) => variant.kind === "large_bottle")).toMatchObject({ label: "1000 ml", volume_ml: 1_000 });
    }
    const special = hub.orderService.createAlcoholItem({ eventId: id, type: "plain_liquor", name: "Rum Special", variants: [shot] });
    expect(() => hub.orderService.updateAlcoholItem(special.id, { name: "test rum" })).toThrow("The bar already stocks test rum");
    hub.orderService.updateAlcoholItem(special.id, { name: "House Special" });
  });

  it("lets a copied event mix new drinks from a liquor only the first event stocked", () => {
    const first = hub.orderService.createMenuEvent({ name: "Goa Night" });
    const feni = hub.orderService.createAlcoholItem({ eventId: first.id, type: "plain_liquor", name: "Feni", variants: [shot] });
    const second = hub.orderService.createMenuEvent({ name: "Goa Night 2", copyFrom: { menu: "event", eventId: first.id } });
    expect(hub.orderService.importAlcoholItemsFromCsv("name,price,recipe\nPunch,300,Feni:30", "prepared_product", second.id)).toMatchObject({ created: 1, failed: 0 });
    const catalog = bar(second.id);
    expect(catalog.items.find((item) => item.name === "Punch")!.recipeIngredients).toMatchObject([{ liquor_menu_item_id: feni.id }]);
    expect(stockedLiquors(catalog as never, second.id).map((row) => row.id)).toContain(feni.id);
  });

  it("does not bring back a cancelled dish at the old menu's price", () => {
    const { orderId } = order("item-dal-fry");
    hub.orderService.submitOrder({ tableId: "table-t1", captainId: "waiter-1", pax: 2, orderType: "dine_in", items: [{ openName: "Papad", openPricePaise: 2_000, saleGroupId: "sg-food", quantity: 1 }] });
    hub.database.db.prepare("UPDATE order_items SET status = 'cancelled' WHERE order_id = ? AND menu_item_id = 'item-dal-fry'").run(orderId);
    const { id } = hub.orderService.createMenuEvent({ name: "Wedding" });
    hub.orderService.createMenuItem({ name: "Dal Fry", pricePaise: 35_000, eventId: id });
    hub.orderService.setActiveMenuEvent(id);
    expect(() => order("item-dal-fry")).toThrow("not on the Wedding menu");
  });

  it("deletes an event but keeps what it sold, and what an event still pours from", () => {
    const whisky = hub.orderService.createAlcoholItem({ type: "plain_liquor", name: "Test Whisky", variants: [shot] });
    const { id } = hub.orderService.createMenuEvent({ name: "One Day", copyFrom: { menu: "normal" } });
    hub.orderService.setActiveMenuEvent(id);
    const sold = menu(id).find((item) => item.name === "Dal Fry")!;
    const { orderId } = order(sold.id);
    expect(() => hub.orderService.deleteMenuEvent(id, { managerApproval })).toThrow("Stop One Day before deleting it");
    hub.orderService.setActiveMenuEvent(null);
    expect(hub.orderService.removeMenuItem(whisky.id)).toMatchObject({ deleted: false, active: false });
    expect(() => hub.orderService.deleteMenuEvent(id, {})).toThrow("Manager approval is required");
    hub.orderService.deleteMenuEvent(id, { managerApproval });
    expect(hub.orderService.listMenuEvents()).toEqual([]);
    expect(menu(id)).toMatchObject([{ id: sold.id, active: 0 }]);
    expect(hub.orderService.removeMenuItem(whisky.id)).toMatchObject({ deleted: true });
    expect(hub.orderService.generateBill(orderId).totalPaise).toBe(18_000);
  });

  it("comes back with its menu from a cloud backup", async () => {
    const setting = (key: string, value: string) => hub.database.db.prepare("INSERT OR REPLACE INTO hub_settings (key, value, updated_at) VALUES (?, ?, ?)").run(key, value, new Date().toISOString());
    hub.orderService.createAlcoholItem({ type: "plain_liquor", name: "Test Whisky", sealedLargeCount: 3, variants: [shot] });
    const { id } = hub.orderService.createMenuEvent({ name: "Holi", copyFrom: { menu: "normal" } });
    const expected = { menu: menu(id), bar: bar(id) };
    setting("cloud_backup_enabled", "1");
    setting("license_last_online_check_at", new Date().toISOString());
    const cloud = new Map<string, { domain: string; localId: string; payloadJson: string }>();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      const body = JSON.parse((init as RequestInit).body as string) as { rows?: Array<{ domain: string; localId: string; payloadJson: string }>; domain: string };
      if (String(url).endsWith("/push")) for (const row of body.rows ?? []) cloud.set(`${row.domain}:${row.localId}`, row);
      return new Response(JSON.stringify({ rows: [...cloud.values()].filter((row) => row.domain === body.domain) }), { status: 200 });
    });
    const sync = new ConvexSyncBridge(hub.database.orm, "https://example.convex.site", "secret", "install-main");
    for (let push = 0; push < 4; push += 1) await sync.pushPending();
    await sync.restoreFromCloud({ kind: "menu_catalog" });
    await sync.restoreFromCloud({ kind: "alcohol_stock" });
    expect(hub.orderService.listMenuEvents()).toMatchObject([{ id, name: "Holi" }]);
    expect({ menu: menu(id), bar: bar(id) }).toEqual(expected);
  });
});
