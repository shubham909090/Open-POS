import AdmZip from "adm-zip";
import { expect, it } from "vitest";
import { createTestServer } from "./api-server-helpers.js";
import { insertDailySnapshot } from "./helpers.js";

it("reconciles adjusted sales at every level without changing recorded tax or bills", async () => {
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
        groupSummaries: ["alcohol", "food", "beverage"].map((kind, i) => ({ saleGroupId: kind, kind, taxPaise: [100, 350, 50][i] })),
        billSummaries: [
          { billId: "gift", isNc: true, finalTotalPaise: 300 },
          {
            billId: "bill-" + day, billNumber: day, subtotalPaise: 10_000, taxPaise: 500, finalTotalPaise: total,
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
    for (const target of [24_003, 15_502, 14_001, 0]) {
      const response = await download(target);
      expect(response.statusCode).toBe(200);
      const zip = new AdmZip(response.rawPayload);
      expect(zip.getEntries()).toHaveLength(6);
      for (const entry of zip.getEntries()) {
        const [header, ...rows] = zip.readAsText(entry).trimEnd().split("\n");
        expect(header).toMatch(/,scenario_sales_inr$/);
        expect(header).not.toMatch(/report_type|recorded_sales_inr|adjusted_sales_inr|change_inr/);
        expect(rows.some((row) => row.startsWith("Sales scenario"))).toBe(false);
        const sum = rows.reduce((n, row) => n + Math.round(Number(row.split(",").at(-1)) * 100), 0);
        expect(sum).toBe(target);
      }
      const categories = zip.readAsText("scenario-category-totals.csv");
      expect(categories.trimStart().split("\n")[0]).toBe("category,recorded_tax_inr,scenario_sales_inr");
      expect(categories).toContain(`alcohol,2.00,${(Math.round(target * 0.4) / 100).toFixed(2)}\n`);
      expect(categories).toContain("beverage,1.00,0.00\n");
      expect(zip.readAsText("scenario-summary.csv")).toContain("2026-05-08,40,60");
      const history = zip.readAsText("scenario-bill-history.csv");
      expect(history).not.toContain("gift");
      expect(history).toContain("source_bill,recorded_tax_inr,scenario_sales_inr");
      expect(history).toContain("2026-05-07,7,5.00,");
      expect(history).toContain("2026-05-09,9,5.00,");
      expect(zip.readAsText("scenario-bill-items.csv")).not.toContain("recorded_tax_inr");
      expect(zip.readAsText("scenario-item-totals.csv")).toContain("beverage,'=Tea");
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
