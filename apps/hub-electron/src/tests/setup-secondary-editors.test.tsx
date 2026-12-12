// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FloorEditForm } from "../renderer/components/setup/floor-edit-form.js";
import { TableEditForm } from "../renderer/components/setup/table-edit-form.js";
import { ThermalLogoPreview } from "../renderer/components/setup/thermal-logo-preview.js";
import { hubApi, type Table } from "../renderer/hub-api.js";

vi.mock("../renderer/hub-api.js", () => ({
  hubApi: { updateFloor: vi.fn(), updateTable: vi.fn() },
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("trims floor names, skips no-op saves and keeps the draft on failure", async () => {
  const onSaved = vi.fn();
  vi.mocked(hubApi.updateFloor).mockRejectedValueOnce(new Error("Floor already exists")).mockResolvedValueOnce({ id: "a" });
  render(<FloorEditForm floor={{ id: "a", name: "Patio", active: true }} onSaved={onSaved} setNotice={vi.fn()} />);
  const input = screen.getByRole<HTMLInputElement>("textbox", { name: "Floor name" });
  const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save floor" });
  fireEvent.change(input, { target: { value: " Patio " } });
  expect(save.disabled).toBe(true);
  fireEvent.change(input, { target: { value: " Deck " } });
  fireEvent.click(save);
  expect((await screen.findByRole("alert")).textContent).toBe("Floor already exists");
  expect(input.value).toBe(" Deck ");
  expect(onSaved).not.toHaveBeenCalled();
  fireEvent.click(save);
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(hubApi.updateFloor).toHaveBeenLastCalledWith("a", { name: "Deck" });
});

const table: Table = {
  id: "t1", floor_id: "a", floor_name: "Patio", name: "A1", active: true, status: "free",
  current_order_id: null, occupied_at: null, current_order_total_paise: 0, sent_item_count: 0,
};

it("keeps a disabled floor selected until a table move is explicit and supports undo", async () => {
  const onSaved = vi.fn();
  vi.mocked(hubApi.updateTable).mockResolvedValue({ id: table.id });
  render(<TableEditForm table={table} floors={[{ id: "b", name: "Terrace", active: true }]} onSaved={onSaved} setNotice={vi.fn()} />);
  const floor = screen.getByRole<HTMLSelectElement>("combobox", { name: "Floor" });
  const name = screen.getByRole<HTMLInputElement>("textbox", { name: "Table name" });
  expect(floor.value).toBe("a");
  fireEvent.change(floor, { target: { value: "b" } });
  expect(screen.getByRole("status").textContent).toMatch(/Patio.*Terrace/);
  fireEvent.click(screen.getByRole("button", { name: "Undo changes" }));
  expect(floor.value).toBe("a");
  fireEvent.change(name, { target: { value: "A2" } });
  fireEvent.click(screen.getByRole("button", { name: "Save table" }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(hubApi.updateTable).toHaveBeenCalledWith(table.id, { name: "A2" });
});

it("offers retry after a thermal preview fails without submitting the surrounding form", () => {
  vi.useFakeTimers();
  const images: Array<{ onerror: (() => void) | null }> = [];
  vi.stubGlobal("Image", class {
    onerror = null;
    constructor() { images.push(this); }
  });
  const submit = vi.fn();
  render(<form onSubmit={submit}><ThermalLogoPreview imageDataUrl="data:image/png;base64,AAAA" paperDots={384} /></form>);
  act(() => { vi.advanceTimersByTime(100); images[0]!.onerror?.(); });
  expect(screen.getByRole("status").textContent).toContain("unavailable");
  fireEvent.click(screen.getByRole("button", { name: "Retry logo preview" }));
  expect(images).toHaveLength(2);
  expect(screen.getByRole("img", { name: "Printed restaurant logo" }).getAttribute("aria-busy")).toBe("true");
  expect(submit).not.toHaveBeenCalled();
});
