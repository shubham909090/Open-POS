import { useCallback, useEffect, useRef, useState } from "react";
import { printToBluetoothPrinter } from "../../modules/bluetooth-printer";
import { buildPaperSizeTestBytes, buildReceiptBytes, buildTestReceipt, bytesToBase64 } from "./event-receipt";
import {
  deleteAllEventBills,
  deleteEventBill,
  loadEventBills,
  loadEventMenu,
  loadEventSettings,
  loadNextBillNumber,
  saveEventMenu,
  saveEventSettings,
  recordEventBillPrinted,
  saveNewEventBill,
} from "./event-store";
import {
  DEFAULT_EVENT_SETTINGS,
  billTotalPaise,
  formatBillCode,
  newEventId,
  normalizePhoneCode,
  type EventBill,
  type EventBillItem,
  type EventMenuItem,
  type EventSettings,
} from "./event-types";

export class NoPrinterError extends Error {
  constructor() {
    super("Choose a printer in Setup first.");
  }
}

export function useEventMode() {
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [settings, setSettings] = useState<EventSettings>(DEFAULT_EVENT_SETTINGS);
  const [menu, setMenu] = useState<EventMenuItem[]>([]);
  const [bills, setBills] = useState<EventBill[]>([]);
  const [nextNumber, setNextNumber] = useState(1);
  const settingsRef = useRef(settings);
  const menuRef = useRef(menu);
  const nextNumberRef = useRef(nextNumber);
  const savingRef = useRef(false);
  /** Persist writes in order so concurrent changes cannot overwrite one another. */
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const serial = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const run = queueRef.current.then(task, task);
    queueRef.current = run.catch(() => undefined);
    return run;
  }, []);

  const reload = useCallback(async () => {
    setReady(false);
    try {
      const [storedSettings, storedMenu, storedBills] = await Promise.all([loadEventSettings(), loadEventMenu(), loadEventBills()]);
      const storedNext = await loadNextBillNumber(storedBills);
      settingsRef.current = storedSettings;
      setSettings(storedSettings);
      menuRef.current = storedMenu;
      setMenu(storedMenu);
      setBills(storedBills);
      nextNumberRef.current = storedNext;
      setNextNumber(storedNext);
      setLoadError("");
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Could not open saved event data.");
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const updateSettings = useCallback((patch: Partial<EventSettings>) => serial(async () => {
    const next = { ...settingsRef.current, ...patch };
    next.phoneCode = normalizePhoneCode(next.phoneCode) || "A";
    // A failed write must not leave the UI printing to an unsaved device.
    await saveEventSettings(next);
    settingsRef.current = next;
    setSettings(next);
  }), [serial]);

  // Build each change against the last durable menu, even when two edits are queued.
  const writeMenu = useCallback((change: (items: EventMenuItem[]) => EventMenuItem[]) => serial(async () => {
    const next = change(menuRef.current);
    await saveEventMenu(next);
    menuRef.current = next;
    setMenu(next);
  }), [serial]);

  const addMenuItem = useCallback(async (name: string, pricePaise: number) => {
    const item: EventMenuItem = { id: newEventId(), name: name.trim(), pricePaise, createdAt: Date.now() };
    await writeMenu((items) => {
      if (items.some((entry) => entry.name.trim().toLowerCase() === item.name.toLowerCase())) {
        throw new Error(`${item.name} is already on the menu.`);
      }
      return [...items, item];
    });
    return item;
  }, [writeMenu]);

  const updateMenuItem = useCallback((id: string, patch: Pick<EventMenuItem, "name" | "pricePaise">) =>
    writeMenu((items) => items.map((item) => item.id === id ? { ...item, name: patch.name.trim(), pricePaise: patch.pricePaise } : item)),
  [writeMenu]);

  const deleteMenuItem = useCallback((id: string) =>
    writeMenu((items) => items.filter((item) => item.id !== id)), [writeMenu]);

  /** Returns null while another save is still running (double taps). */
  const saveBill = useCallback(async (input: { customerName: string; items: EventBillItem[] }): Promise<EventBill | null> => {
    if (savingRef.current) return null;
    const items = input.items.filter((item) => item.quantity > 0).map((item) => ({ name: item.name.trim(), pricePaise: item.pricePaise, quantity: item.quantity }));
    if (items.length === 0) return null;
    savingRef.current = true;
    try {
      const current = settingsRef.current;
      const number = nextNumberRef.current;
      const bill: EventBill = {
        id: newEventId(),
        number,
        code: formatBillCode(current.phoneCode, number),
        phoneCode: current.phoneCode,
        eventName: current.eventName.trim(),
        customerName: input.customerName.trim(),
        items,
        totalPaise: billTotalPaise(items),
        createdAt: Date.now(),
        printCount: 0,
      };
      await serial(() => saveNewEventBill(bill));
      nextNumberRef.current = number + 1;
      setNextNumber(number + 1);
      setBills((existing) => [bill, ...existing]);
      return bill;
    } finally {
      savingRef.current = false;
    }
  }, [serial]);

  const sendToPrinter = useCallback(async (bill: EventBill) => {
    const current = settingsRef.current;
    if (!current.printerAddress) throw new NoPrinterError();
    const bytes = buildReceiptBytes(bill, current);
    await printToBluetoothPrinter(current.printerAddress, bytesToBase64(bytes));
  }, []);

  const printBill = useCallback(async (bill: EventBill) => {
    await sendToPrinter(bill);
    try {
      const printed = await serial(() => recordEventBillPrinted(bill.id));
      // A bill deleted while it printed stays deleted.
      if (printed) setBills((existing) => existing.map((entry) => (entry.id === bill.id ? printed : entry)));
      return { counterSaved: true };
    } catch {
      // Never offer to retry a receipt already sent to the printer.
      setBills((existing) => existing.map((entry) => entry.id === bill.id ? { ...entry, printCount: entry.printCount + 1 } : entry));
      return { counterSaved: false };
    }
  }, [sendToPrinter, serial]);

  const printTest = useCallback(async () => {
    await sendToPrinter(buildTestReceipt(settingsRef.current));
  }, [sendToPrinter]);

  const printPaperSizeTest = useCallback(async () => {
    const address = settingsRef.current.printerAddress;
    if (!address) throw new NoPrinterError();
    await printToBluetoothPrinter(address, bytesToBase64(buildPaperSizeTestBytes()));
  }, []);

  const removeBill = useCallback(async (billId: string) => {
    await serial(() => deleteEventBill(billId));
    setBills((existing) => existing.filter((bill) => bill.id !== billId));
  }, [serial]);

  const removeAllBills = useCallback(async () => {
    // Bills saved before this point are erased; the counter is read when the delete runs, never rolled back.
    await serial(() => deleteAllEventBills(nextNumberRef.current));
    setBills([]);
  }, [serial]);

  return {
    ready,
    loadError,
    reload,
    settings,
    menu,
    bills,
    nextNumber,
    updateSettings,
    addMenuItem,
    updateMenuItem,
    deleteMenuItem,
    saveBill,
    printBill,
    printTest,
    printPaperSizeTest,
    removeBill,
    removeAllBills,
  };
}

export type EventModeState = ReturnType<typeof useEventMode>;
