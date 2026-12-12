// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AlertDialog } from "../renderer/components/ui/alert-dialog.js";
import { ConfirmationDialog } from "../renderer/components/ui/confirmation-dialog.js";
import { CsvImportBox } from "../renderer/components/ui/csv-import-box.js";
import { DataRow } from "../renderer/components/ui/data-row.js";
import { Metric } from "../renderer/components/ui/metric.js";
import { QtyCluster } from "../renderer/components/ui/qty-cluster.js";
import { Segmented } from "../renderer/components/ui/segmented.js";
import { Textarea } from "../renderer/components/ui/textarea.js";
import { ManagerApprovalModal, useManagerApproval } from "../renderer/hooks/use-manager-approval.js";

afterEach(cleanup);

it("focuses the safe action, describes the consequence and prevents dismissal while saving", async () => {
  const props = {
    open: true, danger: true, title: "Delete record?", message: "This removes the record.",
    confirmLabel: "Delete", onCancel: vi.fn(), onConfirm: vi.fn(),
  };
  const { rerender } = render(<ConfirmationDialog {...props} />);
  const dialog = screen.getByRole("dialog", { name: props.title, description: props.message });
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" })));
  rerender(<ConfirmationDialog {...props} busy />);
  expect(dialog.getAttribute("aria-busy")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(props.onCancel).not.toHaveBeenCalled();
  expect(props.onConfirm).not.toHaveBeenCalled();
  rerender(<ConfirmationDialog {...props} />);
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(props.onCancel).toHaveBeenCalledOnce();
});

it("returns focus to the print queue action after cancelling a handled-job alert", async () => {
  function Example() {
    const [open, setOpen] = useState(false);
    return <>
      <button onClick={() => setOpen(true)}>Review job</button>
      {open && <AlertDialog open title="Mark handled?" description="Check the paper copy first."
        confirm="Mark handled" onConfirm={vi.fn()} onOpenChange={setOpen} />}
    </>;
  }
  render(<Example />);
  const origin = screen.getByRole("button", { name: "Review job" });
  origin.focus();
  fireEvent.click(origin);
  const cancel = await screen.findByRole("button", { name: "Cancel" });
  expect(document.activeElement).toBe(cancel);
  fireEvent.click(cancel);
  await waitFor(() => expect(document.activeElement).toBe(origin));
});

it("keeps an approval in progress when another action fires and cancels it on unmount", async () => {
  const { result, unmount } = renderHook(useManagerApproval);
  const firstCancelled = vi.fn();
  const secondCancelled = vi.fn();
  act(() => {
    void result.current.request({ title: "First" }).catch(firstCancelled);
    void result.current.request({ title: "Second" }).catch(secondCancelled);
  });
  await waitFor(() => expect(secondCancelled).toHaveBeenCalledOnce());
  expect(result.current.state.title).toBe("First");
  expect(firstCancelled).not.toHaveBeenCalled();
  unmount();
  await waitFor(() => expect(firstCancelled).toHaveBeenCalledOnce());
});

it("keeps PIN help out of the label and preserves the audit reason when an optional edit is cleared", async () => {
  const approved = vi.fn();
  function Example() {
    const approval = useManagerApproval();
    return <>
      <button onClick={() => void approval.request({
        title: "Save payment QR", defaultReason: "Update shared QR", requireReason: false,
        pinLabel: "Master PIN", approvedBy: "owner",
      }).then(approved)}>Save</button>
      <ManagerApprovalModal state={approval.state} setState={approval.setState} />
    </>;
  }
  render(<Example />);
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  const pin = await screen.findByLabelText("Master PIN");
  expect(document.activeElement).toBe(pin);
  expect(document.getElementById(pin.getAttribute("aria-describedby")!)?.textContent).toContain("4 to 32");
  const approve = screen.getByRole("button", { name: "Approve" });
  fireEvent.change(pin, { target: { value: " 123 " } });
  expect(approve).toHaveProperty("disabled", true);
  fireEvent.change(pin, { target: { value: " 1234 " } });
  fireEvent.click(screen.getByText("Update shared QR"));
  const reason = screen.getByLabelText("Reason");
  fireEvent.change(reason, { target: { value: "x" } });
  expect(approve).toHaveProperty("disabled", true);
  fireEvent.change(reason, { target: { value: " " } });
  fireEvent.click(approve);
  await waitFor(() => expect(approved).toHaveBeenCalledWith({ pin: "1234", reason: "Update shared QR", approvedBy: "owner" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

const csvProps = {
  title: "Dishes", templateName: "dishes.csv", templateCsv: "name,price", busy: false,
  result: { created: 3, updated: 0, failed: 0, errors: [], ids: [] },
};

it("hides old results, handles file read failures and accepts the same CSV on retry", async () => {
  const onImport = vi.fn();
  render(<CsvImportBox {...csvProps} onImport={onImport} />);
  const input = screen.getByLabelText("Choose CSV for Dishes");
  const arrayBuffer = vi.fn().mockRejectedValueOnce(new Error("Unavailable")).mockResolvedValue(new TextEncoder().encode("name,price").buffer);
  const file = Object.assign(new File([], "dishes.csv"), { arrayBuffer });
  expect(screen.getByText(/3 added/)).toBeTruthy();
  fireEvent.change(input, { target: { files: [file] } });
  expect(input).toHaveProperty("disabled", true);
  expect(screen.queryByText(/3 added/)).toBeNull();
  expect((await screen.findByRole("alert")).textContent).toContain("read the file");
  expect(onImport).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { files: [file] } });
  await waitFor(() => expect(onImport).toHaveBeenCalledWith("name,price"));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByText(/3 added/)).toBeNull();
});

it("rejects an empty file and exposes every row error without rendering the whole file", async () => {
  const onImport = vi.fn();
  const { rerender } = render(<CsvImportBox {...csvProps} onImport={onImport} />);
  const input = screen.getByLabelText("Choose CSV for Dishes");
  const file = Object.assign(new File([], "dishes.csv"), { arrayBuffer: async () => new ArrayBuffer(0) });
  fireEvent.change(input, { target: { files: [file] } });
  expect((await screen.findByRole("alert")).textContent).toContain("empty");
  expect(onImport).not.toHaveBeenCalled();
  file.arrayBuffer = async () => new TextEncoder().encode("name,price").buffer;
  fireEvent.change(input, { target: { files: [file] } });
  await waitFor(() => expect(onImport).toHaveBeenCalledOnce());
  const errors = Array.from({ length: 6 }, (_, index) => ({ row: index + 2, message: "Price missing" }));
  rerender(<CsvImportBox {...csvProps} result={{ ...csvProps.result, failed: 6, errors }} onImport={onImport} />);
  expect(screen.getAllByRole("listitem")).toHaveLength(5);
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByText("Row 7")).toBeTruthy();
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Previous" }));
  expect(screen.getByText("Row 2")).toBeTruthy();
});

it("moves the keyboard focus and selection together in segmented filters", () => {
  function Example() {
    const [value, setValue] = useState("all");
    return <Segmented value={value} onChange={setValue} options={[
      { value: "all", label: "All" }, { value: "connected", label: "Connected" }, { value: "offline", label: "Offline" },
    ]} />;
  }
  render(<Example />);
  const all = screen.getByRole("button", { name: "All" });
  const last = screen.getByRole("button", { name: "Offline" });
  all.focus();
  fireEvent.keyDown(all, { key: "ArrowLeft" });
  expect(document.activeElement).toBe(last);
  expect(last.getAttribute("aria-pressed")).toBe("true");
  expect(all.tabIndex).toBe(-1);
  fireEvent.keyDown(last, { key: "Home" });
  expect(document.activeElement).toBe(all);
  fireEvent.keyDown(all, { key: "ArrowRight" });
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Connected" }));
});

it("preserves zero counts and associates quantity controls and validation copy with their fields", () => {
  const change = vi.fn();
  render(<>
    <DataRow label="Items" value={0} />
    <Metric label="Print jobs" value="Waiting" sub={0} />
    <QtyCluster value={0} onChange={change} />
    <Textarea label="Reason" error="Enter a reason" />
  </>);
  expect(screen.getAllByText("0")).toHaveLength(3);
  expect(screen.getByRole("button", { name: "Decrease quantity" })).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("button", { name: "Increase quantity" }));
  expect(change).toHaveBeenCalledWith(1);
  const reason = screen.getByRole("textbox", { name: "Reason", description: "Enter a reason" });
  expect(reason.getAttribute("aria-invalid")).toBe("true");
});
