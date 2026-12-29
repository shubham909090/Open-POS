import { getTableDisplayState, searchMenuItems, tableDisplayClass, tableDisplayLabel, type SaleGroupKind } from "@gaurav-pos/shared";
import { ChefHat, Clock3, NotebookPen, PanelLeftClose, PartyPopper, Printer, ReceiptText, Search, X } from "lucide-react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { NoticeSetter } from "../../lib/format.js";
import type { ManagerApprovalRequest } from "../../hooks/use-manager-approval.js";
import { useKeyboardListNavigation } from "../../hooks/use-keyboard-list-navigation.js";
import type { Bootstrap } from "../../hub-api.js";
import { useHubStore, type OrderPanel } from "../../store.js";
import { formatTableDuration, TableMap } from "./table-map.js";
import { getMenuActionVariants, MenuResultSection } from "./menu-card.js";
import { TableWorkspace } from "./table-workspace.js";

export { formatTableDuration } from "./table-map.js";

const MENU_PAGE_SIZE = 80;
const orderPanels = [
  { value: "new", label: "New order", icon: NotebookPen },
  { value: "sent", label: "Sent items", icon: ChefHat },
  { value: "bill", label: "Bill", icon: ReceiptText }
] as const;

export function OrdersView({ bootstrap, setNotice, requestManagerApproval, operationNotice }: { bootstrap: Bootstrap; setNotice: NoticeSetter; requestManagerApproval: ManagerApprovalRequest; operationNotice?: Parameters<NoticeSetter>[0] | null }) {
  const selectedTableId = useHubStore((state) => state.selectedTableId);
  const sending = useHubStore((state) => Boolean(selectedTableId && state.submittingDrafts[selectedTableId]));
  const selectTable = useHubStore((state) => state.selectTable);
  const clearSelectedTable = useHubStore((state) => state.clearSelectedTable);
  const orderPanel = useHubStore((state) => state.orderPanel);
  const setOrderPanel = useHubStore((state) => state.setOrderPanel);
  const search = useHubStore((state) => state.menuSearch);
  const setSearch = useHubStore((state) => state.setMenuSearch);
  const addDraftItem = useHubStore((state) => state.addDraftItem);
  const drafts = useHubStore((state) => state.drafts);
  const [saleGroupFilter, setSaleGroupFilter] = useState<SaleGroupKind | null>(null);
  const [menuLimit, setMenuLimit] = useState(MENU_PAGE_SIZE);
  const searchInput = useRef<HTMLInputElement>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const tableTriggerRef = useRef<HTMLElement | null>(null);
  const activeTables = bootstrap.tables.filter((table) => table.active);
  const selectedTable = activeTables.find((table) => table.id === selectedTableId) ?? null;
  const selectedTableDuration = selectedTable ? formatTableDuration(selectedTable, nowMs) : null;
  const selectedTableState = selectedTable ? getTableDisplayState(selectedTable) : null;

  const saleGroupKinds = Array.from(new Map(bootstrap.saleGroups.filter((group) => group.active).map((group) => [group.kind, group.name])).entries());
  const activeSaleGroup = saleGroupFilter;
  const hasSearch = search.trim().length > 0;
  const menuOpen = orderPanel === "new" && (hasSearch || activeSaleGroup !== null);
  // A search looks across every group; tabs only narrow an empty search.
  const menuMatches = useMemo(() => menuOpen
    ? searchMenuItems(bootstrap.menuItems, search, hasSearch ? {} : { saleGroupKind: activeSaleGroup ?? undefined })
    : [], [activeSaleGroup, bootstrap.menuItems, hasSearch, menuOpen, search]);
  const activeItems = menuMatches.slice(0, menuLimit);
  useEffect(() => { setMenuLimit(MENU_PAGE_SIZE); }, [search, activeSaleGroup]);
  const activeItemIds = activeItems.map((item) => item.id).join("|");
  const addKeyboardMenuItem = useCallback(
    (item: Bootstrap["menuItems"][number]) => {
      if (!selectedTable) return;
      const variant = getMenuActionVariants(item)[0];
      if (!variant) return;
      addDraftItem(selectedTable.id, item, variant.id || undefined);
    },
    [addDraftItem, selectedTable]
  );
  const menuKeyboard = useKeyboardListNavigation({
    items: activeItems,
    enabled: Boolean(selectedTable && menuOpen && !sending),
    resetKey: `${search}|${activeSaleGroup ?? ""}|${activeItemIds}`,
    onCommit: addKeyboardMenuItem
  });
  const activeKeyboardItemId = activeItems[menuKeyboard.activeIndex]?.id;
  const selectedDraftCounts = new Map<string, number>();
  const selectedDraft = Object.values(selectedTable ? drafts[selectedTable.id] ?? {} : {});
  const selectedDraftQuantity = selectedDraft.reduce((total, item) => total + item.quantity, 0);
  for (const item of selectedDraft) {
    if (item.menuItemId) selectedDraftCounts.set(item.menuItemId, (selectedDraftCounts.get(item.menuItemId) ?? 0) + item.quantity);
  }
  const openTablePanel = useCallback((tableId: string, panel: OrderPanel) => {
    if (!selectedTable && document.activeElement instanceof HTMLElement) tableTriggerRef.current = document.activeElement;
    selectTable(tableId);
    setOrderPanel(panel);
  }, [selectTable, setOrderPanel, selectedTable]);

  useEffect(() => {
    setSearch("");
    setSaleGroupFilter(null);
  }, [selectedTable?.id, setSearch]);

  useEffect(() => {
    const interval = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  return (
    <div className="floor-view">
      <TableMap bootstrap={bootstrap} nowMs={nowMs} onOpen={openTablePanel} />
      {selectedTable ? (
        <DialogPrimitive.Root open onOpenChange={(open) => { if (!open) clearSelectedTable(); }}>
          <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="modal-backdrop order-modal-backdrop" />
          <DialogPrimitive.Content className={`order-modal-card workspace-${orderPanel}${menuOpen ? " catalog-open" : ""}`} aria-label={`${selectedTable.name} order workspace`} onPointerDownOutside={(event) => event.preventDefault()} onOpenAutoFocus={(event) => {
            // Panels that autofocus their own field (menu search) keep it; others start on the
            // workspace itself instead of ringing the first header tab.
            event.preventDefault();
            const content = event.currentTarget;
            if (content instanceof HTMLElement && !content.contains(document.activeElement)) content.focus({ preventScroll: true });
          }} onCloseAutoFocus={(event) => {
            if (tableTriggerRef.current?.isConnected) {
              event.preventDefault();
              tableTriggerRef.current.focus();
            }
          }}>
            <header className={`order-modal-header state-${selectedTableState ? tableDisplayClass(selectedTableState) : "free"}`}>
              <div className="order-modal-title">
                <DialogPrimitive.Title asChild><h2 title={selectedTable.name}>{selectedTable.name}<span className="sr-only"> order workspace</span></h2></DialogPrimitive.Title>
                <span className="order-modal-meta">
                  <span className="order-modal-floor" title={selectedTable.floor_name}>{selectedTable.floor_name}</span>
                  <span className="order-modal-state">{selectedTableState ? tableDisplayLabel(selectedTableState) : "Free"}</span>
                  {selectedTableDuration ? (
                    <span className="order-modal-duration" aria-label={selectedTableState === "bill_printed" ? `${selectedTable.name}, ${selectedTableDuration}` : `${selectedTable.name} open for ${selectedTableDuration}`}>
                      <Clock3 size={12} aria-hidden="true" />
                      {selectedTableState === "bill_printed" ? selectedTableDuration.replace(/^Billed /, "") : selectedTableDuration}
                    </span>
                  ) : null}
                </span>
                {bootstrap.activeMenuEvent ? (
                  <span className="workspace-event-menu" title={`Event mode: ${bootstrap.activeMenuEvent.name}`}>
                    <PartyPopper size={13} aria-hidden="true" />
                    <span>{bootstrap.activeMenuEvent.name}</span>
                  </span>
                ) : null}
                {bootstrap.setup?.printerOutputMode === "test" && (
                  <span className="workspace-print-test" title="Print jobs are logged without printing"><Printer size={13} aria-hidden="true" /> Test mode</span>
                )}
                <DialogPrimitive.Description className="sr-only">Add items, review kitchen tickets and settle this table's bill.</DialogPrimitive.Description>
              </div>
              <div className="order-panel-tabs" role="group" aria-label={`${selectedTable.name} order panels`}>
                {orderPanels.map((panel) => (
                  <button
                    key={panel.value}
                    type="button"
                    aria-pressed={orderPanel === panel.value}
                    className={orderPanel === panel.value ? "active" : ""}
                    onClick={() => setOrderPanel(panel.value)}
                  >
                    <panel.icon size={15} aria-hidden="true" />
                    {panel.label}
                    {panel.value === "new" && selectedDraftQuantity > 0 && <span className="order-panel-count" aria-hidden="true">{selectedDraftQuantity}</span>}
                    {panel.value === "sent" && selectedTable.sent_item_count > 0 ? <span className="order-panel-count" aria-hidden="true">{selectedTable.sent_item_count}</span> : null}
                  </button>
                ))}
              </div>
              <div className="order-modal-actions">
                {menuOpen ? <button
                  type="button"
                  className="order-header-icon"
                  aria-label="Hide menu"
                  title="Hide menu"
                  onClick={() => { setSearch(""); setSaleGroupFilter(null); searchInput.current?.focus(); }}
                >
                  <PanelLeftClose size={17} />
                </button> : null}
                <button type="button" className="order-header-icon" onClick={clearSelectedTable} aria-label="Close selected table" title="Close (Esc)">
                  <X size={18} />
                </button>
              </div>
            </header>
            <div className={`order-modal-layout ${menuOpen ? "menu-open" : "menu-closed"}${orderPanel === "new" ? " has-menu-controls" : ""}`}>
              {orderPanel === "new" ? (
                <section className="menu-browser order-menu-panel" aria-label="Menu" inert={sending}>
                  <div className="menu-browser-head">
                    <label className="menu-search">
                      <Search size={15} aria-hidden="true" />
                      <input
                        autoFocus
                        ref={searchInput}
                        aria-label="Search dishes"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        onKeyDown={menuKeyboard.onKeyDown}
                        placeholder="Search dish"
                      />
                      {hasSearch ? (
                        <button type="button" className="menu-search-clear" aria-label="Clear search" onClick={() => { setSearch(""); searchInput.current?.focus(); }}>
                          <X size={14} />
                        </button>
                      ) : null}
                    </label>
                    <div className="menu-filter-row" role="group" aria-label="Menu filters">
                      {saleGroupKinds.map(([kind, label]) => (
                        <button
                          key={kind}
                          type="button"
                          aria-pressed={!hasSearch && activeSaleGroup === kind}
                          className={`menu-filter-chip category-${kind}${!hasSearch && activeSaleGroup === kind ? " active" : ""}`}
                          onClick={() => { setSaleGroupFilter(!hasSearch && activeSaleGroup === kind ? null : kind as SaleGroupKind); setSearch(""); }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {menuOpen ? <MenuResultSection
                    title={hasSearch ? `${menuMatches.length} ${menuMatches.length === 1 ? "match" : "matches"}` : `${menuMatches.length} ${menuMatches.length === 1 ? "dish" : "dishes"}`}
                    onShowMore={menuMatches.length > activeItems.length ? () => setMenuLimit((limit) => limit + MENU_PAGE_SIZE) : undefined}
                    items={activeItems}
                    mixed={hasSearch}
                    draftCounts={selectedDraftCounts}
                    selectedTableId={selectedTable.id}
                    onAdd={addDraftItem}
                    activeItemId={activeKeyboardItemId}
                    onItemPointerMove={menuKeyboard.onPointerMove}
                    setItemElement={menuKeyboard.setItemElement}
                    emptyText={hasSearch ? "Check the spelling or clear your search." : "Add active dishes in Settings."}
                  /> : null}
                </section>
              ) : null}
              <TableWorkspace
                key={selectedTable.id}
                tableId={selectedTable.id}
                tableName={selectedTable.name}
                bootstrap={bootstrap}
                setNotice={setNotice}
                requestManagerApproval={requestManagerApproval}
                operationNotice={operationNotice}
                menuVisible={orderPanel === "new"}
              />
            </div>
          </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
      ) : null}
    </div>
  );
}
