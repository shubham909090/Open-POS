// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EventModeStrip } from "../renderer/components/events/event-mode-strip.js";
import { EventsView } from "../renderer/components/events/events-view.js";
import { NormalMenuNote } from "../renderer/components/events/normal-menu-note.js";
import { hubApi, type Bootstrap, type MenuEvent, type MenuItem } from "../renderer/hub-api.js";

const dandiya: MenuEvent = { id: "event-1", name: "Dandiya Night", created_at: "2026-10-01", active: false, dish_count: 2, drink_count: 1 };
const wedding: MenuEvent = { id: "event-2", name: "Wedding", created_at: "2026-09-01", active: false, dish_count: 0, drink_count: 0 };
const dish: MenuItem = {
  id: "event-dish", name: "Fafda", price_paise: 8000, production_unit_id: null, production_unit_name: null, sale_group_id: "sg-food",
  sale_group_name: "Food", sale_group_kind: "food", ticket_label: "KOT", active: true,
};
const bootstrap: Bootstrap = {
  currentBusinessDay: { id: "day", business_date: "2026-10-10", period_start_at: "", period_end_at: "", status: "active" },
  floors: [], tables: [], productionUnits: [], printJobs: [], syncStatus: {}, menuItems: [], activeMenuEvent: null,
  saleGroups: [{ id: "sg-food", name: "Food", kind: "food", report_label: "Food", ticket_label: "KOT", tax_components_json: "[]", default_production_unit_id: null, active: true }],
};

let events: MenuEvent[];
const setNotice = vi.fn();
const approve = vi.fn();

function open(ui = <EventsView bootstrap={bootstrap} setNotice={setNotice} requestManagerApproval={approve} />) {
  render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
}
const row = async (name: string) => within(await screen.findByRole("article", { name }));

beforeEach(() => {
  events = [dandiya, wedding];
  approve.mockResolvedValue({ pin: "1234", reason: "Delete event", approvedBy: "manager" });
  vi.spyOn(hubApi, "menuEvents").mockImplementation(async () => events);
  vi.spyOn(hubApi, "menuItems").mockResolvedValue([dish]);
  vi.spyOn(hubApi, "switchMenuEvent").mockImplementation(async (id) => ({ activeMenuEvent: id ? { id, name: "Dandiya Night" } : null }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setNotice.mockClear();
});

it("starts an event after one question, and never one with an empty menu", async () => {
  open();
  expect((await row("Wedding")).getByRole<HTMLButtonElement>("button", { name: "Start" }).disabled).toBe(true);
  const item = await row("Dandiya Night");
  expect(item.getByText("2 dishes · 1 alcohol item")).toBeTruthy();
  fireEvent.click(item.getByRole("button", { name: "Start" }));
  expect(hubApi.switchMenuEvent).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole("dialog", { name: "Start Dandiya Night?" })).getByRole("button", { name: "Start event" }));
  await waitFor(() => expect(hubApi.switchMenuEvent).toHaveBeenCalledWith("event-1"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("creates an event from an old event's menu and opens it for editing", async () => {
  const create = vi.spyOn(hubApi, "createMenuEvent").mockImplementation(async ({ name }) => {
    events = [{ ...dandiya, id: "event-3", name }, ...events];
    return { id: "event-3" };
  });
  const addDish = vi.spyOn(hubApi, "createDish").mockResolvedValue({ id: "new" });
  open();
  await screen.findByRole("article", { name: "Wedding" });
  fireEvent.click(screen.getByRole("button", { name: "New event" }));
  const dialog = within(screen.getByRole("dialog", { name: "New event" }));
  fireEvent.change(dialog.getByLabelText("Event name"), { target: { value: "Garba" } });
  fireEvent.change(dialog.getByLabelText(/Start with/), { target: { value: "event-1" } });
  fireEvent.click(dialog.getByRole("button", { name: "Create event" }));
  expect(await screen.findByRole("heading", { name: "Garba" })).toBeTruthy();
  expect(create).toHaveBeenCalledWith({ name: "Garba", copyFrom: { menu: "event", eventId: "event-1" } });

  // The same dish tools, working on this event's menu only.
  expect(await screen.findByText("Fafda")).toBeTruthy();
  expect(hubApi.menuItems).toHaveBeenCalledWith("event-3");
  expect(screen.getByText("Import dishes from CSV")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Dish name"), { target: { value: "Jalebi" } });
  fireEvent.change(screen.getByLabelText("Price"), { target: { value: "60" } });
  fireEvent.click(screen.getByRole("button", { name: "Add dish" }));
  await waitFor(() => expect(addDish).toHaveBeenCalledWith({ name: "Jalebi", pricePaise: 6000, productionUnitId: null, saleGroupId: "sg-food", active: true, eventId: "event-3" }));
});

it("shows a name that is already taken inside the dialog", async () => {
  vi.spyOn(hubApi, "createMenuEvent").mockRejectedValue(new Error("There is already an event called Wedding"));
  open();
  await screen.findByRole("article", { name: "Wedding" });
  fireEvent.click(screen.getByRole("button", { name: "New event" }));
  fireEvent.change(screen.getByLabelText("Event name"), { target: { value: "Wedding" } });
  fireEvent.click(screen.getByRole("button", { name: "Create event" }));
  expect((await screen.findByRole("alert")).textContent).toBe("There is already an event called Wedding");
});

it("deletes only a stopped event, with manager approval", async () => {
  events = [{ ...dandiya, active: true }, wedding];
  const remove = vi.spyOn(hubApi, "deleteMenuEvent").mockImplementation(async (id) => {
    events = events.filter((event) => event.id !== id);
    return { id };
  });
  open();
  const running = await row("Dandiya Night");
  expect(running.getByText("On now")).toBeTruthy();
  expect(running.getByRole<HTMLButtonElement>("button", { name: "Delete Dandiya Night" }).disabled).toBe(true);
  fireEvent.click((await row("Wedding")).getByRole("button", { name: "Delete Wedding" }));
  await waitFor(() => expect(screen.queryByRole("article", { name: "Wedding" })).toBeNull());
  expect(remove).toHaveBeenCalledWith("event-2", { pin: "1234", reason: "Delete event", approvedBy: "manager" });
});

it("names the running event on every page and stops it from there", async () => {
  open(<EventModeStrip event={dandiya} setNotice={setNotice} />);
  expect(screen.getByRole("status", { name: "Event mode is on: Dandiya Night" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Stop event" }));
  fireEvent.click(within(screen.getByRole("dialog", { name: "Stop Dandiya Night?" })).getByRole("button", { name: "Stop event" }));
  await waitFor(() => expect(hubApi.switchMenuEvent).toHaveBeenCalledWith(null));
  await waitFor(() => expect(setNotice).toHaveBeenCalledWith({ tone: "good", text: "Event mode is off. The normal menu is back." }));
});

it("says which menu the normal menu screens edit only while an event runs", () => {
  open(<><NormalMenuNote bootstrap={bootstrap} /><NormalMenuNote bootstrap={{ ...bootstrap, activeMenuEvent: dandiya }} /></>);
  expect(screen.getAllByText(/This is the normal menu/)).toHaveLength(1);
});
