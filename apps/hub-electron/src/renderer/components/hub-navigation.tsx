import { useEffect, useRef, useState } from "react";
import {
  BadgeIndianRupee,
  CalendarDays,
  ChefHat,
  Bike,
  ChevronRight,
  CloudUpload,
  LockKeyhole,
  LockKeyholeOpen,
  PartyPopper,
  PanelLeftClose,
  PanelLeftOpen,
  Printer,
  ReceiptText,
  Search,
  Settings2,
  ShieldCheck,
  TriangleAlert,
  Wine,
} from "lucide-react";
import type { Bootstrap } from "../hub-api.js";
import type { HubView } from "../store.js";
import { useKeyboardListNavigation } from "../hooks/use-keyboard-list-navigation.js";
import { advancedSections, setupSections } from "./setup/settings-sections.js";
import { openHubSection } from "./setup/settings-workspace.js";
import { Button } from "./ui/button.js";
import { Dialog } from "./ui/dialog.js";
import { useRestaurantBranding } from "../lib/branding.js";
import { printQueueCounts } from "../lib/print-queue.js";

export const hubNavigation = [
  {
    view: "orders",
    label: "Orders",
    description: "Tables, menu and billing",
    icon: ReceiptText,
    group: "Service",
    keywords: "take order bill table check",
  },
  {
    view: "deliveries",
    label: "Delivery",
    description: "Swiggy and Zomato orders, pickups and history",
    icon: Bike,
    group: "Service",
    keywords: "online orders aggregator swiggy zomato delivery driver rider",
  },
  {
    view: "kitchen",
    label: "Kitchen",
    description: "Live kitchen and counter tickets",
    icon: ChefHat,
    group: "Service",
    keywords: "kot bot preparation ready",
  },
  {
    view: "alcohol",
    label: "Alcohol",
    description: "Catalog and stock movements",
    icon: Wine,
    group: "Management",
    keywords: "liquor inventory stock bottle",
  },
  {
    view: "events",
    label: "Events",
    description: "A separate menu for each event",
    icon: PartyPopper,
    group: "Management",
    keywords: "event mode party festival catering special menu",
  },
  {
    view: "reports",
    label: "Reports",
    description: "Sales, payments and history",
    icon: BadgeIndianRupee,
    group: "Management",
    keywords: "history export sales tally business day",
  },
  {
    view: "setup",
    label: "Settings",
    description: "Restaurant, printers and staff devices",
    icon: Settings2,
    group: "Configuration",
    keywords: "setup printer qr floor menu dish payment device",
  },
  {
    view: "advanced",
    label: "Administration",
    description: "Security, backups and updates",
    icon: ShieldCheck,
    group: "Configuration",
    keywords: "advanced master pin manager backup update tax reset",
  },
] as const satisfies ReadonlyArray<{
  view: HubView;
  label: string;
  description: string;
  icon: typeof ReceiptText;
  group: string;
  keywords: string;
}>;

const destinations = [
  ...hubNavigation.map((page) => ({ ...page, id: page.view })),
  ...[...setupSections, ...advancedSections].map((section) => ({
    ...section,
    label: section.title,
  })),
];

const businessDayFormat = new Intl.DateTimeFormat("en-IN", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export function WorkspaceStatus({ bootstrap }: { bootstrap: Bootstrap }) {
  const date = bootstrap.currentBusinessDay.business_date;
  const mode = bootstrap.setup?.printerOutputMode;
  const pendingSync = bootstrap.syncStatus?.counts?.pending ?? 0;
  const { failed } = printQueueCounts(bootstrap);
  return (
    <>
      <time className="workspace-day" dateTime={date} title="Business date">
        <CalendarDays size={15} aria-hidden />
        <span className="sr-only">Business date </span>
        {businessDayFormat.format(new Date(date))}
      </time>
      {pendingSync > 0 && (
        <button
          className="workspace-status"
          title="Open sync & support"
          onClick={() => openHubSection("support")}
        >
          <CloudUpload size={15} aria-hidden />
          {pendingSync} pending sync
        </button>
      )}
      {mode && (
        <button
          className={`workspace-status ${mode}`}
          title="Open printers & receipts"
          onClick={() => openHubSection("printers")}
        >
          <Printer size={15} aria-hidden />
          {mode === "live" ? "Live printing" : "Test printing"}
          <ChevronRight size={14} aria-hidden />
        </button>
      )}
      {failed > 0 && (
        <button
          className="workspace-status failed"
          title="Review failed or interrupted print jobs"
          onClick={() => openHubSection("print-queue")}
        >
          <TriangleAlert size={15} aria-hidden />
          {failed} failed <span className="sr-only">print {failed === 1 ? "job" : "jobs"}</span>
        </button>
      )}
    </>
  );
}

export function HubNavigation({
  view,
  onChange,
  unlocked,
  managerPinConfigured,
  deliveryCount = 0,
  onUnlock,
  onLock,
}: {
  view: HubView;
  onChange: (view: HubView) => void;
  unlocked: boolean;
  managerPinConfigured: boolean;
  deliveryCount?: number;
  onUnlock: () => void;
  onLock: () => void;
}) {
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem("hub-sidebar-collapsed") === "true",
  );
  const [searchOpen, setSearchOpen] = useState(false);
  const brand = useRestaurantBranding();
  const [failedLogo, setFailedLogo] = useState<string | null>(null);
  const searchOpener = useRef<HTMLElement | null>(null);
  const openSearch = () => {
    searchOpener.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setSearchOpen(true);
  };
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k")
        return;
      if (document.querySelector('[role="dialog"]')) return;
      event.preventDefault();
      openSearch();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  return (
    <>
      <aside
        className={`side-rail${collapsed ? " collapsed" : ""}`}
        aria-label="Main navigation"
      >
        <div className="workspace-brand">
          <span className={`workspace-mark${brand.hasCustomLogo ? " custom" : ""}`} aria-hidden="true">
            {brand.logoUrl && brand.logoUrl !== failedLogo ? <img src={brand.logoUrl} alt="" onError={() => setFailedLogo(brand.logoUrl)} /> : brand.initial}
          </span>
          <div className="workspace-brand-copy">
            <strong title={brand.name ?? undefined}>{brand.name ?? "Restaurant"}</strong>
            <span>Restaurant hub</span>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            className="rail-collapse"
            aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
            aria-expanded={!collapsed}
            onClick={() => {
              const next = !collapsed;
              setCollapsed(next);
              localStorage.setItem("hub-sidebar-collapsed", String(next));
            }}
          >
            {collapsed ? (
              <PanelLeftOpen size={16} />
            ) : (
              <PanelLeftClose size={16} />
            )}
          </Button>
        </div>
        <button
          type="button"
          className="workspace-search"
          aria-label="Go to a page"
          aria-keyshortcuts="Control+k Meta+k"
          onClick={openSearch}
          title="Go to a page (Ctrl+K)"
        >
          <Search size={16} aria-hidden />
          <span>Go to…</span>
          <kbd>Ctrl K</kbd>
        </button>
        <nav aria-label="Hub sections">
          {["Service", "Management", "Configuration"].map((group) => (
            <div className="nav-group" key={group} role="group" aria-label={group}>
              <span className="nav-group-label" aria-hidden>{group}</span>
              {hubNavigation
                .filter((item) => item.group === group)
                .map(({ view: target, label, icon: Icon }) => (
                  <button
                    type="button"
                    key={target}
                    className={`nav-button${view === target ? " active" : ""}`}
                    aria-label={label}
                    aria-current={view === target ? "page" : undefined}
                    title={target === "deliveries" && deliveryCount ? `${deliveryCount} delivery orders need attention` : label}
                    onClick={() => onChange(target)}
                  >
                    <Icon size={18} strokeWidth={1.8} aria-hidden />
                    <span>{label}</span>
                    {target === "deliveries" && deliveryCount > 0 && (
                      <strong className="delivery-attention" aria-live="polite">{deliveryCount > 99 ? "99+" : deliveryCount}</strong>
                    )}
                  </button>
                ))}
            </div>
          ))}
        </nav>
        <div className="rail-session">
          <div className="rail-session-copy">
            {unlocked ? <LockKeyholeOpen size={15} aria-hidden /> : <LockKeyhole size={15} aria-hidden />}
            <span>{unlocked ? "Unlocked" : "Locked"}</span>
          </div>
          <Button
            variant="ghost"
            size="sm"
            title={unlocked ? "Lock hub" : "Unlock setup"}
            aria-label={
              unlocked
                ? "Lock hub"
                : managerPinConfigured
                  ? "Unlock setup"
                  : "Create PIN"
            }
            onClick={unlocked ? onLock : onUnlock}
          >
            {unlocked ? <LockKeyhole size={16} aria-hidden /> : <LockKeyholeOpen size={16} aria-hidden />}
            <span>{unlocked ? "Lock" : managerPinConfigured ? "Unlock" : "Set PIN"}</span>
          </Button>
        </div>
      </aside>
      {searchOpen && (
        <WorkspaceSearch
          onClose={() => setSearchOpen(false)}
          onChange={onChange}
          onCloseAutoFocus={(event) => {
            if (!searchOpener.current?.isConnected) return;
            event.preventDefault();
            searchOpener.current.focus();
          }}
        />
      )}
    </>
  );
}

function WorkspaceSearch({
  onClose,
  onChange,
  onCloseAutoFocus,
}: {
  onClose: () => void;
  onChange: (view: HubView) => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const [query, setQuery] = useState("");
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const results = destinations.filter((item) => {
    if (!terms.length) return "view" in item;
    const text = `${item.label} ${item.description} ${item.keywords}`.toLowerCase();
    return terms.every((term) => text.includes(term));
  });
  const titleMatch = (label: string) => terms.every((term) => label.toLowerCase().includes(term));
  results.sort((a, b) => Number(titleMatch(b.label)) - Number(titleMatch(a.label)));
  const navigate = (item: (typeof destinations)[number]) => {
    if ("view" in item) onChange(item.view);
    else openHubSection(item.id);
    onClose();
  };
  const { activeIndex, onKeyDown, onPointerMove, setItemElement } = useKeyboardListNavigation({
    items: results,
    resetKey: query,
    onCommit: navigate,
  });
  return (
    <Dialog
      open
      title="Go to a page"
      className="command-dialog"
      onCloseAutoFocus={onCloseAutoFocus}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <div className="command-search-field">
        <Search size={18} />
        <input
          autoFocus
          data-autofocus
          aria-label="Search pages"
          role="combobox"
          aria-expanded
          aria-controls="workspace-results"
          aria-activedescendant={
            results[activeIndex]
              ? `workspace-result-${results[activeIndex].id}`
              : undefined
          }
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Search tables, printers, reports…"
        />
      </div>
      <div
        id="workspace-results"
        role="listbox"
        aria-label="Pages"
        className="workspace-results"
      >
        {results.map((item, index) => (
          <button
            id={`workspace-result-${item.id}`}
            role="option"
            aria-selected={index === activeIndex}
            key={item.id}
            ref={(element) => setItemElement(index, element)}
            className={`workspace-result${index === activeIndex ? " selected" : ""}`}
            onPointerMove={(event) => onPointerMove(index, event)}
            onClick={() => navigate(item)}
          >
            <item.icon size={19} />
            <span>
              <strong>{item.label}</strong>
              <small>{item.description}</small>
            </span>
            <ChevronRight size={14} />
          </button>
        ))}
        {!results.length && (
          <p className="command-empty">
            No pages match “{query}”. Try a different name.
          </p>
        )}
      </div>
      <p className="command-hint">
        <span><kbd>↑</kbd> <kbd>↓</kbd> Move</span>
        <span><kbd>Enter</kbd> Open</span>
        <span><kbd>Esc</kbd> Close</span>
      </p>
    </Dialog>
  );
}

export function HubLoading() {
  return (
    <div className="hub-loading" role="status" aria-label="Loading workspace">
      <span className="loading-line" />
      <span className="loading-line short" />
      <div className="loading-grid">
        <span />
        <span />
        <span />
      </div>
      <span className="sr-only">Loading workspace…</span>
    </div>
  );
}
