import type { CreateMenuEventInput, DeleteMenuEventInput, DomainEvent, UpdateMenuEventInput } from "@gaurav-pos/shared";
import { and, eq, isNull } from "drizzle-orm";

import type { HubOrm, SqliteDatabase } from "../../db/database.js";
import { alcoholProfiles, alcoholRecipeIngredients, alcoholStockLevels, menuEvents, menuItems, menuItemVariants } from "../../db/drizzle-schema.js";
import { DomainError } from "../errors.js";
import { makeId } from "../ids.js";

const ACTIVE_EVENT_SETTING = "active_menu_event_id";

export type ActiveMenuEvent = { id: string; name: string };
export type MenuEventReadModel = ActiveMenuEvent & { created_at: string; active: boolean; dish_count: number; drink_count: number };

export type MenuEventContext = {
  orm: HubOrm;
  db: SqliteDatabase;
  readSetting: (key: string) => string | undefined;
  writeSetting: (key: string, value: string) => void;
  removeMenuItem: (id: string) => unknown;
  verifyManagerApproval: (input: DeleteMenuEventInput["managerApproval"], action: string, aggregateType: string, aggregateId: string, requestedBy?: string) => void;
  appendEvent: (type: string, aggregateType: string, aggregateId: string, payload: unknown) => DomainEvent;
};

export function requireMenuEvent(db: SqliteDatabase, id: string): ActiveMenuEvent {
  const event = db.prepare("SELECT id, name FROM menu_events WHERE id = ? AND deleted_at IS NULL").get(id) as ActiveMenuEvent | undefined;
  if (!event) throw new DomainError("Event not found", 404);
  return event;
}

/** The event whose menu is in use, or null while the normal menu is. */
export function getActiveMenuEvent(ctx: Pick<MenuEventContext, "db" | "readSetting">): ActiveMenuEvent | null {
  const id = ctx.readSetting(ACTIVE_EVENT_SETTING);
  if (!id) return null;
  return (ctx.db.prepare("SELECT id, name FROM menu_events WHERE id = ? AND deleted_at IS NULL").get(id) as ActiveMenuEvent | undefined) ?? null;
}

export function listMenuEvents(ctx: MenuEventContext): MenuEventReadModel[] {
  const activeId = getActiveMenuEvent(ctx)?.id;
  const rows = ctx.db
    .prepare(
      `SELECT me.id, me.name, me.created_at,
        COUNT(CASE WHEN mi.active = 1 AND ap.menu_item_id IS NULL THEN 1 END) AS dish_count,
        COUNT(CASE WHEN mi.active = 1 AND ap.menu_item_id IS NOT NULL THEN 1 END) AS drink_count
       FROM menu_events me
       LEFT JOIN menu_items mi ON mi.event_id = me.id
       LEFT JOIN alcohol_profiles ap ON ap.menu_item_id = mi.id
       WHERE me.deleted_at IS NULL
       GROUP BY me.id
       ORDER BY me.created_at DESC, me.id`
    )
    .all() as Array<Omit<MenuEventReadModel, "active">>;
  return rows.map((row) => ({ ...row, active: row.id === activeId }));
}

export function createMenuEvent(ctx: MenuEventContext, input: CreateMenuEventInput): { id: string } {
  return ctx.db.transaction(() => {
    assertEventNameIsFree(ctx, input.name);
    const id = makeId("event");
    ctx.orm.insert(menuEvents).values({ id, name: input.name, createdAt: new Date().toISOString() }).run();
    const source = input.copyFrom ?? { menu: "empty" as const };
    if (source.menu === "event") requireMenuEvent(ctx.db, source.eventId);
    if (source.menu !== "empty") copyMenu(ctx, source.menu === "event" ? source.eventId : null, id);
    ctx.appendEvent("menu_event.created", "menu_event", id, { ...input, id });
    return { id };
  })();
}

export function updateMenuEvent(ctx: MenuEventContext, id: string, input: UpdateMenuEventInput): { id: string } {
  requireMenuEvent(ctx.db, id);
  assertEventNameIsFree(ctx, input.name, id);
  ctx.orm.update(menuEvents).set({ name: input.name }).where(eq(menuEvents.id, id)).run();
  ctx.appendEvent("menu_event.updated", "menu_event", id, { id, ...input });
  return { id };
}

/** Switches every order screen to an event's menu, or back to the normal menu with null. */
export function setActiveMenuEvent(ctx: MenuEventContext, eventId: string | null): { activeMenuEvent: ActiveMenuEvent | null } {
  const event = eventId ? requireMenuEvent(ctx.db, eventId) : null;
  if (event && !ctx.db.prepare("SELECT 1 FROM menu_items WHERE event_id = ? AND active = 1 LIMIT 1").get(event.id)) {
    throw new DomainError(`Add at least one item to the ${event.name} menu before starting it`);
  }
  ctx.writeSetting(ACTIVE_EVENT_SETTING, event?.id ?? "");
  ctx.appendEvent(event ? "menu_event.started" : "menu_event.stopped", "menu_event", event?.id ?? "normal", { activeMenuEvent: event });
  return { activeMenuEvent: event };
}

/** Removes the event and its menu. Items that were sold stay behind, switched off, for bills and reports. */
export function deleteMenuEvent(ctx: MenuEventContext, id: string, input: DeleteMenuEventInput): { id: string } {
  return ctx.db.transaction(() => {
    const event = requireMenuEvent(ctx.db, id);
    if (getActiveMenuEvent(ctx)?.id === id) throw new DomainError(`Stop ${event.name} before deleting it`);
    ctx.verifyManagerApproval(input.managerApproval, "menu_event.delete", "menu_event", id, input.managerApproval?.approvedBy ?? "manager");
    // Cocktails first, so the liquor they pour from is free to go too.
    const items = ctx.db
      .prepare(
        `SELECT mi.id FROM menu_items mi
         LEFT JOIN alcohol_profiles ap ON ap.menu_item_id = mi.id
         WHERE mi.event_id = ?
         ORDER BY COALESCE(ap.type, '') = 'plain_liquor', mi.id`
      )
      .all(id) as Array<{ id: string }>;
    for (const item of items) ctx.removeMenuItem(item.id);
    ctx.orm.update(menuEvents).set({ deletedAt: new Date().toISOString() }).where(eq(menuEvents.id, id)).run();
    ctx.appendEvent("menu_event.deleted", "menu_event", id, { id });
    return { id };
  })();
}

function assertEventNameIsFree(ctx: MenuEventContext, name: string, exceptId = ""): void {
  const taken = ctx.db.prepare("SELECT 1 FROM menu_events WHERE lower(name) = lower(?) AND deleted_at IS NULL AND id != ?").get(name, exceptId);
  if (taken) throw new DomainError(`There is already an event called ${name}`, 409);
}

function copyMenu(ctx: MenuEventContext, fromEventId: string | null, eventId: string): void {
  const now = new Date().toISOString();
  const source = ctx.orm
    .select()
    .from(menuItems)
    .where(and(fromEventId ? eq(menuItems.eventId, fromEventId) : isNull(menuItems.eventId), eq(menuItems.active, true)))
    .all();
  for (const item of source) {
    const id = makeId("menu");
    ctx.orm.insert(menuItems).values({ ...item, id, eventId }).run();
    const variants = ctx.orm.select().from(menuItemVariants).where(and(eq(menuItemVariants.menuItemId, item.id), eq(menuItemVariants.active, true))).all();
    for (const variant of variants) ctx.orm.insert(menuItemVariants).values({ ...variant, id: `${id}-${variant.kind}`, menuItemId: id }).run();
    const profile = ctx.orm.select().from(alcoholProfiles).where(eq(alcoholProfiles.menuItemId, item.id)).get();
    if (!profile) continue;
    // A copied liquor pours from the original's bottles, so there is one stock to count.
    const stockItemId = profile.type === "plain_liquor" ? profile.stockItemId ?? item.id : null;
    ctx.orm.insert(alcoholProfiles).values({ ...profile, menuItemId: id, stockItemId }).run();
    if (!stockItemId) ctx.orm.insert(alcoholStockLevels).values({ menuItemId: id, updatedAt: now }).run();
    const recipe = ctx.orm.select().from(alcoholRecipeIngredients).where(eq(alcoholRecipeIngredients.productMenuItemId, item.id)).all();
    for (const ingredient of recipe) ctx.orm.insert(alcoholRecipeIngredients).values({ ...ingredient, id: makeId("recipe"), productMenuItemId: id }).run();
  }
}
