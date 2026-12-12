// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
});

async function importAppWithSession(options: { managerPinConfigured: boolean }) {
  vi.doMock("../renderer/hub-api.js", () => ({
    clearAuthToken: vi.fn(),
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
