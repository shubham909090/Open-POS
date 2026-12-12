import { describe, expect, it } from "vitest";
import { eventBillsToCsv, summariseItemSales } from "../event/event-export";
import { formatEventAmount, formatEventDate, formatEventTime, parseEventPrice } from "../event/event-format";
import { buildPaperSizeTestBytes, buildReceiptBytes, buildReceiptSegments, bytesToBase64, receiptColumns, toPrinterText, wrapText } from "../event/event-receipt";
import { billTotalPaise, formatBillCode, normalizePhoneCode, type EventBill } from "../event/event-types";
import { rankPrinters } from "../event/event-printers";

const createdAt = new Date(2026, 10, 28, 15, 29).getTime();

function bill(overrides: Partial<EventBill> = {}): EventBill {
  const items = overrides.items ?? [
    { name: "Paneer Tikka", pricePaise: 12_000, quantity: 2 },
    { name: "Masala Chai", pricePaise: 2_000, quantity: 1 },
  ];
  return {
    id: "b1",
    number: 7,
    code: "A-007",
    phoneCode: "A",
    eventName: "Diwali Mela",
    customerName: "Ramesh",
    items,
    totalPaise: billTotalPaise(items),
    createdAt,
    printCount: 0,
    ...overrides,
  };
}

const settings = { headerLine: "Shivaji Park", footerLine: "Thank you!", paperWidth: 58 as const };

describe("event formatting", () => {
  it("formats human-readable dates, times and rupees", () => {
    expect(formatEventDate(createdAt)).toBe("28 Nov 2026");
    expect(formatEventTime(createdAt)).toBe("3:29 PM");
    expect(formatEventTime(new Date(2026, 0, 1, 0, 5).getTime())).toBe("12:05 AM");
    expect(formatEventAmount(12_345_650)).toBe("1,23,456.50");
    expect(formatEventAmount(24_000)).toBe("240");
  });

  it("parses prices strictly", () => {
    expect(parseEventPrice("120")).toBe(12_000);
    expect(parseEventPrice("49.5")).toBe(4_950);
    expect(parseEventPrice("12.345")).toBeNull();
    expect(parseEventPrice("abc")).toBeNull();
    expect(parseEventPrice("")).toBeNull();
  });

  it("builds per-phone bill codes", () => {
    expect(formatBillCode("b", 7)).toBe("B-007");
    expect(formatBillCode("", 1200)).toBe("A-1200");
    expect(normalizePhoneCode("a-1x")).toBe("A1");
  });
});

describe("event receipt", () => {
  it("keeps every normal line within the 58mm column width", () => {
    const segments = buildReceiptSegments(bill({ customerName: "A very long customer name that goes on", items: [{ name: "Extra large loaded cheese fries with dip", pricePaise: 99_999_00, quantity: 12 }], totalPaise: 1_199_988_00 }), settings);
    const width = receiptColumns(58);
    for (const segment of segments) {
      expect(segment.text.length).toBeLessThanOrEqual(segment.size === "large" ? width / 2 : width);
    }
    const text = segments.map((segment) => segment.text).join("\n");
    expect(text).toContain("Bill A-007");
    expect(text).toContain("28 Nov 2026");
    expect(text).toContain("3:29 PM");
    expect(text).toMatch(/TOTAL\s+Rs 11,99,988/);
  });

  it("fits bill number, date and time on one line and skips an empty customer", () => {
    const lines = buildReceiptSegments(bill({ customerName: "" }), settings).map((segment) => segment.text);
    expect(lines).toContain("Bill A-007   28 Nov 2026 3:29 PM");
    expect(lines.some((line) => line.startsWith("Name:"))).toBe(false);
    const long = buildReceiptSegments(bill({ code: "AB-1000", createdAt: new Date(2026, 10, 28, 12, 59).getTime() }), settings).map((segment) => segment.text);
    expect(long).toContain(`Bill AB-1000${" ".repeat(32 - 12 - 11)}28 Nov 2026`);
    expect(long.every((line) => line.length <= 32)).toBe(true);
  });

  it("moves oversized amounts to their own line instead of merging columns", () => {
    const lines = buildReceiptSegments(bill({ items: [{ name: "Box", pricePaise: 99_999, quantity: 101 }], totalPaise: 99_999 * 101 }), settings).map((segment) => segment.text);
    expect(lines.every((line) => line.length <= 32)).toBe(true);
    expect(lines).toContain(`  x 101${" ".repeat(32 - 7 - 11)}1,00,998.99`);
  });

  it("fits narrow rolls and centres them with a left margin", () => {
    for (const [paperWidth, columns, margin] of [[50, 28, 2], [44, 24, 4]] as const) {
      const narrow = { ...settings, paperWidth };
      const segments = buildReceiptSegments(bill({ customerName: "Ramesh Kumar Sharma", items: [{ name: "Paneer Butter Masala", pricePaise: 25_050, quantity: 12 }], totalPaise: 25_050 * 12 }), narrow);
      for (const segment of segments) expect(segment.text.length).toBeLessThanOrEqual(segment.size === "large" ? columns / 2 : columns);
      const printed = new TextDecoder().decode(buildReceiptBytes(bill(), narrow));
      expect(printed).toContain(`${" ".repeat(margin)}TOTAL`);
    }
  });

  it("prints a ruler per paper size that fits inside the print head", () => {
    const rulers = new TextDecoder().decode(buildPaperSizeTestBytes()).split("\n").filter((line) => line.includes("|-")).map((line) => line.replace(/^[^]*\x00/, ""));
    expect(rulers.map((line) => line.trimEnd().length)).toEqual([32, 30, 28]);
    expect(rulers[1]).toMatch(/^  \|-+ 50 mm -+\|$/);
  });

  it("emits ASCII-only ESC/POS that starts with init and ends with a short feed", () => {
    const bytes = buildReceiptBytes(bill({ customerName: "Rāmesh ₹" }), settings);
    expect(Array.from(bytes.slice(0, 2))).toEqual([0x1b, 0x40]);
    expect(Array.from(bytes.slice(-3))).toEqual([0x1b, 0x64, 3]);
    expect(bytes.every((value) => value < 0x80 || value === 0x00)).toBe(true);
  });

  it("strips characters the printer cannot draw", () => {
    expect(toPrinterText("Café ₹50 – “hot”")).toBe("Cafe Rs 50 - \"hot\"");
    expect(wrapText("Supercalifragilistic", 8)).toEqual(["Supercal", "ifragili", "stic"]);
  });

  it("encodes base64 like the platform encoder", () => {
    const bytes = Uint8Array.from([0, 1, 2, 250, 251, 252, 253]);
    expect(bytesToBase64(bytes)).toBe(Buffer.from(bytes).toString("base64"));
  });
});

describe("event records", () => {
  it("exports one CSV row per item with escaped cells", () => {
    const csv = eventBillsToCsv([bill({ customerName: "Shah, R" })]);
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe("Phone,Bill No,Date,Time,Event,Customer,Item,Qty,Rate,Amount,Bill Total");
    expect(lines[1]).toBe("A,A-007,28 Nov 2026,3:29 PM,Diwali Mela,\"Shah, R\",Paneer Tikka,2,120.00,240.00,260.00");
    expect(lines).toHaveLength(3);
    expect(lines[2]?.endsWith(",Masala Chai,1,20.00,20.00,")).toBe(true);
  });

  it("totals items sold across bills", () => {
    const rows = summariseItemSales([bill(), bill({ id: "b2", items: [{ name: "masala chai ", pricePaise: 2_000, quantity: 3 }] })]);
    expect(rows).toEqual([
      { name: "Paneer Tikka", quantity: 2, amountPaise: 24_000 },
      { name: "Masala Chai", quantity: 4, amountPaise: 8_000 },
    ]);
  });

  it("lists likely printers first and hides BLE-only devices", () => {
    const ranked = rankPrinters([
      { name: "Boat Rockerz", address: "1", imaging: false, uncategorized: false, classic: true },
      { name: "MTP-II", address: "2", imaging: false, uncategorized: true, classic: true },
      { name: "Band", address: "3", imaging: false, uncategorized: false, classic: false },
      { name: "Mystery", address: "4", imaging: true, uncategorized: false, classic: true },
      { name: "BT-SRT-58", address: "5", imaging: false, uncategorized: true, classic: true },
    ]);
    expect(ranked.map((device) => [device.name, device.likely])).toEqual([["BT-SRT-58", true], ["MTP-II", true], ["Mystery", true], ["Boat Rockerz", false]]);
  });
});
