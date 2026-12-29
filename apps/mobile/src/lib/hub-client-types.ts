import type { BillPrinterSlot } from "./mobile-types";
import type { BillDiscount, BillDiscountInput, KotType, PaymentMethod, PrinterOutputMode } from "@gaurav-pos/shared";

export interface HubBootstrap {
  currentBusinessDay: { id: string; business_date: string; period_start_at: string; period_end_at: string; status: string };
  tables: Array<{
    id: string;
    floor_id: string;
    floor_name: string;
    name: string;
    status: string;
    active?: number | boolean;
    current_order_id: string | null;
    occupied_at?: string | null;
    timer_ended_at?: string | null;
    current_order_total_paise?: number;
    sent_item_count?: number;
  }>;
  floors: Array<{ id: string; name: string; active?: number | boolean }>;
  productionUnits: Array<{ id: string; name: string; active?: number | boolean; kds_enabled?: number | boolean }>;
  saleGroups?: Array<{
    id: string;
    name: string;
    kind: "food" | "alcohol" | "beverage" | "other";
    ticket_label: "KOT" | "BOT";
    default_production_unit_id: string | null;
    active?: number | boolean;
  }>;
  menuItems: Array<{
    id: string;
    name: string;
    price_paise: number;
    production_unit_id: string | null;
    production_unit_name: string | null;
    sale_group_id: string;
    sale_group_name?: string;
    sale_group_kind?: string;
    active: number;
    variants?: Array<{
      id: string;
      label: string;
      kind: string;
      price_paise: number;
      volume_ml: number | null;
      inventory_action: string;
      active: number | boolean;
    }>;
  }>;
  menuPopularity?: Array<{ menuItemId: string; quantity: number }>;
  /** The event whose menu the Hub is using now. */
  activeMenuEvent?: { id: string; name: string } | null;
  syncStatus?: { counts: Record<string, number> };
  setup?: {
    printerOutputMode?: PrinterOutputMode;
    kdsEnabled?: boolean;
    license?: {
      status: "missing" | "active" | "warning" | "locked";
      reason?: string;
      message: string;
      checkedAt?: string;
      licenseValidUntil?: string;
      leaseExpiresAt?: string;
      hoursUntilOfflineLock?: number;
    };
  };
}

/** Category discounts are left out when the Hub is too old to know them. */
export interface SettleBillInput {
  discountType: "amount" | "percent";
  discountValue: number;
  categoryDiscounts?: Array<BillDiscountInput & { saleGroupId: string }>;
  tipPaise: number;
  payments: Array<{ method: "cash" | "upi" | "card" | "online"; amountPaise: number; reference?: string }>;
}

export interface HubDeviceSession {
  id: string;
  name: string;
  role: string;
}

export interface BillPrinterProfile {
  label: string;
  printerMode: "system" | "network";
  printerHost: string | null;
  printerPort: number | null;
  printerName: string | null;
  configured: boolean;
}

export interface BillPrinters {
  default: BillPrinterProfile;
  alternate: BillPrinterProfile;
}

export interface HubOrder {
  order: { id: string; status: string; table_id: string; pax: number };
  items: Array<{
    id: string;
    menu_item_id: string | null;
    menu_item_variant_id?: string | null;
    name_snapshot: string;
    kot_sequence?: number | null;
    kot_created_at?: string | null;
    kot_ticket_label?: "KOT" | "BOT" | null;
    kot_type?: string | null;
    unit_price_paise: number;
    quantity: number;
    note?: string | null;
    sale_group_id?: string;
    sale_group_name_snapshot?: string;
    production_unit_id?: string | null;
    status: string;
  }>;
  bill: {
    id: string;
    customer_name?: string | null;
    total_paise: number;
    discount_paise?: number;
    /** Missing on a Hub that only knows one discount per bill. */
    discounts?: BillDiscount[];
    tip_paise?: number;
    final_total_paise?: number;
    paid_paise?: number;
    status: string;
    revision_number?: number;
    is_nc?: boolean;
    nc_reason?: string | null;
  } | null;
  payments?: Array<{ id: string; method: string; amount_paise: number; reference?: string | null }>;
}

export interface CurrentDaySummary {
  businessDay: { business_date: string; period_start_at: string; period_end_at: string };
  billCount: number;
  openOrders: number;
  billedOrders: number;
  paidBills: number;
  unpaidBills: number;
  grossSalesPaise: number;
  discountPaise: number;
  tipPaise: number;
  finalSalesPaise: number;
  cashPaymentsPaise: number;
  upiPaymentsPaise: number;
  cardPaymentsPaise: number;
  onlinePaymentsPaise: number;
  totalPaymentsPaise: number;
  billSummaries?: Array<{
    billId: string;
    billNumber?: number;
    orderId: string;
    customerName?: string | null;
    tableName: string;
    status: string;
    subtotalPaise?: number;
    taxPaise?: number;
    totalPaise: number;
    discountPaise: number;
    /** Missing on a Hub that only knows one discount per bill. */
    discounts?: BillDiscount[];
    tipPaise: number;
    finalTotalPaise: number;
    paidPaise: number;
    settledAt: string | null;
    payments: Array<{ method: PaymentMethod; amountPaise: number; reference: string | null }>;
    items?: Array<{
      orderItemId?: string;
      menuItemId?: string | null;
      menuItemVariantId?: string | null;
      saleGroupId?: string;
      productionUnitId?: string | null;
      name: string;
      quantity: number;
      unitPricePaise: number;
      lineTotalPaise: number;
    }>;
    isNc?: boolean;
    ncReason?: string | null;
    revisionNumber?: number;
    modified?: boolean;
  }>;
  groupSummaries?: Array<{ name: string; kind: string; quantity: number; grossSalesPaise: number; finalSalesPaise: number }>;
}

export interface DailyReportRow {
  pos_day_id: string;
  business_date: string;
  status: string;
  bill_count: number;
  gross_sales_paise: number;
  final_sales_paise: number;
  total_payments_paise: number;
  finalized_at: string;
}

export interface DailyReportDetail extends DailyReportRow {
  billSummaries: NonNullable<CurrentDaySummary["billSummaries"]>;
  groupSummaries?: CurrentDaySummary["groupSummaries"];
}

export interface ReadyNotification {
  id: string;
  kotId: string;
  orderId: string;
  tableId: string;
  tableName: string;
  productionUnitName: string;
  items: Array<{ name: string; quantity: number }>;
  createdAt: string;
}

export interface KdsTicket {
  created_at?: string;
  id: string;
  sequence: number;
  type?: KotType;
  table_name: string;
  status: "queued" | "preparing" | "ready" | "served" | "cancelled" | string;
  captain_id: string;
  note?: string | null;
  items: Array<{ name_snapshot: string; quantity_delta: number; note_snapshot?: string | null }>;
}

export interface HubRealtimeEvent {
  type?: string;
  result?: unknown;
}

export interface ManagerApprovalPayload {
  managerApproval: {
    pin: string;
    reason: string;
    approvedBy: string;
  };
}

export interface MasterApprovalPayload {
  masterApproval: {
    pin: string;
    reason: string;
    approvedBy: string;
  };
}

export interface RequestOptions {
  idempotencyKey?: string;
  printerSlot?: BillPrinterSlot;
  customerName?: string;
}
