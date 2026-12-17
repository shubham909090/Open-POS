import AdmZip from "adm-zip";
import { expect, it } from "vitest";
import { createTestServer } from "./api-server-helpers.js";
import { insertDailySnapshot } from "./helpers.js";

it("reconciles projected sales at every level while preserving the original finalized bills", async () => {
  const { app, database } = createTestServer();
  const headers = { "x-device-token": "test-admin-token" };
  const download = (target: number, base = 20_001) => app.inject({
    method: "GET", headers,
    url: `/reports/range/export-projection?from=2026-05-07&to=2026-05-09&basePaise=${base}&targetPaise=${target}`
  });
  try {
    for (const day of [7, 9]) {
      const total = day === 7 ? 9_900 : 10_101;
      insertDailySnapshot(database, {
        id: "day-" + day, businessDate: `2026-05-0${day}`, billCount: 1, grossSalesPaise: 10_000,
        finalSalesPaise: total, discountPaise: day === 7 ? 100 : 0, tipPaise: day === 9 ? 101 : 0,
        groupSummaries: ["alcohol", "food", "beverage"].map((kind) => ({ saleGroupId: kind, kind })),
        billSummaries: [
          { billId: "gift", isNc: true, finalTotalPaise: 300 },
          {
            billId: "bill-" + day, billNumber: day, subtotalPaise: 10_000, finalTotalPaise: total,
            items: [
              { name: "Beer", saleGroupId: "alcohol", quantity: 1, lineTotalPaise: 2_000 },
              { name: "Dal, fry", saleGroupId: "food", quantity: 2, lineTotalPaise: 7_000 },
              { name: "=Tea", saleGroupId: "beverage", quantity: 1, lineTotalPaise: 1_000 }
            ]
          }
        ]
      });
    }
    const snapshots = () => database.db.prepare("SELECT * FROM daily_report_snapshots ORDER BY business_date").all();
    const before = snapshots();
    for (const target of [24_003, 15_502, 0]) {
      const response = await download(target);
      expect(response.statusCode).toBe(200);
      const zip = new AdmZip(response.rawPayload);
      expect(zip.getEntries()).toHaveLength(6);
      for (const entry of zip.getEntries()) {
        const [header, ...rows] = zip.readAsText(entry).trimEnd().split("\n");
        expect(header).toContain("recorded_sales_inr,projected_sales_inr,change_inr");
        expect(rows.every((row) => row.startsWith("Sales projection,"))).toBe(true);
        const sum = (column: number) => rows.reduce((n, row) => n + Math.round(Number(row.split(",").at(column)) * 100), 0);
        expect([sum(-3), sum(-2), sum(-1)]).toEqual([20_001, target, target - 20_001]);
      }
      const categories = zip.readAsText("projection-category-totals.csv");
      expect(categories).toContain(`alcohol,40.00,${(Math.round(target * 0.4) / 100).toFixed(2)},`);
      expect(categories).toContain("beverage,20.00,0.00,");
      expect(zip.readAsText("projection-summary.csv")).toContain("2026-05-08,40,60");
      expect(zip.readAsText("projection-bill-history.csv")).not.toContain("gift");
      expect(zip.readAsText("projection-item-totals.csv")).toContain("beverage,'=Tea");
    }
    expect(snapshots()).toEqual(before);
    expect((await download(-1)).statusCode).toBe(400);
    expect((await download(15_502, 20_000)).statusCode).toBe(409);
    insertDailySnapshot(database, { id: "day-open", businessDate: "2026-05-08", status: "active", billCount: 0, finalSalesPaise: 0 });
    expect((await download(15_502)).statusCode).toBe(400);
  } finally {
    await app.close();
    database.close();
  }
});
