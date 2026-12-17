// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const historyEditBillMock = vi.fn();
const historyReprintBillMock = vi.fn();
const billPrintersMock = vi.fn();
const currentBusinessDaySummaryMock = vi.fn();
const rangeReportMock = vi.fn();
const rangeReportCsvMock = vi.fn();
const rangeReportTallyMock = vi.fn();
const projectionMock = vi.fn();
const modifiedBillsMock = vi.fn();
const tallyExportSettingsMock = vi.fn();
const updateTallyExportSettingsMock = vi.fn();
const backupsMock = vi.fn();
const pendingRestoreMock = vi.fn();
const createBackupMock = vi.fn();
const scheduleRestoreMock = vi.fn();
const deleteBackupMock = vi.fn();
const cancelPendingRestoreMock = vi.fn();
const restartPendingRestoreMock = vi.fn();

describe("reports history payment edit", () => {
  it("searches beyond the first item page, sorts and recovers from a download error", async () => {
    const itemSummaries = Array.from({ length: 8 }, (_, i) => ({
      menuItemId: String(i), name: `Dish ${i}`, saleGroupName: i === 7 ? "Bar" : "Food", quantity: i + 1, grossSalesPaise: 100 * i,
    }));
    currentBusinessDaySummaryMock.mockResolvedValue({ ...summary(), itemSummaries });
    const { ReportsView } = await importReportsView();
    const download = await import("../renderer/lib/download.js");
    const trigger = vi.spyOn(download, "triggerDownload").mockImplementationOnce(() => { throw new Error("Download interrupted"); })
      .mockImplementation(() => {});
    renderReportsView(ReportsView);
    const search = await screen.findByLabelText("Search item summary");
    expect(screen.queryByText("Dish 7")).toBeNull();
    fireEvent.change(search, { target: { value: "bar" } });
    expect(screen.getByText("Dish 7")).toBeTruthy();
    expect(screen.getByText("CSV includes all 8 items.")).toBeTruthy();
    fireEvent.keyDown(search, { key: "Escape" });
    fireEvent.change(screen.getByLabelText("Sort item summary"), { target: { value: "quantity" } });
    const rows = within(screen.getByRole("table", { name: "Item sales" })).getAllByRole("row");
    expect(rows[1]?.textContent).toContain("Dish 7");
    const button = screen.getByRole("button", { name: "Download item summary" });
    fireEvent.click(button);
    expect(screen.getByRole("alert").textContent).toContain("Download interrupted");
    fireEvent.click(button);
    expect(trigger).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Download interrupted")).toBeNull();
  });

  it("keeps split payments precise and rejects negative adjustments or offsetting payments", async () => {
    const report = summary();
    report.billSummaries[0]!.payments = [
      { method: "cash", amountPaise: 14, reference: null },
      { method: "cash", amountPaise: 1, reference: null },
      { method: "upi", amountPaise: 49985, reference: null },
    ];
    currentBusinessDaySummaryMock.mockResolvedValue(report);
    const { ReportsView } = await importReportsView();
    renderReportsView(ReportsView);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Master PIN"), { target: { value: "9876" } });
    const cash = screen.getByLabelText<HTMLInputElement>("History Cash amount");
    const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save" });
    expect(cash.value).toBe("0.15");
    expect(save.disabled).toBe(false);
    fireEvent.change(cash, { target: { value: "-10" } });
    fireEvent.change(screen.getByLabelText("History UPI amount"), { target: { value: "510" } });
    expect(save.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "History Full Cash" }));
    expect(save.disabled).toBe(false);
    fireEvent.change(screen.getByLabelText("History tip amount"), { target: { value: "abc" } });
    expect(save.disabled).toBe(true);
    expect(screen.queryByText(/NaN/)).toBeNull();
    fireEvent.change(screen.getByLabelText("History tip amount"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Reduce Dal Fry" }));
    expect(screen.getByText("Add at least one item to save.")).toBeTruthy();
    expect(save.disabled).toBe(true);
    expect(historyEditBillMock).not.toHaveBeenCalled();
  });

  it("lets the operator discard a blank ledger without blocking CSV", async () => {
    rangeReportMock.mockResolvedValue(rangeSummary(false, { missingDates: [], groupSummaries: [foodGroupSummary()] }));
    const { ReportsView } = await importReportsView();
    renderReportsView(ReportsView);
    fireEvent.click(await screen.findByRole("tab", { name: "Date range" }));
    fireEvent.click(await screen.findByText("Tally ledger settings"));
    const cash = await screen.findByLabelText<HTMLInputElement>("Cash ledger");
    fireEvent.change(cash, { target: { value: "   " } });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save Tally settings" }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Download CSV" }).disabled).toBe(false);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Download Tally" }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(cash.value).toBe("Cash");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Download Tally" }).disabled).toBe(false);
    expect(updateTallyExportSettingsMock).not.toHaveBeenCalled();
  });

  it("downloads the item summary from the current report", async () => {
    currentBusinessDaySummaryMock.mockResolvedValue({ ...summary(), itemSummaries: [{ menuItemId: "dish", name: "Dal Fry", saleGroupName: "Food", quantity: 2, grossSalesPaise: 40000 }] });
    const { ReportsView } = await importReportsView();
    const download = await import("../renderer/lib/download.js");
    const trigger = vi.spyOn(download, "triggerDownload").mockImplementation(() => {});
    renderReportsView(ReportsView);
    const button = await screen.findByRole("button", { name: "Download item summary" });
    fireEvent.click(button);
    expect(trigger).toHaveBeenCalledWith({ fileName: expect.stringMatching(/^item-summary-.*\.csv$/), blob: expect.any(Blob) });
  });
  it("shows a recoverable request error instead of leaving a report in its loading state", async () => {
    currentBusinessDaySummaryMock.mockRejectedValueOnce(new Error("Hub connection interrupted")).mockResolvedValue(summary());
    const { ReportsView } = await importReportsView();
    renderReportsView(ReportsView);
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", expect.stringContaining("Hub connection interrupted"));
    expect(screen.queryByText("Loading today’s report…")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Download item summary")).not.toBeNull();
    expect(screen.queryByText("Hub connection interrupted")).toBeNull();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.resetModules();
    historyEditBillMock.mockReset();
    historyReprintBillMock.mockReset();
    billPrintersMock.mockReset();
    currentBusinessDaySummaryMock.mockReset();
    rangeReportMock.mockReset();
    rangeReportCsvMock.mockReset();
    rangeReportTallyMock.mockReset();
    projectionMock.mockReset();
    modifiedBillsMock.mockReset();
    tallyExportSettingsMock.mockReset();
    updateTallyExportSettingsMock.mockReset();
    backupsMock.mockReset();
    pendingRestoreMock.mockReset();
    createBackupMock.mockReset();
    scheduleRestoreMock.mockReset();
    deleteBackupMock.mockReset();
    cancelPendingRestoreMock.mockReset();
    restartPendingRestoreMock.mockReset();
  });

  it("requires exact edited payment split and sends shared reference with history edit", async () => {
    const { ReportsView } = await importReportsView();
    historyEditBillMock.mockResolvedValue({ billId: "bill-1", revisionNumber: 2, totalPaise: 50_000, printJobIds: ["print-1"], printJobId: "print-1", modified: true });
    renderReportsView(ReportsView);

    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Master PIN"), { target: { value: "9876" } });

    const saveButton = screen.getByRole("button", { name: "Save + Print" });
    expect((saveButton as HTMLButtonElement).disabled).toBe(false);

    fireEvent.change(screen.getByLabelText("History Cash amount"), { target: { value: "200" } });
    expect(screen.getByText("₹300.00 remaining")).toBeTruthy();
    expect((saveButton as HTMLButtonElement).disabled).toBe(true);

    fireEvent.focus(screen.getByLabelText("History UPI amount"));
    expect(screen.getByLabelText<HTMLInputElement>("History UPI amount").value).toBe("300");
    expect((saveButton as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(screen.getByLabelText("History UPI amount"), { target: { value: "250" } });
    fireEvent.focus(screen.getByLabelText("History UPI amount"));
    expect(screen.getByLabelText<HTMLInputElement>("History UPI amount").value).toBe("250");
    fireEvent.click(screen.getByRole("button", { name: "Fill remaining into History upi" }));
    expect(screen.getByLabelText<HTMLInputElement>("History UPI amount").value).toBe("300");
    expect(screen.getByText("Payment exact")).toBeTruthy();
    expect((saveButton as HTMLButtonElement).disabled).toBe(false);

    fireEvent.change(screen.getByPlaceholderText("UPI ref, card slip, or owner note"), { target: { value: "UPI-7788" } });
    fireEvent.click(saveButton);
    fireEvent.click(await screen.findByRole("button", { name: /Default printer/ }));

    await waitFor(() => expect(historyEditBillMock).toHaveBeenCalled());
    expect(historyEditBillMock).toHaveBeenCalledWith(
      "bill-1",
      expect.objectContaining({
        masterApproval: { pin: "9876", reason: "Owner history edit", approvedBy: "owner" },
        saveMode: "save_print",
        payments: [
          { method: "cash", amountPaise: 20_000, reference: "UPI-7788" },
          { method: "upi", amountPaise: 30_000, reference: "UPI-7788" }
        ]
      }),
      expect.any(String),
      "default"
    );
  });

  it("surfaces failed history prints and links directly to the queue", async () => {
    historyReprintBillMock.mockResolvedValue({ printJobId: "job", processed: { printed: 0, failed: 1 } });
    const { ReportsView } = await importReportsView();
    renderReportsView(ReportsView);
    fireEvent.click(await screen.findByRole("button", { name: "Print" }));
    fireEvent.click(await screen.findByRole("button", { name: /Default printer/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("Bill #7. Printing failed.");
    expect(screen.getByRole("button", { name: "Print queue" })).toBeTruthy();
    expect(historyReprintBillMock).toHaveBeenCalledTimes(1);
  });

  it("switches the entire edited payment to any method in one click", async () => {
    const { ReportsView } = await importReportsView();
    renderReportsView(ReportsView);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    for (const method of ["UPI", "Card", "Online", "Cash"]) {
      fireEvent.click(screen.getByRole("button", { name: `History Full ${method}` }));
      for (const label of ["Cash", "UPI", "Card", "Online"]) {
        expect(screen.getByLabelText<HTMLInputElement>(`History ${label} amount`).value).toBe(label === method ? "500" : "0");
      }
    }
    expect(historyEditBillMock).not.toHaveBeenCalled();
  });

  it("saves history bill edits without opening the printer chooser", async () => {
    const { ReportsView } = await importReportsView();
    historyEditBillMock.mockResolvedValue({ billId: "bill-1", revisionNumber: 2, totalPaise: 50_000, printJobIds: [], modified: true });
    renderReportsView(ReportsView);

    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Master PIN"), { target: { value: "9876" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(historyEditBillMock).toHaveBeenCalled());
    expect(screen.queryByText("Print edited bill where?")).toBeNull();
    expect(historyEditBillMock).toHaveBeenCalledWith(
      "bill-1",
      expect.objectContaining({
        masterApproval: { pin: "9876", reason: "Owner history edit", approvedBy: "owner" },
        saveMode: "save"
      }),
      expect.any(String),
      undefined
    );
  });

  it("switches to monthly range reports, shows missing dates, and lazily loads bill history", async () => {
    const { ReportsView } = await importReportsView();
    rangeReportMock.mockResolvedValue(rangeSummary(false));
    renderReportsView(ReportsView);

    fireEvent.click(await screen.findByRole("tab", { name: "Date range" }));

    expect(await screen.findByText("Finalized business days only")).toBeTruthy();
    expect(await screen.findByText("Some selected dates have no finalized report.")).toBeTruthy();
    expect(screen.getByText("Missing: 2026-05-02")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Download CSV" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Download Tally" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Daily breakdown")).toBeTruthy();
    expect(screen.getByText("Bill history is collapsed for performance.")).toBeTruthy();

    rangeReportMock.mockResolvedValue(rangeSummary(true));
    fireEvent.click(screen.getByRole("button", { name: "Load bill history" }));

    await waitFor(() => expect(rangeReportMock).toHaveBeenCalledWith(expect.any(String), expect.any(String), true));
  });

  it("allows a range to end on a closed day after the last finalized report", async () => {
    const { ReportsView } = await importReportsView();
    const { hubApi } = await import("../renderer/hub-api.js");
    vi.mocked(hubApi.dailyReports).mockResolvedValue(rangeSummary(false).availableDays);
    rangeReportMock.mockResolvedValue(rangeSummary(false, { missingDates: [] }));
    renderReportsView(ReportsView);
    fireEvent.click(await screen.findByRole("tab", { name: "Date range" }));
    const end = await screen.findByLabelText<HTMLInputElement>("To");
    await waitFor(() => expect(end.value).toBe("2026-05-01"));
    await waitFor(() => expect(end.max).toBe("2026-05-19"));
    fireEvent.change(end, { target: { value: "2026-05-08" } });
    fireEvent.click(await screen.findByRole("button", { name: "Apply" }));
    await waitFor(() => expect(rangeReportMock).toHaveBeenCalledWith("2026-05-01", "2026-05-08", false));
  });

  it("previews percentage and rupee adjustments separately from recorded exports", async () => {
    const { ReportsView } = await importReportsView();
    const food = foodGroupSummary();
    rangeReportMock.mockResolvedValue(rangeSummary(false, {
      missingDates: [], groupSummaries: [food, { ...food, saleGroupId: "beer", kind: "alcohol", name: "Beer" }]
    }));
    projectionMock.mockRejectedValue(new Error("Sales changed. Refresh the report."));
    renderReportsView(ReportsView);
    fireEvent.click(await screen.findByRole("tab", { name: "Date range" }));
    fireEvent.click(await screen.findByRole("button", { name: "Adjust sales" }));
    const preview = within(screen.getByRole("region", { name: "Sales adjustment" }));
    expect(preview.getByText("₹550.00")).toBeTruthy();
    expect(preview.getByText("₹220.00")).toBeTruthy();
    expect(preview.getByText("₹330.00")).toBeTruthy();
    fireEvent.change(preview.getByLabelText("Sales change"), { target: { value: "decrease" } });
    fireEvent.change(preview.getByLabelText("Adjust by"), { target: { value: "rupees" } });
    const input = preview.getByLabelText("Change (₹)");
    const submit = preview.getByRole<HTMLButtonElement>("button", { name: "Download comparison CSV" });
    fireEvent.change(input, { target: { value: "501" } });
    expect(submit.disabled).toBe(true);
    fireEvent.change(input, { target: { value: "75.15" } });
    expect(preview.getByText("₹424.85")).toBeTruthy();
    fireEvent.click(submit);
    expect(await preview.findByRole("alert")).toHaveProperty("textContent", "Sales changed. Refresh the report.");
    expect(projectionMock).toHaveBeenCalledWith("2026-05-01", "2026-05-03", 50000, 42485);
    expect(rangeReportCsvMock).not.toHaveBeenCalled();
    expect(rangeReportTallyMock).not.toHaveBeenCalled();
    rangeReportCsvMock.mockRejectedValueOnce(new Error("Recorded export unavailable."));
    fireEvent.click(preview.getByRole("button", { name: "Download recorded CSV" }));
    expect(await preview.findByText("Recorded export unavailable.")).toBeTruthy();
    expect(rangeReportCsvMock).toHaveBeenCalledWith("2026-05-01", "2026-05-03");
    expect(projectionMock).toHaveBeenCalledTimes(1);
    fireEvent.click(preview.getByRole("button", { name: "Back to reports" }));
    expect(screen.getByRole("button", { name: "Download Tally" })).toBeTruthy();
  });

  it("shows skipped dates and downloads CSV and Tally across a closed day", async () => {
    const originalCreateObjectUrl = URL.createObjectURL;
    const originalRevokeObjectUrl = URL.revokeObjectURL;
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:report-export") });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    rangeReportMock.mockResolvedValue(rangeSummary(false, { missingDates: [], skippedDates: ["2026-05-02"], groupSummaries: [foodGroupSummary()] }));
    rangeReportCsvMock.mockResolvedValue(downloadedFile("gaurav-pos-report-2026-05-01-to-2026-05-03.zip"));
    rangeReportTallyMock.mockResolvedValue(downloadedFile("tally-vouchers-2026-05-01-to-2026-05-03.xml"));

    const { ReportsView } = await importReportsView();
    renderReportsView(ReportsView);

    fireEvent.click(await screen.findByRole("tab", { name: "Date range" }));

    const csvButton = await screen.findByRole("button", { name: "Download CSV" });
    const tallyButton = await screen.findByRole("button", { name: "Download Tally" });
    expect(screen.getByText(/Skipped dates with no recorded POS activity .*2026-05-02/)).toBeTruthy();
    expect((csvButton as HTMLButtonElement).disabled).toBe(false);
    expect((tallyButton as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(csvButton);
    await waitFor(() => expect(rangeReportCsvMock).toHaveBeenCalledWith(expect.any(String), expect.any(String)));

    fireEvent.click(tallyButton);
    await waitFor(() => expect(rangeReportTallyMock).toHaveBeenCalledWith(expect.any(String), expect.any(String)));

    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: originalCreateObjectUrl });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: originalRevokeObjectUrl });
  });

  it("saves Tally ledger settings from the range report", async () => {
    rangeReportMock.mockResolvedValue(rangeSummary(false, { missingDates: [], groupSummaries: [foodGroupSummary()] }));
    updateTallyExportSettingsMock.mockImplementation(async (payload: unknown) => payload);

    const { ReportsView } = await importReportsView();
    renderReportsView(ReportsView);

    fireEvent.click(await screen.findByRole("tab", { name: "Date range" }));
    fireEvent.click(await screen.findByText("Tally ledger settings"));
    fireEvent.change(await screen.findByLabelText("Cash ledger"), { target: { value: "Main Cash" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Tally settings" }));

    await waitFor(() => expect(updateTallyExportSettingsMock).toHaveBeenCalledWith(expect.objectContaining({
      cashLedgerName: "Main Cash",
      saleLedgerNames: expect.objectContaining({ "sg-food": "Sales - Food" }),
    })));
  });

  it("blocks Tally download until edited ledger settings are saved", async () => {
    rangeReportMock.mockResolvedValue(rangeSummary(false, { missingDates: [], groupSummaries: [foodGroupSummary()] }));
    updateTallyExportSettingsMock.mockImplementation(async (payload: unknown) => payload);

    const { ReportsView } = await importReportsView();
    renderReportsView(ReportsView);

    fireEvent.click(await screen.findByRole("tab", { name: "Date range" }));
    const csvButton = await screen.findByRole("button", { name: "Download CSV" });
    const tallyButton = await screen.findByRole("button", { name: "Download Tally" });

    fireEvent.click(await screen.findByText("Tally ledger settings"));
    fireEvent.change(await screen.findByLabelText("Cash ledger"), { target: { value: "Main Cash" } });

    expect(screen.getByText("Save Tally settings before Tally export.")).toBeTruthy();
    expect((csvButton as HTMLButtonElement).disabled).toBe(false);
    expect((tallyButton as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(csvButton);
    await waitFor(() => expect(rangeReportCsvMock).toHaveBeenCalledWith(expect.any(String), expect.any(String)));
    expect(rangeReportTallyMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Save Tally settings" }));
    await waitFor(() => expect(updateTallyExportSettingsMock).toHaveBeenCalled());
    await waitFor(() => expect((tallyButton as HTMLButtonElement).disabled).toBe(false));
  });

  it("opens modified bill audit with Master PIN and searches exact bill identifiers", async () => {
    const approval = { pin: "9876", reason: "View modified bills", approvedBy: "owner" };
    const requestManagerApproval = vi.fn().mockResolvedValue(approval);
    modifiedBillsMock.mockResolvedValue(modifiedBillsReport());

    const { ReportsView } = await importReportsView();
    renderReportsView(ReportsView, { requestManagerApproval });

    fireEvent.click(await screen.findByRole("tab", { name: "Modified bills" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open audit" }));

    await waitFor(() => expect(modifiedBillsMock).toHaveBeenCalledWith({
      from: "2026-05-20",
      to: "2026-05-20",
      masterApproval: approval
    }));
    expect(screen.getByText("#7")).toBeTruthy();
    expect(screen.getByText("Local Admin")).toBeTruthy();
    expect(screen.getAllByText("+₹180.00").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    const diff = document.querySelector(".audit-diff-table")!;
    expect(diff.textContent).toContain("Dal Fry");
    expect(diff.querySelector(".changed-value")?.textContent).toBe("2");
    expect(screen.getByText("bill-1").closest("footer")).toBeTruthy();
    expect(screen.getByText("order-1").closest("footer")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Exact search"), { target: { value: "order-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));

    await waitFor(() => expect(modifiedBillsMock).toHaveBeenLastCalledWith({
      from: "2026-05-20",
      to: "2026-05-20",
      exactSearch: "order-1",
      masterApproval: approval
    }));
  });

  it("does not show cached modified bill rows after locking the owner audit", async () => {
    let resolveSecondSearch!: (value: ReturnType<typeof modifiedBillsReport>) => void;
    const approval = { pin: "9876", reason: "View modified bills", approvedBy: "owner" };
    const requestManagerApproval = vi.fn().mockResolvedValue(approval);
    modifiedBillsMock
      .mockResolvedValueOnce(modifiedBillsReport())
      .mockReturnValueOnce(new Promise((resolve) => {
        resolveSecondSearch = resolve;
      }));

    const { ReportsView } = await importReportsView();
    renderReportsView(ReportsView, { requestManagerApproval });

    fireEvent.click(await screen.findByRole("tab", { name: "Modified bills" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open audit" }));
    expect(await screen.findByText("#7")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Lock" }));
    expect(screen.queryByText("#7")).toBeNull();

    fireEvent.click(await screen.findByRole("button", { name: "Open audit" }));
    await waitFor(() => expect(modifiedBillsMock).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("#7")).toBeNull();

    resolveSecondSearch({ ...modifiedBillsReport(), rows: [] });
  });

  it("waits for the active business date before opening modified bill audit", async () => {
    let resolveSummary!: (value: ReturnType<typeof summary>) => void;
    const approval = { pin: "9876", reason: "View modified bills", approvedBy: "owner" };
    const requestManagerApproval = vi.fn().mockResolvedValue(approval);
    currentBusinessDaySummaryMock.mockReturnValueOnce(new Promise((resolve) => {
      resolveSummary = resolve;
    }));
    modifiedBillsMock.mockResolvedValue({ from: "2026-05-20", to: "2026-05-20", rows: [] });

    const { ReportsView } = await importReportsView();
    renderReportsView(ReportsView, { requestManagerApproval });

    fireEvent.click(await screen.findByRole("tab", { name: "Modified bills" }));
    expect(await screen.findByText("Loading business day")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open audit" })).toBeNull();
    expect(modifiedBillsMock).not.toHaveBeenCalled();

    resolveSummary(summary());

    fireEvent.click(await screen.findByRole("button", { name: "Open audit" }));
    await waitFor(() => expect(modifiedBillsMock).toHaveBeenLastCalledWith({
      from: "2026-05-20",
      to: "2026-05-20",
      masterApproval: approval
    }));
  });

  it("clears modified bill audit cache when leaving the tab", async () => {
    let resolveSecondSearch!: (value: ReturnType<typeof modifiedBillsReport>) => void;
    const approval = { pin: "9876", reason: "View modified bills", approvedBy: "owner" };
    const requestManagerApproval = vi.fn().mockResolvedValue(approval);
    modifiedBillsMock
      .mockResolvedValueOnce(modifiedBillsReport())
      .mockReturnValueOnce(new Promise((resolve) => {
        resolveSecondSearch = resolve;
      }));

    const { ReportsView } = await importReportsView();
    renderReportsView(ReportsView, { requestManagerApproval });

    fireEvent.click(await screen.findByRole("tab", { name: "Modified bills" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open audit" }));
    expect(await screen.findByText("Local Admin")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Daily" }));
    expect(screen.queryByText("Local Admin")).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "Modified bills" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open audit" }));
    await waitFor(() => expect(modifiedBillsMock).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("Local Admin")).toBeNull();

    resolveSecondSearch({ ...modifiedBillsReport(), rows: [] });
  });

  it("creates manual backups and guards restore and delete with filename confirmation", async () => {
    const backup = manualBackup();
    const approval = { pin: "9876", reason: "Backup action", approvedBy: "owner" };
    const requestManagerApproval = vi.fn().mockResolvedValue(approval);
    backupsMock.mockResolvedValue([backup]);
    pendingRestoreMock.mockResolvedValue(null);
    createBackupMock.mockResolvedValue({ ...backup, label: "Before tax change" });
    scheduleRestoreMock.mockResolvedValue({ scheduled: true, restartRequired: true, restartNow: false, backup });
    deleteBackupMock.mockResolvedValue({ deleted: true, fileName: backup.fileName });

    const { ReportsView } = await importReportsView();
    renderReportsView(ReportsView, { requestManagerApproval });

    fireEvent.click(await screen.findByRole("tab", { name: "Backups" }));
    expect(await screen.findByText("Before festival menu")).toBeTruthy();
    expect(screen.getByText(backup.fileName)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Backup name"), { target: { value: "Before tax change" } });
    fireEvent.click(screen.getByRole("button", { name: /Create backup/ }));
    await waitFor(() => expect(createBackupMock).toHaveBeenCalledWith("Before tax change"));

    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    const scheduleButton = screen.getByRole("button", { name: "Schedule restore" });
    expect((scheduleButton as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Filename confirmation"), { target: { value: backup.fileName } });
    expect((scheduleButton as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(scheduleButton);

    await waitFor(() => expect(scheduleRestoreMock).toHaveBeenCalledWith({
      fileName: backup.fileName,
      confirmationText: backup.fileName,
      restartNow: false,
      masterApproval: approval,
    }));
    expect(requestManagerApproval).toHaveBeenCalledWith(expect.objectContaining({
      pinLabel: "Master PIN",
      approvedBy: "owner",
      danger: true,
    }));

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    const deleteButton = screen.getByRole("button", { name: "Delete backup" });
    expect((deleteButton as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Filename confirmation"), { target: { value: backup.fileName } });
    expect((deleteButton as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(deleteButton);

    await waitFor(() => expect(deleteBackupMock).toHaveBeenCalledWith(backup.fileName, {
      confirmationText: backup.fileName,
      masterApproval: approval,
    }));
  });

  it("shows pending restore banner and handles restart and cancel approvals", async () => {
    const backup = manualBackup();
    const secondBackup = manualBackup({
      fileName: "after-tax-change-2026-05-20T11-00-00-000Z.sqlite",
      label: "After tax change",
    });
    const approval = { pin: "9876", reason: "Pending restore", approvedBy: "owner" };
    const requestManagerApproval = vi.fn().mockResolvedValue(approval);
    backupsMock.mockResolvedValue([backup, secondBackup]);
    pendingRestoreMock.mockResolvedValue({ requestedAt: "2026-05-20T10:00:00.000Z", backup });
    restartPendingRestoreMock.mockResolvedValue({ restarting: true, pendingRestore: { requestedAt: "2026-05-20T10:00:00.000Z", backup } });
    cancelPendingRestoreMock.mockResolvedValue({ canceled: true });

    const { ReportsView } = await importReportsView();
    renderReportsView(ReportsView, { requestManagerApproval });

    fireEvent.click(await screen.findByRole("tab", { name: "Backups" }));
    expect(await screen.findByText(/Restore pending: Before festival menu/)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Restore" }).every((button) => (button as HTMLButtonElement).disabled)).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Restart Hub now" }));
    await waitFor(() => expect(restartPendingRestoreMock).toHaveBeenCalledWith(approval));

    fireEvent.click(screen.getByRole("button", { name: "Cancel pending restore" }));
    await waitFor(() => expect(cancelPendingRestoreMock).toHaveBeenCalledWith(approval));
  });
});

async function importReportsView() {
  billPrintersMock.mockResolvedValue({
    default: { label: "Main bill printer", printerMode: "system", printerName: "EPSON", printerPort: 9100, configured: true },
    alternate: { label: "Second bill printer", printerMode: "system", printerPort: 9100, configured: false }
  });
  if (!backupsMock.getMockImplementation()) backupsMock.mockResolvedValue([]);
  if (!pendingRestoreMock.getMockImplementation()) pendingRestoreMock.mockResolvedValue(null);
  if (!currentBusinessDaySummaryMock.getMockImplementation()) currentBusinessDaySummaryMock.mockResolvedValue(summary());
  if (!rangeReportCsvMock.getMockImplementation()) rangeReportCsvMock.mockResolvedValue(downloadedFile("range-report.zip"));
  if (!rangeReportTallyMock.getMockImplementation()) rangeReportTallyMock.mockResolvedValue(downloadedFile("range-report.xml"));
  if (!tallyExportSettingsMock.getMockImplementation()) tallyExportSettingsMock.mockResolvedValue(tallySettings());
  if (!updateTallyExportSettingsMock.getMockImplementation()) updateTallyExportSettingsMock.mockImplementation(async (payload: unknown) => payload);
  vi.doMock("../renderer/hub-api.js", () => ({
    hubApi: {
      currentBusinessDaySummary: currentBusinessDaySummaryMock,
      dailyReports: vi.fn().mockResolvedValue([]),
      dailyReport: vi.fn(),
      rangeReport: rangeReportMock,
      rangeReportCsv: rangeReportCsvMock,
      rangeReportTally: rangeReportTallyMock,
      rangeReportProjection: projectionMock,
      modifiedBills: modifiedBillsMock,
      tallyExportSettings: tallyExportSettingsMock,
      updateTallyExportSettings: updateTallyExportSettingsMock,
      alcoholStockMovements: vi.fn().mockResolvedValue([]),
      bootstrap: vi.fn().mockResolvedValue({ menuItems: [], setup: { masterPinConfigured: true } }),
      backups: backupsMock,
      pendingRestore: pendingRestoreMock,
      createBackup: createBackupMock,
      scheduleRestore: scheduleRestoreMock,
      deleteBackup: deleteBackupMock,
      cancelPendingRestore: cancelPendingRestoreMock,
      restartPendingRestore: restartPendingRestoreMock,
      historyEditBill: historyEditBillMock,
      historyReprintBill: historyReprintBillMock,
      billPrinters: billPrintersMock
    }
  }));
  return import("../renderer/components/reports/reports-view.js");
}

function rangeSummary(includeBills: boolean, overrides: Record<string, unknown> = {}) {
  return {
    range: { from: "2026-05-01", to: "2026-05-03" },
    availableDays: [
      {
        pos_day_id: "day-1",
        business_date: "2026-05-01",
        status: "finalized",
        bill_count: 1,
        gross_sales_paise: 50_000,
        discount_paise: 0,
        tip_paise: 0,
        final_sales_paise: 50_000,
        cash_payments_paise: 50_000,
        upi_payments_paise: 0,
        card_payments_paise: 0,
        online_payments_paise: 0,
        total_payments_paise: 50_000,
        finalized_at: "2026-05-01T19:00:00.000Z"
      }
    ],
    skippedDates: [],
    missingDates: ["2026-05-02"],
    unfinalizedDates: [],
    openOrders: 0,
    billedOrders: 0,
    paidBills: 1,
    unpaidBills: 0,
    cancelledOrders: 0,
    billCount: 1,
    grossSalesPaise: 50_000,
    discountPaise: 0,
    tipPaise: 0,
    finalSalesPaise: 50_000,
    cashPaymentsPaise: 50_000,
    upiPaymentsPaise: 0,
    cardPaymentsPaise: 0,
    onlinePaymentsPaise: 0,
    totalPaymentsPaise: 50_000,
    nonCashPaymentsPaise: 0,
    itemSummaries: [],
    groupSummaries: [],
    ...(includeBills ? { billSummaries: summary().billSummaries } : {}),
    ...overrides,
  };
}

function foodGroupSummary() {
  return {
    saleGroupId: "sg-food",
    name: "Food",
    kind: "food",
    quantity: 1,
    grossSalesPaise: 50_000,
    taxPaise: 0,
    finalSalesPaise: 50_000,
    ncQuantity: 0,
    ncGrossSalesPaise: 0,
  };
}

function tallySettings() {
  return {
    voucherTypeName: "Sales",
    cashLedgerName: "Cash",
    upiLedgerName: "UPI",
    cardLedgerName: "Card",
    onlineLedgerName: "Online",
    discountLedgerName: "Discounts Given",
    tipLedgerName: "Tips Received",
    saleLedgerNames: {},
  };
}

function downloadedFile(fileName: string) {
  return { blob: new Blob(["ok"]), fileName };
}

function modifiedBillsReport() {
  return {
    from: "2026-05-20",
    to: "2026-05-20",
    rows: [
      {
        id: "audit-1",
        billId: "bill-1",
        billNumber: 7,
        orderId: "order-1",
        businessDate: "2026-05-20",
        tableName: "T1",
        changeType: "history_edit",
        fromRevisionNumber: 1,
        toRevisionNumber: 2,
        reason: "Owner history edit",
        approvalType: "master",
        approvedBy: "owner",
        actor: { deviceId: "device-local-admin", name: "Local Admin", role: "admin" },
        before: {
          status: "paid",
          revisionNumber: 1,
          subtotalPaise: 18_000,
          taxPaise: 0,
          totalPaise: 18_000,
          discountPaise: 0,
          tipPaise: 0,
          finalTotalPaise: 18_000,
          items: [{ orderItemId: "item-1", menuItemId: "item-dal-fry", menuItemVariantId: null, name: "Dal Fry", quantity: 1, unitPricePaise: 18_000, lineTotalPaise: 18_000 }],
          payments: [{ method: "cash", amountPaise: 18_000, reference: null }]
        },
        after: {
          status: "paid",
          revisionNumber: 2,
          subtotalPaise: 36_000,
          taxPaise: 0,
          totalPaise: 36_000,
          discountPaise: 0,
          tipPaise: 0,
          finalTotalPaise: 36_000,
          items: [{ orderItemId: "item-1", menuItemId: "item-dal-fry", menuItemVariantId: null, name: "Dal Fry", quantity: 2, unitPricePaise: 18_000, lineTotalPaise: 36_000 }],
          payments: [{ method: "upi", amountPaise: 36_000, reference: "UPI-edited" }]
        },
        changes: [
          { kind: "item_quantity", label: "Dal Fry", before: "1", after: "2" },
          { kind: "final_total", label: "Final total", before: "18000", after: "36000" }
        ],
        createdAt: "2026-05-20T10:00:00.000Z"
      }
    ]
  };
}

function renderReportsView(
  ReportsView: typeof import("../renderer/components/reports/reports-view.js").ReportsView,
  options: { requestManagerApproval?: ReturnType<typeof vi.fn> } = {}
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ReportsView requestManagerApproval={options.requestManagerApproval ?? vi.fn()} />
    </QueryClientProvider>
  );
}

function manualBackup(overrides: Partial<ReturnType<typeof manualBackupShape>> = {}) {
  return { ...manualBackupShape(), ...overrides };
}

function manualBackupShape() {
  return {
    fileName: "before-festival-menu-2026-05-20T10-00-00-000Z.sqlite",
    path: "/tmp/backups/before-festival-menu-2026-05-20T10-00-00-000Z.sqlite",
    label: "Before festival menu",
    kind: "manual" as const,
    sizeBytes: 1024 * 512,
    createdAt: "2026-05-20T10:00:00.000Z",
  };
}

function summary() {
  return {
    businessDay: { id: "day-1", business_date: "2026-05-20", period_start_at: "", period_end_at: "", status: "active" },
    billCount: 1,
    orderCount: 1,
    cancelledOrders: 0,
    grossSalesPaise: 50_000,
    taxPaise: 0,
    discountPaise: 0,
    tipPaise: 0,
    finalSalesPaise: 50_000,
    cashPaymentsPaise: 50_000,
    upiPaymentsPaise: 0,
    cardPaymentsPaise: 0,
    onlinePaymentsPaise: 0,
    totalPaymentsPaise: 50_000,
    nonCashPaymentsPaise: 0,
    billSummaries: [
      {
        billId: "bill-1",
        billNumber: 7,
        orderId: "order-1",
        tableName: "T1",
        status: "paid",
        subtotalPaise: 50_000,
        taxPaise: 0,
        totalPaise: 50_000,
        discountPaise: 0,
        tipPaise: 0,
        finalTotalPaise: 50_000,
        paidPaise: 50_000,
        settledAt: "2026-05-20T10:00:00.000Z",
        payments: [{ method: "cash", amountPaise: 50_000, reference: null }],
        items: [
          {
            orderItemId: "order-item-1",
            menuItemId: "item-1",
            menuItemVariantId: null,
            saleGroupId: "sg-food",
            productionUnitId: "unit-kitchen",
            name: "Dal Fry",
            quantity: 1,
            unitPricePaise: 50_000,
            lineTotalPaise: 50_000
          }
        ],
        isNc: false,
        revisionNumber: 1,
        modified: false
      }
    ],
    itemSummaries: [],
    groupSummaries: []
  };
}
