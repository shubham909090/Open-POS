// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { HubNavigation, WorkspaceStatus } from "../renderer/components/hub-navigation.js";
import { SettingsWorkspace } from "../renderer/components/setup/settings-workspace.js";
import { setupSections } from "../renderer/components/setup/settings-sections.js";
import { useHubStore } from "../renderer/store.js";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  useHubStore.setState({ view: "setup" });
});

function renderNavigation() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["restaurant-branding"], { branding: { restaurantName: "Saffron Table", logoImageDataUrl: null, updatedAt: null } });
  render(
    <QueryClientProvider client={client}>
      <HubNavigation
        view="orders"
        onChange={vi.fn()}
        unlocked
        managerPinConfigured
        onUnlock={vi.fn()}
        onLock={vi.fn()}
      />
    </QueryClientProvider>,
  );
}

it("returns keyboard focus to the current page after closing Ctrl+K navigation", async () => {
  renderNavigation();
  // The restaurant name supplies the mark when no logo is uploaded.
  expect(screen.getByText("Saffron Table")).toBeTruthy();
  expect(document.querySelector(".workspace-mark")?.textContent).toBe("S");
  const orders = screen.getByRole("button", { name: "Orders" });
  orders.focus();
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  const search = await screen.findByRole("combobox", { name: "Search pages" });
  await waitFor(() => expect(document.activeElement).toBe(search));
  fireEvent.keyDown(search, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(orders));
});

it("opens printer settings directly from a keyboard search for a printer", async () => {
  useHubStore.setState({ view: "orders" });
  renderNavigation();
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  const search = await screen.findByRole("combobox", { name: "Search pages" });
  fireEvent.change(search, { target: { value: "printer" } });
  expect(search.getAttribute("aria-activedescendant")).toBe("workspace-result-printers");
  fireEvent.keyDown(search, { key: "Enter" });
  expect(useHubStore.getState().view).toBe("setup");
  expect(localStorage.getItem("hub-settings-section")).toBe("printers");
});

it("opens printer settings without clearing another settings draft and routes failures to the queue", () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  render(
    <>
      <WorkspaceStatus bootstrap={{
        currentBusinessDay: { id: "day", business_date: "2026-11-01", period_start_at: "", period_end_at: "", status: "open" },
        floors: [], tables: [], productionUnits: [], saleGroups: [], menuItems: [],
        syncStatus: {},
        setup: { printerOutputMode: "live" },
        printJobs: [
          { id: "1", target_type: "KOT", target_id: "a", created_at: "", status: "printed", attempts: 1 },
          { id: "2", target_type: "BILL", target_id: "b", created_at: "", status: "failed", attempts: 1 },
        ],
      }} />
      <SettingsWorkspace
        title="Settings"
        storageKey="hub-settings-section"
        sections={setupSections}
        renderSection={(id) => <input aria-label={`${id} draft`} />}
      />
    </>,
  );
  fireEvent.change(screen.getByLabelText("general draft"), { target: { value: "Unsaved" } });
  fireEvent.change(screen.getByLabelText("Search settings"), { target: { value: "nonexistent" } });
  fireEvent.click(screen.getByRole("button", { name: "Live printing" }));
  expect(screen.getByRole("heading", { name: "Printers & receipts" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "General" }));
  expect(screen.getByLabelText<HTMLInputElement>("general draft").value).toBe("Unsaved");
  fireEvent.click(screen.getByRole("button", { name: /1 failed/ }));
  expect(useHubStore.getState().view).toBe("advanced");
  expect(localStorage.getItem("hub-advanced-section")).toBe("print-queue");
});
