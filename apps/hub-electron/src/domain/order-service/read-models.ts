import { calculateLineTotal } from "@gaurav-pos/shared";
import { desc } from "drizzle-orm";

import type { HubOrm, SqliteDatabase } from "../../db/database.js";
import { cloudCommandFailures } from "../../db/drizzle-schema.js";
import { DomainError } from "../errors.js";
import { readBillDiscounts } from "./bill-discounts.js";
import type { BillRow } from "./types.js";

export function listKdsTickets(db: SqliteDatabase, productionUnitId: string): unknown[] {
  const rows = db
    .prepare(
      `SELECT k.id, k.order_id, k.production_unit_id, k.sequence, k.type, k.status, k.reason, k.note, k.created_at,
        t.name AS table_name, o.captain_id
       FROM kots k
       JOIN orders o ON o.id = k.order_id
       JOIN restaurant_tables t ON t.id = o.table_id
       JOIN production_units pu ON pu.id = k.production_unit_id
       WHERE k.production_unit_id = ? AND pu.kds_enabled = 1 AND k.status IN ('queued', 'preparing', 'ready')
       ORDER BY k.created_at ASC, k.rowid ASC
       LIMIT 250`
    )
    .all(productionUnitId);

  return rows.map((row) => ({
    ...(row as Record<string, unknown>),
    items: db
      .prepare("SELECT name_snapshot, quantity_delta, note_snapshot FROM kot_items WHERE kot_id = ? ORDER BY id")
      .all((row as { id: string }).id)
  }));
}

export function getOrderReadModel(db: SqliteDatabase, orderId: string): unknown {
  const order = db
    .prepare(
      `SELECT o.*, t.name AS table_name, f.name AS floor_name
       FROM orders o
       JOIN restaurant_tables t ON t.id = o.table_id
       JOIN floors f ON f.id = t.floor_id
       WHERE o.id = ?`
    )
    .get(orderId);
  if (!order) throw new DomainError("Order not found", 404);

  const items = db
    .prepare(
      `SELECT oi.*, pu.name AS production_unit_name
       FROM order_items oi
       LEFT JOIN production_units pu ON pu.id = oi.production_unit_id
       WHERE oi.order_id = ?
       ORDER BY oi.created_at, oi.id`
    )
    .all(orderId) as Array<{ id: string } & Record<string, unknown>>;
  const punches = new Map<string, { kot_sequence: number; kot_created_at: string; kot_ticket_label: string; kot_type: string }>();
  const kots = db
    .prepare(
      `SELECT k.*, pu.name AS production_unit_name
       FROM kots k
       JOIN production_units pu ON pu.id = k.production_unit_id
       WHERE k.order_id = ?
       ORDER BY k.created_at, k.rowid`
    )
    .all(orderId)
    .map((row) => {
      const kot = row as { id: string; sequence: number; created_at: string; ticket_label: string; type: string } & Record<string, unknown>;
      const kotItems = db
        .prepare("SELECT order_item_id, name_snapshot, quantity_delta FROM kot_items WHERE kot_id = ? ORDER BY id")
        .all(kot.id) as Array<{ order_item_id: string; name_snapshot: string; quantity_delta: number }>;
      // Reuse this order's ticket history; do not scan all historical ticket items.
      for (const item of kotItems) {
        if (item.quantity_delta > 0 && !punches.has(item.order_item_id)) {
          punches.set(item.order_item_id, { kot_sequence: kot.sequence, kot_created_at: kot.created_at, kot_ticket_label: kot.ticket_label, kot_type: kot.type });
        }
      }
      return { ...kot, items: kotItems };
    });
  const bill = db.prepare("SELECT * FROM bills WHERE order_id = ? ORDER BY created_at DESC LIMIT 1").get(orderId);
  const payments = (bill
    ? db.prepare("SELECT * FROM payments WHERE bill_id = ? ORDER BY created_at").all((bill as { id: string }).id)
    : []) as Array<{ amount_paise: number } & Record<string, unknown>>;
  const paidPaise = payments.reduce((total, payment) => total + ((payment as { amount_paise?: number }).amount_paise ?? 0), 0);
  const billRecord = bill as ({ final_total_paise?: number; total_paise?: number } & Record<string, unknown>) | undefined;
  const finalTotalPaise = billRecord?.final_total_paise ?? billRecord?.total_paise ?? 0;

  return {
    order,
    items: items.map((item) => ({ ...item, ...(punches.get(item.id) ?? { kot_sequence: null, kot_created_at: null, kot_ticket_label: null, kot_type: null }) })),
    kots,
    bill: bill
      ? {
          ...(bill as Record<string, unknown>),
          discounts: readBillDiscounts(bill as BillRow),
          paid_paise: paidPaise,
          remaining_paise: Math.max(0, finalTotalPaise - paidPaise)
        }
      : null,
    payments
  };
}

// Keep the frequent bootstrap response small while counting every unresolved
// ticket, including failures older than the recent activity window.
export function getPrintQueueCounts(db: SqliteDatabase) {
  const rows = db.prepare<[], { status: string; count: number }>(
    "SELECT status, COUNT(*) AS count FROM print_jobs WHERE status IN ('failed', 'interrupted', 'pending', 'printing') GROUP BY status"
  ).all();
  const counts = { failed: 0, active: 0, pending: 0 };
  for (const { status, count } of rows) {
    if (status === "pending") counts.pending = count;
    if (status === "pending" || status === "printing") counts.active += count;
    else counts.failed += count;
  }
  return counts;
}

export type QueueFilter = "failed" | "active";

export function listPrintJobReadModels(db: SqliteDatabase, limit: number, filter?: QueueFilter, offset = 0): unknown[] {
  const where = filter === "failed" ? "WHERE p.status IN ('failed', 'interrupted')"
    : filter === "active" ? "WHERE p.status IN ('pending', 'printing')" : "";
  return db
    .prepare(
      `SELECT p.id, p.target_type, p.target_id, p.production_unit_id, p.printer_host, p.printer_port, p.printer_name,
        p.status, p.attempts, p.last_error, p.created_at, p.updated_at,
        t.name AS table_name, b.bill_number, k.sequence AS ticket_sequence
       FROM print_jobs p
       LEFT JOIN bills b ON p.target_type = 'BILL' AND p.target_id = b.id
       LEFT JOIN kots k ON p.target_type IN ('KOT', 'BOT') AND p.target_id = k.id
       LEFT JOIN orders o ON o.id = COALESCE(b.order_id, k.order_id)
       LEFT JOIN restaurant_tables t ON t.id = o.table_id
       ${where}
       ORDER BY p.created_at DESC, p.rowid DESC
       LIMIT ? OFFSET ?`
    )
    .all(limit, offset);
}

export function getSyncStatusReadModel(orm: HubOrm, db: SqliteDatabase): unknown {
  const rows = db
    .prepare("SELECT status, COUNT(*) AS count FROM sync_outbox GROUP BY status ORDER BY status")
    .all() as Array<{ status: string; count: number }>;
  const lastEvent = db
    .prepare("SELECT event_id, type, created_at FROM event_log ORDER BY id DESC LIMIT 1")
    .get();
  const commandFailures = orm
    .select({
      commandId: cloudCommandFailures.commandId,
      type: cloudCommandFailures.type,
      error: cloudCommandFailures.error,
      failedAt: cloudCommandFailures.failedAt
    })
    .from(cloudCommandFailures)
    .orderBy(desc(cloudCommandFailures.failedAt))
    .limit(10)
    .all();
  return {
    counts: Object.fromEntries(rows.map((row) => [row.status, row.count])),
    lastEvent: lastEvent ?? null,
    commandFailures
  };
}

export function getCurrentOrderSummaries(db: SqliteDatabase, orderIds: string[]): Map<string, { totalPaise: number; itemCount: number; timerEndedAt: string | null }> {
  const uniqueOrderIds = [...new Set(orderIds)];
  if (uniqueOrderIds.length === 0) return new Map();
  const placeholders = uniqueOrderIds.map(() => "?").join(",");
  const rows = db
    .prepare(
      `SELECT order_id, unit_price_paise, quantity
       FROM order_items
       WHERE order_id IN (${placeholders})
         AND status != 'cancelled'
         AND quantity > 0`
    )
    .all(...uniqueOrderIds) as Array<{ order_id: string; unit_price_paise: number; quantity: number }>;
  const billedRows = db
    .prepare(
      `SELECT order_id, MAX(created_at) AS timer_ended_at
       FROM bills
       WHERE order_id IN (${placeholders})
       GROUP BY order_id`
    )
    .all(...uniqueOrderIds) as Array<{ order_id: string; timer_ended_at: string | null }>;
  const billedAtByOrder = new Map(billedRows.map((row) => [row.order_id, row.timer_ended_at]));
  const summaries = new Map<string, { totalPaise: number; itemCount: number; timerEndedAt: string | null }>();
  for (const item of rows) {
    const lineSubtotal = calculateLineTotal(item.unit_price_paise, item.quantity);
    const current = summaries.get(item.order_id) ?? { totalPaise: 0, itemCount: 0, timerEndedAt: billedAtByOrder.get(item.order_id) ?? null };
    current.totalPaise += lineSubtotal;
    current.itemCount += item.quantity;
    summaries.set(item.order_id, current);
  }
  for (const orderId of uniqueOrderIds) {
    if (!summaries.has(orderId)) summaries.set(orderId, { totalPaise: 0, itemCount: 0, timerEndedAt: billedAtByOrder.get(orderId) ?? null });
  }
  return summaries;
}
