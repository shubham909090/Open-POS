// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import PrinterMapDialog from "../renderer/components/setup/printer-map-dialog.js";
import { hubApi } from "../renderer/hub-api.js";
import type { PrinterMap } from "../printing/printer-map.js";

vi.mock("../renderer/hub-api.js", () => ({ hubApi: {
  printerMap: vi.fn(), connectPrinter: vi.fn(), devices: vi.fn(), testKotPrint: vi.fn(), testBillPrint: vi.fn()
} }));

afterEach(cleanup);

it("stages a dropped printer and only switches the selected route on confirmation", async () => {
  const map: PrinterMap = {
    live: true, checkedAt: new Date().toISOString(), hubAddress: "192.168.0.179", pcFailed: false, discoveryFailed: false,
    drivers: ["TVSE RP3200 Lite"],
    routes: [
      { id: "default", kind: "Main bill", label: "Sky Bar", target: "192.168.0.214:9100" },
      { id: "alternate", kind: "Second bill", label: "Saffron Bar", target: "pc:bottom-tvse-hub" },
      { id: "station:bar", kind: "Kitchen ticket", label: "Bar", target: "192.168.0.214:9100" },
      { id: "station:kitchen", kind: "Kitchen ticket", label: "Kitchen", target: "192.168.0.196:9100", suggestion: "192.168.0.216:9100" },
    ],
    endpoints: [
      { id: "192.168.0.214:9100", host: "192.168.0.214", port: 9100, name: "Epson TM-m30III", reachable: true },
      { id: "pc:bottom-tvse-hub", host: "192.168.0.111", port: 9100, name: "bottom-tvse-hub", reachable: true,
        queue: { name: "bottom-tvse-hub", status: "Offline", jobs: 0, driver: "TVSE RP3200 Lite", polling: false } },
      { id: "192.168.0.216:9100", host: "192.168.0.216", port: 9100, name: "Known printer", reachable: true },
      { id: "192.168.0.196:9100", host: "192.168.0.196", port: 9100, name: "LAN printer", reachable: false }
    ]
  };
  vi.mocked(hubApi.printerMap).mockResolvedValue(map);
  vi.mocked(hubApi.connectPrinter).mockResolvedValue({ destination: "192.168.0.216:9100" });
  vi.mocked(hubApi.devices).mockResolvedValue(["Counter","Captain","Terrace"].map((name,i) => ({
    id: name, name, role: "waiter", connected: i !== 2, status: "active", created_at: "", last_seen_at: null, revoked_at: null
  })));
  const client = new QueryClient();
  render(<QueryClientProvider client={client}><PrinterMapDialog onClose={vi.fn()} onChanged={vi.fn()} /></QueryClientProvider>);
  const route = await screen.findByRole("button", { name: /Kitchen ticket Kitchen/ });
  await act(async () => { await client.invalidateQueries(); });
  expect(hubApi.printerMap).toHaveBeenCalledTimes(1);
  fireEvent.click(route);
  expect(screen.getByRole("button", { name: /Reconnect to 192.168.0.216/ })).toBeTruthy();
  const dataTransfer = new Map<string,string>();
  const transfer = { setData: dataTransfer.set.bind(dataTransfer), getData: dataTransfer.get.bind(dataTransfer) };
  fireEvent.dragStart(screen.getByRole("button", { name: /Known printer/ }), { dataTransfer: transfer });
  fireEvent.drop(route, { dataTransfer: transfer });
  expect(hubApi.connectPrinter).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Connect printer" }));
  await waitFor(() => expect(hubApi.connectPrinter).toHaveBeenCalledWith(expect.objectContaining({
    endpoint: "192.168.0.216:9100", route: "station:kitchen", checkedAt: map.checkedAt
  })));
  expect(hubApi.testKotPrint).not.toHaveBeenCalled();
  expect(hubApi.testBillPrint).not.toHaveBeenCalled();
  await screen.findByRole("status");
  expect(hubApi.printerMap).toHaveBeenCalledTimes(2);
  client.clear();
});
