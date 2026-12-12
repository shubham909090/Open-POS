import { printNotice } from "../../lib/print-queue.js";
import { formatInr, searchMenuItems } from "@gaurav-pos/shared";
import { CirclePlus, Printer, Send, Users } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { hubApi, type Bootstrap, type MenuItem } from "../../hub-api.js";
import { isKeyboardScopeActive } from "../../lib/keyboard-scope.js";
import { messageOf, type NoticeSetter } from "../../lib/format.js";
import { useKeyboardListNavigation } from "../../hooks/use-keyboard-list-navigation.js";
import { useOperationKeys } from "../../hooks/use-operation-keys.js";
import { type DraftItem, type DraftPrintMode, useHubStore } from "../../store.js";
import { LineItems } from "./line-items.js";
import { CategoryBadge, getMenuActionVariants, MenuItemActionGroup } from "./menu-card.js";

export function NewOrderPanel({
  tableId,
  bootstrap,
  draft,
  setNotice,
  refreshTable,
  showSearch = true,
  tableTotalPaise = 0,
  tableGuests = 2,
}: {
  tableId: string;
  bootstrap: Bootstrap;
  draft: DraftItem[];
  setNotice: NoticeSetter;
  refreshTable: () => Promise<void>;
  showSearch?: boolean;
  tableTotalPaise?: number;
  tableGuests?: number;
}) {
  const orderScope = useRef<HTMLDivElement>(null);
  const setOrderPanel = useHubStore((state) => state.setOrderPanel);
  const addDraftItem = useHubStore((state) => state.addDraftItem);
  const addOpenDraftItem = useHubStore((state) => state.addOpenDraftItem);
  const changeDraftQty = useHubStore((state) => state.changeDraftQty);
  const setDraftItemNote = useHubStore((state) => state.setDraftItemNote);
  const clearDraft = useHubStore((state) => state.clearDraft);
  const submitting = useHubStore((state) => state.submittingDrafts[tableId]);
  const setDraftSubmission = useHubStore((state) => state.setDraftSubmission);
  const guests = useHubStore((state) => state.draftGuests[tableId] ?? String(tableGuests));
  const setDraftGuests = useHubStore((state) => state.setDraftGuests);
  const setGuests = (value: string) => setDraftGuests(tableId, value);
  const guestCount = Math.max(1, Number(guests) || 1);
  const [openName, setOpenName] = useState("");
  const [openPrice, setOpenPrice] = useState("");
  const [openGroup, setOpenGroup] = useState("sg-food");
  const [openUnit, setOpenUnit] = useState("");
  const [draftSearch, setDraftSearch] = useState("");
  const draftSearchInputRef = useRef<HTMLInputElement | null>(null);
  const draftRecord = useHubStore((state) => state.drafts[tableId]);
  const operationKeys = useOperationKeys(draftRecord);
  const menuById = useMemo(() => new Map(bootstrap.menuItems.map((item) => [item.id, item])), [bootstrap.menuItems]);
  const saleGroupById = useMemo(() => new Map(bootstrap.saleGroups.map((group) => [group.id, group])), [bootstrap.saleGroups]);
  const draftTotal = draft.reduce((total, item) => total + item.pricePaise * item.quantity, 0);
  const draftMatches = showSearch && draftSearch.trim() ? searchMenuItems(bootstrap.menuItems, draftSearch, { limit: 8 }) : [];
  const draftMatchIds = draftMatches.map((item) => item.id).join("|");
  const addKeyboardDraftItem = useCallback(
    (item: MenuItem) => {
      const variant = getMenuActionVariants(item)[0];
      if (!variant) return;
      addDraftItem(tableId, item, variant.id || undefined);
      setDraftSearch("");
    },
    [addDraftItem, tableId]
  );
  const draftKeyboard = useKeyboardListNavigation({
    items: draftMatches,
    enabled: !submitting && Boolean(draftSearch.trim()),
    resetKey: `${draftSearch}|${draftMatchIds}`,
    onCommit: addKeyboardDraftItem
  });

  const submitOrder = useMutation({
    mutationFn: async (printMode: DraftPrintMode) => {
      if (draft.length === 0) throw new Error("Add at least one new dish before sending KOT.");
      const payload = {
        tableId,
        pax: guestCount,
        printMode,
        items: draft.map((item) =>
          item.openName
            ? {
                openName: item.openName,
                openPricePaise: item.pricePaise,
                saleGroupId: item.saleGroupId ?? "sg-food",
                productionUnitId: item.productionUnitId ?? null,
                quantity: item.quantity,
                note: item.note?.trim() || undefined
              }
            : { menuItemId: item.menuItemId, menuItemVariantId: item.menuItemVariantId, quantity: item.quantity, note: item.note?.trim() || undefined }
        )
      };
      const result = await hubApi.submitOrder(payload, operationKeys.keyFor("orders-submit", payload));
      operationKeys.clear("orders-submit", payload);
      return result;
    },
    onSuccess: async (result, printMode) => {
      clearDraft(tableId);
      await refreshTable();
      const current = useHubStore.getState();
      if (current.selectedTableId !== tableId) return;
      if (current.orderPanel === "new") setOrderPanel("sent");
      setNotice(printMode === "kot"
        ? { tone: "good", text: "KOT sent without printing." }
        : printNotice("KOT saved.", result?.processed, bootstrap.setup?.printerOutputMode));
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
    onSettled: () => setDraftSubmission(tableId, undefined)
  });
  const canSendDraft = draft.length > 0 && !submitting;
  const sendDraft = useCallback((mode: DraftPrintMode) => {
    // The workspace can be closed and reopened before this request returns.
    const state = useHubStore.getState();
    if (!canSendDraft || state.updating || state.submittingDrafts[tableId]) return;
    setDraftSubmission(tableId, mode);
    submitOrder.mutate(mode);
  }, [canSendDraft, setDraftSubmission, submitOrder.mutate, tableId]);

  useEffect(() => {
    if (!canSendDraft) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || !isKeyboardScopeActive(orderScope.current)) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key !== "F3" && event.key !== "F6") return;
      event.preventDefault();
      sendDraft(event.key === "F3" ? "kot" : "kot_print");
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [canSendDraft, sendDraft]);

  useEffect(() => {
    draftSearchInputRef.current?.focus();
  }, []);

  const draftQuantity = draft.reduce((total, item) => total + item.quantity, 0);

  return (
    <div ref={orderScope} className="ticket-section new-order-section" aria-busy={Boolean(submitting)}>
      {showSearch ? <section className="state-editor draft-menu-search" inert={Boolean(submitting)}>
        <div className="state-search">
          <label className="state-search-field">
            <span>Add dish</span>
            <input
              ref={draftSearchInputRef}
              value={draftSearch}
              onChange={(event) => setDraftSearch(event.target.value)}
              onKeyDown={draftKeyboard.onKeyDown}
              placeholder="Search menu item"
            />
          </label>
          {draftSearch.trim() ? (
            <div className="state-search-results">
              {!draftMatches.length && <p className="plain-state" role="status">No dishes found</p>}
              {draftMatches.map((item, index) => {
                const variants = getMenuActionVariants(item);
                return (
                  <div
                    key={item.id}
                    ref={(element) => draftKeyboard.setItemElement(index, element)}
                    className={`state-search-row menu-card compact-menu-card category-${item.sale_group_kind ?? "other"}${draftKeyboard.activeIndex === index ? " keyboard-active" : ""}`}
                    onPointerMove={(event) => draftKeyboard.onPointerMove(index, event)}
                  >
                    <CategoryBadge kind={item.sale_group_kind} className="state-search-icon" />
                    <div className="menu-card-main">
                      <strong>{item.name}</strong>
                      <span>{item.sale_group_name ?? item.production_unit_name ?? "Menu item"}</span>
                    </div>
                    <footer>
                      <MenuItemActionGroup
                        itemName={item.name}
                        variants={variants}
                        onAdd={(variantId) => {
                          addDraftItem(tableId, item, variantId);
                          setDraftSearch("");
                        }}
                        className="state-search-actions"
                      />
                    </footer>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      </section> : null}
      <header className="ticket-head">
        <strong>New items{draftQuantity ? <span className="ticket-head-count">{draftQuantity}</span> : null}</strong>
        {tableTotalPaise > 0 ? <span>On table <b>{formatInr(tableTotalPaise)}</b></span> : null}
      </header>
      <div className="ticket-lines" inert={Boolean(submitting)}>
        <LineItems
          emptyTitle="Add items to this order"
          emptyText="Search for a dish or choose a menu category."
          rows={draft.map((item) => ({
            id: item.lineKey,
            title: item.variantLabel ? `${item.name} ${item.variantLabel}` : item.name,
            meta: `${formatInr(item.pricePaise)} each`,
            saleGroupKind: item.saleGroupKind ?? menuById.get(item.menuItemId)?.sale_group_kind ?? saleGroupById.get(item.saleGroupId ?? "")?.kind,
            saleGroupName: item.saleGroupName ?? menuById.get(item.menuItemId)?.sale_group_name ?? saleGroupById.get(item.saleGroupId ?? "")?.name,
            quantity: item.quantity,
            amount: item.pricePaise * item.quantity,
            onMinus: () => changeDraftQty(tableId, item.lineKey, -1),
            onPlus: () => changeDraftQty(tableId, item.lineKey, 1),
            onRemove: () => changeDraftQty(tableId, item.lineKey, -item.quantity),
            note: item.note ?? "",
            onNoteChange: (note) => setDraftItemNote(tableId, item.lineKey, note)
          }))}
        />
        <details className="open-item-details">
          <summary><CirclePlus size={15} aria-hidden="true" /> Custom item</summary>
          <form
            className="open-item-form"
            onSubmit={(event) => {
              event.preventDefault();
              const pricePaise = Math.round(Number(openPrice || 0) * 100);
              if (!openName.trim() || !Number.isSafeInteger(pricePaise) || pricePaise <= 0) {
                setNotice({ tone: "bad", text: "Enter open item name and price." });
                return;
              }
              addOpenDraftItem(tableId, {
                name: openName.trim(),
                pricePaise,
                saleGroupId: openGroup,
                saleGroupName: saleGroupById.get(openGroup)?.name,
                saleGroupKind: saleGroupById.get(openGroup)?.kind,
                productionUnitId: openUnit || null
              });
              setOpenName("");
              setOpenPrice("");
            }}
          >
            <label className="open-item-name">
              Open item
              <input value={openName} onChange={(event) => setOpenName(event.target.value)} placeholder="Open food / bar item" />
            </label>
            <label className="open-item-price">
              Price
              <input value={openPrice} onChange={(event) => setOpenPrice(event.target.value)} inputMode="decimal" placeholder="₹" />
            </label>
            <label>
              Group
              <select value={openGroup} onChange={(event) => setOpenGroup(event.target.value)}>
                {bootstrap.saleGroups.filter((group) => group.active).map((group) => (
                  <option key={group.id} value={group.id}>{group.name}</option>
                ))}
              </select>
            </label>
            <label>
              Print to
              <select value={openUnit} onChange={(event) => setOpenUnit(event.target.value)}>
                <option value="">Group default / no KOT</option>
                {bootstrap.productionUnits.filter((unit) => unit.active).map((unit) => (
                  <option key={unit.id} value={unit.id}>{unit.name}</option>
                ))}
              </select>
            </label>
            <button type="submit" className="secondary-button">Add open item</button>
          </form>
        </details>
      </div>
      <div className="order-action-bar guest-row">
        <div className="order-action-summary">
          <div className="guest-count-field" inert={Boolean(submitting)}>
            <label htmlFor={`guests-${tableId}`}><Users size={13} aria-hidden="true" /> Guests</label>
            <div className="guest-stepper">
              <button type="button" aria-label="Fewer guests" disabled={guestCount <= 1} onClick={() => setGuests(String(Math.max(1, guestCount - 1)))}>−</button>
              <input id={`guests-${tableId}`} value={guests} onBlur={() => setGuests(String(guestCount))} onChange={(event) => setGuests(event.target.value.replace(/\D/g, "").slice(0, 3))} inputMode="numeric" />
              <button type="button" aria-label="More guests" disabled={guestCount >= 999} onClick={() => setGuests(String(guestCount + 1))}>+</button>
            </div>
          </div>
          <div className="order-action-total" aria-live="polite">
            <span>{draft.length ? `${draft.length} ${draft.length === 1 ? "line" : "lines"} to send` : "Nothing to send"}</span>
            <strong>{formatInr(draftTotal)}</strong>
          </div>
        </div>
        <div className="send-action-row">
          <button type="button" className="action-kot" aria-label="Send KOT F3" disabled={!canSendDraft} onClick={() => sendDraft("kot")}>
            <span><Send size={15} aria-hidden="true" /> {submitting === "kot" ? "Sending…" : "Send KOT"}</span>
            <kbd>F3</kbd>
          </button>
          <button type="button" className="secondary-button" aria-label="Print + KOT F6" disabled={!canSendDraft} onClick={() => sendDraft("kot_print")}>
            <span><Printer size={15} aria-hidden="true" /> {submitting === "kot_print" ? "Sending…" : "Print + KOT"}</span>
            <kbd>F6</kbd>
          </button>
        </div>
      </div>
    </div>
  );
}
