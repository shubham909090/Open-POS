// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const submitOrderMock = vi.fn();
const tableOrderMock = vi.fn();
const updateOrderStateMock = vi.fn();
const moveItemsMock = vi.fn();
const billPrintersMock = vi.fn();

describe("hub table workspace send actions", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.resetModules();
    submitOrderMock.mockReset();
    tableOrderMock.mockReset();
    updateOrderStateMock.mockReset();
    moveItemsMock.mockReset();
    billPrintersMock.mockReset();
  });

  it("removes a whole unsent line without submitting the order", async () => {
    const { TableWorkspace, useHubStore } = await importWorkspace();
    seedDraft(useHubStore);
    renderWorkspace(TableWorkspace);
    fireEvent.click(await screen.findByRole("button", { name: /^Remove / }));
    expect(Object.values(useHubStore.getState().drafts["table-t1"] ?? {})).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /^Remove / })).toBeNull();
    expect(submitOrderMock).not.toHaveBeenCalled();
  });

  it("marks a whole sent line removed locally and keeps cancellation safeguards", async () => {
    const { TableWorkspace, useHubStore } = await importWorkspace();
    tableOrderMock.mockResolvedValue(tableOrder(2));
    useHubStore.setState({ selectedTableId: "table-t1", orderPanel: "sent", drafts: {} });
    const { container } = renderWorkspace(TableWorkspace);
    fireEvent.click(await screen.findByRole("button", { name: "Remove bhaji" }));
    expect(container.querySelector(".line-row.removed .qty-cluster b")?.textContent).toBe("0");
    expect(screen.getByText("Running table must keep at least one item. Use Cancel order instead.")).not.toBeNull();
    expect(updateOrderStateMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Increase bhaji" }));
    expect(container.querySelector(".line-row.removed")).toBeNull();
  });

  it("shows KOT and Print and KOT buttons and sends the selected print mode", async () => {
    const { TableWorkspace, useHubStore } = await importWorkspace();
    submitOrderMock.mockResolvedValue({ orderId: "order-1", kotIds: ["kot-1"], printJobIds: [] });
    seedDraft(useHubStore);

    renderWorkspace(TableWorkspace);

    fireEvent.click(await screen.findByRole("button", { name: "Send KOT F3" }));

    await waitFor(() => expect(submitOrderMock).toHaveBeenCalledWith(expect.objectContaining({ printMode: "kot" }), expect.any(String)));
    expect(await screen.findByText("KOT sent without printing.")).toBeTruthy();
  });

  it("reports a failed print without inviting the waiter to send the accepted KOT again", async () => {
    const { TableWorkspace, useHubStore } = await importWorkspace();
    submitOrderMock.mockResolvedValue({ orderId: "order-1", kotIds: ["kot-1"], processed: { printed: 0, failed: 1 } });
    seedDraft(useHubStore);
    renderWorkspace(TableWorkspace);
    fireEvent.click(await screen.findByRole("button", { name: "Print + KOT F6" }));
    expect((await screen.findByRole("alert")).textContent).toContain("KOT saved. Printing failed.");
    expect(Object.keys(useHubStore.getState().drafts["table-t1"] ?? {})).toHaveLength(0);
    expect(submitOrderMock).toHaveBeenCalledOnce();
  });

  it("locks only the submitting draft across a reopen and keeps the current table on completion", async () => {
    const { TableWorkspace, useHubStore } = await importWorkspace();
    let complete!: () => void;
    submitOrderMock.mockReturnValue(new Promise<void>((resolve) => { complete = resolve; }));
    seedDraft(useHubStore);
    const workspace = renderWorkspace(TableWorkspace);
    await screen.findByRole("button", { name: "Send KOT F3" });
    fireEvent.change(screen.getByLabelText("Guests"), { target: { value: "5" } });
    fireEvent.keyDown(window, { key: "F6", repeat: true });
    fireEvent.keyDown(window, { key: "F3" });
    await waitFor(() => expect(submitOrderMock).toHaveBeenCalledWith(expect.objectContaining({ printMode: "kot" }), expect.any(String)));
    workspace.unmount();

    const reopened = renderWorkspace(TableWorkspace);
    const button = await screen.findByRole("button", { name: "Print + KOT F6" });
    expect(button).toHaveProperty("disabled", true);
    expect(screen.getByLabelText("Guests")).toHaveProperty("value", "5");
    fireEvent.click(button);
    fireEvent.keyDown(window, { key: "F6" });
    const store = useHubStore.getState();
    store.changeDraftQty("table-t1", "item-dal-fry", 1);
    expect(useHubStore.getState().drafts["table-t1"]?.["item-dal-fry"]?.quantity).toBe(1);
    reopened.unmount();
    store.selectTable("table-t2");
    store.addOpenDraftItem("table-t2", { name: "Toast", pricePaise: 3000 });
    complete();

    await waitFor(() => expect(useHubStore.getState().submittingDrafts["table-t1"]).toBeUndefined());
    expect(submitOrderMock).toHaveBeenCalledTimes(1);
    expect(useHubStore.getState().drafts["table-t1"]).toEqual({});
    expect(useHubStore.getState().draftGuests["table-t1"]).toBeUndefined();
    expect(Object.values(useHubStore.getState().drafts["table-t2"] ?? {})).toHaveLength(1);
    expect(useHubStore.getState()).toMatchObject({ selectedTableId: "table-t2", orderPanel: "new" });
  });

  it("rejects invalid custom item prices before they can corrupt a draft", async () => {
    const { TableWorkspace, useHubStore } = await importWorkspace();
    seedDraft(useHubStore);
    renderWorkspace(TableWorkspace);
    fireEvent.click(await screen.findByText("Custom item"));
    fireEvent.change(screen.getByPlaceholderText("Open food / bar item"), { target: { value: "Tea" } });
    fireEvent.change(screen.getByPlaceholderText("₹"), { target: { value: "ten" } });
    fireEvent.click(screen.getByRole("button", { name: "Add open item" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Enter open item name and price.Dismiss");
    expect(Object.values(useHubStore.getState().drafts["table-t1"] ?? {})).toHaveLength(1);
  });

  it("shows a failed operation inside the workspace and restores its action focus", async () => {
    const { TableWorkspace, useHubStore } = await importWorkspace();
    submitOrderMock.mockRejectedValue(new Error("Manager PIN is incorrect"));
    seedDraft(useHubStore);
    const notice = vi.fn();
    const workspace = renderWorkspace(TableWorkspace, notice);
    const trigger = await screen.findByRole("button", { name: "Send KOT F3" });
    trigger.focus();
    fireEvent.click(trigger);
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Manager PIN is incorrectDismiss");
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(notice).toHaveBeenCalledWith({ tone: "bad", text: "Manager PIN is incorrect" });
    expect(trigger).toHaveProperty("disabled", false);
    expect(useHubStore.getState().drafts["table-t1"]?.["item-dal-fry"]?.quantity).toBe(1);
    workspace.unmount();
    renderWorkspace(TableWorkspace, notice);
    submitOrderMock.mockResolvedValue({ orderId: "order-1", kotIds: ["kot-1"] });
    fireEvent.click(await screen.findByRole("button", { name: "Send KOT F3" }));
    await screen.findByText("KOT sent without printing.");
    expect(submitOrderMock.mock.calls[1]?.[1]).toBe(submitOrderMock.mock.calls[0]?.[1]);
  });

  it("focuses the inline add-dish search when a table opens on new order", async () => {
    const { TableWorkspace, useHubStore } = await importWorkspace();
    useHubStore.setState({ selectedTableId: "table-t1", orderPanel: "new", drafts: {} });

    renderWorkspace(TableWorkspace);

    await waitFor(() => expect(document.activeElement).toBe(screen.getByPlaceholderText("Search menu item")));
  });

  it("shows a new parent error after an earlier workspace error was dismissed", async () => {
    const { TableWorkspace, useHubStore } = await importWorkspace();
    seedDraft(useHubStore);
    const notify = vi.fn();
    const { rerender } = render(wrapWorkspace(TableWorkspace, notify, { tone: "bad", text: "First error" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "First errorDismiss");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss operation error" }));
    expect(screen.queryByRole("alert")).toBeNull();

    rerender(wrapWorkspace(TableWorkspace, notify, { tone: "bad", text: "QR save failed" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "QR save failedDismiss");
  });

  it("shows only sent items in the bill total and explains any unsent draft", async () => {
    const { TableWorkspace, useHubStore } = await importWorkspace();
    tableOrderMock.mockResolvedValue(tableOrder(1));
    seedDraft(useHubStore);
    useHubStore.setState({ orderPanel: "bill" });
    const { container } = renderWorkspace(TableWorkspace);
    await screen.findByText(/unsent items are not included in this bill/);
    expect(container.querySelector('.ticket-total')).toBeNull();
    expect(screen.getByText('Sent items subtotal').nextElementSibling?.textContent).toBe('₹300.00');
    expect(screen.queryByText("Table + draft")).toBeNull();
  });

  it("requires a table request to recover before showing bill controls", async () => {
    const { TableWorkspace, useHubStore } = await importWorkspace();
    tableOrderMock.mockRejectedValueOnce(new Error("Hub is unavailable")).mockResolvedValue(null);
    useHubStore.setState({ selectedTableId: "table-t1", orderPanel: "bill", drafts: {} });
    renderWorkspace(TableWorkspace);
    expect(await screen.findByText("Table could not load")).not.toBeNull();
    expect(screen.queryByText("No active order")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No active order")).not.toBeNull();
  });

  it("does not steal focus for sent-item editor when a table opens outside new order", async () => {
    const { TableWorkspace, useHubStore } = await importWorkspace();
    tableOrderMock.mockResolvedValue(tableOrder(1));
    useHubStore.setState({ selectedTableId: "table-t1", orderPanel: "sent", drafts: {} });

    renderWorkspace(TableWorkspace);

    await screen.findByPlaceholderText("Search menu item");
    expect(document.activeElement).not.toBe(screen.getByPlaceholderText("Search menu item"));
    expect(screen.getByText(/KOT #42/)).toBeTruthy();
  });

  it("uses F6 for Print and KOT only when send buttons are visible and enabled", async () => {
    const { TableWorkspace, useHubStore } = await importWorkspace();
    submitOrderMock.mockResolvedValue({ orderId: "order-1", kotIds: ["kot-1"], printJobIds: ["print-1"] });
    seedDraft(useHubStore);

    const { rerender } = renderWorkspace(TableWorkspace);
    await screen.findByRole("button", { name: "Send KOT F3" });
    fireEvent.keyDown(window, { key: "F6" });
    await waitFor(() => expect(submitOrderMock).toHaveBeenCalledWith(expect.objectContaining({ printMode: "kot_print" }), expect.any(String)));

    submitOrderMock.mockClear();
    useHubStore.setState({ orderPanel: "sent" });
    rerender(wrapWorkspace(TableWorkspace));
    fireEvent.keyDown(window, { key: "F3" });

    expect(submitOrderMock).not.toHaveBeenCalled();
  });

  it("keeps compact alcohol add actions and hides table-state save buttons until the draft is dirty", async () => {
    const { TableWorkspace, useHubStore } = await importWorkspace();
    let quantity = 1;
    tableOrderMock.mockImplementation(() => Promise.resolve(tableOrder(quantity)));
    updateOrderStateMock.mockImplementation(async () => {
      quantity = 2;
      return { orderId: "order-1", printJobIds: [], kotIds: [] };
    });
    const nativeConfirm = vi.spyOn(window, "confirm").mockImplementation(() => {
      throw new Error("Native confirm must not be used in Electron renderer");
    });
    useHubStore.setState({ selectedTableId: "table-t1", orderPanel: "sent", drafts: {} });

    const { container } = renderWorkspace(TableWorkspace);

    await screen.findByPlaceholderText("Search menu item");
    expect(screen.queryByRole("button", { name: /^Save$/ })).toBeNull();
    expect(screen.queryByText("Edited total")).toBeNull();

    fireEvent.change(screen.getByPlaceholderText("Search menu item"), { target: { value: "whisky" } });
    expect(await screen.findByText("30 ml ₹40")).not.toBeNull();
    expect(screen.getByText("180 ml ₹250")).not.toBeNull();
    expect(screen.getByText("750 ml ₹900")).not.toBeNull();
    expect(screen.queryByText("Add")).toBeNull();
    expect(container.querySelector(".state-search-icon svg")).not.toBeNull();
    expect(container.querySelector(".state-search-actions.menu-variant-buttons")).not.toBeNull();

    fireEvent.click(screen.getByText("30 ml ₹40"));
    expect(await screen.findByRole("button", { name: /^Save$/ })).not.toBeNull();
    expect(screen.getByRole("button", { name: "Save and print" })).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));
    expect(await screen.findByRole("dialog", { name: "Save without printing?" })).not.toBeNull();
    expect(screen.getByText("Save these table changes without printing a modification KOT/BOT?")).not.toBeNull();
    expect(nativeConfirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Save without print" }));
    await waitFor(() => expect(updateOrderStateMock).toHaveBeenCalledWith("order-1", expect.objectContaining({ saveMode: "save" }), expect.any(String)));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Save$/ })).toBeNull());
  });

  it("cancels the custom save-without-print confirmation without mutating order state", async () => {
    const { TableWorkspace, useHubStore } = await importWorkspace();
    tableOrderMock.mockResolvedValue(tableOrder(1));
    const nativeConfirm = vi.spyOn(window, "confirm").mockImplementation(() => true);
    useHubStore.setState({ selectedTableId: "table-t1", orderPanel: "sent", drafts: {} });

    renderWorkspace(TableWorkspace);

    await screen.findByPlaceholderText("Search menu item");
    fireEvent.change(screen.getByPlaceholderText("Search menu item"), { target: { value: "whisky" } });
    fireEvent.click(await screen.findByText("30 ml ₹40"));
    fireEvent.click(await screen.findByRole("button", { name: /^Save$/ }));

    expect(await screen.findByRole("dialog", { name: "Save without printing?" })).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Save without printing?" })).toBeNull());
    expect(updateOrderStateMock).not.toHaveBeenCalled();
    expect(nativeConfirm).not.toHaveBeenCalled();
  });

  it("removes unsaved search-added state rows when their quantity returns to zero", async () => {
    const { TableWorkspace, useHubStore } = await importWorkspace();
    tableOrderMock.mockResolvedValue(tableOrder(1));
    useHubStore.setState({ selectedTableId: "table-t1", orderPanel: "sent", drafts: {} });

    renderWorkspace(TableWorkspace);

    await screen.findByPlaceholderText("Search menu item");
    fireEvent.change(screen.getByPlaceholderText("Search menu item"), { target: { value: "whisky" } });
    fireEvent.click(await screen.findByText("30 ml ₹40"));

    expect(await screen.findByText("Imported Whisky 30 ml")).not.toBeNull();
    const addedRow = screen.getByText("Imported Whisky 30 ml").closest(".line-row");
    const minus = addedRow?.querySelector("button");
    expect(minus).not.toBeNull();
    fireEvent.click(minus as HTMLButtonElement);

    expect(screen.queryByText("Imported Whisky 30 ml")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Save$/ })).toBeNull();
    expect(screen.queryByText("Edited total")).toBeNull();
  });

  it("does not allow saving a running table edit with zero active items", async () => {
    const { TableWorkspace, useHubStore } = await importWorkspace();
    const setNotice = vi.fn();
    tableOrderMock.mockResolvedValue(tableOrder(1));
    useHubStore.setState({ selectedTableId: "table-t1", orderPanel: "sent", drafts: {} });

    renderWorkspace(TableWorkspace, setNotice);

    await screen.findByPlaceholderText("Search menu item");
    const row = screen.getByText("bhaji").closest(".line-row");
    const minus = row?.querySelector("button");
    expect(minus).not.toBeNull();
    fireEvent.click(minus as HTMLButtonElement);

    expect(await screen.findByText("Running table must keep at least one item. Use Cancel order instead.")).not.toBeNull();
    expect((screen.getByRole("button", { name: /^Save$/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));
    expect(updateOrderStateMock).not.toHaveBeenCalled();
    expect(setNotice).not.toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining("Table state saved") }));
  });

  it("uses a fresh request key when a saved kitchen note is deliberately restored", async () => {
    const { TableWorkspace, useHubStore } = await importWorkspace();
    let note = "";
    tableOrderMock.mockImplementation(async () => {
      const order = tableOrder(1);
      return { ...order, items: order.items.map((item) => ({ ...item, note })) };
    });
    updateOrderStateMock.mockImplementation(async (_id, payload) => {
      note = payload.items[0].note;
      return { orderId: "order-1" };
    });
    useHubStore.setState({ selectedTableId: "table-t1", orderPanel: "sent", drafts: {} });
    renderWorkspace(TableWorkspace);
    fireEvent.click(await screen.findByText("Add note"));
    for (const value of ["Mild", "Hot", "Mild"]) {
      fireEvent.change(screen.getByLabelText("Kitchen note for bhaji"), { target: { value } });
      fireEvent.click(await screen.findByRole("button", { name: "Save and print" }));
      await waitFor(() => expect(screen.queryByRole("button", { name: /^Save$/ })).toBeNull());
      await waitFor(() => expect(screen.getByRole("button", { name: "Transfer table or items" })).toHaveProperty("disabled", false));
    }
    expect(updateOrderStateMock).toHaveBeenCalledTimes(3);
    expect(updateOrderStateMock.mock.calls[0]?.[1]).toEqual(updateOrderStateMock.mock.calls[2]?.[1]);
    expect(updateOrderStateMock.mock.calls[0]?.[2]).not.toBe(updateOrderStateMock.mock.calls[2]?.[2]);
  });

  it("does not reopen a transferred table after the operator has closed it", async () => {
    const { TableWorkspace, useHubStore } = await importWorkspace();
    let complete!: () => void;
    moveItemsMock.mockReturnValue(new Promise<void>((resolve) => { complete = resolve; }));
    tableOrderMock.mockResolvedValue(tableOrder(3));
    useHubStore.setState({ selectedTableId: "table-t1", orderPanel: "sent", drafts: {} });
    const workspace = renderWorkspace(TableWorkspace);
    const toggle = await screen.findByRole("button", { name: "Transfer table or items" });
    await waitFor(() => expect(toggle).toHaveProperty("disabled", false));
    fireEvent.click(toggle);
    fireEvent.change(screen.getByRole("combobox", { name: "Target table" }), { target: { value: "table-t2" } });
    fireEvent.click(screen.getByRole("button", { name: "Move more bhaji" }));
    const transfer = screen.getByRole("button", { name: "Transfer selected quantities" });
    fireEvent.click(transfer);
    fireEvent.click(transfer);
    await waitFor(() => expect(moveItemsMock).toHaveBeenCalledTimes(1));
    expect(moveItemsMock).toHaveBeenCalledWith(expect.objectContaining({
      fromTableId: "table-t1", toTableId: "table-t2", items: [{ orderItemId: "oi-food", quantity: 1 }]
    }));
    workspace.unmount();
    useHubStore.getState().clearSelectedTable();
    await act(async () => { complete(); });
    expect(useHubStore.getState().selectedTableId).toBeNull();
    expect(useHubStore.getState().orderPanel).toBe("new");
  });

  it("previews how much moves with the items before enabling the transfer", async () => {
    const { TableWorkspace, useHubStore } = await importWorkspace();
    tableOrderMock.mockResolvedValue(tableOrder(3));
    useHubStore.setState({ selectedTableId: "table-t1", orderPanel: "sent", drafts: {} });
    renderWorkspace(TableWorkspace);
    const toggle = await screen.findByRole("button", { name: "Transfer table or items" });
    await waitFor(() => expect(toggle).toHaveProperty("disabled", false));
    fireEvent.click(toggle);
    expect(screen.queryByText("On the table")).toBeNull();
    const transfer = screen.getByRole("button", { name: "Transfer selected quantities" });
    fireEvent.change(screen.getByRole("combobox", { name: "Target table" }), { target: { value: "table-t2" } });
    expect(transfer).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "Move more bhaji" }));
    expect(screen.getByText("1 item to T2")).toBeTruthy();
    expect(screen.getByText("₹300.00")).toBeTruthy();
    expect(transfer).toHaveProperty("disabled", false);
    fireEvent.click(screen.getByRole("button", { name: "Full table" }));
    expect(screen.getByText("3 items to T2")).toBeTruthy();
    expect(screen.getByText("₹900.00")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close transfer" }));
    expect(screen.getByText("On the table")).toBeTruthy();
    expect(updateOrderStateMock).not.toHaveBeenCalled();
  });

  it("shows category icons on new draft and sent item rows", async () => {
    const { TableWorkspace, useHubStore } = await importWorkspace();
    tableOrderMock.mockResolvedValue(tableOrder(1));
    seedDraft(useHubStore);

    const { container, rerender } = renderWorkspace(TableWorkspace);

    expect(await screen.findByText("Dal Fry")).not.toBeNull();
    expect(container.querySelector(".line-category-icon svg")).not.toBeNull();

    useHubStore.setState({ orderPanel: "sent" });
    rerender(wrapWorkspace(TableWorkspace));

    expect(await screen.findByText("bhaji")).not.toBeNull();
    expect(container.querySelector(".line-category-icon svg")).not.toBeNull();
  });

  it("renders menu alcohol variants as one compact action group without Add text", async () => {
    const { MenuCard } = await import("../renderer/components/orders/menu-card.js");
    const onAdd = vi.fn();
    const { container } = render(<MenuCard item={alcoholMenuItem()} onAdd={onAdd} />);

    expect(screen.getByText("30 ml ₹40")).not.toBeNull();
    expect(screen.getByText("180 ml ₹250")).not.toBeNull();
    expect(screen.getByText("750 ml ₹900")).not.toBeNull();
    expect(screen.queryByText("Add")).toBeNull();
    expect(container.querySelector(".menu-variant-buttons")).not.toBeNull();
  });
});

async function importWorkspace() {
  billPrintersMock.mockResolvedValue({
    default: { label: "Main bill printer", printerMode: "system", printerName: "EPSON", printerPort: 9100, configured: true },
    alternate: { label: "Second bill printer", printerMode: "system", printerPort: 9100, configured: false }
  });
  vi.doMock("../renderer/hub-api.js", () => ({
    hubApi: {
      billPrinters: billPrintersMock,
      tableOrder: tableOrderMock.mockResolvedValue(null),
      submitOrder: submitOrderMock,
      moveItems: moveItemsMock,
      updateOrderState: updateOrderStateMock
    }
  }));
  const [{ TableWorkspace }, { useHubStore }] = await Promise.all([
    import("../renderer/components/orders/table-workspace.js"),
    import("../renderer/store.js")
  ]);
  return { TableWorkspace, useHubStore };
}

function seedDraft(useHubStore: typeof import("../renderer/store.js").useHubStore) {
  useHubStore.setState({
    selectedTableId: "table-t1",
    orderPanel: "new",
    drafts: {
      "table-t1": {
        "item-dal-fry": {
          lineKey: "item-dal-fry",
          menuItemId: "item-dal-fry",
          name: "Dal Fry",
          pricePaise: 18000,
          saleGroupId: "sg-food",
          saleGroupName: "Food",
          saleGroupKind: "food",
          quantity: 1
        }
      }
    }
  });
}

function renderWorkspace(TableWorkspace: typeof import("../renderer/components/orders/table-workspace.js").TableWorkspace, setNotice = vi.fn()) {
  return render(wrapWorkspace(TableWorkspace, setNotice));
}

function wrapWorkspace(TableWorkspace: typeof import("../renderer/components/orders/table-workspace.js").TableWorkspace, setNotice = vi.fn(), operationNotice?: { tone: "good" | "bad"; text: string }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return (
    <QueryClientProvider client={client}>
      <TableWorkspace
        tableId="table-t1"
        tableName="T1"
        bootstrap={{
          currentBusinessDay: { id: "day-1", business_date: "2026-05-16", period_start_at: "", period_end_at: "", status: "active" },
          floors: [],
          tables: [
            { id: "table-t1", floor_id: "floor-1", floor_name: "Main", name: "T1", active: true, status: "free", current_order_id: null, occupied_at: null, current_order_total_paise: 0, sent_item_count: 0 },
            { id: "table-t2", floor_id: "floor-1", floor_name: "Main", name: "T2", active: true, status: "free", current_order_id: null, occupied_at: null, current_order_total_paise: 0, sent_item_count: 0 }
          ],
          productionUnits: [],
          saleGroups: [
            { id: "sg-alcohol", name: "Alcohol", kind: "alcohol", report_label: "Alcohol", ticket_label: "BOT", tax_components_json: "[]", default_production_unit_id: "bar", active: true },
            { id: "sg-food", name: "Food", kind: "food", report_label: "Food", ticket_label: "KOT", tax_components_json: "[]", default_production_unit_id: "kitchen", active: true }
          ],
          menuItems: [alcoholMenuItem()],
          printJobs: [],
          syncStatus: {}
        }}
        setNotice={setNotice}
        operationNotice={operationNotice}
        requestManagerApproval={vi.fn()}
      />
    </QueryClientProvider>
  );
}

function tableOrder(quantity: number) {
  return {
    order: { id: "order-1", table_id: "table-t1", status: "open", pax: 2, captain_id: "device-1" },
    items: [
      {
        id: "oi-food",
        order_id: "order-1",
        menu_item_id: "item-bhaji",
        menu_item_variant_id: null,
        name_snapshot: "bhaji",
        unit_price_paise: 30_000,
        quantity,
        production_unit_id: "kitchen",
        sale_group_id: "sg-food",
        sale_group_name_snapshot: "Food",
        sale_group_kind_snapshot: "food",
        ticket_label_snapshot: "KOT",
        kot_sequence: 42,
        kot_created_at: "2026-09-10T10:00:00.000Z",
        kot_ticket_label: "KOT",
        status: "sent"
      }
    ],
    bill: null,
    payments: []
  };
}

function alcoholMenuItem() {
  return {
    id: "item-whisky",
    name: "Imported Whisky",
    price_paise: 4_000,
    production_unit_id: "bar",
    production_unit_name: "Bar",
    sale_group_id: "sg-alcohol",
    sale_group_name: "Alcohol",
    sale_group_kind: "alcohol",
    ticket_label: "BOT" as const,
    active: true,
    variants: [
      { id: "v30", menu_item_id: "item-whisky", label: "30 ml", kind: "shot", price_paise: 4_000, volume_ml: 30, inventory_action: "large_ml", sort_order: 0, active: true },
      { id: "v180", menu_item_id: "item-whisky", label: "180 ml", kind: "small_bottle", price_paise: 25_000, volume_ml: 180, inventory_action: "small_bottle", sort_order: 1, active: true },
      { id: "v750", menu_item_id: "item-whisky", label: "750 ml", kind: "large_bottle", price_paise: 90_000, volume_ml: 750, inventory_action: "large_bottle", sort_order: 2, active: true }
    ]
  };
}
