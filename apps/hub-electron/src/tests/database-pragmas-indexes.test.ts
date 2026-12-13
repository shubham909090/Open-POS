import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HubDatabase } from "../db/database.js";

describe("hub database file settings and hot read indexes", () => {
  it("opens file databases in durable WAL mode and serves hot reads from indexes", () => {
    const root = mkdtempSync(join(tmpdir(), "gpos-db-pragmas-"));
    const database = new HubDatabase(join(root, "hub.sqlite"));
    database.migrate();
    const db = database.db;

    expect(db.pragma("journal_mode", { simple: true })).toBe("wal");
    expect(db.pragma("synchronous", { simple: true })).toBe(2);

    // No ANALYZE runs in production, so these plans match what a live Hub uses.
    const plan = (sql: string) =>
      (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as Array<{ detail: string }>).map((row) => row.detail).join(" | ");

    expect(plan(`SELECT oi.menu_item_id, SUM(oi.quantity) FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE o.pos_day_id = 'day' AND oi.status != 'cancelled' AND oi.menu_item_id IS NOT NULL GROUP BY oi.menu_item_id`)).toContain(
      "idx_orders_pos_day_status"
    );
    expect(plan("SELECT id FROM print_jobs p ORDER BY p.created_at DESC, p.rowid DESC LIMIT 20")).toBe("SCAN p USING INDEX idx_print_jobs_created");
    expect(plan("SELECT * FROM kots k WHERE k.order_id = 'o' ORDER BY k.created_at, k.rowid")).toContain("idx_kots_order_created");
    expect(plan("SELECT MAX(sequence) FROM kots")).toContain("idx_kots_sequence");

    database.close();
    rmSync(root, { recursive: true, force: true });
  });
});
