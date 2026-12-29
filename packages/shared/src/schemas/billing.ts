import { z } from "zod";
import { billPrinterSlotSchema, managerApprovalSchema, masterApprovalSchema } from "./common.js";
import { orderItemInputSchema, reprintKotSchema } from "./order.js";

export const paymentInputSchema = z.object({
  method: z.enum(["cash", "upi", "card", "online"]).default("cash"),
  amountPaise: z.number().int().min(0),
  reference: z.string().trim().max(120).optional(),
  note: z.string().trim().max(240).optional()
});

const discountFields = {
  discountType: z.enum(["amount", "percent"]).optional(),
  discountValue: z.number().min(0).optional(),
  // Always sent next to discountValue. Phones that predate it send only the bill's full discount.
  categoryDiscounts: z
    .array(
      z.object({
        saleGroupId: z.string().min(1).max(120),
        discountType: z.enum(["amount", "percent"]),
        discountValue: z.number().min(0)
      })
    )
    .max(20)
    .optional()
};

export const settleBillSchema = z.object({
  method: z.enum(["cash", "upi", "card", "online"]).default("cash").optional(),
  amountPaise: z.number().int().min(0).optional(),
  receivedBy: z.string().min(1),
  ...discountFields,
  tipPaise: z.number().int().min(0).optional(),
  payments: z.array(paymentInputSchema).optional()
});

export const billAdjustmentSchema = z.object({
  ...discountFields,
  tipPaise: z.number().int().min(0).optional()
});

export const billCustomerNameSchema = z.string().trim().max(80).optional();

export const billPrintDestinationSchema = z.object({
  printerSlot: billPrinterSlotSchema.default("default")
});

export const generateBillSchema = billPrintDestinationSchema.merge(billAdjustmentSchema).extend({
  customerName: billCustomerNameSchema
});

export const reprintBillSchema = reprintKotSchema.extend({
  printerSlot: billPrinterSlotSchema.default("default"),
  ...discountFields,
  tipPaise: z.number().int().min(0).optional()
});

export const reviseBillSchema = z.object({
  items: z.array(orderItemInputSchema).min(1),
  managerApproval: managerApprovalSchema
});

export const historyEditSaveModeSchema = z.enum(["save", "save_print"]);

export const historyEditBillSchema = z.object({
  saveMode: historyEditSaveModeSchema.default("save_print"),
  items: z.array(orderItemInputSchema).min(1),
  masterApproval: masterApprovalSchema,
  customerName: billCustomerNameSchema,
  printerSlot: billPrinterSlotSchema.default("default"),
  ...discountFields,
  tipPaise: z.number().int().min(0).optional(),
  payments: z.array(paymentInputSchema).optional()
});

export const markNcBillSchema = z.object({
  managerApproval: managerApprovalSchema,
  printerSlot: billPrinterSlotSchema.default("default"),
  ...discountFields,
  tipPaise: z.number().int().min(0).optional()
});

export type SettleBillInput = z.input<typeof settleBillSchema>;
export type BillAdjustmentInput = z.input<typeof billAdjustmentSchema>;
export type GenerateBillInput = z.input<typeof generateBillSchema>;
export type ReprintBillInput = z.input<typeof reprintBillSchema>;
export type HistoryEditBillInput = z.input<typeof historyEditBillSchema>;
export type HistoryEditSaveMode = z.infer<typeof historyEditSaveModeSchema>;
export type BillPrintDestinationInput = z.infer<typeof billPrintDestinationSchema>;
export type ReviseBillInput = z.infer<typeof reviseBillSchema>;
export type MarkNcBillInput = z.input<typeof markNcBillSchema>;
