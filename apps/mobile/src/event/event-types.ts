export type EventPaperWidth = 58 | 50 | 44 | 80;

/**
 * Cheap 58mm printers have a 48mm (384 dot, 32 character) print head. A narrower
 * roll gets fewer columns plus a left margin so the text stays centred on the paper.
 */
export const EVENT_PAPER_OPTIONS: ReadonlyArray<{ width: EventPaperWidth; columns: number; margin: number; label: string }> = [
  { width: 58, columns: 32, margin: 0, label: "58 mm" },
  { width: 50, columns: 28, margin: 2, label: "50 mm" },
  { width: 44, columns: 24, margin: 4, label: "44 mm" },
  { width: 80, columns: 48, margin: 0, label: "80 mm" },
];

export function paperOption(width: EventPaperWidth) {
  return EVENT_PAPER_OPTIONS.find((option) => option.width === width) ?? EVENT_PAPER_OPTIONS[0]!;
}

export type EventSettings = {
  eventName: string;
  /** Optional second header line, e.g. venue or phone number. */
  headerLine: string;
  footerLine: string;
  /** Short code (A, B, C…) that keeps bill numbers unique across phones. */
  phoneCode: string;
  printerAddress: string | null;
  printerName: string | null;
  paperWidth: EventPaperWidth;
};

export type EventMenuItem = {
  id: string;
  name: string;
  pricePaise: number;
  createdAt: number;
};

export type EventBillItem = {
  name: string;
  pricePaise: number;
  quantity: number;
};

export type EventBill = {
  id: string;
  /** Running number on this phone. */
  number: number;
  /** Printed bill number, e.g. "A-007". */
  code: string;
  phoneCode: string;
  eventName: string;
  customerName: string;
  items: EventBillItem[];
  totalPaise: number;
  createdAt: number;
  printCount: number;
};

export type EventCartLine = EventBillItem & {
  /** Menu item id, or a generated id for one-off items. */
  key: string;
  custom: boolean;
};

export const DEFAULT_EVENT_SETTINGS: EventSettings = {
  eventName: "",
  headerLine: "",
  footerLine: "Thank you!",
  phoneCode: "A",
  printerAddress: null,
  printerName: null,
  paperWidth: 58,
};

export function lineTotalPaise(item: EventBillItem): number {
  return item.pricePaise * item.quantity;
}

export function billTotalPaise(items: EventBillItem[]): number {
  return items.reduce((total, item) => total + lineTotalPaise(item), 0);
}

export function formatBillCode(phoneCode: string, number: number): string {
  const code = normalizePhoneCode(phoneCode) || "A";
  return `${code}-${String(number).padStart(3, "0")}`;
}

export function normalizePhoneCode(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 2);
}

export function newEventId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
