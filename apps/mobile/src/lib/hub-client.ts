import type {
  AppearanceSettings, DeliveryInbox, DeliveryOrder, DeliveryTransition, HistoryEditBillInput, PaymentQr, PrintProcessSummary,
  RestaurantBranding, SubmitOrderInput, UpdateRestaurantBrandingInput,
} from "@gaurav-pos/shared";
import { MOBILE_DELIVERY_ACTION_TIMEOUT_MS, withHubTimeout } from "./connection-health";
import { buildRealtimeUrl, createIdempotencyKey, HubHttpError } from "./hub-client-helpers";
import type {
  BillPrinters,
  CurrentDaySummary,
  DailyReportDetail,
  DailyReportRow,
  HubBootstrap,
  HubDeviceSession,
  HubOrder,
  HubRealtimeEvent,
  KdsTicket,
  ManagerApprovalPayload,
  MasterApprovalPayload,
  ReadyNotification,
  RequestOptions,
} from "./hub-client-types";

export type {
  BillPrinterProfile,
  BillPrinters,
  CurrentDaySummary,
  DailyReportDetail,
  DailyReportRow,
  HubBootstrap,
  HubDeviceSession,
  HubOrder,
  HubRealtimeEvent,
  KdsTicket,
  ManagerApprovalPayload,
  MasterApprovalPayload,
  ReadyNotification,
  RequestOptions,
} from "./hub-client-types";
export {
  buildRealtimeUrl,
  getLocalOnlyHubUrlMessage,
  getPairingFailureAlert,
  HubHttpError,
  isHubHttpError,
} from "./hub-client-helpers";

type WithPrintResult<T> = T & { processed?: PrintProcessSummary };

export class HubClient {
  constructor(
    private readonly baseUrl: string,
    private readonly deviceToken: string
  ) {}

  async health(): Promise<boolean> {
    try {
      return await withHubTimeout(async (signal) => {
        const response = await fetch(`${this.baseUrl}/health`, { signal });
        return response.ok && (await response.json())?.ok === true;
      });
    } catch {
      return false;
    }
  }

  async bootstrap(signal?: AbortSignal): Promise<HubBootstrap> {
    return this.request("/sync/bootstrap", { signal });
  }

  async me(signal?: AbortSignal): Promise<HubDeviceSession> {
    return this.request("/devices/me", { signal });
  }

  async billPrinters(): Promise<BillPrinters> {
    return this.request("/settings/bill-printers");
  }

  async paymentQr(signal?: AbortSignal): Promise<{ qr: PaymentQr | null }> {
    return this.request("/settings/payment-qr", { signal, cache: "no-store" });
  }

  async updatePaymentQr(imageDataUrl: string, approval: MasterApprovalPayload, sizeMm?: number, expectedUpdatedAt?: string | null): Promise<{ qr: PaymentQr | null }> {
    return this.request("/settings/payment-qr", {
      method: "PUT",
      body: JSON.stringify({ imageDataUrl, ...(sizeMm === undefined ? {} : { sizeMm }), ...approval, ...(expectedUpdatedAt === undefined ? {} : { expectedUpdatedAt }) })
    });
  }

  async removePaymentQr(approval: MasterApprovalPayload, expectedUpdatedAt?: string | null): Promise<{ qr: PaymentQr | null }> {
    return this.request("/settings/payment-qr", {
      method: "DELETE",
      body: JSON.stringify({ ...approval, ...(expectedUpdatedAt === undefined ? {} : { expectedUpdatedAt }) })
    });
  }

  async appearance(signal?: AbortSignal): Promise<{ appearance: AppearanceSettings }> {
    return this.request("/settings/appearance", { signal, cache: "no-store" });
  }

  async updateAppearance(appearance: AppearanceSettings): Promise<{ appearance: AppearanceSettings }> {
    return this.request("/settings/appearance", { method: "PUT", body: JSON.stringify(appearance) });
  }

  async restaurantBranding(signal?: AbortSignal): Promise<{ branding: RestaurantBranding }> {
    return this.request("/settings/restaurant-branding", { signal, cache: "no-store" });
  }

  /** `imageDataUrl` undefined keeps the current logo, null removes it. */
  async updateRestaurantBranding(
    input: Omit<UpdateRestaurantBrandingInput, "masterApproval">,
    approval: MasterApprovalPayload
  ): Promise<{ branding: RestaurantBranding }> {
    return this.request("/settings/restaurant-branding", { method: "PUT", body: JSON.stringify({ ...input, ...approval }) });
  }

  async removeRestaurantLogo(approval: MasterApprovalPayload, expectedUpdatedAt?: string | null): Promise<{ branding: RestaurantBranding }> {
    return this.request("/settings/restaurant-branding", {
      method: "DELETE",
      body: JSON.stringify({ ...approval, ...(expectedUpdatedAt === undefined ? {} : { expectedUpdatedAt }) })
    });
  }

  async tableOrder(tableId: string): Promise<HubOrder | null> {
    return this.request(`/tables/${tableId}/order`);
  }

  async currentBusinessDaySummary(): Promise<CurrentDaySummary> {
    return this.request("/business-day/current-summary");
  }

  async dailyReports(): Promise<DailyReportRow[]> {
    return this.request("/reports/daily");
  }

  async dailyReport(posDayId: string): Promise<DailyReportDetail> {
    return this.request(`/reports/daily/${posDayId}`);
  }

  deliveryOrders(): Promise<DeliveryInbox> {
    return this.request("/delivery/orders", { cache: "no-store" });
  }

  deliveryAttention(): Promise<{ count: number }> {
    return this.request("/delivery/attention", { cache: "no-store" });
  }

  changeDelivery(id: string, change: DeliveryTransition): Promise<DeliveryOrder> {
    return withHubTimeout((signal) => this.request<DeliveryOrder>(`/delivery/orders/${encodeURIComponent(id)}/status`, {
      method: "POST", signal, body: JSON.stringify(change),
    }), MOBILE_DELIVERY_ACTION_TIMEOUT_MS);
  }

  async submitOrder(input: SubmitOrderInput, options: RequestOptions = {}): Promise<WithPrintResult<{ orderId: string; kotIds: string[] }>> {
    return this.request("/orders/submit", {
      method: "POST",
      headers: { "Idempotency-Key": options.idempotencyKey ?? createIdempotencyKey("mobile-order") },
      body: JSON.stringify(input)
    });
  }

  async updateOrderState(
    orderId: string,
    input: {
      saveMode: "save" | "save_print";
      items: SubmitOrderInput["items"];
      managerApproval?: ManagerApprovalPayload["managerApproval"];
    },
    options: RequestOptions = {}
  ): Promise<WithPrintResult<{ orderId: string; status: string; totalPaise: number; kotIds: string[]; printJobIds?: string[] }>> {
    return this.request(`/orders/${orderId}/state`, {
      method: "POST",
      headers: { "Idempotency-Key": options.idempotencyKey ?? createIdempotencyKey("mobile-order-state") },
      body: JSON.stringify(input)
    });
  }

  async moveTable(input: { fromTableId: string; toTableId: string; reason: string }): Promise<WithPrintResult<{ orderId: string; kotIds: string[] }>> {
    return this.request("/tables/move", {
      method: "POST",
      body: JSON.stringify(input)
    });
  }

  async moveItems(input: { fromTableId: string; toTableId: string; reason: string; items: Array<{ orderItemId: string; quantity: number }> }): Promise<WithPrintResult<{ fromOrderId: string; toOrderId: string; sourceKotIds: string[]; targetKotIds: string[] }>> {
    return this.request("/orders/items/move", {
      method: "POST",
      body: JSON.stringify(input)
    });
  }

  async cancelItems(orderId: string, input: ManagerApprovalPayload & { items: Array<{ orderItemId: string; quantity: number }> }): Promise<WithPrintResult<{ orderId: string; kotIds: string[] }>> {
    return this.request(`/orders/${orderId}/items/cancel`, {
      method: "POST",
      body: JSON.stringify({ reason: input.managerApproval.reason, ...input })
    });
  }

  async readyNotifications(): Promise<ReadyNotification[]> {
    return this.request("/notifications/ready");
  }

  async kds(productionUnitId: string): Promise<KdsTicket[]> {
    return this.request(`/kds/${productionUnitId}`);
  }

  async updateKotStatus(kotId: string, status: "queued" | "preparing" | "ready" | "served" | "cancelled"): Promise<{ id: string; status: string }> {
    return this.request(`/kot/${kotId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status })
    });
  }

  subscribeRealtime(onEvent: (event: HubRealtimeEvent) => void): () => void {
    if (!this.deviceToken || typeof WebSocket === "undefined") return () => {};
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let socket: WebSocket | null = null;
    let retryDelayMs = 1_500;

    const open = () => {
      let realtimeUrl: string;
      try {
        realtimeUrl = buildRealtimeUrl(this.baseUrl, this.deviceToken);
      } catch {
        return;
      }
      socket = new WebSocket(realtimeUrl);
      socket.onopen = () => {
        retryDelayMs = 1_500;
      };
      socket.onmessage = (message) => {
        try {
          onEvent(JSON.parse(String(message.data)) as HubRealtimeEvent);
        } catch {
          // The polling refresh path still keeps the phone truthful.
        }
      };
      socket.onclose = () => {
        if (!closed) {
          const delay = retryDelayMs;
          retryDelayMs = Math.min(15_000, retryDelayMs * 2);
          retry = setTimeout(open, delay);
        }
      };
      socket.onerror = () => socket?.close();
    };

    open();

    return () => {
      closed = true;
      if (retry) clearTimeout(retry);
      socket?.close();
    };
  }

  async generateBill(orderId: string, options: RequestOptions = {}): Promise<WithPrintResult<{ billId: string; billNumber: number; totalPaise: number; printJobId: string }>> {
    const customerName = options.customerName?.trim();
    return this.request(`/bills/${orderId}/generate`, {
      method: "POST",
      headers: { "Idempotency-Key": options.idempotencyKey ?? createIdempotencyKey("mobile-bill-generate") },
      body: JSON.stringify({ printerSlot: options.printerSlot ?? "default", ...(customerName ? { customerName } : {}) })
    });
  }

  async printBill(billId: string, options: RequestOptions = {}): Promise<WithPrintResult<{ printJobId: string }>> {
    return this.request(`/bills/${billId}/print`, {
      method: "POST",
      headers: { "Idempotency-Key": options.idempotencyKey ?? createIdempotencyKey("mobile-bill-print") },
      body: JSON.stringify({ printerSlot: options.printerSlot ?? "default" })
    });
  }

  async historyReprintBill(billId: string, options: RequestOptions = {}): Promise<WithPrintResult<{ printJobId: string }>> {
    return this.request(`/bills/${billId}/history-reprint`, {
      method: "POST",
      headers: { "Idempotency-Key": options.idempotencyKey ?? createIdempotencyKey("mobile-bill-history-reprint") },
      body: JSON.stringify({ printerSlot: options.printerSlot ?? "default" })
    });
  }

  async historyEditBill(
    billId: string,
    input: HistoryEditBillInput,
    options: RequestOptions = {}
  ): Promise<WithPrintResult<{ billId: string; revisionNumber: number; totalPaise: number; printJobIds?: string[]; printJobId?: string; modified: boolean }>> {
    return this.request(`/bills/${billId}/history-edit`, {
      method: "POST",
      headers: { "Idempotency-Key": options.idempotencyKey ?? createIdempotencyKey("mobile-bill-history-edit") },
      body: JSON.stringify({ ...input, ...(options.printerSlot ? { printerSlot: options.printerSlot } : {}) })
    });
  }

  async reprintBill(billId: string, input: ManagerApprovalPayload, options: RequestOptions = {}): Promise<WithPrintResult<{ printJobId: string }>> {
    return this.request(`/bills/${billId}/reprint`, {
      method: "POST",
      headers: { "Idempotency-Key": options.idempotencyKey ?? createIdempotencyKey("mobile-bill-reprint") },
      body: JSON.stringify({ reason: input.managerApproval.reason, ...input, printerSlot: options.printerSlot ?? "default" })
    });
  }

  async settleBill(
    billId: string,
    input: {
      discountType: "amount" | "percent";
      discountValue: number;
      tipPaise: number;
      payments: Array<{ method: "cash" | "upi" | "card" | "online"; amountPaise: number; reference?: string }>;
    },
    options: RequestOptions = {}
  ): Promise<{ billId: string; status: string; remainingPaise: number }> {
    return this.request(`/bills/${billId}/settle`, {
      method: "POST",
      headers: { "Idempotency-Key": options.idempotencyKey ?? createIdempotencyKey("mobile-bill-settle") },
      body: JSON.stringify(input)
    });
  }

  async markBillNc(billId: string, input: ManagerApprovalPayload, options: RequestOptions = {}): Promise<WithPrintResult<{ printJobId: string }>> {
    return this.request(`/bills/${billId}/nc`, {
      method: "POST",
      headers: { "Idempotency-Key": options.idempotencyKey ?? createIdempotencyKey("mobile-bill-nc") },
      body: JSON.stringify({ ...input, printerSlot: options.printerSlot ?? "default" })
    });
  }

  async reviseBill(
    billId: string,
    input: ManagerApprovalPayload & {
      items: Array<
        | { orderItemId?: string; menuItemId: string; menuItemVariantId?: string; quantity: number }
        | { orderItemId?: string; openName: string; openPricePaise: number; saleGroupId: string; productionUnitId?: string | null; quantity: number }
      >;
    },
    options: RequestOptions = {}
  ): Promise<WithPrintResult<{ billId: string; revisionNumber: number; totalPaise: number; kotIds: string[] }>> {
    return this.request(`/bills/${billId}/revise`, {
      method: "POST",
      headers: { "Idempotency-Key": options.idempotencyKey ?? createIdempotencyKey("mobile-bill-revise") },
      body: JSON.stringify(input)
    });
  }

  async exchangePairingCode(input: { code: string; deviceName: string }, signal?: AbortSignal): Promise<{
    deviceId: string;
    deviceName: string;
    role: string;
    token: string;
  }> {
    return this.request("/devices/pair/exchange", {
      signal,
      method: "POST",
      body: JSON.stringify(input)
    });
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    // Bound background reads as well as the initial handshake. A stalled
    // report or kitchen request must not block every later refresh.
    if (!init.method && !init.signal) {
      return withHubTimeout((signal) => this.sendRequest<T>(path, { ...init, signal }));
    }
    return this.sendRequest<T>(path, init);
  }

  private async sendRequest<T>(path: string, init: RequestInit): Promise<T> {
    const headers: Record<string, string> = {
      "x-device-token": this.deviceToken,
      ...(init.headers as Record<string, string> | undefined)
    };
    if (init.body) headers["content-type"] = "application/json";

    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers
    });

    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new HubHttpError(body.error ?? `Hub request failed: ${response.status}`, response.status);
    }

    return response.json() as Promise<T>;
  }
}
