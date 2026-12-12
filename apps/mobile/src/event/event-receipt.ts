import { formatEventAmount, formatEventDate, formatEventTime } from "./event-format";
import type { EventBill, EventPaperWidth, EventSettings } from "./event-types";
import { EVENT_PAPER_OPTIONS, lineTotalPaise, paperOption } from "./event-types";

/** Font A columns: a 58mm head prints 384 dots (32 chars), an 80mm head 576 dots (48 chars). */
export function receiptColumns(paperWidth: EventPaperWidth): number {
  return paperOption(paperWidth).columns;
}

const ESC = 0x1b;
const GS = 0x1d;

type ReceiptSettings = Pick<EventSettings, "headerLine" | "footerLine" | "paperWidth">;

/** Thermal printers only have ASCII fonts; anything else prints as garbage. */
export function toPrinterText(value: string): string {
  return value
    .replace(/₹/g, "Rs ")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, "\"")
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .normalize("NFKD")
    .replace(/[^\x20-\x7e]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function wrapText(value: string, width: number): string[] {
  const words = toPrinterText(value).split(" ").filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    let rest = word;
    while (rest.length > width) {
      if (line) { lines.push(line); line = ""; }
      lines.push(rest.slice(0, width));
      rest = rest.slice(width);
    }
    if (!rest) continue;
    if (!line) line = rest;
    else if (line.length + 1 + rest.length <= width) line = `${line} ${rest}`;
    else { lines.push(line); line = rest; }
  }
  if (line) lines.push(line);
  return lines;
}

function spread(left: string, right: string, width: number): string {
  const kept = left.slice(0, Math.max(0, width - right.length - 1));
  return `${kept}${" ".repeat(Math.max(1, width - kept.length - right.length))}${right}`;
}

type Segment = { text: string; align?: "left" | "center"; bold?: boolean; size?: "normal" | "tall" | "large" };

/** The receipt as plain lines; used for the on-screen preview and for tests. */
export function buildReceiptSegments(bill: EventBill, settings: ReceiptSettings): Segment[] {
  const width = receiptColumns(settings.paperWidth);
  const rule = "-".repeat(width);
  const segments: Segment[] = [];
  const eventName = toPrinterText(bill.eventName);
  if (eventName) {
    for (const line of wrapText(eventName, Math.floor(width / 2))) segments.push({ text: line, align: "center", bold: true, size: "large" });
  }
  for (const line of wrapText(settings.headerLine, width)) segments.push({ text: line, align: "center" });
  segments.push({ text: rule });
  const billLabel = `Bill ${toPrinterText(bill.code)}`;
  const dateTime = `${formatEventDate(bill.createdAt)} ${formatEventTime(bill.createdAt)}`;
  if (billLabel.length + 1 + dateTime.length <= width) {
    segments.push({ text: spread(billLabel, dateTime, width), bold: true });
  } else {
    segments.push({ text: spread(billLabel, formatEventDate(bill.createdAt), width), bold: true });
    segments.push({ text: spread("", formatEventTime(bill.createdAt), width) });
  }
  const customer = toPrinterText(bill.customerName);
  if (customer) segments.push({ text: wrapText(`Name: ${customer}`, width)[0] ?? "" });
  segments.push({ text: rule });

  const qtyWidth = width <= 24 ? 3 : 4;
  const amountWidth = width === 48 ? 12 : width <= 24 ? 8 : 9;
  const nameWidth = width - qtyWidth - amountWidth;
  segments.push({ text: `${"Item".padEnd(nameWidth)}${"Qty".padStart(qtyWidth)}${"Amount".padStart(amountWidth)}`, bold: true });
  for (const item of bill.items) {
    const nameLines = wrapText(item.name, nameWidth - 1);
    const qty = String(item.quantity);
    const amount = formatEventAmount(lineTotalPaise(item));
    if (qty.length < qtyWidth && amount.length < amountWidth) {
      segments.push({ text: `${(nameLines[0] ?? "").padEnd(nameWidth)}${qty.padStart(qtyWidth)}${amount.padStart(amountWidth)}` });
      for (const extra of nameLines.slice(1)) segments.push({ text: extra });
    } else {
      // Oversized quantity or amount: keep columns apart by moving the amount to its own line.
      for (const line of nameLines) segments.push({ text: line });
      segments.push({ text: spread(`  x ${qty}`, amount, width) });
    }
  }
  segments.push({ text: rule });
  segments.push({ text: spread("TOTAL", `Rs ${formatEventAmount(bill.totalPaise)}`, width), bold: true, size: "tall" });
  segments.push({ text: rule });
  for (const line of wrapText(settings.footerLine, width)) segments.push({ text: line, align: "center" });
  return segments;
}

export function receiptPreviewText(bill: EventBill, settings: ReceiptSettings): string {
  const width = receiptColumns(settings.paperWidth);
  return buildReceiptSegments(bill, settings).map((segment) => {
    if (segment.align !== "center") return segment.text;
    const pad = Math.max(0, Math.floor((width - segment.text.length) / 2));
    return `${" ".repeat(pad)}${segment.text}`;
  }).join("\n");
}

/** ESC/POS bytes for 58mm/80mm Bluetooth thermal printers. */
export function buildReceiptBytes(bill: EventBill, settings: ReceiptSettings): Uint8Array {
  const bytes: number[] = [];
  const push = (...values: number[]) => { bytes.push(...values); };
  push(ESC, 0x40); // initialise
  push(ESC, 0x74, 0x00); // code page PC437 (ASCII-safe)
  push(ESC, 0x33, 28); // slightly tighter line spacing than the 30-dot default: saves paper
  let align: Segment["align"] = "left";
  let bold = false;
  let size: Segment["size"] = "normal";
  push(ESC, 0x61, 0x00);
  const margin = " ".repeat(paperOption(settings.paperWidth).margin);
  for (const segment of buildReceiptSegments(bill, settings)) {
    const nextAlign = segment.align ?? "left";
    if (nextAlign !== align) { push(ESC, 0x61, nextAlign === "center" ? 0x01 : 0x00); align = nextAlign; }
    const nextBold = Boolean(segment.bold);
    if (nextBold !== bold) { push(ESC, 0x45, nextBold ? 0x01 : 0x00); bold = nextBold; }
    const nextSize = segment.size ?? "normal";
    if (nextSize !== size) { push(GS, 0x21, nextSize === "large" ? 0x11 : nextSize === "tall" ? 0x01 : 0x00); size = nextSize; }
    // Left-aligned lines get the narrow-roll margin; centred lines are centred by the printer.
    const text = nextAlign === "center" ? segment.text : `${margin}${segment.text}`;
    for (const char of text) push(char.charCodeAt(0) & 0x7f);
    push(0x0a);
  }
  push(GS, 0x21, 0x00, ESC, 0x45, 0x00, ESC, 0x61, 0x00);
  push(ESC, 0x32); // restore default spacing
  push(ESC, 0x64, 3); // feed just past the tear bar
  return Uint8Array.from(bytes);
}

export function buildTestReceipt(settings: EventSettings): EventBill {
  return {
    id: "test",
    number: 0,
    code: "TEST",
    phoneCode: settings.phoneCode,
    eventName: settings.eventName || "Printer test",
    customerName: "",
    items: [{ name: "Test item", pricePaise: 10_000, quantity: 2 }],
    totalPaise: 20_000,
    createdAt: Date.now(),
    printCount: 0,
  };
}

/**
 * One ruler per paper size. The widest ruler whose two | edges both land on the
 * paper is the size to choose.
 */
export function buildPaperSizeTestBytes(): Uint8Array {
  const bytes: number[] = [ESC, 0x40, ESC, 0x74, 0x00, ESC, 0x61, 0x01, ESC, 0x45, 0x01];
  const text = (value: string) => { for (const char of value) bytes.push(char.charCodeAt(0) & 0x7f); bytes.push(0x0a); };
  text("PAPER SIZE TEST");
  bytes.push(ESC, 0x45, 0x00, ESC, 0x61, 0x00);
  for (const option of EVENT_PAPER_OPTIONS.filter((entry) => entry.width !== 80)) {
    const inner = option.columns - 2;
    const label = ` ${option.label} `;
    const left = Math.floor((inner - label.length) / 2);
    text(`${" ".repeat(option.margin)}|${"-".repeat(left)}${label}${"-".repeat(inner - left - label.length)}|`);
  }
  bytes.push(ESC, 0x61, 0x01);
  text("Choose the widest line");
  text("with both | edges on paper");
  bytes.push(ESC, 0x61, 0x00, ESC, 0x64, 3);
  return Uint8Array.from(bytes);
}

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function bytesToBase64(bytes: Uint8Array): string {
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index]!;
    const b = index + 1 < bytes.length ? bytes[index + 1]! : 0;
    const c = index + 2 < bytes.length ? bytes[index + 2]! : 0;
    const triple = (a << 16) | (b << 8) | c;
    output += BASE64_ALPHABET[(triple >> 18) & 63];
    output += BASE64_ALPHABET[(triple >> 12) & 63];
    output += index + 1 < bytes.length ? BASE64_ALPHABET[(triple >> 6) & 63] : "=";
    output += index + 2 < bytes.length ? BASE64_ALPHABET[triple & 63] : "=";
  }
  return output;
}
