// @vitest-environment jsdom
import { createElement } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Keyboard } from "react-native";
import { cropRestaurantIcon, requestRestaurantShortcut } from "../../modules/restaurant-shortcut";
import { MenuItemRow, MenuScreen } from "../components/menu-screen";
import { BrandingSettings, MobileUpdatePanel, RestaurantShortcutSettings } from "../components/settings-panels";
import { TablePicker } from "../components/table-screen";
import { KitchenScreen } from "../components/kitchen-screen";
import { TicketScreen } from "../components/ticket-screen";
import { BillingHistoryPanel } from "../components/billing-history-panel";
import { CaptainBillingPanel } from "../components/billing-panel";
import type { CurrentDaySummary, HubBootstrap, HubOrder, KdsTicket } from "../lib/hub-client";

vi.mock("react-native", () => ({
  View: ({ children, testID }: any) => createElement("div", { "data-testid": testID }, children),
  Text: ({ children, accessibilityLabel }: any) => createElement("span", { "aria-label": accessibilityLabel }, children),
  ScrollView: ({ children, testID }: any) => createElement("div", { "data-testid": testID }, children),
  TextInput: ({ accessibilityLabel, placeholder, value, onChangeText, onFocus, onBlur }: any) => createElement("input", { "aria-label": accessibilityLabel, placeholder, value, onFocus, onBlur, onChange: (event: any) => onChangeText?.(event.target.value) }),
  ActivityIndicator: () => null,
  Alert: { alert: vi.fn() },
  Keyboard: { isVisible: () => false, addListener: vi.fn(() => ({ remove: vi.fn() })), dismiss: vi.fn() },
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
  StyleSheet: { create: (value: unknown) => value },
  Platform: { OS: "android" },
  StatusBar: { currentHeight: 0 },
}));
vi.mock("../components/pressable", () => ({ Pressable: ({ children, onPress, disabled, accessibilityLabel, accessibilityRole, accessibilityState }: any) => createElement("button", { onClick: onPress, disabled, "aria-label": accessibilityLabel, role: accessibilityRole, "aria-selected": accessibilityState?.selected }, children) }));
vi.mock("../components/form-modal", () => ({ FormModal: ({ visible, children }: any) => visible ? children : null }));
vi.mock("../components/brand-mark", () => ({ BrandMark: () => null, DEFAULT_BRAND_NAME: "Restaurant", brandDisplayName: (branding: any) => branding?.restaurantName || "Restaurant" }));
vi.mock("../../modules/restaurant-shortcut", () => ({ isRestaurantShortcutSupported: () => true, isRestaurantIconCropSupported: () => true, cropRestaurantIcon: vi.fn(), requestRestaurantShortcut: vi.fn(), updateRestaurantShortcut: vi.fn() }));
vi.mock("@react-native-async-storage/async-storage", () => ({ default: { getItem: vi.fn(), setItem: vi.fn() } }));
vi.mock("lucide-react-native", () => ({
  Plus: () => null, Search: () => null, X: () => null, Minus: () => null, Pencil: () => null,
  Store: () => null, Smartphone: () => null, Download: () => null, ImagePlus: () => null,
  Check: () => null, Clock3: () => null, CookingPot: () => null, Users: () => null,
  StickyNote: () => null, ArrowRight: () => null, ReceiptText: () => null, Printer: () => null,
  Banknote: () => null, QrCode: () => null, CreditCard: () => null, Globe: () => null,
}));
vi.mock("../components/app-shell", () => ({
  EmptyState: ({ title, text }: any) => createElement("div", null, title, text),
  SummaryBox: () => null,
  LabeledMoneyInput: ({ label, value, onChange }: any) => createElement("input", { "aria-label": label, value, onChange: (event: any) => onChange(event.target.value) }),
  UncontrolledInput: ({ label, defaultValue, onChangeText }: any) => createElement("input", { "aria-label": label, defaultValue, onChange: (event: any) => onChangeText(event.target.value) }),
}));
afterEach(cleanup);
const dish = { id: "dish", name: "Garden vegetable curry", price_paise: 14000, sale_group_kind: "food" } as HubBootstrap["menuItems"][number];

it("keeps the added quantity next to the dish and sends the exact selected variant", () => {
  const onAdd = vi.fn();
  render(<MenuItemRow menuItem={{ ...dish, variants: [{ id: "half", label: "Half", kind: "half", price_paise: 9000, active: true, volume_ml: null, inventory_action: "none" }, { id: "full", label: "Full", kind: "full", price_paise: 14000, active: true, volume_ml: null, inventory_action: "none" }] }} draftQuantity={3} draftSelectionLabel="1 Half, 2 Full" onAddItem={onAdd} />);
  expect(screen.getByLabelText("3 selected").textContent).toBe("3×");
  fireEvent.click(screen.getByRole("button", { name: "Add Garden vegetable curry, Full, ₹140" }));
  expect(onAdd).toHaveBeenCalledWith("dish", "full");
  expect(screen.getByText("Added 1 Half, 2 Full")).toBeTruthy();
});

it("does not offer unavailable alcohol for ordering", () => {
  render(<MenuItemRow menuItem={{ ...dish, sale_group_kind: "alcohol", variants: [] }} onAddItem={vi.fn()} />);
  expect(screen.getByText("Unavailable")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

it("offers all active liquor sizes and preserves the selected size with a long item name", () => {
  const onAdd = vi.fn();
  const name = "Reserve blended whisky with a long restaurant menu name";
  const variants = [30, 60, 180, 750].map((volume) => ({ id: `v${volume}`, kind: "shot", label: `${volume} ml`, active: true, price_paise: volume * 400, volume_ml: volume, inventory_action: "large_ml" }));
  render(<MenuItemRow menuItem={{ ...dish, name, sale_group_kind: "alcohol", variants }} onAddItem={onAdd} />);
  expect(screen.getByText(name)).toBeTruthy();
  expect(screen.getAllByRole("button")).toHaveLength(4);
  fireEvent.click(screen.getByRole("button", { name: `Add ${name}, 750 ml, ₹3,000` }));
  expect(onAdd).toHaveBeenCalledWith("dish", "v750");
});

it("requires a payment choice and preserves numeric splits above one thousand", () => {
  const settle = vi.fn();
  const order = { order: { id: "order", table_id: "M2" }, items: [], bill: { id: "bill", total_paise: 140000, paid_paise: 0 }, payments: [] } as unknown as HubOrder;
  render(<CaptainBillingPanel canBill currentOrder={order} hasNewItems={false} sending={false} onGenerateBill={vi.fn()} onReprintBill={vi.fn()} onMarkNc={vi.fn()} onReviseBill={vi.fn()} onSettleBill={settle} />);
  expect((screen.getByRole("button", { name: "Record ₹1,400" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByTestId("bill-details-scroll").contains(screen.getByRole("button", { name: "Record ₹1,400" }))).toBe(false);
  fireEvent.change(screen.getByLabelText("CASH amount"), { target: { value: "400" } });
  fireEvent.change(screen.getByLabelText("UPI amount"), { target: { value: "1000" } });
  expect((screen.getByLabelText("UPI amount") as HTMLInputElement).value).toBe("1000");
  fireEvent.click(screen.getByRole("button", { name: "Record ₹1,400" }));
  expect(settle).toHaveBeenCalledWith({ discountType: "amount", discountValue: 0, tipPaise: 0, payments: [{ method: "cash", amountPaise: 40000, reference: undefined }, { method: "upi", amountPaise: 100000, reference: undefined }] });
});

it("takes a discount per category on a mixed bill from a Hub that supports it", () => {
  const settle = vi.fn();
  const items = [
    { id: "a", name_snapshot: "Dal", quantity: 1, unit_price_paise: 100000, status: "sent", sale_group_id: "food", sale_group_name_snapshot: "Food" },
    { id: "b", name_snapshot: "Whisky", quantity: 1, unit_price_paise: 40000, status: "sent", sale_group_id: "bar", sale_group_name_snapshot: "Alcohol" },
  ];
  const discounts = [{ saleGroupId: "food", name: "Food", discountType: "percent", discountValue: 10, amountPaise: 10000 }];
  const order = { order: { id: "order", table_id: "M2" }, items, bill: { id: "bill", total_paise: 140000, paid_paise: 0, discount_paise: 10000, discounts }, payments: [] } as unknown as HubOrder;
  render(<CaptainBillingPanel canBill currentOrder={order} hasNewItems={false} sending={false} onGenerateBill={vi.fn()} onReprintBill={vi.fn()} onMarkNc={vi.fn()} onReviseBill={vi.fn()} onSettleBill={settle} />);
  expect((screen.getByLabelText("Food discount") as HTMLInputElement).value).toBe("10");
  fireEvent.change(screen.getByLabelText("Alcohol discount"), { target: { value: "50" } });
  expect(screen.getByText("Food discount 10%")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Cash" }));
  fireEvent.click(screen.getByRole("button", { name: "Record ₹1,250" }));
  expect(settle).toHaveBeenCalledWith(expect.objectContaining({
    categoryDiscounts: [{ saleGroupId: "food", discountType: "percent", discountValue: 10 }, { saleGroupId: "bar", discountType: "amount", discountValue: 5000 }],
    discountType: "amount", discountValue: 0, payments: [{ method: "cash", amountPaise: 125000, reference: undefined }],
  }));
});

it("switches full payment methods with one tap without carrying the previous tender", () => {
  const settle = vi.fn();
  const order = { order: { id: "order", table_id: "M2" }, items: [], bill: { id: "bill", total_paise: 140000, paid_paise: 40000 }, payments: [] } as unknown as HubOrder;
  render(<CaptainBillingPanel canBill currentOrder={order} hasNewItems={false} sending={false} onGenerateBill={vi.fn()} onReprintBill={vi.fn()} onMarkNc={vi.fn()} onReviseBill={vi.fn()} onSettleBill={settle} />);
  for (const method of ["Cash", "UPI", "Card", "Online"]) {
    fireEvent.click(screen.getByRole("button", { name: method }));
    for (const label of ["Cash", "UPI", "Card", "Online"]) {
      expect((screen.getByLabelText(`${label.toUpperCase()} amount`) as HTMLInputElement).value).toBe(label === method ? "1000" : "0");
    }
  }
  expect(settle).not.toHaveBeenCalled();
});

it("keeps existing partially paid billing available when a local draft cannot be revised", () => {
  const order = { order: { id: "order", table_id: "M2" }, items: [], bill: { id: "bill", total_paise: 14000, paid_paise: 10000 }, payments: [] } as unknown as HubOrder;
  render(<CaptainBillingPanel canBill currentOrder={order} hasNewItems sending={false} onGenerateBill={vi.fn()} onReprintBill={vi.fn()} onMarkNc={vi.fn()} onReviseBill={vi.fn()} onSettleBill={vi.fn()} />);
  expect(screen.getByText("Current bill · new items excluded.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "UPI" }));
  expect((screen.getByRole("button", { name: "Record ₹40" }) as HTMLButtonElement).disabled).toBe(false);
});
it("offers revision instead of settling an outdated unpaid bill when new dishes are waiting", () => {
  const order = { order: { id: "order", table_id: "M2" }, items: [], bill: { id: "bill", total_paise: 14000, paid_paise: 0 }, payments: [] } as unknown as HubOrder;
  render(<CaptainBillingPanel canBill currentOrder={order} hasNewItems sending={false} onGenerateBill={vi.fn()} onReprintBill={vi.fn()} onMarkNc={vi.fn()} onReviseBill={vi.fn()} onSettleBill={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Revise bill" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Record ₹/ })).toBeNull();
});

const kitchenTicket = (type: KdsTicket["type"], quantities: number[]): KdsTicket => ({ id: "notice", sequence: 14, type, status: "queued", table_name: "M1", items: quantities.map((quantity_delta) => ({ name_snapshot: "Review dish", quantity_delta, note_snapshot: quantity_delta === 0 ? "No chilli" : null })) } as KdsTicket);
const kitchenProps = { units: [{ id: "bar", name: "Bar" }], selectedUnitId: "bar", loading: false, sending: false, onSelectUnit: vi.fn() };
it.each([
  ["cancelled", [-2]],
  ["partial_cancel", [-1, 0]],
  ["modified", [0]],
  [undefined, [-1]],
] as const)("acknowledges %s kitchen changes without offering preparation", (type, quantities) => {
  const changeStatus = vi.fn();
  render(<KitchenScreen {...kitchenProps} tickets={[kitchenTicket(type, [...quantities])]} onStatusChange={changeStatus} />);
  expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Ready" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Acknowledge ticket 14" }));
  expect(changeStatus).toHaveBeenCalledWith("notice", "served");
});
it("still prepares mixed modifications that contain positive dishes", () => {
  const changeStatus = vi.fn();
  render(<KitchenScreen {...kitchenProps} tickets={[kitchenTicket("modified", [-1, 0, 2])]} onStatusChange={changeStatus} />);
  expect(screen.queryByRole("button", { name: /Acknowledge/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Start" }));
  expect(changeStatus).toHaveBeenCalledWith("notice", "preparing");
  fireEvent.click(screen.getByRole("button", { name: "Ready" }));
  expect(changeStatus).toHaveBeenCalledWith("notice", "ready");
});
it("disables duplicate kitchen acknowledgment while saving or already served", () => {
  const ticket = kitchenTicket("cancelled", [-1]);
  const { rerender } = render(<KitchenScreen {...kitchenProps} sending tickets={[ticket]} onStatusChange={vi.fn()} />);
  expect((screen.getByRole("button", { name: "Acknowledge ticket 14" }) as HTMLButtonElement).disabled).toBe(true);
  rerender(<KitchenScreen {...kitchenProps} tickets={[{ ...ticket, status: "served" }]} onStatusChange={vi.fn()} />);
  expect((screen.getByRole("button", { name: "Acknowledge ticket 14" }) as HTMLButtonElement).disabled).toBe(true);
});

const ticketProps = { selectedTableName: "M2", selectedTableId: "M2", deviceName: "Captain", pax: "2", items: [{ menuItemId: "dish", quantity: 1 }], sentItems: [{ id: "sent", menu_item_id: "dish", quantity: 1, unit_price_paise: 14000, name_snapshot: dish.name }], menuItems: [dish], tables: [], floors: [], tableOrder: "name", draftTotal: 14000, tableTotal: 14000, currentOrder: { order: { id: "order", table_id: "M2" }, items: [], bill: null, payments: [] }, connection: "online", sending: false, canShift: true, canBill: true, onPaxChange: vi.fn(), onChangeQty: vi.fn(), onChangeItemNote: vi.fn(), onShiftTable: vi.fn(), onShiftItem: vi.fn(), onGenerateBill: vi.fn(), onSaveOrderState: vi.fn(), onReprintBill: vi.fn(), onMarkNc: vi.fn(), onReviseBill: vi.fn(), onSettleBill: vi.fn(), onSubmit: vi.fn() } as any;
it("keeps KOT actions on New, bill actions on Bill, and transfer on Sent", () => {
  render(<TicketScreen {...ticketProps} />);
  expect(screen.getByRole("button", { name: "Send KOT" })).toBeTruthy();
  expect(screen.getByTestId("new-items-scroll").contains(screen.getByRole("button", { name: "Send KOT" }))).toBe(false);
  expect(screen.queryByRole("button", { name: "Print bill" })).toBeNull();
  fireEvent.click(screen.getByRole("tab", { name: "Bill" }));
  expect(screen.queryByRole("button", { name: "Send KOT" })).toBeNull();
  expect(screen.getByRole("button", { name: "Print bill" })).toBeTruthy();
  expect(screen.getByTestId("bill-details-scroll").contains(screen.getByRole("button", { name: "Print bill" }))).toBe(false);
  fireEvent.click(screen.getByRole("tab", { name: "Sent · 1" }));
  expect(screen.getByRole("button", { name: "Move table or items" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Print bill" })).toBeNull();
});
it("keeps history amounts above one thousand editable and submits exact paise", async () => {
  const save = vi.fn().mockResolvedValue(true);
  const summary = { businessDay: { business_date: "2026-11-04" }, billCount: 1, finalSalesPaise: 140000, cashPaymentsPaise: 40000, upiPaymentsPaise: 100000, cardPaymentsPaise: 0, onlinePaymentsPaise: 0, totalPaymentsPaise: 140000, billSummaries: [{ billId: "paid", billNumber: 12, tableName: "M2", finalTotalPaise: 140000, totalPaise: 140000, paidPaise: 140000, discountPaise: 0, tipPaise: 0, status: "paid", createdAt: new Date().toISOString(), payments: [{ method: "cash", amountPaise: 40000 }, { method: "upi", amountPaise: 100000, reference: "original" }], items: [{ orderItemId: "sent", menuItemId: "dish", name: dish.name, quantity: 1, unitPricePaise: 140000 }] }] } as any;
  render(<BillingHistoryPanel currentSummary={summary} dailyReports={[]} selectedHistoryDayId={null} selectedHistoryDetail={null} menuItems={[dish]} sending={false} actionMessage="" onHistoryPrint={vi.fn()} onHistoryEdit={save} onSelectHistoryDay={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect((screen.getByLabelText("Payment 2 amount") as HTMLInputElement).value).toBe("1000");
  fireEvent.change(screen.getByLabelText("Master PIN"), { target: { value: "9876" } });
  fireEvent.change(screen.getByLabelText("Payment 1 amount"), { target: { value: "1400" } });
  fireEvent.change(screen.getByLabelText("Payment 2 amount"), { target: { value: "1..2" } });
  expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText("Enter valid payment amounts with up to two decimal places.")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Payment 1 amount"), { target: { value: "400" } });
  fireEvent.change(screen.getByLabelText("Payment 2 amount"), { target: { value: "1000" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(save).toHaveBeenCalledWith("paid", expect.any(Array), "", "9876", "save", [{ method: "cash", amountPaise: 40000 }, { method: "upi", amountPaise: 100000, reference: "original" }], undefined);
});

it("lets the saved discounts follow the items of an edited bill", () => {
  const save = vi.fn().mockResolvedValue(true);
  const discounts = [{ saleGroupId: "sg-food", name: "Food", discountType: "percent", discountValue: 10, amountPaise: 3600 }, { saleGroupId: "sg-alcohol", name: "Alcohol", discountType: "amount", discountValue: 5000, amountPaise: 5000 }];
  const summary = { businessDay: { business_date: "2026-11-04" }, billCount: 1, billSummaries: [{ billId: "paid", billNumber: 12, tableName: "M2", finalTotalPaise: 47400, totalPaise: 56000, paidPaise: 47400, discountPaise: 8600, discounts, tipPaise: 0, status: "paid", payments: [{ method: "cash", amountPaise: 47400 }], items: [
    { orderItemId: "a", menuItemId: "dish", saleGroupId: "sg-food", name: "Dal", quantity: 2, unitPricePaise: 18000 },
    { orderItemId: "b", menuItemId: "rum", saleGroupId: "sg-alcohol", name: "Rum", quantity: 1, unitPricePaise: 20000 }] }] } as any;
  render(<BillingHistoryPanel currentSummary={summary} dailyReports={[]} selectedHistoryDayId={null} selectedHistoryDetail={null} menuItems={[dish]} sending={false} actionMessage="" onHistoryPrint={vi.fn()} onHistoryEdit={save} onSelectHistoryDay={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  fireEvent.click(screen.getByRole("button", { name: /(decrease|remove|less|minus).*rum/i }));
  fireEvent.change(screen.getByLabelText("Payment 1 amount"), { target: { value: "324" } });
  fireEvent.change(screen.getByLabelText("Master PIN"), { target: { value: "9876" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(save).toHaveBeenCalledWith("paid", [expect.objectContaining({ orderItemId: "a" })], "", "9876", "save", [{ method: "cash", amountPaise: 32400 }],
    { categoryDiscounts: [{ saleGroupId: "sg-food", discountType: "percent", discountValue: 10 }], discountType: "amount", discountValue: 0 });
});

it.each([
  ["available", "Version 0.1.16 available", "Download and install", "downloadAndInstall"],
  ["downloading", "Downloading version 0.1.16 · 42%", "Cancel download", "cancel"],
  ["verifying", "Verifying the download…", "Cancel", "cancel"],
  ["ready", "Version 0.1.16 ready", "Install update", "retryInstall"],
  ["pending_restart", "Reopen the app to confirm the update.", "Check again", "check"],
  ["installed", "Version 0.1.15 installed", "Check for updates", "check"],
  ["interrupted", "The last update didn’t finish.", "Check and resume", "check"],
  ["error", "Download failed", "Try again", "retryInstall"],
] as const)("renders supported update %s state and routes its action", (status, headline, label, action) => {
  const update = { supported: true, currentVersion: "0.1.15", availableVersion: "0.1.16", progress: 0.42, status, error: "Download failed", check: vi.fn(), downloadAndInstall: vi.fn(), cancel: vi.fn(), retryInstall: vi.fn(), openInstallPermission: vi.fn() } as any;
  render(<MobileUpdatePanel update={update} />);
  expect(screen.getByText(headline)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: label }));
  expect(update[action]).toHaveBeenCalledOnce();
});

it("only offers Android install permissions for a verified update", () => {
  const update = { supported: true, currentVersion: "0.1.15", availableVersion: "0.1.16", status: "error", error: "Download failed", openInstallPermission: vi.fn() } as any;
  const { rerender } = render(<MobileUpdatePanel update={update} />);
  expect(screen.queryByRole("button", { name: "Allow installs" })).toBeNull();
  rerender(<MobileUpdatePanel update={{ ...update, hasVerifiedDownload: true, error: "Android didn’t confirm installation." }} />);
  fireEvent.click(screen.getByRole("button", { name: "Allow installs" }));
  expect(update.openInstallPermission).toHaveBeenCalledOnce();
});

it("keeps the only variant label and groups its display price", () => {
  const onAdd = vi.fn();
  render(<MenuItemRow menuItem={{ ...dish, name: "Single bottle", variants: [{ id: "bottle", kind: "large_bottle", label: "750 ml", active: true, price_paise: 210000 } as any] }} onAddItem={onAdd} />);
  fireEvent.click(screen.getByRole("button", { name: "Add Single bottle, 750 ml ₹2,100" }));
  expect(onAdd).toHaveBeenCalledWith("dish", "bottle");
});

it("gives keyboard editing space and restores the contextual commit after dismissal", () => {
  render(<TicketScreen {...ticketProps} />);
  act(() => { for (const [event, listener] of vi.mocked(Keyboard.addListener).mock.calls) if (event === "keyboardDidShow") listener({} as any); });
  expect(screen.queryByRole("button", { name: "Send KOT" })).toBeNull();
  expect(screen.queryByLabelText("Guests")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Done editing" }));
  expect(Keyboard.dismiss).toHaveBeenCalled();
  act(() => { for (const [event, listener] of vi.mocked(Keyboard.addListener).mock.calls) if (event === "keyboardDidHide") listener({} as any); });
  expect(screen.getByRole("button", { name: "Send KOT" })).toBeTruthy();
});

it("opens Bill after a delayed order arrives and respects a later explicit New selection", () => {
  const { rerender } = render(<TicketScreen {...ticketProps} items={[]} sentItems={[]} currentOrder={null} />);
  rerender(<TicketScreen {...ticketProps} items={[]} />);
  expect(screen.getByRole("button", { name: "Print bill" })).toBeTruthy();
  fireEvent.click(screen.getByRole("tab", { name: "New · 0" }));
  rerender(<TicketScreen {...ticketProps} items={[]} currentOrder={{ ...ticketProps.currentOrder }} />);
  expect(screen.queryByRole("button", { name: "Print bill" })).toBeNull();
});

it.each(["UPI amount", "Discount", "Tip"])("blocks malformed %s even when all other amounts match", (field) => {
  const settle = vi.fn();
  const currentOrder = { order: { id: "order", table_id: "M2" }, items: [], bill: { id: "bill", total_paise: 140000, paid_paise: 0 }, payments: [] } as unknown as HubOrder;
  render(<CaptainBillingPanel canBill currentOrder={currentOrder} hasNewItems={false} sending={false} onGenerateBill={vi.fn()} onReprintBill={vi.fn()} onMarkNc={vi.fn()} onReviseBill={vi.fn()} onSettleBill={settle} />);
  fireEvent.click(screen.getByRole("button", { name: "Cash" }));
  fireEvent.change(screen.getByLabelText(field), { target: { value: "1..2" } });
  expect((screen.getByRole("button", { name: "Record ₹1,400" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText("Enter valid amounts with up to two decimal places.")).toBeTruthy();
  expect(settle).not.toHaveBeenCalled();
});

it("requests the saved restaurant home screen shortcut without claiming installation", async () => {
  vi.mocked(requestRestaurantShortcut).mockResolvedValueOnce("requested");
  const branding = { restaurantName: "Saffron Table", logoImageDataUrl: "data:image/png;base64,SOURCE", iconImageDataUrl: "data:image/png;base64,ICON", updatedAt: null };
  render(<RestaurantShortcutSettings branding={branding} />);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Add to home screen" })); });
  expect(requestRestaurantShortcut).toHaveBeenCalledWith({ name: "Saffron Table", logoImageDataUrl: branding.iconImageDataUrl });
  expect(screen.getByText("Confirm on your home screen to add the shortcut.")).toBeTruthy();
});

it("keeps a crop through name edits and sends it only with Master PIN save", async () => {
  const crop = { x: 0.25, y: 0, width: 0.5, height: 1 };
  vi.mocked(cropRestaurantIcon).mockResolvedValueOnce({ crop, previewImageDataUrl: "data:image/png;base64,ICON" });
  const onSave = vi.fn(async () => false);
  const branding = { restaurantName: "Saffron Table", logoImageDataUrl: "data:image/png;base64,SOURCE", iconImageDataUrl: null, iconCrop: null, updatedAt: null };
  render(<BrandingSettings branding={branding} online busy={false} error="" notice="" onPickLogo={vi.fn()} onSave={onSave} />);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Adjust restaurant icon" })); });
  expect(cropRestaurantIcon).toHaveBeenLastCalledWith(branding.logoImageDataUrl, null);
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Restaurant name"), { target: { value: "Saffron Garden" } });
  fireEvent.change(screen.getByLabelText("Master PIN for restaurant branding"), { target: { value: "9876" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save" })); });
  expect(onSave).toHaveBeenCalledWith({ restaurantName: "Saffron Garden", imageDataUrl: undefined, iconCrop: crop }, "9876");
});

it("leaves the draft untouched when the native crop editor is cancelled", async () => {
  const crop = { x: 0.25, y: 0, width: 0.5, height: 1 };
  vi.mocked(cropRestaurantIcon).mockResolvedValueOnce(null);
  const branding = { restaurantName: "Saffron Table", logoImageDataUrl: "data:image/png;base64,SOURCE", iconImageDataUrl: "data:image/png;base64,ICON", iconCrop: crop, updatedAt: null };
  render(<BrandingSettings branding={branding} online busy={false} error="" notice="" onPickLogo={vi.fn()} onSave={vi.fn()} />);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Adjust restaurant icon" })); });
  expect(cropRestaurantIcon).toHaveBeenLastCalledWith(branding.logoImageDataUrl, crop);
  expect(screen.queryByLabelText("Master PIN for restaurant branding")).toBeNull();
});

it("gates icon adjustment when connected to a hub without cropping support", () => {
  const branding = { restaurantName: "Saffron Table", logoImageDataUrl: "data:image/png;base64,SOURCE", updatedAt: null };
  render(<BrandingSettings branding={branding} online busy={false} error="" notice="" onPickLogo={vi.fn()} onSave={vi.fn()} />);
  expect((screen.getByRole("button", { name: "Adjust restaurant icon" }) as HTMLButtonElement).disabled).toBe(true);
});

it("blocks saving a crop when shared branding changes while the native editor is open", async () => {
  let finishCrop!: (value: { crop: { x: number; y: number; width: number; height: number }; previewImageDataUrl: string }) => void;
  vi.mocked(cropRestaurantIcon).mockReturnValueOnce(new Promise((resolve) => { finishCrop = resolve; }));
  const onSave = vi.fn(async () => false);
  const original = { restaurantName: "Saffron Table", logoImageDataUrl: "data:image/png;base64,OLD", iconImageDataUrl: null, iconCrop: null, updatedAt: "2026-11-09T01:00:00.000Z" };
  const props = { online: true, busy: false, error: "", notice: "", onPickLogo: vi.fn(), onSave };
  const view = render(<BrandingSettings {...props} branding={original} />);
  fireEvent.click(screen.getByRole("button", { name: "Adjust restaurant icon" }));
  view.rerender(<BrandingSettings {...props} branding={{ ...original, logoImageDataUrl: "data:image/png;base64,NEW", updatedAt: "2026-11-09T02:00:00.000Z" }} />);
  await act(async () => { finishCrop({ crop: { x: 0.25, y: 0, width: 0.5, height: 1 }, previewImageDataUrl: "data:image/png;base64,OLD-CROP" }); });
  fireEvent.change(screen.getByLabelText("Master PIN for restaurant branding"), { target: { value: "9876" } });
  expect(screen.getByText("Changed on another device. Discard to reload.")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  expect(onSave).not.toHaveBeenCalled();
});


it("resets only the icon crop and preserves the receipt source", async () => {
  const onSave = vi.fn(async () => false);
  const branding = { restaurantName: "Saffron Table", logoImageDataUrl: "data:image/png;base64,SOURCE", iconImageDataUrl: "data:image/png;base64,ICON", iconCrop: { x: 0.25, y: 0, width: 0.5, height: 1 }, updatedAt: null };
  render(<BrandingSettings branding={branding} online busy={false} error="" notice="" onPickLogo={vi.fn()} onSave={onSave} />);
  fireEvent.click(screen.getByRole("button", { name: "Reset restaurant icon" }));
  fireEvent.change(screen.getByLabelText("Master PIN for restaurant branding"), { target: { value: "9876" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save" })); });
  expect(onSave).toHaveBeenCalledWith({ restaurantName: "Saffron Table", imageDataUrl: undefined, iconCrop: null }, "9876");
});

it("shows settlement totals and bill payment splits before opening any bill", () => {
  type Bill = NonNullable<CurrentDaySummary["billSummaries"]>[number];
  const paid: Bill = {
    billId: "paid", billNumber: 12, orderId: "order", tableName: "M2", status: "paid", subtotalPaise: 130000, taxPaise: 10000,
    totalPaise: 140000, finalTotalPaise: 140000, discountPaise: 5000, tipPaise: 5000, paidPaise: 140000, settledAt: null,
    payments: [{ method: "cash", amountPaise: 40000, reference: null }, { method: "upi", amountPaise: 100000, reference: null }]
  };
  const summary: CurrentDaySummary = {
    businessDay: { business_date: "2026-11-09", period_start_at: "", period_end_at: "" }, billCount: 6, openOrders: 0, billedOrders: 1,
    paidBills: 1, unpaidBills: 1, grossSalesPaise: 180000, discountPaise: 5000, tipPaise: 5000, finalSalesPaise: 180000,
    cashPaymentsPaise: 50000, upiPaymentsPaise: 100000, cardPaymentsPaise: 0, onlinePaymentsPaise: 0, totalPaymentsPaise: 150000,
    billSummaries: [paid,
      { ...paid, billId: "partial", billNumber: 13, status: "pending", finalTotalPaise: 40000, paidPaise: 10000, payments: [{ method: "cash", amountPaise: 10000, reference: null }] },
      { ...paid, billId: "nc", billNumber: 14, isNc: true, paidPaise: 0, payments: [] },
      { ...paid, billId: "void", billNumber: 15, status: "void", paidPaise: 0, payments: [] },
      { ...paid, billId: "cancelled", billNumber: 16, status: "cancelled", paidPaise: 0, payments: [] },
      { ...paid, billId: "zero", billNumber: 17, status: "paid", finalTotalPaise: 0, paidPaise: 0, payments: [] },
      { ...paid, billId: "incomplete", billNumber: 18, finalTotalPaise: 50000, paidPaise: 50000, payments: [{ method: "cash", amountPaise: 10000, reference: null }] }
    ]
  };
  const print = vi.fn();
  const edit = vi.fn();
  render(<BillingHistoryPanel currentSummary={summary} dailyReports={[]} selectedHistoryDayId={null} selectedHistoryDetail={null} menuItems={[]} sending={false} actionMessage="" onHistoryPrint={print} onHistoryEdit={edit} onSelectHistoryDay={vi.fn()} />);
  const overview = within(screen.getByTestId("history-settlement-overview"));
  expect(overview.getByText("Collected")).toBeTruthy();
  expect(overview.getByText("₹1,500")).toBeTruthy();
  expect(overview.getByText("₹500")).toBeTruthy();
  expect(overview.getByText("₹1,000")).toBeTruthy();
  expect(overview.getAllByText("₹0")).toHaveLength(2);
  expect(screen.queryByRole("button", { name: "Totals" })).toBeNull();
  const paidRow = within(screen.getByTestId("history-bill-paid"));
  expect(paidRow.getByText("Cash ₹400 · UPI ₹1,000")).toBeTruthy();
  expect(paidRow.getByText("Subtotal ₹1,300 · Tax ₹100 · Discount ₹50 · Tip ₹50")).toBeTruthy();
  expect(within(screen.getByTestId("history-bill-partial")).getByText(/₹300 due/)).toBeTruthy();
  for (const id of ["nc", "void", "cancelled", "zero"]) expect(within(screen.getByTestId(`history-bill-${id}`)).queryByText(/₹.*due/)).toBeNull();
  expect(within(screen.getByTestId("history-bill-zero")).getByText("No payment due")).toBeTruthy();
  expect(within(screen.getByTestId("history-bill-incomplete")).getByText("Paid ₹500 · Cash ₹100")).toBeTruthy();
  expect(within(screen.getByTestId("history-bill-nc")).getByText("Non-chargeable")).toBeTruthy();
  expect(within(screen.getByTestId("history-bill-void")).getByText("Voided")).toBeTruthy();
  fireEvent.click(paidRow.getByRole("button", { name: "Print" }));
  expect(print).toHaveBeenCalledWith("paid");
  expect(edit).not.toHaveBeenCalled();
});

it("keeps selected history loading until its own detail arrives", () => {
  render(<BillingHistoryPanel currentSummary={null} dailyReports={[]} selectedHistoryDayId="older" selectedHistoryDetail={null} menuItems={[]} sending={false} actionMessage="" onHistoryPrint={vi.fn()} onHistoryEdit={vi.fn()} onSelectHistoryDay={vi.fn()} />);
  expect(screen.getByText("Loading history…")).toBeTruthy();
  expect(screen.queryByTestId("history-settlement-overview")).toBeNull();
  expect(screen.queryByText("No bills found")).toBeNull();
});

function serviceTables(): HubBootstrap["tables"] {
  return Array.from({ length: 8 }, (_, index) => ({
    id: `t${index}`,
    floor_id: index < 4 ? "inside" : "roof",
    floor_name: index < 4 ? "Inside" : "Roof",
    name: `T${index + 1}`,
    status: index % 4 === 0 ? "occupied" : index % 4 === 1 ? "billed" : "free",
    current_order_id: index % 4 < 2 ? `order${index}` : null,
  }));
}

it("combines table status and floor search while preserving live counts and table selection", () => {
  const select = vi.fn();
  render(<TablePicker activeTables={serviceTables()} floors={[]} selectedTableId={null} loading={false}
    tableOrder="name" onTableOrderChange={vi.fn()} onSelectTable={select} />);
  fireEvent.click(screen.getByRole("radio", { name: "Billed tables, 2" }));
  expect(screen.queryByText("T1")).toBeNull();
  expect(screen.getByText("T2")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Find table or floor"), { target: { value: "roof" } });
  expect(screen.queryByText("T2")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Table T6, Roof, Billed" }));
  expect(select).toHaveBeenCalledWith("t5");
  fireEvent.click(screen.getByRole("radio", { name: "Free tables, 4" }));
  expect(screen.getByText("T7")).toBeTruthy();
  expect(screen.queryByText("T6")).toBeNull();
  fireEvent.change(screen.getByLabelText("Find table or floor"), { target: { value: "T6" } });
  fireEvent.click(screen.getByRole("button", { name: /Show all tables/ }));
  expect(screen.getByText("T1")).toBeTruthy();
  expect(screen.getByText("T6")).toBeTruthy();
});

it("identifies a running destination as a merge and resets the destination when switching transfer modes", () => {
  const move = vi.fn();
  render(<TicketScreen {...ticketProps} selectedTableId="t0" tables={serviceTables()} onShiftTable={move} />);
  fireEvent.click(screen.getByRole("tab", { name: "Sent · 1" }));
  fireEvent.click(screen.getByRole("button", { name: "Move table or items" }));
  fireEvent.click(screen.getByRole("button", { name: "Choose table" }));
  expect(screen.queryByRole("button", { name: /Table T2,/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Table T5, Roof, Running" }));
  expect(screen.getByText(/will join the running order/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Merge orders" })).toBeTruthy();
  fireEvent.click(screen.getByRole("tab", { name: "Selected items" }));
  expect((screen.getByRole("button", { name: "Move 1 Garden vegetable curry" }) as HTMLButtonElement).disabled).toBe(true);
  expect(move).not.toHaveBeenCalled();
});

it("offers exact remaining paise on an unused method without overwriting the first tender", () => {
  const settle = vi.fn();
  const currentOrder = { ...ticketProps.currentOrder, bill: { id: "bill", total_paise: 140025, paid_paise: 10000 } };
  render(<CaptainBillingPanel canBill currentOrder={currentOrder} hasNewItems={false} sending={false}
    onGenerateBill={vi.fn()} onReprintBill={vi.fn()} onMarkNc={vi.fn()} onReviseBill={vi.fn()} onSettleBill={settle} />);
  fireEvent.change(screen.getByLabelText("CASH amount"), { target: { value: "300" } });
  fireEvent.click(screen.getByRole("button", { name: "Put remaining amount on UPI" }));
  expect((screen.getByLabelText("UPI amount") as HTMLInputElement).value).toBe("1000.25");
  expect(settle).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Record ₹1,300.25" }));
  expect(settle).toHaveBeenCalledWith(expect.objectContaining({
    payments: [{ method: "cash", amountPaise: 30000, reference: undefined }, { method: "upi", amountPaise: 100025, reference: undefined }],
  }));
});

it("finds and expands a bill beyond the first page without filtering the day totals", () => {
  const billSummaries = Array.from({ length: 23 }, (_, index) => ({
    billId: String(index + 1), billNumber: index + 1, orderId: String(index + 1), tableName: "T1", status: "paid",
    totalPaise: 12000, discountPaise: 0, tipPaise: 0, finalTotalPaise: 12000, paidPaise: 12000, settledAt: null, payments: [],
    items: [{ name: index ? "Soup" : "Paneer", quantity: 2, unitPricePaise: 6000, lineTotalPaise: 12000 }],
  }));
  const summary: CurrentDaySummary = {
    businessDay: { business_date: "2026-11-09", period_start_at: "", period_end_at: "" }, billCount: 23, openOrders: 0, billedOrders: 0,
    paidBills: 23, unpaidBills: 0, grossSalesPaise: 276000, discountPaise: 0, tipPaise: 0, finalSalesPaise: 276000,
    cashPaymentsPaise: 276000, upiPaymentsPaise: 0, cardPaymentsPaise: 0, onlinePaymentsPaise: 0, totalPaymentsPaise: 276000,
    billSummaries,
  };
  render(<BillingHistoryPanel currentSummary={summary} dailyReports={[]} selectedHistoryDayId={null} selectedHistoryDetail={null}
    menuItems={[]} sending={false} actionMessage="" onHistoryPrint={vi.fn()} onHistoryEdit={vi.fn()} onSelectHistoryDay={vi.fn()} />);
  expect(screen.queryByTestId("history-bill-1")).toBeNull();
  fireEvent.change(screen.getByLabelText("Search bills"), { target: { value: "paneer" } });
  expect(within(screen.getByTestId("history-settlement-overview")).getByText("23")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Show items for bill 1" }));
  expect(screen.getByRole("button", { name: "Hide items for bill 1" })).toBeTruthy();
  expect(screen.queryByTestId("history-bill-23")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Clear bill search" }));
  fireEvent.click(screen.getByRole("button", { name: /Show more bills/ }));
  expect(screen.getByTestId("history-bill-1")).toBeTruthy();
});


it("keeps the guest count field mounted while its own keyboard is open", () => {
  const onPaxChange = vi.fn();
  render(<TicketScreen {...ticketProps} onPaxChange={onPaxChange} />);
  const guests = screen.getByLabelText("Guests");
  fireEvent.focus(guests);
  act(() => {
    for (const [event, listener] of vi.mocked(Keyboard.addListener).mock.calls) {
      if (event === "keyboardDidShow") listener({} as any);
    }
  });
  expect(screen.getByLabelText("Guests")).toBe(guests);
  fireEvent.change(guests, { target: { value: "12" } });
  expect(onPaxChange).toHaveBeenCalledWith("12");
  fireEvent.change(guests, { target: { value: "100" } });
  expect(onPaxChange).toHaveBeenLastCalledWith("99");
});

it("offers a local draft save without a print action while offline", () => {
  const onSubmit = vi.fn();
  render(<TicketScreen {...ticketProps} connection="offline" onSubmit={onSubmit} />);
  expect(screen.queryByRole("button", { name: "Print + KOT" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
  expect(onSubmit).toHaveBeenCalledWith("kot");
});

it("validates the open item at its fields and commits the exact one-off price", () => {
  const add = vi.fn().mockReturnValue(true);
  render(<MenuScreen selectedTableName="M1" visibleMenu={[]} saleGroupFilters={[]} selectedSaleGroup={null}
    hasSearch={false} draftTotal={0} hasNewItems={false} draftQuantitiesByMenuItemId={{}} draftSelectionLabelsByMenuItemId={{}}
    searchValue="" virtualized={false} saleGroups={[]} productionUnits={[]} onSearchChange={vi.fn()} onSaleGroupChange={vi.fn()}
    onAddItem={vi.fn()} onAddOpenItem={add} />);
  fireEvent.click(screen.getByRole("button", { name: "Add open item" }));
  const confirm = screen.getByRole("button", { name: "Confirm open item" });
  fireEvent.change(screen.getByLabelText("Open item price"), { target: { value: "1.005" } });
  fireEvent.click(confirm);
  expect(screen.getByText("Enter an item name.")).toBeTruthy();
  expect(screen.getByText(/up to two decimal places/)).toBeTruthy();
  expect(add).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Open item name"), { target: { value: "  Tea " } });
  fireEvent.change(screen.getByLabelText("Open item price"), { target: { value: "49.50" } });
  fireEvent.click(screen.getByRole("button", { name: "No KOT" }));
  fireEvent.click(confirm);
  expect(add).toHaveBeenCalledWith({ openName: "Tea", openPricePaise: 4950, saleGroupId: "sg-food", productionUnitId: null });
  expect(screen.queryByLabelText("Open item price")).toBeNull();
});

it("requires a manager PIN and an explanation for bill reprints and clears both on cancel", () => {
  const reprint = vi.fn();
  const order = { order: { id: "order", table_id: "M2" }, items: [], bill: { id: "bill", total_paise: 14000, paid_paise: 0 }, payments: [] } as unknown as HubOrder;
  render(<CaptainBillingPanel canBill currentOrder={order} hasNewItems={false} sending={false}
    onGenerateBill={vi.fn()} onReprintBill={reprint} onMarkNc={vi.fn()} onReviseBill={vi.fn()} onSettleBill={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Reprint" }));
  fireEvent.change(screen.getByLabelText("Manager PIN"), { target: { value: "1234" } });
  fireEvent.change(screen.getByLabelText("Reason for approval"), { target: { value: "ab" } });
  expect((screen.getByRole("button", { name: "Reprint bill" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.click(screen.getByRole("button", { name: "Reprint" }));
  expect((screen.getByLabelText("Manager PIN") as HTMLInputElement).value).toBe("");
  expect((screen.getByLabelText("Reason for approval") as HTMLInputElement).value).toBe("");
  fireEvent.change(screen.getByLabelText("Manager PIN"), { target: { value: "9876" } });
  fireEvent.change(screen.getByLabelText("Reason for approval"), { target: { value: " Duplicate copy " } });
  fireEvent.click(screen.getByRole("button", { name: "Reprint bill" }));
  expect(reprint).toHaveBeenCalledWith("9876", "Duplicate copy");
  expect(screen.queryByLabelText("Manager PIN")).toBeNull();
});

it("never converts a pasted negative payment into a valid positive charge", () => {
  const settle = vi.fn();
  const currentOrder = { order: { id: "order", table_id: "M2" }, items: [], bill: { id: "bill", total_paise: 140000, paid_paise: 0 }, payments: [] } as unknown as HubOrder;
  render(<CaptainBillingPanel canBill currentOrder={currentOrder} hasNewItems={false} sending={false}
    onGenerateBill={vi.fn()} onReprintBill={vi.fn()} onMarkNc={vi.fn()} onReviseBill={vi.fn()} onSettleBill={settle} />);
  fireEvent.change(screen.getByLabelText("CASH amount"), { target: { value: "-1400" } });
  expect((screen.getByLabelText("CASH amount") as HTMLInputElement).value).toBe("-1400");
  expect((screen.getByRole("button", { name: "Record ₹1,400" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Cash" }));
  fireEvent.click(screen.getByRole("button", { name: "% off" }));
  fireEvent.change(screen.getByLabelText("Discount"), { target: { value: "101" } });
  expect(screen.getByText("Discount can’t exceed 100%.")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Record ₹1,400" }) as HTMLButtonElement).disabled).toBe(true);
  expect(settle).not.toHaveBeenCalled();
});
