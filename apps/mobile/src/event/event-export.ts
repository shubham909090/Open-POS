import { formatEventDate, formatEventTime } from "./event-format";
import type { EventBill } from "./event-types";
import { lineTotalPaise } from "./event-types";

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, "\"\"")}"` : text;
}

function rupees(paise: number): string {
  return (paise / 100).toFixed(2);
}

/** One row per bill item, so sheets from several phones can be pasted together and summed. */
export function eventBillsToCsv(bills: EventBill[]): string {
  const header = ["Phone", "Bill No", "Date", "Time", "Event", "Customer", "Item", "Qty", "Rate", "Amount", "Bill Total"];
  const rows = [...bills]
    .sort((a, b) => a.createdAt - b.createdAt || a.number - b.number)
    .flatMap((bill) => bill.items.map((item, index) => [
      bill.phoneCode,
      bill.code,
      formatEventDate(bill.createdAt),
      formatEventTime(bill.createdAt),
      bill.eventName,
      bill.customerName,
      item.name,
      item.quantity,
      rupees(item.pricePaise),
      rupees(lineTotalPaise(item)),
      // Once per bill, so summing the column gives real sales.
      index === 0 ? rupees(bill.totalPaise) : "",
    ]));
  return [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export type ItemSalesRow = { name: string; quantity: number; amountPaise: number };

export function summariseItemSales(bills: EventBill[]): ItemSalesRow[] {
  const totals = new Map<string, ItemSalesRow>();
  for (const bill of bills) {
    for (const item of bill.items) {
      const key = item.name.trim().toLowerCase();
      const row = totals.get(key) ?? { name: item.name.trim(), quantity: 0, amountPaise: 0 };
      row.quantity += item.quantity;
      row.amountPaise += lineTotalPaise(item);
      totals.set(key, row);
    }
  }
  return [...totals.values()].sort((a, b) => b.amountPaise - a.amountPaise || a.name.localeCompare(b.name));
}
