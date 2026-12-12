// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DevicePairingCard } from "../renderer/components/setup/device-pairing-card.js";
import { SettingsPageContext } from "../renderer/components/setup/setup-card.js";
import { hubApi, type LocalDevice } from "../renderer/hub-api.js";

vi.mock("../renderer/hub-api.js", () => ({
  hubApi: { createPairingCode: vi.fn(), revokeDevice: vi.fn() },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function device(name: string, fields: Partial<LocalDevice>): LocalDevice {
  return {
    id: name,
    name,
    role: "waiter",
    status: "active",
    created_at: "2026-11-03T12:00:00Z",
    last_seen_at: null,
    revoked_at: null,
    ...fields,
  };
}

function setup(devices: LocalDevice[]) {
  const onChanged = vi.fn().mockResolvedValue(undefined);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SettingsPageContext.Provider value>
        <DevicePairingCard
          devices={devices}
          loading={false}
          requestManagerApproval={vi.fn().mockResolvedValue({ pin: "1234", reason: "Test", approvedBy: "manager" })}
          setNotice={vi.fn()}
          onChanged={onChanged}
        />
      </SettingsPageContext.Provider>
    </QueryClientProvider>,
  );
  return onChanged;
}

it("counts paired staff independently of admin sessions, revocations and filters", () => {
  const refresh = setup([
    device("Server phone", { connected: true }),
    device("Grill display", { role: "kitchen", connected: false }),
    device("Counter PC", { role: "admin", connected: true }),
    device("Old phone", { status: "revoked", connected: true }),
    device("Local admin", { id: "device-local-admin", role: "admin", connected: true }),
  ]);
  const totals = screen.getByRole("status");
  expect(totals.textContent).toContain("2 paired");
  expect(totals.textContent).toContain("1 connected");
  expect(screen.getByText("Admin sessions (1)")).toBeTruthy();
  expect(screen.queryByText("Old phone")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Disconnected" }));
  expect(screen.getByText("Grill display")).toBeTruthy();
  expect(screen.queryByText("Server phone")).toBeNull();
  fireEvent.change(screen.getByRole("textbox", { name: "Search paired devices" }), { target: { value: "waiter" } });
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(screen.getByText("Server phone")).toBeTruthy();
  expect(totals.textContent).toContain("2 paired");
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  expect(refresh).toHaveBeenCalledOnce();
});

it("omits presence claims when the hub only provides a last seen time", () => {
  setup([device("Old client", { last_seen_at: new Date().toISOString() })]);
  expect(screen.getByRole("status").textContent).toContain("1 paired");
  expect(screen.getByRole("status").textContent).not.toContain("connected");
  expect(screen.queryByText("Disconnected")).toBeNull();
  expect(screen.getByText(/Seen /)).toBeTruthy();
});

it("displays the address encoded by the hub alongside the approved pairing QR", async () => {
  vi.mocked(hubApi.createPairingCode).mockResolvedValue({
    id: "test",
    code: "123456",
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    pairingPayload: { hubUrl: "http://192.168.0.52:3737" },
    qrDataUrl: "data:image/png;base64,AA==",
    pairingPayloadText: "test",
  });
  setup([device("Staff phone", { connected: true })]);
  fireEvent.click(screen.getByRole("button", { name: "Pair a new phone" }));
  fireEvent.click(screen.getByRole("button", { name: "Create QR code" }));
  expect(await screen.findByText("http://192.168.0.52:3737")).toBeTruthy();
  expect(screen.getByAltText("Device pairing QR code")).toBeTruthy();
});
