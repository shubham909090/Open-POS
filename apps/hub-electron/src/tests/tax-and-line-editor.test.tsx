// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SaleGroupRow } from "../renderer/components/advanced/sale-group-row.js";
import { AlcoholNumberField } from "../renderer/components/alcohol/alcohol-number-field.js";
import { LineItems } from "../renderer/components/orders/line-items.js";
import { hubApi, type Bootstrap } from "../renderer/hub-api.js";

vi.mock("../renderer/hub-api.js", () => ({ hubApi: { updateSaleGroup: vi.fn() } }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const group: Bootstrap["saleGroups"][number] = {
  id: "sg-food", name: "Food", kind: "food", report_label: "Food", ticket_label: "KOT",
  tax_components_json: JSON.stringify([{ name: "CGST", rateBps: 250 }, { name: "SGST", rateBps: 250 }]),
  default_production_unit_id: null, active: true,
};

it("preserves tax components, rejects malformed rates and saves exact basis points", async () => {
  const onSaved = vi.fn();
  vi.mocked(hubApi.updateSaleGroup).mockResolvedValueOnce({ id: group.id });
  render(<SaleGroupRow group={group} setNotice={vi.fn()} onSaved={onSaved} />);
  expect(screen.getByText("5% total tax")).toBeTruthy();
  const rate = screen.getByLabelText<HTMLInputElement>("Food tax 2 percentage");
  fireEvent.change(rate, { target: { value: "1.234" } });
  const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save" });
  expect(save.disabled).toBe(true);
  fireEvent.submit(screen.getByRole("form"));
  expect(hubApi.updateSaleGroup).not.toHaveBeenCalled();
  fireEvent.change(rate, { target: { value: "2.55" } });
  expect(screen.getByText("5.05% total tax")).toBeTruthy();
  fireEvent.click(save);
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(screen.getByText("5.05% total tax")).toBeTruthy();
  expect(hubApi.updateSaleGroup).toHaveBeenCalledWith(group.id, {
    ticketLabel: "KOT",
    taxComponents: [{ name: "CGST", rateBps: 250 }, { name: "SGST", rateBps: 255 }],
  });
});

it("restores a removed tax on discard and never overwrites unreadable saved taxes", () => {
  const props = { setNotice: vi.fn(), onSaved: vi.fn() };
  const view = render(<SaleGroupRow group={group} {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Remove CGST from Food" }));
  expect(screen.getByText("2.5% total tax")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Discard" }));
  expect(screen.getByText("5% total tax")).toBeTruthy();
  view.rerender(<SaleGroupRow group={{ ...group, tax_components_json: "[bad" }} {...props} />);
  expect(screen.getByRole("alert").textContent).toContain("could not be read");
  fireEvent.submit(screen.getByRole("form"));
  expect(hubApi.updateSaleGroup).not.toHaveBeenCalled();
});

it("validates price precision and bottle sizes while allowing signed opening balances", () => {
  render(<>
    <AlcoholNumberField label="Price" unit="₹" value="12.345" readOnly />
    <AlcoholNumberField label="Volume" unit="ml" value="30.5" readOnly />
    <AlcoholNumberField label="Opening" min={-1_000_000} unit="ml" value="-40" readOnly />
  </>);
  expect(screen.getByLabelText("Price").getAttribute("aria-invalid")).toBe("true");
  expect(screen.getByLabelText("Volume").getAttribute("aria-invalid")).toBe("true");
  expect(screen.getByLabelText("Opening").getAttribute("aria-invalid")).not.toBe("true");
});

it("keeps the note open while clearing it and lets Escape return to its disclosure", () => {
  const line = { id: "dal", title: "Dal", meta: "Food", quantity: 1, amount: 100, onNoteChange: vi.fn() };
  const editor = (note: string) => <LineItems rows={[{ ...line, note }]} emptyTitle="" emptyText="" />;
  const view = render(editor("Less salt"));
  const input = screen.getByLabelText("Kitchen note for Dal");
  const details = input.closest("details");
  fireEvent.change(input, { target: { value: "" } });
  expect(line.onNoteChange).toHaveBeenCalledWith("");
  view.rerender(editor(""));
  expect(details?.open).toBe(true);
  fireEvent.keyDown(input, { key: "Escape" });
  expect(details?.open).toBe(false);
  expect(document.activeElement).toBe(details?.querySelector("summary"));
});
