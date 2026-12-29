import type {
  AdjustAlcoholStockInput,
  CreateAlcoholItemInput,
  CreateMenuItemInput,
  DomainEvent,
  ResetAlcoholStockInput,
  UpdateAlcoholItemInput,
  UpdateMenuItemInput
} from "@gaurav-pos/shared";
import { eq } from "drizzle-orm";

import type { HubOrm, SqliteDatabase } from "../../db/database.js";
import { alcoholProfiles, alcoholStockLevels, menuItems, menuItemVariants } from "../../db/drizzle-schema.js";
import { DomainError } from "../errors.js";
import { makeId } from "../ids.js";
import type { AlcoholUsage } from "./alcohol-usage.js";
import { listAlcoholCatalogReadModel } from "./alcohol-catalog.js";
import { listAlcoholStockMovementReadModels, listAlcoholStorageReadModels } from "./alcohol-stock.js";
import {
  csvBoolean,
  csvInteger,
  csvMoneyToPaise,
  csvMoneyToPaiseOptional,
  csvText,
  parseCsvRows,
  requireCsvText
} from "./csv-import.js";
import { findMenuItemIdsByName } from "./menu-item-actions.js";
import type { AlcoholStockRow, CsvImportResult, MenuItemVariantRow } from "./types.js";

export type AlcoholActionContext = {
  orm: HubOrm;
  db: SqliteDatabase;
  calculatePendingAlcoholUsage: () => AlcoholUsage;
  listVariantsForMenuItems: (menuItemIds: string[], includeInactive: boolean) => Map<string, MenuItemVariantRow[]>;
  defaultAlcoholProductionUnitId: () => string | null;
  requireProductionUnit: (productionUnitId: string) => unknown;
  assertAlcoholRecipeMatchesType: (type: CreateAlcoholItemInput["type"], ingredients: CreateAlcoholItemInput["recipeIngredients"]) => void;
  assertAlcoholVariantsMatchType: (type: CreateAlcoholItemInput["type"], variants: CreateAlcoholItemInput["variants"]) => void;
  assertAlcoholHasSellableVariant: (active: boolean, variants?: CreateAlcoholItemInput["variants"], menuItemId?: string) => void;
  createMenuItem: (input: CreateMenuItemInput) => { id: string };
  updateMenuItem: (id: string, input: UpdateMenuItemInput) => { id: string };
  replaceAlcoholVariants: (menuItemId: string, variants: CreateAlcoholItemInput["variants"]) => void;
  replaceAlcoholRecipe: (menuItemId: string, ingredients: CreateAlcoholItemInput["recipeIngredients"]) => void;
  resolveProductionUnitRef: (value: string | null) => string | null;
  parseAlcoholRecipeCsv: (value: string | null, eventId: string | null) => Array<{ liquorMenuItemId: string; mlPerUnit: number }>;
  requireAlcoholStock: (menuItemId: string) => AlcoholStockRow;
  writeAlcoholStock: (menuItemId: string, sealedLarge: number, openLargeMl: number, sealedSmall: number, allowNegative?: boolean) => void;
  recordAlcoholMovement: (input: {
    menuItemId: string;
    sourceType: string;
    sourceId: string;
    deltaSealedLarge: number;
    deltaOpenLargeMl: number;
    deltaSealedSmall: number;
    balanceSealedLarge: number;
    balanceOpenLargeMl: number;
    balanceSealedSmall: number;
    approvedBy?: string | null;
  }) => void;
  verifyManagerApproval: (input: AdjustAlcoholStockInput["managerApproval"], action: string, aggregateType: string, aggregateId: string, requestedBy?: string) => void;
  verifyMasterApproval: (input: AdjustAlcoholStockInput["masterApproval"], action: string, aggregateType: string, aggregateId: string, requestedBy?: string) => void;
  appendEvent: (type: string, aggregateType: string, aggregateId: string, payload: unknown) => DomainEvent;
};

export function listAlcoholCatalog(ctx: AlcoholActionContext, eventId: string | null = null): unknown {
  return listAlcoholCatalogReadModel(ctx.db, ctx.listVariantsForMenuItems, listAlcoholStorage(ctx), eventId);
}

export function listAlcoholStorage(ctx: AlcoholActionContext): unknown[] {
  return listAlcoholStorageReadModels(ctx.db, ctx.calculatePendingAlcoholUsage());
}

export function createAlcoholItem(ctx: AlcoholActionContext, input: CreateAlcoholItemInput): { id: string } {
  const run = ctx.db.transaction(() => {
    const unitId = input.productionUnitId !== undefined ? input.productionUnitId : ctx.defaultAlcoholProductionUnitId();
    if (unitId) ctx.requireProductionUnit(unitId);
    ctx.assertAlcoholRecipeMatchesType(input.type, input.recipeIngredients ?? []);
    ctx.assertAlcoholVariantsMatchType(input.type, input.variants);
    ctx.assertAlcoholHasSellableVariant(input.active ?? true, input.variants);
    const firstVariant = input.variants.find((variant) => variant.active !== false) ?? input.variants[0];
    if (!firstVariant) throw new DomainError("At least one alcohol variation is required");
    const item = ctx.createMenuItem({
      name: input.name,
      pricePaise: firstVariant.pricePaise,
      productionUnitId: unitId ?? null,
      saleGroupId: "sg-alcohol",
      active: input.active ?? true,
      eventId: input.eventId
    });
    const stockItemId = input.eventId && input.type === "plain_liquor" ? findStockedLiquor(ctx, input.name) : null;
    const bottles = onSharedBottles(ctx, stockItemId, input);
    ctx.orm.delete(menuItemVariants).where(eq(menuItemVariants.menuItemId, item.id)).run();
    ctx.orm
      .insert(alcoholProfiles)
      .values({
        menuItemId: item.id,
        type: input.type,
        largeBottleMl: bottles.largeBottleMl ?? 750,
        smallBottleMl: bottles.smallBottleMl ?? 180,
        stockItemId
      })
      .run();
    if (!stockItemId) {
      ctx.orm
        .insert(alcoholStockLevels)
        .values({
          menuItemId: item.id,
          sealedLargeCount: input.sealedLargeCount ?? 0,
          openLargeMl: input.openLargeMl ?? 0,
          sealedSmallCount: input.sealedSmallCount ?? 0,
          updatedAt: new Date().toISOString()
        })
        .run();
    }
    ctx.replaceAlcoholVariants(item.id, bottles.variants ?? input.variants);
    ctx.replaceAlcoholRecipe(item.id, input.recipeIngredients ?? []);
    ctx.appendEvent("alcohol_item.created", "menu_item", item.id, { ...input, id: item.id });
    return item;
  });
  return run();
}

/** The normal bar's liquor of the same name. An event pours from those bottles instead of counting a second stock. */
function findStockedLiquor(ctx: AlcoholActionContext, name: string): string | null {
  const row = ctx.db
    .prepare(
      `SELECT mi.id FROM menu_items mi
       JOIN alcohol_profiles ap ON ap.menu_item_id = mi.id
       WHERE mi.event_id IS NULL AND ap.type = 'plain_liquor' AND lower(mi.name) = lower(?)
       ORDER BY mi.active DESC, mi.id
       LIMIT 1`
    )
    .get(name.trim()) as { id: string } | undefined;
  return row?.id ?? null;
}

/** Bottles shared with the bar are the bar's size, whatever was typed or left out here. */
function onSharedBottles<Variant extends CreateAlcoholItemInput["variants"][number]>(
  ctx: AlcoholActionContext,
  stockItemId: string | null,
  input: { largeBottleMl?: number; smallBottleMl?: number; variants?: Variant[] }
): { largeBottleMl?: number; smallBottleMl?: number; variants?: Variant[] } {
  const bar = stockItemId
    ? ctx.orm.select({ large: alcoholProfiles.largeBottleMl, small: alcoholProfiles.smallBottleMl }).from(alcoholProfiles).where(eq(alcoholProfiles.menuItemId, stockItemId)).get()
    : undefined;
  if (!bar) return input;
  return {
    largeBottleMl: bar.large,
    smallBottleMl: bar.small,
    variants: input.variants?.map((variant) => {
      const volumeMl = variant.kind === "large_bottle" ? bar.large : variant.kind === "small_bottle" ? bar.small : variant.volumeMl;
      return volumeMl === variant.volumeMl ? variant : { ...variant, volumeMl, label: `${volumeMl} ml` };
    })
  };
}

export function importAlcoholItemsFromCsv(
  ctx: AlcoholActionContext,
  csv: string,
  type: "plain_liquor" | "prepared_product",
  eventId: string | null = null
): CsvImportResult {
  const run = ctx.db.transaction(() => {
    const rows = parseCsvRows(csv);
    const result: CsvImportResult = { created: 0, updated: 0, failed: 0, ids: [], errors: [] };
    const seenNames = new Map<string, number>();
    for (const row of rows) {
      try {
        const name = requireCsvText(row, ["name", "item_name", "liquor_name", "product_name"]);
        const normalizedName = name.toLowerCase();
        const firstRow = seenNames.get(normalizedName);
        if (firstRow) throw new DomainError(`Duplicate item name in CSV (first used on row ${firstRow})`);
        seenNames.set(normalizedName, row.rowNumber);
        const productionUnitId = ctx.resolveProductionUnitRef(csvText(row, ["bar_counter", "kitchen_or_counter", "counter", "production_unit"]));
        const active = csvBoolean(csvText(row, ["active"]), true);
        const largeBottleMl = csvInteger(csvText(row, ["large_bottle_ml", "large_ml"]), 750);
        const smallBottleMl = csvInteger(csvText(row, ["small_bottle_ml", "small_ml"]), 180);
        const shotPricePaise = csvMoneyToPaiseOptional(csvText(row, ["shot_price", "price_30_ml", "thirty_ml_price"]));
        const smallPricePaise = csvMoneyToPaiseOptional(csvText(row, ["small_bottle_price", "small_price"]));
        const largePricePaise = csvMoneyToPaiseOptional(csvText(row, ["large_bottle_price", "large_price"]));
        const plainVariants: NonNullable<UpdateAlcoholItemInput["variants"]> = [
          ...(shotPricePaise > 0 ? [{ label: "30 ml", kind: "shot" as const, pricePaise: shotPricePaise, volumeMl: 30, inventoryAction: "large_ml" as const, sortOrder: 0, active: true }] : []),
          ...(smallPricePaise > 0 ? [{ label: `${smallBottleMl} ml`, kind: "small_bottle" as const, pricePaise: smallPricePaise, volumeMl: smallBottleMl, inventoryAction: "small_bottle" as const, sortOrder: 1, active: true }] : []),
          ...(largePricePaise > 0 ? [{ label: `${largeBottleMl} ml`, kind: "large_bottle" as const, pricePaise: largePricePaise, volumeMl: largeBottleMl, inventoryAction: "large_bottle" as const, sortOrder: 2, active: true }] : [])
        ];
        const regularVariant: NonNullable<UpdateAlcoholItemInput["variants"]> = type === "prepared_product"
          ? [
              {
                label: "Regular",
                kind: "default",
                pricePaise: csvMoneyToPaise(requireCsvText(row, ["price", "price_rupees", "rate"])),
                volumeMl: null,
                inventoryAction: "none",
                sortOrder: 0,
                active: true
              }
            ]
          : [];
        const recipeIngredients = type === "prepared_product"
          ? ctx.parseAlcoholRecipeCsv(csvText(row, ["recipe", "recipe_ml", "ingredients"]), eventId)
          : [];
        const matchingIds = findMenuItemIdsByName(ctx.db, name, eventId);
        if (matchingIds.length > 1) throw new DomainError(`Multiple menu items named "${name}" already exist. Rename duplicates before importing this row.`);
        const existingId = matchingIds[0];
        if (existingId) {
          const profile = ctx.orm
            .select({ type: alcoholProfiles.type })
            .from(alcoholProfiles)
            .where(eq(alcoholProfiles.menuItemId, existingId))
            .get();
          if (!profile) throw new DomainError(`A dish named "${name}" already exists`);
          if (profile.type !== type) {
            throw new DomainError(
              `Alcohol item "${name}" already exists as ${profile.type === "plain_liquor" ? "plain liquor" : "a prepared product"}`
            );
          }
          const variantsByKind = new Map(
            ctx.orm
              .select({ id: menuItemVariants.id, kind: menuItemVariants.kind })
              .from(menuItemVariants)
              .where(eq(menuItemVariants.menuItemId, existingId))
              .all()
              .map((variant) => [variant.kind, variant.id])
          );
          const importedVariants = (type === "plain_liquor" ? plainVariants : regularVariant).map((variant) => ({
            ...variant,
            id: variantsByKind.get(variant.kind)
          }));
          updateAlcoholItem(ctx, existingId, {
            name,
            productionUnitId,
            ...(type === "plain_liquor" ? { largeBottleMl, smallBottleMl } : {}),
            variants: importedVariants,
            recipeIngredients,
            active
          });
          result.updated += 1;
          result.ids.push(existingId);
          continue;
        }
        const created = type === "plain_liquor"
          ? createAlcoholItem(ctx, {
              eventId,
              type,
              name,
              productionUnitId,
              largeBottleMl,
              smallBottleMl,
              sealedLargeCount: csvInteger(csvText(row, ["sealed_large_count", "large_bottles", "large_stock"]), 0),
              openLargeMl: csvInteger(csvText(row, ["open_large_ml", "open_ml"]), 0),
              sealedSmallCount: csvInteger(csvText(row, ["sealed_small_count", "small_bottles", "small_stock"]), 0),
              variants: plainVariants,
              recipeIngredients: [],
              active
            })
          : createAlcoholItem(ctx, {
              eventId,
              type,
              name,
              productionUnitId,
              variants: regularVariant,
              recipeIngredients,
              active
            });
        result.created += 1;
        result.ids.push(created.id);
      } catch (error) {
        result.failed += 1;
        result.errors.push({ row: row.rowNumber, message: error instanceof Error ? error.message : "Could not import row" });
      }
    }
    return result;
  });
  return run();
}

export function updateAlcoholItem(ctx: AlcoholActionContext, id: string, requested: UpdateAlcoholItemInput): { id: string } {
  const run = ctx.db.transaction(() => {
    const existing = ctx.orm
      .select({ name: menuItems.name, eventId: menuItems.eventId, type: alcoholProfiles.type, active: menuItems.active, stockItemId: alcoholProfiles.stockItemId })
      .from(alcoholProfiles)
      .innerJoin(menuItems, eq(menuItems.id, alcoholProfiles.menuItemId))
      .where(eq(alcoholProfiles.menuItemId, id))
      .get();
    if (!existing) throw new DomainError("Alcohol item not found", 404);
    const input = { ...requested, ...onSharedBottles(ctx, existing.stockItemId, requested) };
    if (input.productionUnitId) ctx.requireProductionUnit(input.productionUnitId);
    if (input.type !== undefined && input.variants === undefined) throw new DomainError("Changing alcohol type requires variation setup");
    const nextType = input.type ?? (existing.type as "plain_liquor" | "prepared_product");
    const nextActive = input.active ?? Boolean(existing.active);
    const nextName = (input.name ?? existing.name).trim();
    if (existing.eventId && nextType === "plain_liquor" && (nextType !== existing.type || nextName.toLowerCase() !== existing.name.trim().toLowerCase())) {
      const stocked = findStockedLiquor(ctx, nextName);
      if (stocked && stocked !== existing.stockItemId) {
        throw new DomainError(`The bar already stocks ${nextName}. Add ${nextName} to this event as a new liquor, so both use the same bottles.`, 409);
      }
    }
    ctx.assertAlcoholRecipeMatchesType(nextType, input.recipeIngredients ?? []);
    if (input.variants) ctx.assertAlcoholVariantsMatchType(nextType, input.variants);
    ctx.assertAlcoholHasSellableVariant(nextActive, input.variants, id);
    const firstVariant = input.variants?.find((variant) => variant.active !== false) ?? input.variants?.[0];
    ctx.updateMenuItem(id, {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(firstVariant ? { pricePaise: firstVariant.pricePaise } : {}),
      ...(input.productionUnitId !== undefined ? { productionUnitId: input.productionUnitId } : {}),
      ...(input.active !== undefined ? { active: input.active } : {})
    });
    const profilePatch = {
      ...(input.type !== undefined ? { type: input.type } : {}),
      ...(input.largeBottleMl !== undefined ? { largeBottleMl: input.largeBottleMl } : {}),
      ...(input.smallBottleMl !== undefined ? { smallBottleMl: input.smallBottleMl } : {})
    };
    if (Object.keys(profilePatch).length > 0) {
      ctx.orm
        .update(alcoholProfiles)
        .set(profilePatch)
        .where(eq(alcoholProfiles.menuItemId, id))
        .run();
    }
    if (input.variants) ctx.replaceAlcoholVariants(id, input.variants);
    if (nextType === "plain_liquor") {
      ctx.replaceAlcoholRecipe(id, []);
    } else if (input.recipeIngredients) {
      ctx.replaceAlcoholRecipe(id, input.recipeIngredients);
    }
    ctx.appendEvent("alcohol_item.updated", "menu_item", id, { id, ...input });
    return { id };
  });
  return run();
}

export function adjustAlcoholStock(ctx: AlcoholActionContext, menuItemId: string, input: AdjustAlcoholStockInput): { id: string } {
  const run = ctx.db.transaction(() => {
    const stock = ctx.requireAlcoholStock(menuItemId);
    const lowersStock =
      input.mode === "delta"
        ? (input.sealedLargeCount ?? 0) < 0 || (input.openLargeMl ?? 0) < 0 || (input.sealedSmallCount ?? 0) < 0
        : false;
    const usesExactStock = input.mode === "set";
    if (usesExactStock || lowersStock) {
      if (!input.masterApproval) {
        throw new DomainError(usesExactStock ? "Master PIN is required for exact liquor stock edits" : "Master PIN is required for lowering liquor stock", 403);
      }
      ctx.verifyMasterApproval(
        input.masterApproval,
        usesExactStock ? "alcohol_stock.set_exact" : "alcohol_stock.lower",
        "menu_item",
        menuItemId,
        input.masterApproval?.approvedBy ?? "owner"
      );
    } else {
      ctx.verifyManagerApproval(input.managerApproval, "alcohol_stock.adjust", "menu_item", menuItemId, input.managerApproval?.approvedBy ?? "manager");
    }
    const next = {
      sealedLarge: input.mode === "set" ? (input.sealedLargeCount ?? stock.sealed_large_count) : stock.sealed_large_count + (input.sealedLargeCount ?? 0),
      openLargeMl: input.mode === "set" ? (input.openLargeMl ?? stock.open_large_ml) : stock.open_large_ml + (input.openLargeMl ?? 0),
      sealedSmall: input.mode === "set" ? (input.sealedSmallCount ?? stock.sealed_small_count) : stock.sealed_small_count + (input.sealedSmallCount ?? 0)
    };
    const balances = [
      { before: stock.sealed_large_count, after: next.sealedLarge, supplied: input.sealedLargeCount },
      { before: stock.open_large_ml, after: next.openLargeMl, supplied: input.openLargeMl },
      { before: stock.sealed_small_count, after: next.sealedSmall, supplied: input.sealedSmallCount }
    ];
    // Sales may leave a deficit. Corrections can improve it without fixing every field at once.
    if (balances.some(({ before, after, supplied }) => after < 0 && (after < before || (input.mode === "set" && supplied !== undefined)))) {
      throw new DomainError("Stock corrections cannot create or increase a negative balance");
    }
    ctx.writeAlcoholStock(menuItemId, next.sealedLarge, next.openLargeMl, next.sealedSmall, true);
    ctx.recordAlcoholMovement({
      menuItemId,
      sourceType: "manual_adjustment",
      sourceId: makeId("stockadj"),
      deltaSealedLarge: next.sealedLarge - stock.sealed_large_count,
      deltaOpenLargeMl: next.openLargeMl - stock.open_large_ml,
      deltaSealedSmall: next.sealedSmall - stock.sealed_small_count,
      balanceSealedLarge: next.sealedLarge,
      balanceOpenLargeMl: next.openLargeMl,
      balanceSealedSmall: next.sealedSmall,
      approvedBy: input.masterApproval?.approvedBy ?? input.managerApproval?.approvedBy ?? "manager"
    });
    ctx.appendEvent("alcohol_stock.adjusted", "menu_item", menuItemId, { menuItemId, mode: input.mode, approvedBy: input.masterApproval?.approvedBy ?? input.managerApproval?.approvedBy ?? "manager" });
    return { id: menuItemId };
  });
  return run();
}

export function listAlcoholStockMovements(ctx: AlcoholActionContext, limit = 100): unknown[] {
  return listAlcoholStockMovementReadModels(ctx.db, limit);
}

export function resetAlcoholStock(ctx: AlcoholActionContext, input: ResetAlcoholStockInput): { resetCount: number } {
  return ctx.db.transaction(() => {
    ctx.verifyMasterApproval(input.masterApproval, "alcohol_stock.reset", "alcohol_stock", "all", input.masterApproval.approvedBy);
    const stocks = ctx.orm.select().from(alcoholStockLevels)
      .innerJoin(alcoholProfiles, eq(alcoholProfiles.menuItemId, alcoholStockLevels.menuItemId))
      .where(eq(alcoholProfiles.type, "plain_liquor"))
      .all();
    const resetId = makeId("stockreset");
    let resetCount = 0;
    for (const { alcohol_stock_levels: stock } of stocks) {
      if (stock.sealedLargeCount === 0 && stock.openLargeMl === 0 && stock.sealedSmallCount === 0) continue;
      ctx.writeAlcoholStock(stock.menuItemId, 0, 0, 0);
      ctx.recordAlcoholMovement({
        menuItemId: stock.menuItemId,
        sourceType: "liquor_stock_reset",
        sourceId: resetId,
        deltaSealedLarge: -stock.sealedLargeCount,
        deltaOpenLargeMl: -stock.openLargeMl,
        deltaSealedSmall: -stock.sealedSmallCount,
        balanceSealedLarge: 0,
        balanceOpenLargeMl: 0,
        balanceSealedSmall: 0,
        approvedBy: input.masterApproval.approvedBy
      });
      resetCount += 1;
    }
    ctx.appendEvent("alcohol_stock.reset", "alcohol_stock", resetId, { resetCount, approvedBy: input.masterApproval.approvedBy, reason: input.masterApproval.reason });
    return { resetCount };
  })();
}
