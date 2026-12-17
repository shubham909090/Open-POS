import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AdmZip from "adm-zip";
import WebSocket from "ws";
import { createHubServer, isRealtimeEventVisibleForRole, realtimeEventForRole, resolvePairingHubUrl, selectPairingLanAddress } from "../api/server.js";
import { BackupService } from "../db/backup-service.js";
import { cloudCommandFailures, idempotencyRecords } from "../db/drizzle-schema.js";
import { EventBus } from "../domain/event-bus.js";
import { DryRunPrinterAdapter } from "../printing/escpos.js";
import { PrintJobService } from "../printing/print-job-service.js";
import { ConvexSyncBridge } from "../sync/convex-sync.js";
import { createTestHub } from "./helpers.js";
import {
  createFailingPrintTestServer,
  createFileBackedTestServer,
  createTestServer,
  expectNoSocketMessage,
  insertApiDailySnapshot,
  listenForWebSockets,
  pairTestDevice,
  pairingPayload,
  setTestManagerPin,
  testManagerApproval,
  waitForSocketClose,
  waitForSocketMessage,
  waitForSocketOpen
} from "./api-server-helpers.js";

describe("Hub API order and billing routes", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("submits KOT-only orders without processing kitchen print jobs", async () => {
    const { app, database } = createTestServer();
    const headers = { "x-device-token": "test-admin-token" };

    const response = await app.inject({
      method: "POST",
      url: "/orders/submit",
      headers,
      payload: {
        tableId: "table-t1",
        pax: 2,
        orderType: "dine_in",
        printMode: "kot",
        items: [{ menuItemId: "item-dal-fry", quantity: 1 }]
      }
    });

    expect(response.statusCode).toBe(200);
    expect(response.json<{ kotIds: string[]; printJobIds: string[]; processed: { printed: number; failed: number; skipped: number } }>()).toMatchObject({
      kotIds: expect.any(Array),
      printJobIds: [],
      processed: { printed: 0, failed: 0, skipped: 0 }
    });
    expect(database.db.prepare("SELECT COUNT(*) AS count FROM kots").get()).toEqual({ count: 1 });
    expect(database.db.prepare("SELECT COUNT(*) AS count FROM print_jobs").get()).toEqual({ count: 0 });

    await app.close();
    database.close();
  });

  it("generates and processes a printed bill in one bill action", async () => {
    const { app, database } = createTestServer();
    const headers = { "x-device-token": "test-admin-token" };
    const orderResponse = await app.inject({
      method: "POST",
      url: "/orders/submit",
      headers,
      payload: { tableId: "table-t1", pax: 1, orderType: "dine_in", printMode: "kot", items: [{ menuItemId: "item-dal-fry", quantity: 1 }] }
    });
    const order = orderResponse.json<{ orderId: string }>();

    const billResponse = await app.inject({ method: "POST", url: `/bills/${order.orderId}/generate`, headers });

    expect(billResponse.statusCode).toBe(200);
    expect(billResponse.json()).toMatchObject({
      billNumber: 1,
      printJobId: expect.any(String),
      processed: { printed: 1, failed: 0, skipped: 0 }
    });

    await app.close();
    database.close();
  });

  it("reprints a bill from order history without manager approval", async () => {
    const { app, database } = createTestServer();
    const headers = { "x-device-token": "test-admin-token" };
    const orderResponse = await app.inject({
      method: "POST",
      url: "/orders/submit",
      headers,
      payload: { tableId: "table-t1", pax: 1, orderType: "dine_in", printMode: "kot", items: [{ menuItemId: "item-dal-fry", quantity: 1 }] }
    });
    const order = orderResponse.json<{ orderId: string }>();
    const billResponse = await app.inject({ method: "POST", url: `/bills/${order.orderId}/generate`, headers });
    const bill = billResponse.json<{ billId: string }>();
    const summaryResponse = await app.inject({ method: "GET", url: "/business-day/current-summary", headers });

    const reprintResponse = await app.inject({ method: "POST", url: `/bills/${bill.billId}/history-reprint`, headers });

    expect(summaryResponse.statusCode).toBe(200);
    const summaryBill = summaryResponse.json<{ billSummaries: Array<{ subtotalPaise: number; taxPaise: number; totalPaise: number; items: Array<{ name: string; quantity: number }> }> }>().billSummaries[0];
    expect(summaryBill).toMatchObject({ subtotalPaise: 18000, taxPaise: 900, totalPaise: 18000 });
    expect(summaryBill?.items).toEqual([
      expect.objectContaining({ name: "Dal Fry", quantity: 1, unitPricePaise: 18000, lineTotalPaise: 18000 })
    ]);
    expect(reprintResponse.statusCode).toBe(200);
    expect(reprintResponse.json()).toMatchObject({ printJobId: expect.any(String), processed: { printed: 1, failed: 0, skipped: 0 } });
    expect(database.db.prepare("SELECT print_count FROM bills WHERE id = ?").get(bill.billId)).toEqual({ print_count: 2 });
    expect(database.db.prepare("SELECT COUNT(*) AS count FROM event_log WHERE type = 'bill.history_reprinted'").get()).toEqual({ count: 1 });
    const printJob = database.db.prepare("SELECT payload FROM print_jobs WHERE target_id = ? ORDER BY created_at DESC LIMIT 1").get(bill.billId) as { payload: string };
    expect(printJob.payload).not.toContain("REPRINT");

    await app.close();
    database.close();
  });

  it("returns closed-only range reports and lazily includes bill history", async () => {
    const { app, database } = createTestServer();
    const headers = { "x-device-token": "test-admin-token" };
    insertApiDailySnapshot(database, {
      id: "api-day-1",
      businessDate: "2026-05-01",
      finalSalesPaise: 10_000,
      billSummaries: [{ billId: "bill-1", billNumber: 1, orderId: "order-1", tableName: "T1", status: "paid", totalPaise: 10_000, discountPaise: 0, tipPaise: 0, finalTotalPaise: 10_000, paidPaise: 10_000, settledAt: "2026-05-01T18:00:00.000Z", payments: [], items: [] }]
    });
    insertApiDailySnapshot(database, { id: "api-day-open", businessDate: "2026-05-02", finalSalesPaise: 0, status: "active" });

    const summaryResponse = await app.inject({ method: "GET", url: "/reports/range?from=2026-05-01&to=2026-05-03", headers });
    const billsResponse = await app.inject({ method: "GET", url: "/reports/range?from=2026-05-01&to=2026-05-03&includeBills=true", headers });
    const invalidResponse = await app.inject({ method: "GET", url: "/reports/range?from=2026-05-03&to=2026-05-01", headers });

    expect(summaryResponse.statusCode).toBe(200);
    expect(summaryResponse.json()).toMatchObject({
      finalSalesPaise: 10_000,
      availableDays: [expect.objectContaining({ business_date: "2026-05-01" })],
      unfinalizedDates: ["2026-05-02"],
      skippedDates: ["2026-05-03"],
      missingDates: []
    });
    expect(summaryResponse.json()).not.toHaveProperty("billSummaries");
    expect(billsResponse.json()).toMatchObject({ billSummaries: [expect.objectContaining({ billId: "bill-1" })] });
    expect(invalidResponse.statusCode).toBe(400);

    await app.close();
    database.close();
  });

  it("lists finalized daily reports older than thirty days", async () => {
    const { app, database } = createTestServer();
    const headers = { "x-device-token": "test-admin-token" };
    for (let offset = 0; offset < 35; offset += 1) {
      const businessDate = new Date(Date.UTC(2026, 3, 1 + offset)).toISOString().slice(0, 10);
      insertApiDailySnapshot(database, {
        id: `api-old-day-${offset}`,
        businessDate,
        finalSalesPaise: 10_000 + offset
      });
    }

    const response = await app.inject({ method: "GET", url: "/reports/daily", headers });
    const reports = response.json<Array<{ business_date: string }>>();

    expect(response.statusCode).toBe(200);
    expect(reports).toHaveLength(35);
    expect(reports.at(0)?.business_date).toBe("2026-05-05");
    expect(reports.at(-1)?.business_date).toBe("2026-04-01");

    await app.close();
    database.close();
  });

  it("serves full CSV packs and configured Tally XML for finalized ranges", async () => {
    const { app, database } = createTestServer();
    const headers = { "x-device-token": "test-admin-token" };
    insertApiDailySnapshot(database, {
      id: "api-export-day",
      businessDate: "2026-05-04",
      grossSalesPaise: 12_000,
      discountPaise: 3_000,
      tipPaise: 1_000,
      finalSalesPaise: 10_000,
      cashPaise: 6_000,
      upiPaise: 4_000,
      groupSummaries: [
        { saleGroupId: "sg-food", name: "Food", kind: "food", quantity: 2, grossSalesPaise: 12_000, taxPaise: 600, finalSalesPaise: 10_000, ncQuantity: 0, ncGrossSalesPaise: 0 }
      ],
      billSummaries: [{ billId: "bill-api-export", billNumber: 9, orderId: "order-api-export", tableName: "T1", status: "paid", totalPaise: 12_000, discountPaise: 3_000, tipPaise: 1_000, finalTotalPaise: 10_000, paidPaise: 10_000, settledAt: "2026-05-04T19:00:00.000Z", payments: [], items: [] }]
    });

    const saved = await app.inject({
      method: "PUT",
      url: "/settings/tally-export",
      headers,
      payload: {
        voucherTypeName: "Sales",
        cashLedgerName: "Cash in Hand",
        upiLedgerName: "UPI Clearing",
        cardLedgerName: "Card Clearing",
        onlineLedgerName: "Online Aggregator",
        discountLedgerName: "Discount Allowed",
        tipLedgerName: "Tips Collected",
        saleLedgerNames: { "sg-food": "Food Revenue" }
      }
    });
    const invalid = await app.inject({
      method: "PUT",
      url: "/settings/tally-export",
      headers,
      payload: {
        voucherTypeName: "Sales",
        cashLedgerName: "",
        upiLedgerName: "UPI",
        cardLedgerName: "Card",
        onlineLedgerName: "Online",
        discountLedgerName: "Discounts Given",
        tipLedgerName: "Tips Received",
        saleLedgerNames: {}
      }
    });
    const csvResponse = await app.inject({ method: "GET", url: "/reports/range/export-csv?from=2026-05-04&to=2026-05-04", headers });
    const tallyResponse = await app.inject({ method: "GET", url: "/reports/range/export-tally?from=2026-05-04&to=2026-05-04", headers });
    insertApiDailySnapshot(database, { id: "api-export-open", businessDate: "2026-05-05", finalSalesPaise: 0, status: "active" });
    const incompleteResponse = await app.inject({ method: "GET", url: "/reports/range/export-csv?from=2026-05-04&to=2026-05-05", headers });

    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({ cashLedgerName: "Cash in Hand", saleLedgerNames: { "sg-food": "Food Revenue" } });
    expect(invalid.statusCode).toBe(400);
    expect(csvResponse.statusCode).toBe(200);
    expect(csvResponse.headers["content-disposition"]).toBe('attachment; filename="reports-2026-05-04-to-2026-05-04.zip"');
    expect(new AdmZip(csvResponse.rawPayload).readAsText("bill-history.csv")).toContain("bill-api-export");
    expect(tallyResponse.statusCode).toBe(200);
    expect(tallyResponse.headers["content-disposition"]).toBe('attachment; filename="tally-2026-05-04-to-2026-05-04.xml"');
    expect(tallyResponse.body).toContain("<LEDGERNAME>Food Revenue</LEDGERNAME>");
    expect(tallyResponse.body).toContain("<AMOUNT>120.00</AMOUNT>");
    expect(incompleteResponse.statusCode).toBe(400);
    expect(incompleteResponse.json()).toMatchObject({ error: expect.stringContaining("Unfinalized reports: 2026-05-05") });

    await app.close();
    database.close();
  });

  it("lets captain devices save Tally export ledger settings for report exports", async () => {
    const { app, database } = createTestServer();
    await setTestManagerPin(app);
    const captain = await pairTestDevice(app, "captain", "Captain reports");
    const captainHeaders = { "x-device-token": captain.token };

    const response = await app.inject({
      method: "PUT",
      url: "/settings/tally-export",
      headers: captainHeaders,
      payload: {
        voucherTypeName: "Sales",
        cashLedgerName: "Counter Cash",
        upiLedgerName: "UPI",
        cardLedgerName: "Card",
        onlineLedgerName: "Online",
        discountLedgerName: "Discounts Given",
        tipLedgerName: "Tips Received",
        saleLedgerNames: { "sg-food": "Sales - Food" }
      }
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ cashLedgerName: "Counter Cash", saleLedgerNames: { "sg-food": "Sales - Food" } });

    await app.close();
    database.close();
  });

  it("creates and changes master PIN before editing paid history bills through owner approval", async () => {
    const { app, database } = createTestServer();
    const headers = { "x-device-token": "test-admin-token" };
    const orderResponse = await app.inject({
      method: "POST",
      url: "/orders/submit",
      headers,
      payload: { tableId: "table-t1", pax: 1, orderType: "dine_in", printMode: "kot", items: [{ menuItemId: "item-dal-fry", quantity: 1 }] }
    });
    const order = orderResponse.json<{ orderId: string }>();
    const billResponse = await app.inject({ method: "POST", url: `/bills/${order.orderId}/generate`, headers });
    const bill = billResponse.json<{ billId: string; totalPaise: number }>();
    await app.inject({ method: "POST", url: `/bills/${bill.billId}/settle`, headers, payload: { method: "cash", amountPaise: bill.totalPaise, receivedBy: "captain" } });

    const initialStatus = await app.inject({ method: "GET", url: "/settings/master-pin/status", headers });
    const created = await app.inject({
      method: "PUT",
      url: "/settings/master-pin",
      headers,
      payload: { newPin: "9876", confirmPin: "9876", updatedBy: "owner" }
    });
    const missingCurrentChange = await app.inject({
      method: "PUT",
      url: "/settings/master-pin",
      headers,
      payload: { newPin: "1111", confirmPin: "1111", updatedBy: "owner" }
    });
    const changed = await app.inject({
      method: "PUT",
      url: "/settings/master-pin",
      headers,
      payload: { currentPin: "9876", newPin: "1111", confirmPin: "1111", updatedBy: "owner" }
    });
    const badEdit = await app.inject({
      method: "POST",
      url: `/bills/${bill.billId}/history-edit`,
      headers,
      payload: {
        items: [{ menuItemId: "item-dal-fry", quantity: 2 }],
        payments: [{ method: "cash", amountPaise: 36_000 }],
        masterApproval: { pin: "1234", reason: "Owner history edit", approvedBy: "owner" }
      }
    });
    const edited = await app.inject({
      method: "POST",
      url: `/bills/${bill.billId}/history-edit`,
      headers,
      payload: {
        items: [{ menuItemId: "item-dal-fry", quantity: 2 }],
        payments: [
          { method: "upi", amountPaise: 20_000, reference: "UPI-edited" },
          { method: "card", amountPaise: 16_000, reference: "UPI-edited" }
        ],
        masterApproval: { pin: "1111", reason: "Owner history edit", approvedBy: "owner" }
      }
    });

    expect(initialStatus.json()).toEqual({ masterPinConfigured: false });
    expect(created.statusCode).toBe(200);
    expect(created.json()).toEqual({ configured: true });
    expect(missingCurrentChange.statusCode).toBe(403);
    expect(changed.statusCode).toBe(200);
    expect(badEdit.statusCode).toBe(403);
    expect(edited.statusCode).toBe(200);
    expect(edited.json()).toMatchObject({
      billId: bill.billId,
      revisionNumber: 2,
      totalPaise: 36_000,
      printJobIds: [expect.any(String)],
      printJobId: expect.any(String),
      modified: true,
      processed: { printed: 1, failed: 0, skipped: 0 }
    });
    expect(database.db.prepare("SELECT method, amount_paise, reference FROM payments WHERE bill_id = ? ORDER BY method").all(bill.billId)).toEqual([
      { method: "card", amount_paise: 16_000, reference: "UPI-edited" },
      { method: "upi", amount_paise: 20_000, reference: "UPI-edited" }
    ]);
    expect(database.db.prepare("SELECT COUNT(*) AS count FROM event_log WHERE type = 'bill.history_edited'").get()).toEqual({ count: 1 });

    await app.close();
    database.close();
  });

  it("saves paid history bill edits without queueing a bill print job", async () => {
    const { app, database } = createTestServer();
    const headers = { "x-device-token": "test-admin-token" };
    const orderResponse = await app.inject({
      method: "POST",
      url: "/orders/submit",
      headers,
      payload: { tableId: "table-t1", pax: 1, orderType: "dine_in", printMode: "kot", items: [{ menuItemId: "item-dal-fry", quantity: 1 }] }
    });
    const order = orderResponse.json<{ orderId: string }>();
    const billResponse = await app.inject({ method: "POST", url: `/bills/${order.orderId}/generate`, headers });
    const bill = billResponse.json<{ billId: string; totalPaise: number }>();
    await app.inject({ method: "POST", url: `/bills/${bill.billId}/settle`, headers, payload: { method: "cash", amountPaise: bill.totalPaise, receivedBy: "captain" } });
    await app.inject({
      method: "PUT",
      url: "/settings/master-pin",
      headers,
      payload: { newPin: "9876", confirmPin: "9876", updatedBy: "owner" }
    });
    const beforePrintJobs = database.db.prepare("SELECT COUNT(*) AS count FROM print_jobs WHERE target_id = ? AND target_type = 'BILL'").get(bill.billId);

    const edited = await app.inject({
      method: "POST",
      url: `/bills/${bill.billId}/history-edit`,
      headers,
      payload: {
        saveMode: "save",
        items: [{ menuItemId: "item-dal-fry", quantity: 2 }],
        payments: [{ method: "cash", amountPaise: 36_000 }],
        masterApproval: { pin: "9876", reason: "Owner history edit", approvedBy: "owner" }
      }
    });

    expect(edited.statusCode).toBe(200);
    expect(edited.json()).toMatchObject({ billId: bill.billId, revisionNumber: 2, totalPaise: 36_000, modified: true });
    expect(edited.json()).toHaveProperty("printJobIds", []);
    expect(edited.json()).not.toHaveProperty("printJobId");
    expect(edited.json()).not.toHaveProperty("processed");
    expect(database.db.prepare("SELECT COUNT(*) AS count FROM print_jobs WHERE target_id = ? AND target_type = 'BILL'").get(bill.billId)).toEqual(beforePrintJobs);

    await app.close();
    database.close();
  });

  it("records exact before/after audit details for paid history bill edits and protects the audit view with Master PIN", async () => {
    const { app, database } = createTestServer();
    const headers = { "x-device-token": "test-admin-token" };
    try {
      await app.inject({
        method: "PUT",
        url: "/settings/master-pin",
        headers,
        payload: { newPin: "9876", confirmPin: "9876", updatedBy: "owner" }
      });
      const orderResponse = await app.inject({
        method: "POST",
        url: "/orders/submit",
        headers,
        payload: { tableId: "table-t1", pax: 1, orderType: "dine_in", printMode: "kot", items: [{ menuItemId: "item-dal-fry", quantity: 1 }] }
      });
      const order = orderResponse.json<{ orderId: string }>();
      const billResponse = await app.inject({ method: "POST", url: `/bills/${order.orderId}/generate`, headers });
      const bill = billResponse.json<{ billId: string; billNumber: number; totalPaise: number }>();
      const day = database.db.prepare("SELECT business_date FROM pos_days LIMIT 1").get() as { business_date: string };
      await app.inject({ method: "POST", url: `/bills/${bill.billId}/settle`, headers, payload: { method: "cash", amountPaise: bill.totalPaise } });

      const edited = await app.inject({
        method: "POST",
        url: `/bills/${bill.billId}/history-edit`,
        headers,
        payload: {
          items: [{ menuItemId: "item-dal-fry", quantity: 2 }],
          payments: [{ method: "upi", amountPaise: 36_000, reference: "UPI-edited" }],
          masterApproval: { pin: "9876", reason: "Owner history edit", approvedBy: "owner" }
        }
      });
      const blocked = await app.inject({
        method: "POST",
        url: "/reports/modified-bills/search",
        headers,
        payload: { from: day.business_date, to: day.business_date, masterApproval: { pin: "1111", reason: "View modified bills", approvedBy: "owner" } }
      });
      const auditResponse = await app.inject({
        method: "POST",
        url: "/reports/modified-bills/search",
        headers,
        payload: { from: day.business_date, to: day.business_date, exactSearch: String(bill.billNumber), masterApproval: { pin: "9876", reason: "View modified bills", approvedBy: "owner" } }
      });
      const emptySearch = await app.inject({
        method: "POST",
        url: "/reports/modified-bills/search",
        headers,
        payload: { from: day.business_date, to: day.business_date, exactSearch: "9999", masterApproval: { pin: "9876", reason: "View modified bills", approvedBy: "owner" } }
      });

      expect(edited.statusCode).toBe(200);
      expect(blocked.statusCode).toBe(403);
      expect(auditResponse.statusCode).toBe(200);
      expect(emptySearch.json()).toMatchObject({ rows: [] });
      const [audit] = auditResponse.json<{ rows: Array<{
        billId: string;
        billNumber: number;
        orderId: string;
        businessDate: string;
        changeType: string;
        approvalType: string;
        approvedBy: string;
        actor: { deviceId: string; name: string; role: string };
        before: { finalTotalPaise: number; items: Array<{ name: string; quantity: number }>; payments: Array<{ method: string; amountPaise: number }> };
        after: { finalTotalPaise: number; items: Array<{ name: string; quantity: number }>; payments: Array<{ method: string; amountPaise: number }> };
        changes: Array<{ kind: string; label: string; before: string; after: string }>;
      }> }>().rows;
      expect(audit).toMatchObject({
        billId: bill.billId,
        billNumber: bill.billNumber,
        orderId: order.orderId,
        businessDate: day.business_date,
        changeType: "history_edit",
        approvalType: "master",
        approvedBy: "owner",
        actor: { deviceId: "device-local-admin", name: "Local Admin", role: "admin" },
        before: { finalTotalPaise: 18_000, items: [{ name: "Dal Fry", quantity: 1 }], payments: [{ method: "cash", amountPaise: 18_000 }] },
        after: { finalTotalPaise: 36_000, items: [{ name: "Dal Fry", quantity: 2 }], payments: [{ method: "upi", amountPaise: 36_000 }] }
      });
      expect(audit?.changes).toEqual(expect.arrayContaining([
        { kind: "item_quantity", label: "Dal Fry", before: "1", after: "2" },
        { kind: "payment_removed", label: "cash", before: "18000", after: "0" },
        { kind: "payment_added", label: "upi (UPI-edited)", before: "0", after: "36000" },
        { kind: "final_total", label: "Final total", before: "18000", after: "36000" }
      ]));
      expect(database.db.prepare("SELECT COUNT(*) AS count FROM event_log WHERE type = 'bill.history_edited'").get()).toEqual({ count: 1 });
    } finally {
      await app.close();
      database.close();
    }
  });

  it("tracks payment reference-only history edits in modified bill audits", async () => {
    const { app, database } = createTestServer();
    const headers = { "x-device-token": "test-admin-token" };
    try {
      await app.inject({
        method: "PUT",
        url: "/settings/master-pin",
        headers,
        payload: { newPin: "9876", confirmPin: "9876", updatedBy: "owner" }
      });
      const orderResponse = await app.inject({
        method: "POST",
        url: "/orders/submit",
        headers,
        payload: { tableId: "table-t1", pax: 1, orderType: "dine_in", printMode: "kot", items: [{ menuItemId: "item-dal-fry", quantity: 1 }] }
      });
      const order = orderResponse.json<{ orderId: string }>();
      const billResponse = await app.inject({ method: "POST", url: `/bills/${order.orderId}/generate`, headers });
      const bill = billResponse.json<{ billId: string; billNumber: number; totalPaise: number }>();
      const day = database.db.prepare("SELECT business_date FROM pos_days LIMIT 1").get() as { business_date: string };
      await app.inject({
        method: "POST",
        url: `/bills/${bill.billId}/settle`,
        headers,
        payload: { receivedBy: "captain", payments: [{ method: "upi", amountPaise: bill.totalPaise, reference: "REF-1" }] }
      });

      const edited = await app.inject({
        method: "POST",
        url: `/bills/${bill.billId}/history-edit`,
        headers,
        payload: {
          items: [{ menuItemId: "item-dal-fry", quantity: 1 }],
          payments: [{ method: "upi", amountPaise: bill.totalPaise, reference: "REF-2" }],
          masterApproval: { pin: "9876", reason: "Correct UPI reference", approvedBy: "owner" }
        }
      });
      const auditResponse = await app.inject({
        method: "POST",
        url: "/reports/modified-bills/search",
        headers,
        payload: { from: day.business_date, to: day.business_date, exactSearch: String(bill.billNumber), masterApproval: { pin: "9876", reason: "View modified bills", approvedBy: "owner" } }
      });

      expect(edited.statusCode).toBe(200);
      expect(auditResponse.statusCode).toBe(200);
      const [audit] = auditResponse.json<{ rows: Array<{ changes: Array<{ kind: string; label: string; before: string; after: string }> }> }>().rows;
      expect(audit?.changes).toEqual(expect.arrayContaining([
        { kind: "payment_removed", label: "upi (REF-1)", before: String(bill.totalPaise), after: "0" },
        { kind: "payment_added", label: "upi (REF-2)", before: "0", after: String(bill.totalPaise) }
      ]));
    } finally {
      await app.close();
      database.close();
    }
  });

  it("records pending bill revisions with the authenticated device actor", async () => {
    const { app, database } = createTestServer();
    const headers = { "x-device-token": "test-admin-token" };
    try {
      await setTestManagerPin(app);
      await app.inject({
        method: "PUT",
        url: "/settings/master-pin",
        headers,
        payload: { newPin: "9876", confirmPin: "9876", updatedBy: "owner" }
      });
      const orderResponse = await app.inject({
        method: "POST",
        url: "/orders/submit",
        headers,
        payload: { tableId: "table-t1", pax: 1, orderType: "dine_in", printMode: "kot", items: [{ menuItemId: "item-dal-fry", quantity: 1 }] }
      });
      const order = orderResponse.json<{ orderId: string }>();
      const billResponse = await app.inject({ method: "POST", url: `/bills/${order.orderId}/generate`, headers });
      const bill = billResponse.json<{ billId: string; billNumber: number }>();
      const day = database.db.prepare("SELECT business_date FROM pos_days LIMIT 1").get() as { business_date: string };

      const revised = await app.inject({
        method: "POST",
        url: `/bills/${bill.billId}/revise`,
        headers,
        payload: {
          items: [{ menuItemId: "item-dal-fry", quantity: 2 }],
          managerApproval: { pin: "1234", reason: "Pending bill correction", approvedBy: "manager" }
        }
      });
      const auditResponse = await app.inject({
        method: "POST",
        url: "/reports/modified-bills/search",
        headers,
        payload: { from: day.business_date, to: day.business_date, exactSearch: order.orderId, masterApproval: { pin: "9876", reason: "View modified bills", approvedBy: "owner" } }
      });

      expect(revised.statusCode).toBe(200);
      expect(auditResponse.statusCode).toBe(200);
      expect(auditResponse.json()).toMatchObject({
        rows: [
          expect.objectContaining({
            billId: bill.billId,
            billNumber: bill.billNumber,
            orderId: order.orderId,
            changeType: "pending_revision",
            approvalType: "manager",
            approvedBy: "manager",
            actor: { deviceId: "device-local-admin", name: "Local Admin", role: "admin" },
            before: expect.objectContaining({ finalTotalPaise: 18_000 }),
            after: expect.objectContaining({ finalTotalPaise: 36_000 })
          })
        ]
      });
    } finally {
      await app.close();
      database.close();
    }
  });

  it("records adjusted reprints as pending bill modification audits", async () => {
    const { app, database } = createTestServer();
    const headers = { "x-device-token": "test-admin-token" };
    try {
      await setTestManagerPin(app);
      await app.inject({
        method: "PUT",
        url: "/settings/master-pin",
        headers,
        payload: { newPin: "9876", confirmPin: "9876", updatedBy: "owner" }
      });
      const orderResponse = await app.inject({
        method: "POST",
        url: "/orders/submit",
        headers,
        payload: { tableId: "table-t1", pax: 1, orderType: "dine_in", printMode: "kot", items: [{ menuItemId: "item-dal-fry", quantity: 1 }] }
      });
      const order = orderResponse.json<{ orderId: string }>();
      const billResponse = await app.inject({ method: "POST", url: `/bills/${order.orderId}/generate`, headers });
      const bill = billResponse.json<{ billId: string; billNumber: number }>();
      const day = database.db.prepare("SELECT business_date FROM pos_days LIMIT 1").get() as { business_date: string };

      const reprint = await app.inject({
        method: "POST",
        url: `/bills/${bill.billId}/reprint`,
        headers,
        payload: {
          reason: "Correct pending discount",
          discountType: "amount",
          discountValue: 3000,
          managerApproval: { pin: "1234", reason: "Correct pending discount", approvedBy: "manager" }
        }
      });
      const auditResponse = await app.inject({
        method: "POST",
        url: "/reports/modified-bills/search",
        headers,
        payload: { from: day.business_date, to: day.business_date, exactSearch: String(bill.billNumber), masterApproval: { pin: "9876", reason: "View modified bills", approvedBy: "owner" } }
      });

      expect(reprint.statusCode).toBe(200);
      expect(auditResponse.statusCode).toBe(200);
      expect(auditResponse.json()).toMatchObject({
        rows: [
          expect.objectContaining({
            billId: bill.billId,
            billNumber: bill.billNumber,
            orderId: order.orderId,
            changeType: "pending_revision",
            approvalType: "manager",
            approvedBy: "manager",
            actor: { deviceId: "device-local-admin", name: "Local Admin", role: "admin" },
            before: expect.objectContaining({ discountPaise: 0, finalTotalPaise: 18_000 }),
            after: expect.objectContaining({ discountPaise: 3_000, finalTotalPaise: 15_000 })
          })
        ]
      });
      expect(auditResponse.json<{ rows: Array<{ changes: Array<{ kind: string; label: string; before: string; after: string }> }> }>().rows[0]?.changes).toEqual(expect.arrayContaining([
        { kind: "discount", label: "Discount", before: "0", after: "3000" },
        { kind: "final_total", label: "Final total", before: "18000", after: "15000" }
      ]));
    } finally {
      await app.close();
      database.close();
    }
  });

  it("stores order notes on KDS tickets created by a KOT send", async () => {
    const { app, database } = createTestServer();
    const headers = { "x-device-token": "test-admin-token" };
    await app.inject({
      method: "POST",
      url: "/orders/submit",
      headers,
      payload: {
        tableId: "table-t1",
        captainId: "waiter-1",
        pax: 2,
        orderType: "dine_in",
        printMode: "kot",
        note: "Less spicy, serve together",
        items: [{ menuItemId: "item-dal-fry", quantity: 1 }]
      }
    });

    const kdsResponse = await app.inject({
      method: "GET",
      url: "/kds/unit-kitchen",
      headers
    });
    const [ticket] = kdsResponse.json<Array<{ note: string; items: Array<{ name_snapshot: string }> }>>();

    expect(kdsResponse.statusCode).toBe(200);
    expect(ticket).toMatchObject({ note: "Less spicy, serve together" });
    expect(ticket?.items[0]).toMatchObject({ name_snapshot: "Dal Fry" });

    await app.close();
    database.close();
  });

  it("stores item notes on KDS tickets created by a KOT send", async () => {
    const { app, database } = createTestServer();
    const headers = { "x-device-token": "test-admin-token" };
    await app.inject({
      method: "POST",
      url: "/orders/submit",
      headers,
      payload: {
        tableId: "table-t1",
        captainId: "waiter-1",
        pax: 2,
        orderType: "dine_in",
        printMode: "kot",
        items: [{ menuItemId: "item-dal-fry", quantity: 1, note: "No onion" }]
      }
    });

    const kdsResponse = await app.inject({
      method: "GET",
      url: "/kds/unit-kitchen",
      headers
    });
    const [ticket] = kdsResponse.json<Array<{ items: Array<{ name_snapshot: string; note_snapshot: string | null }> }>>();

    expect(kdsResponse.statusCode).toBe(200);
    expect(ticket?.items[0]).toMatchObject({ name_snapshot: "Dal Fry", note_snapshot: "No onion" });

    await app.close();
    database.close();
  });

  it("saves order state without KDS for save and with KDS for save_print", async () => {
    const { app, database } = createTestServer();
    const headers = { "x-device-token": "test-admin-token" };
    const orderResponse = await app.inject({
      method: "POST",
      url: "/orders/submit",
      headers,
      payload: { tableId: "table-t1", pax: 1, orderType: "dine_in", printMode: "kot", items: [{ menuItemId: "item-dal-fry", quantity: 1 }] }
    });
    const order = orderResponse.json<{ orderId: string }>();

    const saveResponse = await app.inject({
      method: "POST",
      url: `/orders/${order.orderId}/state`,
      headers,
      payload: { saveMode: "save", items: [{ menuItemId: "item-dal-fry", quantity: 2 }] }
    });
    const printResponse = await app.inject({
      method: "POST",
      url: `/orders/${order.orderId}/state`,
      headers,
      payload: { saveMode: "save_print", items: [{ menuItemId: "item-dal-fry", quantity: 3 }] }
    });

    expect(saveResponse.statusCode).toBe(200);
    expect(saveResponse.json()).toMatchObject({ kotIds: [], printJobIds: [] });
    expect(printResponse.statusCode).toBe(200);
    expect(printResponse.json()).toMatchObject({ kotIds: [expect.any(String)], processed: { printed: 1, failed: 0, skipped: 0 } });
    expect(database.db.prepare("SELECT quantity FROM order_items WHERE order_id = ?").get(order.orderId)).toEqual({ quantity: 3 });

    await app.close();
    database.close();
  });
});
