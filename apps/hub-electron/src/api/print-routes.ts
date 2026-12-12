import { billPrinterSlotSchema, billPrintDestinationSchema, retryPrintJobSchema } from "@gaurav-pos/shared";
import { DomainError } from "../domain/errors.js";
import { z } from "zod";
import type { HubRouteContext } from "./route-context.js";

const testKitchenSchema = z.object({ productionUnitId: z.string().trim().min(1).max(160).optional() }).strict();

const reviewedJobSchema = z.object({ updatedAt: z.string().datetime() }).strict();
const retryAtPrinterSchema = reviewedJobSchema.extend({
  printerSlot: billPrinterSlotSchema.optional(),
  destination: z.string().min(1).max(240)
});
const printJobListSchema = z.object({
  limit: z.coerce.number().int().min(1).max(250).default(50),
  offset: z.coerce.number().int().nonnegative().default(0),
  filter: z.enum(["active", "failed"]).optional()
});

export function registerPrintRoutes({ app, input, auth }: HubRouteContext): void {
  const { captainOrAdmin, getSession } = auth;

  app.post("/print-jobs/process", { preHandler: captainOrAdmin }, async (request) => {
    const { scope } = request.query as { scope?: string };
    if (scope !== undefined && scope !== "waiting") throw new DomainError("Unknown print queue selection.", 400);
    // Legacy clients request the whole queue. The Hub keeps retries separate
    // so its bulk action cannot send a failed job to a previous address.
    const result = await input.printJobService.processPending(10, scope !== "waiting");
    if (result.printed || result.failed) input.eventBus.publish({ type: "print_job.processed", result });
    return result;
  });
  app.post("/print-jobs/test-bill", { preHandler: captainOrAdmin }, async (request) => {
    const session = getSession(request);
    const body = billPrintDestinationSchema.parse(request.body ?? {});
    const result = input.orderService.enqueueTestBillPrint(session.name, body.printerSlot);
    const processed = await input.printJobService.processOne(result.printJobId);
    input.eventBus.publish({ type: "print_job.test_bill_queued", result });
    return { ...result, processed };
  });
  app.post("/print-jobs/test-kot", { preHandler: captainOrAdmin }, async (request) => {
    const session = getSession(request);
    const body = testKitchenSchema.safeParse(request.body ?? {});
    if (!body.success) throw new DomainError("Select an active kitchen station.", 400);
    const result = input.orderService.enqueueTestKotPrint(session.name, body.data.productionUnitId);
    const processed = await input.printJobService.processOne(result.printJobId);
    input.eventBus.publish({ type: "print_job.test_kot_queued", result });
    return { ...result, processed };
  });
  app.get("/print-jobs", { preHandler: captainOrAdmin }, async (request) => {
    const query = printJobListSchema.safeParse(request.query);
    if (!query.success) throw new DomainError("Invalid print queue selection.", 400);
    const { limit, offset, filter } = query.data;
    return input.orderService.listPrintJobs(limit, filter, offset);
  });
  app.post("/print-jobs/:id/resolve", { preHandler: auth.adminOnly }, async (request) => {
    const { id } = request.params as { id: string };
    const parsed = reviewedJobSchema.safeParse(request.body);
    if (!parsed.success) throw new DomainError("Review the print job first.", 400);
    const result = input.orderService.resolvePrintJob(id, parsed.data.updatedAt, getSession(request).name);
    input.eventBus.publish({ type: "print_job.resolved", result });
    return result;
  });
  app.post("/print-jobs/:id/recover", { preHandler: auth.adminOnly }, async (request) => {
    const { id } = request.params as { id: string };
    const parsed = retryAtPrinterSchema.safeParse(request.body);
    if (!parsed.success) throw new DomainError("Review the job and select a saved printer.", 400);
    input.orderService.prepareFailedJobRetry(id, parsed.data, getSession(request).name);
    const processed = await input.printJobService.processOne(id);
    input.eventBus.publish({ type: "print_job.retry_requested", result: { id } });
    return processed;
  });
  app.post("/print-jobs/:id/retry", { preHandler: captainOrAdmin }, async (request) => {
    const params = request.params as { id: string };
    if (input.orderService.getPrinterOutputMode() !== "live") throw new DomainError("Turn on live printing before retrying a failed job.", 409);
    if (!retryPrintJobSchema.safeParse(request.body).success) throw new DomainError("Invalid print retry request.", 400);
    const result = input.orderService.retryPrintJob(params.id, { requestedBy: getSession(request).name });
    input.eventBus.publish({ type: "print_job.retry_requested", result });
    return result;
  });
}
