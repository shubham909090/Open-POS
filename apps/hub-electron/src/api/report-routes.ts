import { modifiedBillsQuerySchema, reportRangeQuerySchema } from "@gaurav-pos/shared";
import { z } from "zod";
import { DomainError } from "../domain/errors.js";
import { exportSalesProjection } from "../domain/order-service/report-projection.js";
import type { HubRouteContext } from "./route-context.js";

const paise = z.string().regex(/^\d+$/).pipe(z.coerce.number().int().nonnegative().safe());
const projectionQuery = reportRangeQuerySchema.and(z.object({ basePaise: paise, targetPaise: paise }));

export function registerReportRoutes({ app, input, auth }: HubRouteContext): void {
  const { captainOrAdmin, getSession } = auth;

  app.get("/business-day/current-summary", { preHandler: captainOrAdmin }, async () => input.orderService.getCurrentBusinessDaySummary());
  app.get("/reports/daily", { preHandler: captainOrAdmin }, async () => {
    const result = input.orderService.listDailyReports();
    void input.syncBridge?.pushPending().catch((error) => app.log.warn(error, "Daily report sync will retry later"));
    return result;
  });
  app.get("/reports/daily/:posDayId", { preHandler: captainOrAdmin }, async (request) => {
    const params = request.params as { posDayId: string };
    return input.orderService.getDailyReport(params.posDayId);
  });
  app.get("/reports/range", { preHandler: captainOrAdmin }, async (request) => {
    const parsed = reportRangeQuerySchema.safeParse(request.query);
    if (!parsed.success) throw new DomainError(parsed.error.issues[0]?.message ?? "Invalid report range", 400);
    return input.orderService.getRangeReport(parsed.data);
  });
  app.get("/reports/range/export-csv", { preHandler: captainOrAdmin }, async (request, reply) => {
    const parsed = reportRangeQuerySchema.safeParse(request.query);
    if (!parsed.success) throw new DomainError(parsed.error.issues[0]?.message ?? "Invalid report range", 400);
    const file = input.orderService.exportRangeCsv(parsed.data);
    return reply
      .type(file.contentType)
      .header("content-disposition", `attachment; filename="${file.fileName}"`)
      .send(file.body);
  });
  app.get("/reports/range/export-projection", { preHandler: captainOrAdmin }, async (request, reply) => {
    const parsed = projectionQuery.safeParse(request.query);
    if (!parsed.success) throw new DomainError("Check the date range and projected sales amount.");
    const file = await exportSalesProjection(input.database.db, parsed.data);
    return reply
      .type(file.contentType)
      .header("content-disposition", `attachment; filename="${file.fileName}"`)
      .send(file.body);
  });
  app.get("/reports/range/export-tally", { preHandler: captainOrAdmin }, async (request, reply) => {
    const parsed = reportRangeQuerySchema.safeParse(request.query);
    if (!parsed.success) throw new DomainError(parsed.error.issues[0]?.message ?? "Invalid report range", 400);
    const file = input.orderService.exportRangeTally(parsed.data);
    return reply
      .type(file.contentType)
      .header("content-disposition", `attachment; filename="${file.fileName}"`)
      .send(file.body);
  });
  app.post("/reports/modified-bills/search", { preHandler: captainOrAdmin }, async (request) => {
    const session = getSession(request);
    const parsed = modifiedBillsQuerySchema.safeParse(request.body);
    if (!parsed.success) throw new DomainError(parsed.error.issues[0]?.message ?? "Invalid modified bill search", 400);
    input.orderService.verifyMasterApprovalForAction(parsed.data.masterApproval, "modified_bills.view", "report", "modified_bills", session.name);
    return input.orderService.listModifiedBillAudits(parsed.data);
  });
  app.get("/reports/alcohol-stock-movements", { preHandler: captainOrAdmin }, async (request) => {
    const query = request.query as { limit?: string };
    return input.orderService.listAlcoholStockMovements(Number(query.limit ?? 100));
  });
}
