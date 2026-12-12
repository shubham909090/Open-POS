import AsyncStorage from "@react-native-async-storage/async-storage";
import { DEFAULT_EVENT_SETTINGS, EVENT_PAPER_OPTIONS, type EventBill, type EventMenuItem, type EventSettings } from "./event-types";

export type AppMode = "hub" | "event";

const APP_MODE_KEY = "gaurav-pos.app-mode";
const SETTINGS_KEY = "gaurav-pos.event.settings";
const MENU_KEY = "gaurav-pos.event.menu";
const COUNTER_KEY = "gaurav-pos.event.next-bill-number";
/** One key per bill keeps each row small and avoids rewriting all bills on every sale. */
const BILL_PREFIX = "gaurav-pos.event.bill.";

function parse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function loadAppMode(): Promise<AppMode> {
  try {
    return (await AsyncStorage.getItem(APP_MODE_KEY)) === "event" ? "event" : "hub";
  } catch {
    return "hub";
  }
}

export async function saveAppMode(mode: AppMode): Promise<void> {
  await AsyncStorage.setItem(APP_MODE_KEY, mode);
}

export async function loadEventSettings(): Promise<EventSettings> {
  const stored = parse<Partial<EventSettings>>(await AsyncStorage.getItem(SETTINGS_KEY), {});
  const paperWidth = EVENT_PAPER_OPTIONS.find((option) => option.width === stored.paperWidth)?.width ?? 58;
  return { ...DEFAULT_EVENT_SETTINGS, ...stored, paperWidth };
}

export async function saveEventSettings(settings: EventSettings): Promise<void> {
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export async function loadEventMenu(): Promise<EventMenuItem[]> {
  const items = parse<EventMenuItem[]>(await AsyncStorage.getItem(MENU_KEY), []);
  return Array.isArray(items) ? items.filter((item) => item && typeof item.name === "string" && Number.isFinite(item.pricePaise)) : [];
}

export async function saveEventMenu(items: EventMenuItem[]): Promise<void> {
  await AsyncStorage.setItem(MENU_KEY, JSON.stringify(items));
}

export async function loadEventBills(): Promise<EventBill[]> {
  const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(BILL_PREFIX));
  if (keys.length === 0) return [];
  const rows = await AsyncStorage.multiGet(keys);
  const bills: EventBill[] = [];
  for (const [, raw] of rows) {
    const bill = parse<EventBill | null>(raw, null);
    if (bill && typeof bill.id === "string" && Array.isArray(bill.items)) bills.push(bill);
  }
  return bills.sort((a, b) => b.createdAt - a.createdAt || b.number - a.number);
}

export async function loadNextBillNumber(bills: EventBill[]): Promise<number> {
  const stored = Number(await AsyncStorage.getItem(COUNTER_KEY));
  const highest = bills.reduce((max, bill) => Math.max(max, bill.number), 0);
  return Math.max(Number.isInteger(stored) && stored > 0 ? stored : 1, highest + 1);
}

/** Saves the bill and advances the counter in one write. */
export async function saveNewEventBill(bill: EventBill): Promise<void> {
  await AsyncStorage.multiSet([
    [BILL_PREFIX + bill.id, JSON.stringify(bill)],
    [COUNTER_KEY, String(bill.number + 1)],
  ]);
}

/** Bumps the print counter only if the bill was not deleted while it printed. */
export async function recordEventBillPrinted(billId: string): Promise<EventBill | null> {
  const stored = parse<EventBill | null>(await AsyncStorage.getItem(BILL_PREFIX + billId), null);
  if (!stored) return null;
  const printed = { ...stored, printCount: (stored.printCount ?? 0) + 1 };
  await AsyncStorage.setItem(BILL_PREFIX + billId, JSON.stringify(printed));
  return printed;
}

export async function deleteEventBill(billId: string): Promise<void> {
  await AsyncStorage.removeItem(BILL_PREFIX + billId);
}

/**
 * Removes every bill. Numbering keeps counting so bills already exported from
 * this phone never share a number with later ones. Menu and settings stay.
 */
export async function deleteAllEventBills(nextNumber: number): Promise<void> {
  const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(BILL_PREFIX));
  // If the counter cannot be saved, leave the only record of the highest bill number intact.
  await AsyncStorage.setItem(COUNTER_KEY, String(nextNumber));
  await AsyncStorage.multiRemove(keys);
}
