import { formatInr, formatItemPunch } from "@gaurav-pos/shared";
import { ArrowRightLeft, Printer } from "lucide-react";
import { useCallback, type Dispatch, type SetStateAction } from "react";
import { useKeyboardListNavigation } from "../../hooks/use-keyboard-list-navigation.js";
import type { Bootstrap, MenuItem, OrderItem, Table, TableOrder } from "../../hub-api.js";
import { LineItems } from "./line-items.js";
import { CategoryBadge, getMenuActionVariants, MenuItemActionGroup } from "./menu-card.js";
import type { SaveMode, StateItem } from "./order-workspace-types.js";

export function SentOrderPanel({
  data,
  orderStateItems,
  orderStateSearch,
  setOrderStateSearch,
  orderStateMatches,
  editableTotal,
  hasOrderStateChanges,
  canSaveOrderState,
  orderStateGuardMessage,
  managerApprovalRequired,
  saveOrderStatePending,
  requestOrderStateSave,
  addStateMenuItem,
  changeStateQty,
  changeStateNote,
  transferOpen,
  setTransferOpen,
  transferMode,
  setTransferMode,
  shiftTargetTableId,
  setShiftTargetTableId,
  shiftTargets,
  selectedShiftTarget,
  sentItems,
  shiftQuantities,
  setTransferQuantity,
  tableName,
  transferring,
  onTransfer,
  cancelOrderPending,
  onCancelOrder,
}: {
  data: TableOrder | null | undefined;
  orderStateItems: StateItem[];
  orderStateSearch: string;
  setOrderStateSearch: Dispatch<SetStateAction<string>>;
  orderStateMatches: MenuItem[];
  editableTotal: number;
  hasOrderStateChanges: boolean;
  canSaveOrderState: boolean;
  orderStateGuardMessage?: string | null;
  managerApprovalRequired: boolean;
  saveOrderStatePending: boolean;
  requestOrderStateSave: (saveMode: SaveMode) => void;
  addStateMenuItem: (menuItem: MenuItem, variantId?: string) => void;
  changeStateQty: (key: string, delta: number) => void;
  changeStateNote: (key: string, note: string) => void;
  transferOpen: boolean;
  setTransferOpen: Dispatch<SetStateAction<boolean>>;
  transferMode: "table" | "items";
  setTransferMode: Dispatch<SetStateAction<"table" | "items">>;
  shiftTargetTableId: string;
  setShiftTargetTableId: Dispatch<SetStateAction<string>>;
  shiftTargets: Bootstrap["tables"];
  selectedShiftTarget?: Table;
  sentItems: OrderItem[];
  shiftQuantities: Record<string, string>;
  setTransferQuantity: (itemId: string, value: number, max: number) => void;
  tableName: string;
  transferring: boolean;
  onTransfer: () => void;
  cancelOrderPending: boolean;
  onCancelOrder: () => void;
}) {
  const sentById = new Map(sentItems.map((item) => [item.id, item]));
  const orderStateMatchIds = orderStateMatches.map((item) => item.id).join("|");
  const addKeyboardStateItem = useCallback(
    (item: MenuItem) => {
      const variant = getMenuActionVariants(item)[0];
      if (!variant) return;
      addStateMenuItem(item, variant.id || undefined);
    },
    [addStateMenuItem]
  );
  const orderStateKeyboard = useKeyboardListNavigation({
    items: orderStateMatches,
    enabled: Boolean(orderStateSearch.trim()),
    resetKey: `${orderStateSearch}|${orderStateMatchIds}`,
    onCommit: addKeyboardStateItem
  });

  const sentQuantity = orderStateItems.reduce((total, item) => total + item.quantity, 0);

  const transferRows = transferOpen ? sentItems.map((item) => ({
    item,
    quantity: transferMode === "table"
      ? item.quantity
      : Math.min(item.quantity, Math.max(0, Number(shiftQuantities[item.id] ?? 0))),
  })) : [];
  const movingCount = transferRows.reduce((total, row) => total + row.quantity, 0);
  const movingValue = transferRows.reduce((total, row) => total + row.quantity * row.item.unit_price_paise, 0);

  return (
    <div className="ticket-section sent-section">
      <div className="sent-card" inert={saveOrderStatePending || cancelOrderPending || transferring}>
        {(!transferOpen || !data?.order) && <>
          {data?.order ? (
            <section className="state-editor">
              <div className="state-search">
                <label className="state-search-field">
                  <span>Add item</span>
                  <input
                    value={orderStateSearch}
                    onChange={(event) => setOrderStateSearch(event.target.value)}
                    onKeyDown={orderStateKeyboard.onKeyDown}
                    placeholder="Search menu item"
                  />
                </label>
                {orderStateSearch.trim() ? (
                  <div className="state-search-results">
                    {!orderStateMatches.length && <p className="plain-state" role="status">No dishes found</p>}
                    {orderStateMatches.map((item, index) => {
                      const variants = getMenuActionVariants(item);
                      return (
                        <div
                          key={item.id}
                          ref={(element) => orderStateKeyboard.setItemElement(index, element)}
                          className={`state-search-row menu-card compact-menu-card category-${item.sale_group_kind ?? "other"}${orderStateKeyboard.activeIndex === index ? " keyboard-active" : ""}`}
                          onPointerMove={(event) => orderStateKeyboard.onPointerMove(index, event)}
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
                              onAdd={(variantId) => addStateMenuItem(item, variantId)}
                              className="state-search-actions"
                            />
                          </footer>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}
          <header className="ticket-head">
            <strong>On the table{sentQuantity ? <span className="ticket-head-count">{sentQuantity}</span> : null}</strong>
            <span><b>{formatInr(editableTotal)}</b></span>
          </header>
          <LineItems
            emptyTitle="No sent items"
            emptyText="Send a kitchen ticket from New order to see it here."
            rows={orderStateItems.map((item) => ({
              id: item.key,
              title: item.name,
              meta: `${formatInr(item.pricePaise)} each`,
              punch: formatItemPunch(sentById.get(item.orderItemId ?? "")),
              saleGroupKind: item.saleGroupKind,
              saleGroupName: item.saleGroupName,
              quantity: item.quantity,
              amount: item.pricePaise * item.quantity,
              onMinus: () => changeStateQty(item.key, -1),
              onPlus: () => changeStateQty(item.key, 1),
              onRemove: () => changeStateQty(item.key, -item.quantity),
              note: item.note ?? "",
              onNoteChange: (note) => changeStateNote(item.key, note),
              changed: isChangedLine(item, sentById.get(item.orderItemId ?? "")),
            }))}
          />
        </>}
        {data?.order && transferOpen ? (
          <section className="shift-panel transfer-panel" aria-label="Transfer table or items">
            <div className="transfer-panel-body">
              <div className="transfer-panel-head">
                <strong><ArrowRightLeft size={17} aria-hidden="true" /> Move from {tableName}</strong>
                <div className="transfer-mode-toggle" role="group" aria-label="Transfer mode">
                  <button
                    type="button"
                    className={transferMode === "items" ? "active" : ""}
                    disabled={transferring}
                    aria-pressed={transferMode === "items"}
                    onClick={() => setTransferMode("items")}
                  >
                    Items
                  </button>
                  <button
                    type="button"
                    className={transferMode === "table" ? "active" : ""}
                    disabled={transferring}
                    aria-pressed={transferMode === "table"}
                    onClick={() => setTransferMode("table")}
                  >
                    Full table
                  </button>
                </div>
              </div>
              <label className="transfer-target-field">
                Target table
                <select
                  autoFocus
                  disabled={transferring || !shiftTargets.length}
                  value={selectedShiftTarget ? shiftTargetTableId : ""}
                  onChange={(event) => setShiftTargetTableId(event.target.value)}
                >
                  <option value="">{shiftTargets.length ? "Choose a table" : "No available tables"}</option>
                  {groupTargetsByFloor(shiftTargets).map(([floorName, tables]) => (
                    <optgroup key={floorName} label={floorName}>
                      {tables.map((table) => (
                        <option key={table.id} value={table.id}>
                          {table.name}{table.status === "free" ? "" : " · running"}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              {selectedShiftTarget ? (
                <p className="transfer-target-note">
                  {selectedShiftTarget.floor_name} · {selectedShiftTarget.name} {selectedShiftTarget.status === "free" ? "is free." : "has a running check. Items will be added to it."}
                </p>
              ) : null}
              {transferMode === "items" ? (
                <div className="transfer-item-list">
                  {transferRows.map(({ item, quantity }) => (
                    <div key={item.id} className={`transfer-item-row${quantity ? " selected" : ""}`}>
                      <div>
                        <strong>{item.name_snapshot}</strong>
                        <span>{item.quantity} available · {formatInr(item.unit_price_paise)} each</span>
                      </div>
                      <div className="transfer-qty-control" aria-label={`Transfer quantity for ${item.name_snapshot}`}>
                        <button type="button" onClick={() => setTransferQuantity(item.id, quantity - 1, item.quantity)} aria-label={`Move fewer ${item.name_snapshot}`} disabled={transferring || quantity <= 0}>
                          −
                        </button>
                        <input
                          value={quantity ? String(quantity) : ""}
                          onChange={(event) => setTransferQuantity(item.id, Number(event.target.value.replace(/\D/g, "")), item.quantity)}
                          onBlur={() => setTransferQuantity(item.id, quantity, item.quantity)}
                          inputMode="numeric"
                          placeholder="0"
                          disabled={transferring}
                          aria-label={`Quantity, max ${item.quantity}, ${item.name_snapshot}`}
                        />
                        <button type="button" onClick={() => setTransferQuantity(item.id, quantity + 1, item.quantity)} aria-label={`Move more ${item.name_snapshot}`} disabled={transferring || quantity >= item.quantity}>
                          +
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="transfer-warning">
                  This moves every sent item from {tableName} to the target table and frees {tableName}.
                </p>
              )}
            </div>
          </section>
        ) : null}
      </div>
      {data?.order ? (
        <div className={`sent-action-bar${hasOrderStateChanges ? " dirty" : ""}`}>
          <div className="sent-action-tools">
            <button
              type="button"
              className="transfer-panel-toggle"
              onClick={() => setTransferOpen((current) => !current)}
              aria-expanded={transferOpen}
              disabled={transferring || (!transferOpen && (hasOrderStateChanges || saveOrderStatePending || cancelOrderPending))}
              title={!transferOpen && hasOrderStateChanges ? "Save changes before transferring items" : undefined}
            >
              {!transferOpen && <ArrowRightLeft size={15} aria-hidden="true" />}
              {transferOpen ? "Close transfer" : "Transfer table or items"}
            </button>
            {transferOpen ? (
              <>
                <div className="transfer-summary" aria-live="polite">
                  <span>{movingCount} {movingCount === 1 ? "item" : "items"}{selectedShiftTarget ? ` to ${selectedShiftTarget.name}` : ""}</span>
                  <strong>{formatInr(movingValue)}</strong>
                </div>
                <button
                  type="button"
                  className="transfer-submit-button"
                  disabled={!selectedShiftTarget || transferring || !movingCount || hasOrderStateChanges}
                  onClick={onTransfer}
                >
                  {transferring ? "Transferring…" : transferMode === "table" ? "Transfer full table" : "Transfer selected quantities"}
                </button>
              </>
            ) : <button
              type="button"
              className="danger-link"
              disabled={cancelOrderPending || saveOrderStatePending || transferring}
              onClick={onCancelOrder}
            >
              {cancelOrderPending ? "Cancelling..." : "Cancel order"}
            </button>}
          </div>
          {orderStateGuardMessage ? <p className="state-editor-warning">{orderStateGuardMessage}</p> : null}
          {!orderStateGuardMessage && managerApprovalRequired ? <p className="state-editor-warning">Manager PIN needed to reduce sent items.</p> : null}
          {hasOrderStateChanges ? (
            <div className="state-editor-head">
              <div className="state-editor-total">
                <small>Edited total</small>
                <strong>{formatInr(editableTotal)}</strong>
              </div>
              <div className="state-editor-actions">
                <button
                  type="button"
                  className="secondary-button"
                  disabled={saveOrderStatePending || cancelOrderPending || transferring || !canSaveOrderState}
                  onClick={() => requestOrderStateSave("save")}
                >
                  {saveOrderStatePending ? "Saving..." : "Save"}
                </button>
                <button
                  type="button"
                  className="action-kot"
                  disabled={saveOrderStatePending || cancelOrderPending || transferring || !canSaveOrderState}
                  onClick={() => requestOrderStateSave("save_print")}
                >
                  <Printer size={15} aria-hidden="true" /> {saveOrderStatePending ? "Sending..." : "Save and print"}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function isChangedLine(item: StateItem, sent: OrderItem | undefined): boolean {
  if (!sent) return true;
  return sent.quantity !== item.quantity || (sent.note ?? "") !== (item.note ?? "");
}

/** Keeps the caller's order; groups consecutive targets under their floor for the native picker. */
function groupTargetsByFloor(tables: Bootstrap["tables"]): Array<[string, Bootstrap["tables"]]> {
  const groups: Array<[string, Bootstrap["tables"]]> = [];
  for (const table of tables) {
    const last = groups.at(-1);
    if (last && last[0] === table.floor_name) last[1].push(table);
    else groups.push([table.floor_name, [table]]);
  }
  return groups;
}
