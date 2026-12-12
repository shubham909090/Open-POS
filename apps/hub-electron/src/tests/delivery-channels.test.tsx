// @vitest-environment jsdom
import type { DeliverySettings } from "@gaurav-pos/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DeliveryChannels } from "../renderer/components/setup/delivery-channels.js";
import { hubApi } from "../renderer/hub-api.js";

function mount(webhookConfigured = false, issue?: DeliverySettings["issue"]) {
  const initial: DeliverySettings = {
    environment: "staging", webhookConfigured, actionsConfigured: false, issue,
    channels: {
      swiggy: { enabled: false, storeRef: "", lastReceivedAt: null },
      zomato: { enabled: false, storeRef: "", lastReceivedAt: null }
    }
  };
  vi.spyOn(hubApi, "deliverySettings").mockResolvedValue(initial);
  const save = vi.spyOn(hubApi, "setDeliveryChannel").mockImplementation(async (provider, config) => ({
    ...initial, channels: { ...initial.channels, [provider]: { ...config, lastReceivedAt: null } }
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 3_000 }, mutations: { retry: false } } });
  // Reopening settings from Review issue can happen inside the Hub's freshness
  // window, even if the socket missed the event.
  if (issue) client.setQueryData(["delivery-settings"], { ...initial, issue: undefined });
  render(<QueryClientProvider client={client}><DeliveryChannels /></QueryClientProvider>);
  return save;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("shows the failed event and clears it only after admin acknowledgement", async () => {
  mount(true, { id: "a", at: "2026-11-14T13:50:00.000Z", kind: "status", message: "Unknown status." });
  const mark = vi.spyOn(hubApi, "acknowledgeDeliveryIssue").mockImplementation(async () => {
    const updated = { ...await hubApi.deliverySettings(), issue: undefined };
    vi.mocked(hubApi.deliverySettings).mockResolvedValue(updated);
    return updated;
  });
  expect(await screen.findByText(/Unknown status/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Mark checked" }));
  await screen.findByText("Manual tracking is ready");
  await vi.waitFor(() => expect(screen.queryByText(/Unknown status/)).toBeNull());
  expect(mark).toHaveBeenCalledWith("a");
});

it("allows saving an outlet before onboarding but leaves automatic orders off", async () => {
  const save = mount();
  fireEvent.click(await screen.findByRole("button", { name: "Configure Swiggy" }));
  expect(screen.getByRole<HTMLInputElement>("checkbox").disabled).toBe(true);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: " STR1 " } });
  fireEvent.click(screen.getByRole("button", { name: "Save channel" }));
  expect(await screen.findByText("Swiggy settings saved")).toBeTruthy();
  expect(save).toHaveBeenCalledWith("swiggy", { storeRef: "STR1", enabled: false });
  expect(screen.getByText("Manual tracking is ready")).toBeTruthy();
  expect(screen.getByText("Store · STR1")).toBeTruthy();
});

it("validates the reference, retains the draft after an error and distinguishes waiting from receiving orders", async () => {
  const save = mount(true);
  save.mockRejectedValueOnce(new Error("Couldn’t save this channel"));
  fireEvent.click(await screen.findByRole("button", { name: "Configure Zomato" }));
  fireEvent.click(screen.getByRole("checkbox"));
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save channel" }).disabled).toBe(true);
  const reference = screen.getByRole<HTMLInputElement>("textbox");
  fireEvent.change(reference, { target: { value: "STR2" } });
  fireEvent.click(screen.getByRole("button", { name: "Save channel" }));
  expect((await screen.findByRole("alert")).textContent).toContain("Couldn’t save this channel");
  expect(reference.value).toBe("STR2");
  fireEvent.click(screen.getByRole("button", { name: "Save channel" }));
  expect(await screen.findByText("Awaiting first order")).toBeTruthy();
  expect(save).toHaveBeenCalledWith("zomato", { storeRef: "STR2", enabled: true });
  expect(screen.getByText("1 of 2 channels enabled")).toBeTruthy();
  expect(within(screen.getByRole("region", { name: "Swiggy connection" })).getByText("Manual only")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Configure Zomato" }));
  fireEvent.click(screen.getByRole("checkbox"));
  expect(screen.getByText(/This stops updates/)).toBeTruthy();
});
