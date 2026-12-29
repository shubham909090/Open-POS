// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("Hub shell PIN flow", () => {
  beforeEach(() => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("shows only the first-run Manager PIN setup when no PIN exists", async () => {
    const { App } = await importAppWithSession({ managerPinConfigured: false });

    render(<App />);

    expect(await screen.findByRole("heading", { name: "Create manager PIN" })).toBeTruthy();
    expect(screen.getByLabelText("Manager PIN")).toBeTruthy();
    expect(screen.queryByText("Gaurav POS")).toBeNull();
    expect(screen.queryByRole("button", { name: "Unlock setup" })).toBeNull();
  });

  it("keeps the locked side rail as a button until the user opens the unlock modal", async () => {
    const { App } = await importAppWithSession({ managerPinConfigured: true });

    render(<App />);

    expect(await screen.findByRole("button", { name: "Unlock setup" })).toBeTruthy();
    expect(screen.queryByLabelText("Manager PIN")).toBeNull();

    screen.getByRole("button", { name: "Unlock setup" }).click();

    await waitFor(() => expect(screen.getByLabelText("Manager PIN")).toBeTruthy());
  });

  it("offers a PIN prompt instead of guessing print status and keeps a rejected PIN error in the dialog", async () => {
    const { App } = await importAppWithSession({ managerPinConfigured: true });
    const { hubApi } = await import("../renderer/hub-api.js");
    vi.mocked(hubApi.unlockAdminSession).mockRejectedValue(new Error("Manager PIN is incorrect"));
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Enter PIN" }));
    expect(screen.queryByText("Test printing")).toBeNull();
    const dialog = within(await screen.findByRole("dialog", { name: "Unlock setup" }));
    fireEvent.change(dialog.getByLabelText("Manager PIN"), { target: { value: "1122" } });
    fireEvent.click(dialog.getByRole("button", { name: "Unlock setup" }));
    expect((await dialog.findByRole("alert")).textContent).toBe("Manager PIN is incorrect");
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Enter PIN" }));
    expect(screen.getByLabelText<HTMLInputElement>("Manager PIN").value).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("mentions a failed update once, then leaves it to App updates", async () => {
    localStorage.clear();
    const startHub = async (message: string) => {
      vi.resetModules();
      const { App } = await importAppWithSession({ managerPinConfigured: true });
      const { hubApi } = await import("../renderer/hub-api.js");
      const updateStatus = vi.fn().mockResolvedValue({ online: { status: "error", message, currentVersion: "0.1.37", availableVersion: "0.1.38", lastBackupFileName: "before-0.1.38.sqlite" } });
      Object.assign(hubApi, {
        bootstrap: vi.fn().mockResolvedValue(unlockedWorkspace),
        deliveryAttention: vi.fn().mockResolvedValue({ count: 0 }),
        updateStatus,
      });
      return { ...render(<App />), updateStatus };
    };
    const first = await startHub("Update 0.1.38 was not applied.");
    expect(await screen.findByText("The update to 0.1.38 did not finish. Hub 0.1.37 is working normally.")).toBeTruthy();
    first.unmount();

    // The helper later words the same failure differently.
    const second = await startHub("Hub reopened on 0.1.37.");
    await waitFor(() => expect(second.updateStatus).toHaveBeenCalled());
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(screen.getByRole("button", { name: "Lock hub" })).toBeTruthy();
    expect(screen.queryByText(/did not finish/)).toBeNull();
  });

  it("keeps the running event on top of every page", async () => {
    const { App } = await importAppWithSession({ managerPinConfigured: true });
    const { hubApi } = await import("../renderer/hub-api.js");
    Object.assign(hubApi, {
      bootstrap: vi.fn().mockResolvedValue({ ...unlockedWorkspace, activeMenuEvent: { id: "event-1", name: "Dandiya Night" } }),
      deliveryAttention: vi.fn().mockResolvedValue({ count: 0 }),
      updateStatus: vi.fn().mockRejectedValue(new Error("No updates here")),
      menuEvents: vi.fn().mockResolvedValue([]),
    });
    render(<App />);
    expect(await screen.findByRole("status", { name: "Event mode is on: Dandiya Night" })).toBeTruthy();
    for (const page of ["Orders", "Events"]) {
      fireEvent.click(screen.getByRole("button", { name: page }));
      expect(screen.getByRole("status", { name: "Event mode is on: Dandiya Night" })).toBeTruthy();
    }
  });
});

const unlockedWorkspace = {
  currentBusinessDay: { id: "day", business_date: "2026-10-10", period_start_at: "", period_end_at: "", status: "active" },
  floors: [], tables: [], productionUnits: [], saleGroups: [], menuItems: [], printJobs: [], syncStatus: {}, activeMenuEvent: null,
};

async function importAppWithSession(options: { managerPinConfigured: boolean }) {
  vi.doMock("../renderer/hub-api.js", () => ({
    clearAuthToken: vi.fn(),
    getAuthToken: vi.fn(() => "admin-session-token"),
    setAuthToken: vi.fn(),
    hubApi: {
      adminSessionStatus: vi.fn().mockResolvedValue({ managerPinConfigured: options.managerPinConfigured }),
      bootstrap: vi.fn().mockRejectedValue(Object.assign(new Error("Setup is locked"), { status: 401 })),
      restaurantBranding: vi.fn().mockResolvedValue({ branding: { restaurantName: "Saffron Table" } }),
      setManagerPin: vi.fn().mockResolvedValue({ managerPinConfigured: true }),
      unlockAdminSession: vi.fn().mockResolvedValue({ token: "admin-session-token" }),
      lockAdminSession: vi.fn().mockResolvedValue({ locked: true })
    }
  }));
  const module = await import("../renderer/App.js");
  return { App: module.default };
}
