// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Alert } from "react-native";
import { PaymentQrModal } from "../components/payment-qr-modal";
import { usePaymentQr } from "../hooks/use-payment-qr";
import type { HubClient } from "../lib/hub-client";
import { EventSetupScreen } from "../event/event-setup-screen";
import { getPairedBluetoothDevices, printToBluetoothPrinter } from "../../modules/bluetooth-printer";
import { OnboardingScreen } from "../components/app-shell";
import { EventHistoryScreen } from "../event/event-history-screen";
import { EventPrinterPanel } from "../event/event-printer-panel";
import { recordEventBillPrinted, saveEventMenu, saveEventSettings, saveNewEventBill } from "../event/event-store";
import { EventItemForm } from "../event/event-item-form";
import { DEFAULT_EVENT_SETTINGS, type EventBill } from "../event/event-types";
import { useEventMode } from "../event/use-event-mode";

vi.mock("react-native", () => ({
  View: ({ children }: { children: ReactNode }) => createElement("div", null, children),
  Text: ({ children }: { children: ReactNode }) => createElement("span", null, children),
  ScrollView: ({ children }: { children: ReactNode }) => createElement("div", null, children),
  FlatList: ({ data, renderItem, ListHeaderComponent }: any) => createElement("div", null, ListHeaderComponent,
    data.map((item: { key: string }) => createElement("div", { key: item.key }, renderItem({ item })))),
  TextInput: ({ accessibilityLabel, value, onChangeText }: any) => createElement("input", {
    "aria-label": accessibilityLabel, value, onChange: (event: React.ChangeEvent<HTMLInputElement>) => onChangeText(event.target.value),
  }),
  ActivityIndicator: () => null,
  Modal: ({ children, animationType }: any) => createElement("div", { role: "dialog", "data-animation": animationType }, children),
  KeyboardAvoidingView: ({ children }: any) => createElement("div", null, children),
  Image: ({ accessibilityLabel, onError }: any) => createElement("img", { "aria-label": accessibilityLabel, onError }),
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
  Alert: { alert: vi.fn() },
  Platform: { OS: "android" },
  StatusBar: { currentHeight: 0 },
  StyleSheet: { create: (styles: unknown) => styles },
}));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: any) => createElement("div", null, children),
  SafeAreaProvider: ({ children }: any) => createElement("div", null, children),
}));
vi.mock("../hooks/use-reduced-motion", () => ({ useReducedMotion: () => true }));
vi.mock("../hooks/use-payment-qr", () => ({ usePaymentQr: vi.fn() }));
vi.mock("../components/pressable", () => ({
  Pressable: ({ children, accessibilityLabel, accessibilityRole, accessibilityState, onPress, disabled }: any) =>
    createElement("button", { "aria-label": accessibilityLabel, role: accessibilityRole, "aria-checked": accessibilityState?.checked, onClick: onPress, disabled }, children),
}));
vi.mock("lucide-react-native", () => ({
  History: () => null, LogOut: () => null, FileText: () => null,
  Download: () => null, ImagePlus: () => null, Settings2: () => null, Share2: () => null,
  Bluetooth: () => null, Check: () => null, Printer: () => null, Ruler: () => null, QrCode: () => null,
  ChevronUp: () => null, ChevronDown: () => null, Search: () => null, ScanLine: () => null, Monitor: () => null, X: () => null,
}));
vi.mock("expo-intent-launcher", () => ({ startActivityAsync: vi.fn() }));
vi.mock("../../modules/bluetooth-printer", () => ({ isBluetoothPrintingSupported: () => true, getPairedBluetoothDevices: vi.fn(), printToBluetoothPrinter: vi.fn() }));
vi.mock("../event/event-store", () => ({
  loadEventSettings: async () => DEFAULT_EVENT_SETTINGS,
  loadEventMenu: async () => [],
  loadEventBills: async () => [],
  loadNextBillNumber: async () => 1,
  saveEventSettings: vi.fn(),
  saveEventMenu: vi.fn(),
  saveNewEventBill: vi.fn(),
  recordEventBillPrinted: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("distinguishes retrying a saved hub from connecting to an edited address", () => {
  const connection = {
    connection: "offline" as const, hubUrl: "http://192.168.1.2:3737", savedHubUrl: "http://192.168.1.2:3737",
    deviceToken: "saved", pairingCode: "", pairingPayload: "", hasSavedToken: true, deviceName: "One", deviceRole: "captain",
    loading: false, message: "Hub unavailable", onHubUrlChange: vi.fn(), onDeviceTokenChange: vi.fn(),
    onPairingCodeChange: vi.fn(), onPairingPayloadChange: vi.fn(), onRetry: vi.fn(), onSaveConnection: vi.fn(), onScan: vi.fn(), onPair: vi.fn(),
  };
  const { rerender } = render(<OnboardingScreen {...connection} />);
  fireEvent.click(screen.getByRole("button", { name: "Retry connection" }));
  expect(connection.onRetry).toHaveBeenCalledOnce();
  fireEvent.change(screen.getByLabelText("Hub address"), { target: { value: "192.168.1.30:3737" } });
  expect(connection.onHubUrlChange).toHaveBeenCalledWith("192.168.1.30:3737");
  expect(connection.onPairingPayloadChange).toHaveBeenCalledWith("");
  rerender(<OnboardingScreen {...connection} hubUrl="192.168.1.30:3737" />);
  fireEvent.click(screen.getByRole("button", { name: "Connect" }));
  expect(connection.onSaveConnection).toHaveBeenCalledOnce();
  expect(connection.onPair).not.toHaveBeenCalled();
  expect(connection.onDeviceTokenChange).not.toHaveBeenCalled();
});

it("lists distinct Classic devices, marks a missing saved printer and hides stale results after refresh failure", async () => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const devices = vi.mocked(getPairedBluetoothDevices);
  devices.mockResolvedValueOnce([
    { address: "AA", name: "POS58", imaging: false, classic: true, uncategorized: false },
    { address: "BB", name: "Headphones", imaging: false, classic: true, uncategorized: false },
    { address: "CC", name: "Tracker", imaging: false, classic: false, uncategorized: false },
  ]).mockRejectedValueOnce(new Error("Bluetooth is off."));
  const settings = { ...DEFAULT_EVENT_SETTINGS, printerName: "Counter", printerAddress: "DD" };
  render(<EventPrinterPanel settings={settings} testing={false} onSave={onSave} onTestPrint={vi.fn()} onSizeTest={vi.fn()} />);
  expect(screen.queryByText("Ready")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Find printers" }));
  expect(await screen.findByText("1 likely printer")).toBeTruthy();
  expect(screen.getByText("2 paired Classic devices")).toBeTruthy();
  expect(screen.queryByText("Tracker")).toBeNull();
  expect(screen.getByText(/Saved printer missing/)).toBeTruthy();
  await act(async () => { fireEvent.click(screen.getByRole("radio", { name: "Use POS58, AA" })); });
  expect(onSave).toHaveBeenCalledWith({ printerAddress: "AA", printerName: "POS58" });
  fireEvent.click(screen.getByRole("button", { name: "Refresh list" }));
  expect(await screen.findByText("Bluetooth is off.")).toBeTruthy();
  expect(screen.queryByText("1 likely printer")).toBeNull();
});

it("keeps the last saved printer if the phone cannot store a new selection", async () => {
  const { result } = renderHook(() => useEventMode());
  await waitFor(() => expect(result.current.ready).toBe(true));
  const persist = vi.mocked(saveEventSettings);
  persist.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Storage full"));
  await act(async () => { await result.current.updateSettings({ printerAddress: "AA" }); });
  await act(async () => { await expect(result.current.updateSettings({ printerAddress: "BB" })).rejects.toThrow("Storage full"); });
  expect(result.current.settings.printerAddress).toBe("AA");
});

it("finds saved, unprinted bills, keeps search scoped and prints the chosen bill", () => {
  const bills: EventBill[] = [0, 2].map((printCount, index) => ({
    id: String(index), code: `A-00${index + 1}`, phoneCode: "A", eventName: "Market", number: index + 1,
    createdAt: Date.now(), printCount, totalPaise: 12000, customerName: index === 0 ? "Ravi" : "Asha",
    items: [{ name: "Lunch", quantity: 1, pricePaise: 12000 }],
  }));
  const onReprint = vi.fn();
  render(<EventHistoryScreen bills={bills} busyBillIds={new Set()} notice={null} exporting={false} onDelete={vi.fn()} onReprint={onReprint} onExport={vi.fn()} />);
  expect(screen.getByText("2 receipts sent for 1 of 2 bills")).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Unprinted · 1" }));
  expect(screen.queryByText("A-002")).toBeNull();
  fireEvent.change(screen.getByLabelText("Search bills"), { target: { value: "Asha" } });
  expect(screen.getByText(/No bills match/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  fireEvent.click(screen.getByRole("button", { name: /Bill A-001/ }));
  fireEvent.click(screen.getByRole("button", { name: "Print" }));
  expect(onReprint).toHaveBeenCalledWith(bills[0]);
});

it("keeps failed menu changes out of bills and applies queued edits to the last saved menu", async () => {
  const { result } = renderHook(() => useEventMode());
  await waitFor(() => expect(result.current.ready).toBe(true));
  const persist = vi.mocked(saveEventMenu);
  persist.mockRejectedValueOnce(new Error("Storage full"));
  await act(async () => { await expect(result.current.addMenuItem("Tea", 1200)).rejects.toThrow("Storage full"); });
  expect(result.current.menu).toEqual([]);
  await act(async () => {
    await Promise.all([result.current.addMenuItem("Coffee", 2500), result.current.addMenuItem("Toast", 1500)]);
  });
  expect(result.current.menu.map((item) => item.name)).toEqual(["Coffee", "Toast"]);
  const coffee = result.current.menu[0]!;
  persist.mockRejectedValueOnce(new Error("Storage full"));
  await act(async () => { await expect(result.current.deleteMenuItem(coffee.id)).rejects.toThrow("Storage full"); });
  expect(result.current.menu[0]).toEqual(coffee);
});

it("rejects malformed prices without changing their sign and keeps the draft on a failed save", async () => {
  const onSubmit = vi.fn().mockRejectedValueOnce(new Error("Storage full")).mockResolvedValue(undefined);
  render(<EventItemForm submitLabel="Add to menu" menu={[]} onSubmit={onSubmit} />);
  fireEvent.change(screen.getByLabelText("Price (₹)"), { target: { value: "-12" } });
  fireEvent.click(screen.getByRole("button", { name: "Add to menu" }));
  expect(screen.getByText("Enter the item name.")).toBeTruthy();
  expect(screen.getByText(/Enter a price above zero/)).toBeTruthy();
  expect(onSubmit).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Item name"), { target: { value: "Tea" } });
  fireEvent.change(screen.getByLabelText("Price (₹)"), { target: { value: "49.50" } });
  fireEvent.click(screen.getByRole("button", { name: "Add to menu" }));
  expect(await screen.findByText("Storage full")).toBeTruthy();
  expect((screen.getByLabelText("Item name") as HTMLInputElement).value).toBe("Tea");
  fireEvent.click(screen.getByRole("button", { name: "Add to menu" }));
  expect(await screen.findByText("Added Tea · ₹49.50")).toBeTruthy();
  expect(onSubmit).toHaveBeenCalledWith("Tea", 4950);
  expect((screen.getByLabelText("Price (₹)") as HTMLInputElement).value).toBe("");
});

it("distinguishes a missed count from a failed receipt so a successful print is not retried", async () => {
  const { result } = renderHook(() => useEventMode());
  await waitFor(() => expect(result.current.ready).toBe(true));
  await act(async () => {
    await result.current.updateSettings({ printerAddress: "AA" });
    await result.current.saveBill({ customerName: "", items: [{ name: "Tea", quantity: 1, pricePaise: 1200 }] });
  });
  expect(saveNewEventBill).toHaveBeenCalledOnce();
  vi.mocked(recordEventBillPrinted).mockRejectedValueOnce(new Error("Storage full"));
  await act(async () => {
    await expect(result.current.printBill(result.current.bills[0]!)).resolves.toEqual({ counterSaved: false });
  });
  expect(printToBluetoothPrinter).toHaveBeenCalledOnce();
  expect(result.current.bills[0]?.printCount).toBe(1);
});

it("shows the value at stake and keeps the delete confirmation open on storage failure", async () => {
  const onDeleteAll = vi.fn().mockRejectedValue(new Error("Storage unavailable"));
  const bill: EventBill = {
    id: "a", code: "A-001", phoneCode: "A", eventName: "Market", number: 1, createdAt: Date.now(), printCount: 1,
    totalPaise: 12000, customerName: "Meera", items: [{ name: "Lunch", quantity: 1, pricePaise: 12000 }],
  };
  render(<EventSetupScreen settings={DEFAULT_EVENT_SETTINGS} bills={[bill]} nextNumber={2} notice={null}
    exporting={false} testing={false} onSave={vi.fn()} onTestPrint={vi.fn()} onSizeTest={vi.fn()}
    onExport={vi.fn()} onDeleteAll={onDeleteAll} onExit={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Delete all bills" }));
  const confirm = vi.mocked(Alert.alert).mock.calls[0]?.[2]?.find((button) => button.text === "Continue");
  act(() => { confirm?.onPress?.(); });
  expect(screen.getByRole("dialog").getAttribute("data-animation")).toBe("none");
  expect(screen.getByText(/permanently removes ₹120/)).toBeTruthy();
  expect((screen.getByRole("button", { name: "Erase all" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Type DELETE to confirm"), { target: { value: "DELETE" } });
  fireEvent.click(screen.getByRole("button", { name: "Erase all" }));
  expect(await screen.findByText("Storage unavailable")).toBeTruthy();
  expect(onDeleteAll).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("blocks an unreadable QR upload even after entering a valid-length PIN", () => {
  const saveChange = vi.fn();
  vi.mocked(usePaymentQr).mockReturnValue({
    qr: null, loading: false, busy: false, error: "", notice: "",
    change: { kind: "upload", imageDataUrl: "data:image/png;base64,AAAA", expectedUpdatedAt: null },
    setChange: vi.fn(), saveChange, exportImage: vi.fn(), pickImage: vi.fn(), refresh: vi.fn(), retry: vi.fn(),
  });
  render(<PaymentQrModal client={{} as HubClient} canManage online deviceName="Counter" onClose={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Master PIN"), { target: { value: "1234" } });
  fireEvent.error(screen.getByLabelText("Selected payment QR image"));
  expect(screen.getByText(/This image won’t open/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Save QR" }));
  expect(saveChange).not.toHaveBeenCalled();
});
