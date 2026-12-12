// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useOrderDraft } from "../hooks/use-order-draft";
import { loadDraft, saveDraft } from "../lib/draft-store";
import type { DraftOrder } from "../lib/draft-store";
import type { HubClient, HubOrder } from "../lib/hub-client";

vi.mock("../lib/draft-store", () => ({ loadDraft: vi.fn(), saveDraft: vi.fn().mockResolvedValue(undefined), clearDraft: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
const draft = (id: string): DraftOrder => ({ tableId: id, pax: 3, items: [{ menuItemId: `dish-${id}`, quantity: 1 }], updatedAt: "now" });
const order = (id: string): HubOrder => ({ order: { id: `order-${id}`, table_id: id, status: "open", pax: 3 }, items: [], bill: null });

it("clears A immediately while B hydrates and never saves or publishes A data for B", async () => {
  const draftA = deferred<DraftOrder | null>(); const draftB = deferred<DraftOrder | null>();
  const orderA = deferred<HubOrder | null>(); const orderB = deferred<HubOrder | null>();
  vi.mocked(loadDraft).mockImplementation((id) => id === "A" ? draftA.promise : draftB.promise);
  const client = { tableOrder: vi.fn((id: string) => id === "A" ? orderA.promise : orderB.promise) } as unknown as HubClient;
  const publish = vi.fn();
  const { result } = renderHook(() => useOrderDraft({ client, connection: "online", setCurrentOrder: publish, setMessage: vi.fn(), setMode: vi.fn() }));
  let a!: Promise<void>; let b!: Promise<void>;
  act(() => { a = result.current.selectTable("A"); });
  await act(async () => { draftA.resolve(draft("A")); });
  expect(result.current.items).toEqual(draft("A").items);
  const stalePersist = result.current.persistDraft;
  act(() => { b = result.current.selectTable("B"); });
  expect(result.current.items).toEqual([]);
  expect(result.current.draftLoading).toBe(true);
  await act(async () => { await stalePersist(); result.current.addItem("too-early"); });
  expect(saveDraft).not.toHaveBeenCalled();
  await act(async () => { draftB.resolve(draft("B")); orderB.resolve(order("B")); await b; });
  await act(async () => { orderA.resolve(order("A")); await a; });
  expect(result.current.selectedTableId).toBe("B");
  expect(result.current.items).toEqual(draft("B").items);
  expect(publish.mock.calls.filter(([value]) => value !== null)).toEqual([[order("B")]]);
  act(() => { result.current.addItem("new-B"); });
  expect(saveDraft).toHaveBeenCalledWith(expect.objectContaining({ tableId: "B", items: [{ menuItemId: "dish-B", quantity: 1 }, { menuItemId: "new-B", quantity: 1 }] }));
});

it("invalidates pending draft and order work when the hub client changes", async () => {
  const oldDraft = deferred<DraftOrder | null>();
  vi.mocked(loadDraft).mockReturnValue(oldDraft.promise);
  const oldClient = { tableOrder: vi.fn().mockResolvedValue(order("A")) } as unknown as HubClient;
  const nextClient = { tableOrder: vi.fn() } as unknown as HubClient;
  const publish = vi.fn();
  const { result, rerender } = renderHook(({ client }) => useOrderDraft({ client, connection: "online", setCurrentOrder: publish, setMessage: vi.fn(), setMode: vi.fn() }), { initialProps: { client: oldClient } });
  let pending!: Promise<void>;
  act(() => { pending = result.current.selectTable("A"); });
  const oldLoad = result.current.loadTableOrder;
  rerender({ client: nextClient });
  await act(async () => { oldDraft.resolve(draft("A")); await pending; await oldLoad("A"); });
  expect(result.current.selectedTableId).toBeNull();
  expect(result.current.items).toEqual([]);
  expect(result.current.draftLoading).toBe(false);
  expect(oldClient.tableOrder).not.toHaveBeenCalled();
  expect(publish.mock.calls.filter(([value]) => value !== null)).toEqual([]);
});

it("accepts six rapid adds before a render without losing quantities, variants, or notes", async () => {
  vi.mocked(loadDraft).mockResolvedValue({ ...draft("A"), items: [{ menuItemId: "coffee", menuItemVariantId: "small", quantity: 1, note: "No sugar" }] });
  const client = { tableOrder: vi.fn().mockResolvedValue(order("A")) } as unknown as HubClient;
  const { result } = renderHook(() => useOrderDraft({ client, connection: "online", setCurrentOrder: vi.fn(), setMessage: vi.fn(), setMode: vi.fn() }));
  await act(async () => { await result.current.selectTable("A"); });
  act(() => {
    const add = result.current.addItem;
    add("coffee", "small"); add("coffee", "large"); add("coffee", "small");
    add("tea"); add("coffee", "large"); add("tea");
  });
  expect(result.current.items).toEqual([
    { menuItemId: "coffee", menuItemVariantId: "small", quantity: 3, note: "No sugar" },
    { menuItemId: "coffee", menuItemVariantId: "large", quantity: 2 },
    { menuItemId: "tea", menuItemVariantId: undefined, quantity: 2 },
  ]);
  expect(result.current.items.reduce((sum, item) => sum + item.quantity, 0)).toBe(7);
  expect(result.current.items.reduce((sum, item) => sum + item.quantity * (item.menuItemId === "tea" ? 4000 : item.menuItemVariantId === "large" ? 14000 : 9000), 0)).toBe(63000);
  expect(saveDraft).toHaveBeenLastCalledWith(expect.objectContaining({ tableId: "A", items: result.current.items }));
});

it("returns to the floor after a failed local read without overwriting the saved draft", async () => {
  vi.mocked(loadDraft).mockRejectedValueOnce(new Error("storage unavailable"));
  const client = {} as HubClient;
  const setMode = vi.fn();
  const { result } = renderHook(() => useOrderDraft({ client, connection: "offline", setCurrentOrder: vi.fn(), setMessage: vi.fn(), setMode }));
  await act(async () => { await result.current.selectTable("A"); });
  expect(result.current.selectedTableId).toBeNull();
  expect(result.current.draftLoading).toBe(false);
  expect(setMode).toHaveBeenLastCalledWith("tables");
  await act(async () => { await result.current.persistDraft(); });
  expect(saveDraft).not.toHaveBeenCalled();
});

it("keeps an in-flight order intact and restores the destination's own draft on transfer", async () => {
  vi.mocked(loadDraft).mockImplementation(async (id) => draft(id));
  const client = { tableOrder: vi.fn(async (id: string) => order(id)) } as unknown as HubClient;
  const setMode = vi.fn();
  const { result, rerender } = renderHook(({ sending }) => useOrderDraft({
    client, sending, connection: "online", setCurrentOrder: vi.fn(), setMessage: vi.fn(), setMode,
  }), { initialProps: { sending: false } });
  await act(async () => { await result.current.selectTable("A"); });
  const beforeSend = result.current;
  rerender({ sending: true });
  await act(async () => {
    beforeSend.changeQty(0, 1);
    beforeSend.addItem("new");
    beforeSend.setPax("8");
    await beforeSend.selectTable("C");
  });
  expect(result.current.items).toEqual(draft("A").items);
  expect(result.current.pax).toBe("3");
  expect(saveDraft).not.toHaveBeenCalled();
  await act(async () => { await result.current.setSelectedTableId("B"); });
  expect(result.current.selectedTableId).toBe("B");
  expect(setMode).toHaveBeenLastCalledWith("ticket");
  expect(result.current.items).toEqual(draft("B").items);
  expect(client.tableOrder).toHaveBeenLastCalledWith("B");
});

it("restores an interrupted KOT's key until the draft changes and refuses a stale confirmed snapshot", async () => {
  const submission = { printMode: "kot" as const, key: "prior-phone-session" };
  vi.mocked(loadDraft).mockResolvedValue({ ...draft("A"), submission });
  const client = {} as HubClient;
  const { result } = renderHook(() => useOrderDraft({ client, connection: "offline", setCurrentOrder: vi.fn(), setMessage: vi.fn(), setMode: vi.fn() }));
  await act(async () => { await result.current.selectTable("A"); });
  const original = result.current.items;
  const retry = { printMode: "kot" as const, key: "new-phone-session" };
  await act(async () => {
    expect((await result.current.persistDraft(original, "3", retry))?.submission).toEqual(submission);
    result.current.changeItemNote(0, "No sugar");
    expect(await result.current.persistDraft(original, "3", retry)).toBeNull();
  });
  expect(vi.mocked(saveDraft).mock.calls.at(-1)?.[0].submission).toBeUndefined();
  await act(async () => {
    expect((await result.current.persistDraft(result.current.items, "3", retry))?.submission).toEqual(retry);
  });
});

it("reports failed writes and does not let an older failure mask a successful retry", async () => {
  vi.mocked(loadDraft).mockResolvedValue(draft("A"));
  const client = {} as HubClient;
  const setMessage = vi.fn();
  const { result } = renderHook(() => useOrderDraft({ client, connection: "offline", setCurrentOrder: vi.fn(), setMessage, setMode: vi.fn() }));
  await act(async () => { await result.current.selectTable("A"); });
  vi.mocked(saveDraft).mockRejectedValueOnce(new Error("disk full"));
  await act(async () => { expect(await result.current.persistDraft()).toBeNull(); });
  expect(setMessage).toHaveBeenLastCalledWith(expect.stringContaining("Could not save"));
  setMessage.mockClear();
  vi.mocked(saveDraft).mockRejectedValueOnce(new Error("disk full"));
  await act(async () => { await Promise.all([result.current.persistDraft(), result.current.persistDraft()]); });
  expect(setMessage).not.toHaveBeenCalled();
});
