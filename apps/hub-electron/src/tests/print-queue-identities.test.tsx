// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AdvancedView } from "../renderer/components/advanced/advanced-view.js";
import { hubApi, type Bootstrap } from "../renderer/hub-api.js";
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); });
it("identifies bills and kitchen tickets with a graceful fallback for older hub jobs", () => {
  localStorage.setItem("hub-advanced-section", "print-queue");
  const job = { status: "printed", attempts: 1, created_at: "2026-11-04T10:00:00Z", target_id: "target" };
  const bootstrap = { setup: {}, syncStatus: {}, printJobs: [
    { ...job, id: "bill", target_type: "BILL", bill_number: 42, table_name: "T2" },
    { ...job, id: "kot", target_type: "KOT", ticket_sequence: 14, table_name: "R5" },
    { ...job, id: "old", target_type: "BILL", printer_name: "Old printer" },
  ] } as unknown as Bootstrap;
  render(<QueryClientProvider client={new QueryClient()}><AdvancedView bootstrap={bootstrap} setNotice={vi.fn()} requestManagerApproval={vi.fn()} onLocked={vi.fn()} /></QueryClientProvider>);
  expect(screen.getByText("BILL #42 · T2")).toBeTruthy();
  expect(screen.getByText("KOT #14 · R5")).toBeTruthy();
  expect(screen.getByText("· Old printer").closest("strong")?.textContent).toBe("BILL · Old printer");
});

function renderRecentJobs(printQueue?: Bootstrap["printQueue"]) {
  localStorage.setItem("hub-advanced-section", "print-queue");
  const common = { target_id: "target", attempts: 1, created_at: "2026-11-04T10:00:00Z", updated_at: "2026-11-04T10:01:00.000Z", printer_port: 9100 };
  const bootstrap: Bootstrap = {
    currentBusinessDay: { id: "day", business_date: "2026-11-04", period_start_at: "", period_end_at: "", status: "active" },
    tables: [], floors: [], menuItems: [], saleGroups: [],
    setup: { printerOutputMode: "live" },
    printQueue,
    syncStatus: {},
    productionUnits: [{ id: "kitchen", name: "Kitchen", active: true, printer_host: "192.168.0.70", printer_port: 9100 }],
    printJobs: [
      { ...common, id: "one", target_type: "KOT", ticket_sequence: 14, production_unit_id: "kitchen", printer_host: "192.168.0.24", attempts: 5, status: "failed", last_error: "Connection refused" },
      { ...common, id: "two", target_type: "BILL", bill_number: 42, printer_host: "192.168.0.25", status: "printed" },
      { ...common, id: "three", target_type: "BILL", bill_number: 43, printer_host: "192.168.0.25", status: "pending" },
    ],
  };
  render(<QueryClientProvider client={new QueryClient()}><AdvancedView bootstrap={bootstrap} setNotice={vi.fn()} requestManagerApproval={vi.fn()} onLocked={vi.fn()} /></QueryClientProvider>);
}

it("brings older interruptions into view and confirms before marking one handled", async () => {
  const job = { id: "old", target_id: "target", target_type: "BILL", bill_number: 12, status: "interrupted",
    attempts: 1, created_at: "2026-11-03T10:00:00Z", updated_at: "2026-11-03T10:01:00.000Z" };
  const list = vi.spyOn(hubApi, "queuedPrintJobs").mockResolvedValueOnce([{ ...job, bill_number: 13 }]).mockResolvedValueOnce([job]);
  const resolve = vi.spyOn(hubApi, "resolvePrintJob").mockResolvedValue({ id: job.id });
  const print = vi.spyOn(hubApi, "recoverPrintJob");
  renderRecentJobs({ failed: 51, active: 1, pending: 1 });
  expect(await screen.findByText("BILL #13")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  fireEvent.click(await screen.findByRole("button", { name: "Mark BILL #12 handled" }));
  expect(list).toHaveBeenLastCalledWith("failed", 50, 50);
  expect(resolve).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Mark handled" }));
  await waitFor(() => expect(resolve).toHaveBeenCalledWith(job.id, job.updated_at));
  expect(print).not.toHaveBeenCalled();
});

it("sends only the reviewed ticket to its new station address after explicit confirmation", async () => {
  const recover = vi.spyOn(hubApi, "recoverPrintJob").mockResolvedValue({ printed: 1, failed: 0, skipped: false });
  renderRecentJobs();
  const openReview = () => fireEvent.click(screen.getByRole("button", { name: "Review retry for KOT #14" }));
  openReview();
  const review = within(screen.getByRole("dialog"));
  expect(review.getByText("192.168.0.24:9100")).toBeTruthy();
  expect(review.getByText("192.168.0.70:9100")).toBeTruthy();
  fireEvent.click(review.getByRole("button", { name: "Cancel" }));
  expect(recover).not.toHaveBeenCalled();
  openReview();
  fireEvent.click(screen.getByRole("button", { name: "Print this job" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(recover).toHaveBeenCalledTimes(1);
  expect(recover).toHaveBeenCalledWith("one", { destination: "192.168.0.70:9100", updatedAt: "2026-11-04T10:01:00.000Z" });
});

it("filters recent jobs by status and their original printer address without processing them", () => {
  renderRecentJobs();
  expect(screen.getByText("Kitchen · 192.168.0.24:9100")).toBeTruthy();
  expect(screen.getByText(/Station changed to 192.168.0.70/)).toBeTruthy();
  expect(screen.getByText(/Retry limit reached/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "In queue 1" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Failed 1" }));
  expect(screen.queryByText("BILL #42")).toBeNull();
  expect(screen.getByText("Connection refused")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Search recent print jobs"), { target: { value: "192.168.0.25" } });
  expect(screen.getByText("No recent jobs match")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Recent 3" }));
  expect(screen.getByText("BILL #42")).toBeTruthy();
  expect(screen.getByText("BILL #43")).toBeTruthy();
  expect(screen.queryByText("KOT #14")).toBeNull();
});
