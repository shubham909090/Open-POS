import type {
  BillPrinterSlot,
  LogoPrintSettings,
  DomainEvent,
  PrintLayoutSettingsInput,
  PrinterOutputMode,
  UpdateBillPrintersInput,
  UpdateReceiptPrinterInput
} from "@gaurav-pos/shared";

import type { SqliteDatabase } from "../../db/database.js";
import { DomainError } from "../errors.js";
import { buildTestBillPrintPayload, buildTestKotPrintPayload } from "./print-test-payloads.js";
import type { PrintJobInput } from "./print-job-records.js";
import {
  billPrinterSettingValues,
  billPrinterReceiptLayout,
  parsePrinterOutputMode,
  readBillPrinterProfile
} from "./printer-settings.js";
import { getActivePrintStation } from "./production-unit-queries.js";
import type { BillPrinterProfile, BillPrinterProfiles } from "./types.js";

export type PrintSettingsActionContext = {
  db: SqliteDatabase;
  readSetting: (key: string) => string | undefined;
  writeSetting: (key: string, value: string) => void;
  getPrintLayout: (scope: PrintLayoutSettingsInput["scope"], productionUnitId?: string) => PrintLayoutSettingsInput;
  getPaymentQr?: (slot?: BillPrinterSlot) => import("../tickets.js").BillTicket["paymentQr"];
  getRestaurantBranding?: () => import("@gaurav-pos/shared").RestaurantBranding;
  enqueuePrintJob: (input: PrintJobInput) => string;
  appendEvent: (type: string, aggregateType: string, aggregateId: string, payload: unknown) => DomainEvent;
};

export function getReceiptPrinter(ctx: PrintSettingsActionContext): {
  printerMode: "system" | "network";
  printerHost: string | null;
  printerPort: number | null;
  printerName: string | null;
} {
  const profile = getBillPrinterProfile(ctx, "default");
  return {
    printerMode: profile.printerMode,
    printerHost: profile.printerHost,
    printerPort: profile.printerPort,
    printerName: profile.printerName
  };
}

export function getBillPrinters(ctx: PrintSettingsActionContext): BillPrinterProfiles {
  return {
    default: getBillPrinterProfile(ctx, "default"),
    alternate: getBillPrinterProfile(ctx, "alternate")
  };
}

export function updateReceiptPrinter(ctx: PrintSettingsActionContext, input: UpdateReceiptPrinterInput): UpdateReceiptPrinterInput {
  const current = getBillPrinterProfile(ctx, "default");
  updateBillPrinterProfile(
    ctx,
    "default",
    {
      label: current.label,
      printerMode: input.printerMode ?? "system",
      printerName: input.printerName,
      printerHost: input.printerHost,
      printerPort: input.printerPort
    }
  );
  ctx.appendEvent("receipt_printer.updated", "hub_setting", "receipt_printer", input);
  return input;
}

export function updateBillPrinters(ctx: PrintSettingsActionContext, input: UpdateBillPrintersInput): BillPrinterProfiles {
  const run = ctx.db.transaction(() => {
    updateBillPrinterProfile(ctx, "default", input.default);
    updateBillPrinterProfile(ctx, "alternate", input.alternate);
    ctx.appendEvent("receipt_printer.updated", "hub_setting", "receipt_printer", input);
  });
  run();
  return getBillPrinters(ctx);
}

export function getBillPrinterProfile(ctx: PrintSettingsActionContext, slot: BillPrinterSlot): BillPrinterProfile {
  return readBillPrinterProfile(ctx.readSetting, slot);
}

export function resolveBillPrinter(
  ctx: PrintSettingsActionContext,
  slot: BillPrinterSlot = "default"
): {
  printerHost: string | null;
  printerPort: number | null;
  printerName: string | null;
} {
  const profile = getBillPrinterProfile(ctx, slot);
  if (!profile.configured) {
    if (slot === "default" && getPrinterOutputMode(ctx) === "test") {
      return { printerHost: null, printerPort: null, printerName: null };
    }
    throw new DomainError(`${profile.label} is not configured for bill printing`, 400);
  }
  return {
    printerHost: profile.printerMode === "network" ? profile.printerHost : null,
    printerPort: profile.printerMode === "network" ? profile.printerPort ?? 9100 : null,
    printerName: profile.printerMode === "system" ? profile.printerName : null
  };
}

export function getPrinterOutputMode(ctx: PrintSettingsActionContext): PrinterOutputMode {
  return readPrinterOutputMode(ctx) ?? "test";
}

export function ensurePrinterOutputMode(ctx: PrintSettingsActionContext, defaultMode: PrinterOutputMode): PrinterOutputMode {
  const current = readPrinterOutputMode(ctx);
  if (current) return current;
  ctx.writeSetting("printer_output_mode", defaultMode);
  return defaultMode;
}

export function updatePrinterOutputMode(ctx: PrintSettingsActionContext, mode: PrinterOutputMode): { mode: PrinterOutputMode } {
  ctx.writeSetting("printer_output_mode", mode);
  ctx.appendEvent("printer_output_mode.updated", "hub_setting", "printer_output_mode", { mode });
  return { mode };
}

export function enqueueTestBillPrint(ctx: PrintSettingsActionContext, requestedBy: string, printerSlot: BillPrinterSlot = "default"): { printJobId: string } {
  const profile = getBillPrinterProfile(ctx, printerSlot);
  const template = billPrinterReceiptLayout(ctx.getPrintLayout("receipt"), profile);
  const printJobId = ctx.enqueuePrintJob({
    targetType: "BILL",
    targetId: "test-bill",
    productionUnitId: null,
    ...resolveBillPrinter(ctx, printerSlot),
    payload: buildTestBillPrintPayload(template, ctx.getPaymentQr?.(printerSlot), ctx.getRestaurantBranding?.(), profile.paperWidthMm, profile)
  });
  ctx.appendEvent("print_job.test_bill_queued", "print_job", printJobId, { requestedBy, printJobId });
  return { printJobId };
}

export function enqueueTestKotPrint(ctx: PrintSettingsActionContext, requestedBy: string, productionUnitId?: string): { printJobId: string } {
  const unit = getActivePrintStation(ctx.db, productionUnitId);
  if (productionUnitId && !unit) throw new DomainError("Kitchen station is missing or inactive.", 404);
  const template = ctx.getPrintLayout(unit?.id ? "unit" : "default", unit?.id);
  const printJobId = ctx.enqueuePrintJob({
    targetType: "KOT",
    targetId: "test-kot",
    productionUnitId: unit?.id ?? null,
    printerHost: unit?.printer_host ?? null,
    printerPort: unit?.printer_port ?? null,
    printerName: unit?.printer_name ?? null,
    payload: buildTestKotPrintPayload({ requestedBy, template, unit })
  });
  ctx.appendEvent("print_job.test_kot_queued", "print_job", printJobId, { requestedBy, printJobId, productionUnitId: unit?.id ?? null });
  return { printJobId };
}

function updateBillPrinterProfile(
  ctx: PrintSettingsActionContext,
  slot: BillPrinterSlot,
  input: LogoPrintSettings & { label?: string; printerMode?: "system" | "network"; printerName?: string | null; printerHost?: string; printerPort?: number; paymentQrSizeMm?: number; paperWidthMm?: number | null }
): void {
  for (const [key, value] of billPrinterSettingValues(slot, input)) {
    ctx.writeSetting(key, value);
  }
}

function readPrinterOutputMode(ctx: PrintSettingsActionContext): PrinterOutputMode | undefined {
  return parsePrinterOutputMode(ctx.readSetting("printer_output_mode"));
}

export type FailedJobRetry = {
  updatedAt: string;
  printerSlot?: BillPrinterSlot;
  destination: string;
};

/** A retry must use the saved route the operator reviewed, never an arbitrary client address. */
export function prepareFailedJobRetry(ctx: PrintSettingsActionContext, id: string, input: FailedJobRetry, requestedBy: string) {
  ctx.db.transaction(() => {
    if (getPrinterOutputMode(ctx) !== "live") throw new DomainError("Live printing is off. The failed job was left untouched.", 409);
    const job = ctx.db.prepare<[string], {
      target_type: string;
      production_unit_id: string | null;
      printer_name: string | null;
      printer_host: string | null;
      printer_port: number | null;
    }>("SELECT target_type, production_unit_id, printer_name, printer_host, printer_port FROM print_jobs WHERE id = ?").get(id);
    if (!job) throw new DomainError("Print job not found.", 404);

    let target: ReturnType<typeof resolveBillPrinter>;
    if (job.target_type === "BILL") {
      if (!input.printerSlot) throw new DomainError("Choose a bill printer.", 400);
      target = resolveBillPrinter(ctx, input.printerSlot);
    } else {
      const unit = job.production_unit_id && getActivePrintStation(ctx.db, job.production_unit_id);
      if (!unit || input.printerSlot) throw new DomainError("This ticket needs its original active station.", 409);
      target = {
        printerHost: unit.printer_name ? null : unit.printer_host,
        printerPort: unit.printer_name ? null : unit.printer_port,
        printerName: unit.printer_name || null
      };
    }
    const { printerHost, printerPort, printerName } = target;
    const destination = printerName || (printerHost && printerPort ? `${printerHost}:${printerPort}` : null);
    if (!destination || input.destination !== destination) throw new DomainError("The printer changed. Review the destination again.", 409);

    const result = ctx.db.prepare(`UPDATE print_jobs SET
      printer_host = ?, printer_port = ?, printer_name = ?, status = 'pending',
      attempts = 0, last_error = NULL, updated_at = ?
      WHERE id = ? AND status IN ('failed', 'interrupted') AND updated_at = ?`)
      .run(printerHost, printerPort, printerName, new Date().toISOString(), id, input.updatedAt);
    if (!result.changes) throw new DomainError("This job has changed. Refresh the print queue.", 409);
    ctx.appendEvent("print_job.retry_requested", "print_job", id, {
      requestedBy, printJobId: id, destination,
      previousDestination: job.printer_name || (job.printer_host ? `${job.printer_host}:${job.printer_port}` : null)
    });
  })();
}
