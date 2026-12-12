// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Bootstrap } from "../renderer/hub-api.js";

describe("hub orders view layout", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.resetModules();
    vi.useRealTimers();
  });

  it("collapses the menu by default and keeps the selected table workspace primary", async () => {
    const { OrdersView, useHubStore } = await importOrdersView();
    useHubStore.setState({ selectedTableId: "table-t1", orderPanel: "sent", menuSearch: "", drafts: {} });

    const { baseElement } = render(<OrdersView bootstrap={bootstrap()} setNotice={vi.fn()} requestManagerApproval={vi.fn()} />);

    expect(baseElement.querySelector(".order-modal-layout.menu-closed")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Open menu" })).toBeNull();
    expect(screen.getByTestId("selected-workspace")).not.toBeNull();
    expect(screen.queryByPlaceholderText("Search dish")).toBeNull();
  });

  it("shows dishes only after searching or explicitly opening a category", async () => {
    const { OrdersView, useHubStore } = await importOrdersView();
    useHubStore.setState({ selectedTableId: "table-t1", orderPanel: "new", menuSearch: "", drafts: {} });

    const { baseElement } = render(<OrdersView bootstrap={bootstrap()} setNotice={vi.fn()} requestManagerApproval={vi.fn()} />);

    expect(baseElement.querySelector(".order-modal-layout.menu-closed")).not.toBeNull();
    expect(screen.getByPlaceholderText("Search dish")).not.toBeNull();
    expect(screen.queryByText("Imported Whisky")).toBeNull();
    expect(screen.getByRole("button", { name: "Alcohol" }).getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(screen.getByRole("button", { name: "Alcohol" }));
    expect(baseElement.querySelector(".order-modal-layout.menu-open")).not.toBeNull();
    expect(screen.getByText("Imported Whisky")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Alcohol" }));
    expect(screen.queryByText("Imported Whisky")).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("Search dish"), { target: { value: "whisky" } });
    expect(screen.getByText("Imported Whisky")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Hide menu" }));

    expect(baseElement.querySelector(".order-modal-layout.menu-closed")).not.toBeNull();
    expect(screen.getByPlaceholderText("Search dish")).not.toBeNull();
    expect(screen.queryByText("Imported Whisky")).toBeNull();
    expect((screen.getByPlaceholderText("Search dish") as HTMLInputElement).value).toBe("");
  });

  it("keeps dishes beyond the first grid page reachable", async () => {
    const { OrdersView, useHubStore } = await importOrdersView();
    useHubStore.setState({ selectedTableId: "table-t1", orderPanel: "new", menuSearch: "", drafts: {} });
    const data = bootstrap();
    data.menuItems = Array.from({ length: 81 }, (_, i) => ({
      ...data.menuItems[0]!, id: `dish-${i}`, name: `Drink ${i + 1}`
    }));
    render(<OrdersView bootstrap={data} setNotice={vi.fn()} requestManagerApproval={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Alcohol" }));
    expect(screen.queryByText("Drink 81")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show more dishes" }));
    expect(screen.getByText("Drink 81")).toBeTruthy();
    expect(screen.queryByText("Show more dishes")).toBeNull();
  });

  it("shows a live table timer in hours and minutes", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-18T11:05:00.000Z"));
    const { OrdersView, useHubStore } = await importOrdersView();
    useHubStore.setState({ selectedTableId: null, orderPanel: "new", menuSearch: "", drafts: {} });

    render(<OrdersView bootstrap={bootstrap()} setNotice={vi.fn()} requestManagerApproval={vi.fn()} />);

    expect(screen.getByText("1h 5m")).not.toBeNull();
  });

  it("closes the table workspace with Escape and returns focus to its table", async () => {
    const { OrdersView, useHubStore } = await importOrdersView();
    useHubStore.setState({ selectedTableId: null, orderPanel: "new", menuSearch: "", drafts: {} });
    render(<OrdersView bootstrap={bootstrap()} setNotice={vi.fn()} requestManagerApproval={vi.fn()} />);
    const table = screen.getByRole("button", { name: /Open table T1, Running/ });
    table.focus();
    fireEvent.click(table);
    const workspace = await screen.findByRole("dialog");
    expect(workspace).not.toBeNull();
    fireEvent.keyDown(workspace, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(table));
  });

  it("marks only free tables with local unsent drafts as draft warning tiles", async () => {
    const { OrdersView, useHubStore } = await importOrdersView();
    const data = bootstrap();
    const firstTable = data.tables[0];
    if (!firstTable) throw new Error("Expected table fixture");
    data.tables[0] = {
      ...firstTable,
      status: "free",
      current_order_id: null,
      occupied_at: null,
      current_order_total_paise: 0,
      sent_item_count: 0
    };
    useHubStore.setState({
      selectedTableId: null,
      orderPanel: "new",
      menuSearch: "",
      drafts: {
        "table-t1": {
          "item-whisky:v30": {
            lineKey: "item-whisky:v30",
            menuItemId: "item-whisky",
            menuItemVariantId: "v30",
            name: "Imported Whisky",
            pricePaise: 4_000,
            quantity: 2
          }
        }
      }
    });

    const { baseElement } = render(<OrdersView bootstrap={data} setNotice={vi.fn()} requestManagerApproval={vi.fn()} />);

    expect(screen.getByText("Draft 2 items")).not.toBeNull();
    expect(screen.getByText("₹80")).not.toBeNull();
    expect(baseElement.querySelector(".table-tile.draft-warning")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Free 0" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Running 1" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Unsent 1" }));
    expect(screen.getByText("Draft 2 items")).toBeTruthy();
    expect(screen.queryByText("No unsent items")).toBeNull();
  });

  it("keeps running table color higher priority than local unsent draft warning", async () => {
    const { OrdersView, useHubStore } = await importOrdersView();
    useHubStore.setState({
      selectedTableId: null,
      orderPanel: "new",
      menuSearch: "",
      drafts: {
        "table-t1": {
          "item-whisky:v30": {
            lineKey: "item-whisky:v30",
            menuItemId: "item-whisky",
            menuItemVariantId: "v30",
            name: "Imported Whisky",
            pricePaise: 4_000,
            quantity: 1
          }
        }
      }
    });

    const { baseElement } = render(<OrdersView bootstrap={bootstrap()} setNotice={vi.fn()} requestManagerApproval={vi.fn()} />);

    expect(baseElement.querySelector(".table-tile.running .table-tile-state")?.textContent).toBe("Running");
    expect(baseElement.querySelector(".table-tile.draft-warning")).toBeNull();
  });
});

describe("hub floor filters", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("opens an exact table from search but never guesses across duplicate names", async () => {
    const { OrdersView, useHubStore } = await importOrdersView();
    useHubStore.setState({ selectedTableId: null, orderPanel: "new", menuSearch: "", drafts: {} });
    const data = bootstrap();
    data.floors.push({ id: "floor-2", name: "Patio", active: true });
    data.tables.push(
      { ...data.tables[0]!, id: "patio-t1", floor_name: "Patio", floor_id: "floor-2" },
      { ...data.tables[0]!, id: "table-t10", name: "T10" }
    );
    render(<OrdersView bootstrap={data} setNotice={vi.fn()} requestManagerApproval={vi.fn()} />);
    const input = screen.getByRole("textbox", { name: "Find table or floor" });
    fireEvent.change(input, { target: { value: "T1" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(useHubStore.getState().selectedTableId).toBeNull();
    fireEvent.change(input, { target: { value: "patio t1" } });
    expect(screen.getAllByRole("button", { name: /^Open table/ })).toHaveLength(1);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(useHubStore.getState().selectedTableId).toBe("patio-t1");
  });

  it("narrows the floor to running, billed or free tables and shows the open value", async () => {
    const { OrdersView, useHubStore } = await importOrdersView();
    useHubStore.setState({ selectedTableId: null, orderPanel: "new", menuSearch: "", drafts: {} });
    const data = bootstrap();
    data.tables.push(
      { ...data.tables[0]!, id: "table-t2", name: "T2", status: "billed", current_order_id: "order-2", current_order_total_paise: 52_000 },
      { ...data.tables[0]!, id: "table-t3", name: "T3", status: "free", current_order_id: null, occupied_at: null, current_order_total_paise: 0, sent_item_count: 0 }
    );

    render(<OrdersView bootstrap={data} setNotice={vi.fn()} requestManagerApproval={vi.fn()} />);

    expect(screen.getByLabelText("Open on tables ₹920.00")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Billed 1" }));
    expect(screen.queryByRole("button", { name: /Open table T1/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Open table T2, Billed/ })).not.toBeNull();
    expect(screen.queryByRole("button", { name: /Open table T3/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Free 1" }));
    expect(screen.getByRole("button", { name: "Open table T3, Free" })).not.toBeNull();
    expect(screen.queryByRole("button", { name: /Open table T2/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "All 3" }));
    expect(screen.getAllByRole("button", { name: /^Open table/ })).toHaveLength(3);
  });
});

async function importOrdersView() {
  vi.doMock("../renderer/components/orders/table-workspace.js", () => ({
    TableWorkspace: () => <section data-testid="selected-workspace">Selected workspace</section>
  }));
  const [{ OrdersView }, { useHubStore }] = await Promise.all([
    import("../renderer/components/orders/orders-view.js"),
    import("../renderer/store.js")
  ]);
  return { OrdersView, useHubStore };
}

function bootstrap(): Bootstrap {
  return {
    currentBusinessDay: { id: "day-1", business_date: "2026-05-16", period_start_at: "", period_end_at: "", status: "active" },
    floors: [{ id: "floor-1", name: "Main", active: true }],
    tables: [
      {
        id: "table-t1",
        floor_id: "floor-1",
        floor_name: "Main",
        name: "T1",
        active: true,
        status: "occupied",
        current_order_id: "order-1",
        occupied_at: "2026-05-18T10:00:00.000Z",
        current_order_total_paise: 40_000,
        sent_item_count: 1
      }
    ],
    productionUnits: [],
    saleGroups: [{ id: "sg-alcohol", name: "Alcohol", kind: "alcohol", report_label: "Alcohol", ticket_label: "BOT", tax_components_json: "[]", default_production_unit_id: "bar", active: true }],
    menuItems: [
      {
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
        variants: [{ id: "v30", menu_item_id: "item-whisky", label: "30 ml", kind: "shot", price_paise: 4_000, volume_ml: 30, inventory_action: "large_ml", sort_order: 0, active: true }]
      }
    ],
    printJobs: [],
    syncStatus: {}
  };
}
