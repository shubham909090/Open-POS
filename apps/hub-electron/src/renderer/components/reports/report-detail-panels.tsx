import { type ReactNode, useState } from "react";
import { formatInr } from "@gaurav-pos/shared";
import { Download, Search } from "lucide-react";
import { type CloseSummary, type DailyReportDetail, type RangeReportDetail } from "../../hub-api.js";
import { ReportHistoryPanel } from "./report-history-panel.js";
import { buildItemSummaryExport } from "./item-summary-export.js";
import { triggerDownload } from "../../lib/download.js";

const DETAIL_PAGE_SIZE = 6;
type ReportSummary = CloseSummary | DailyReportDetail | RangeReportDetail;

export function ReportDetailPanels({ summary, billHistoryPlaceholder }: { summary: ReportSummary; billHistoryPlaceholder?: ReactNode }) {
  const hasBillSummaries = Array.isArray(summary.billSummaries);
  const bills = [...(summary.billSummaries ?? [])].sort((left, right) => (right.billNumber ?? 0) - (left.billNumber ?? 0));
  const groups = summary.groupSummaries ?? [];
  const payments = getPaymentTotals(summary, bills);

  return (
    <div className="report-detail-grid">
      <section className="report-detail-card">
        <div className="mini-title">
          <strong>Payments</strong>
          <span>{formatInr(payments.total)} collected</span>
        </div>
        <PaymentBreakdown totals={payments} />
      </section>

      <section className="report-detail-card">
        <div className="mini-title">
          <strong>Sale & tax categories</strong>
          <span>{groups.length} {groups.length === 1 ? "category" : "categories"}</span>
        </div>
        <div className="report-table-wrap">
          <table className="data-table" aria-label="Sale and tax categories">
            <thead>
              <tr>
                <th scope="col">Category</th>
                <th scope="col" className="numeric-cell">Qty</th>
                <th scope="col" className="numeric-cell">Tax</th>
                <th scope="col" className="numeric-cell">Sales</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((group) => (
                <tr key={group.saleGroupId}>
                  <td className="strong-cell">
                    {group.name}
                    {group.ncQuantity > 0 ? <small>{group.ncQuantity} NC</small> : null}
                  </td>
                  <td className="numeric-cell">{group.quantity}</td>
                  <td className="numeric-cell">{formatInr(group.taxPaise)}</td>
                  <td className="numeric-cell">{formatInr(group.finalSalesPaise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!groups.length ? <p className="plain-state">No category totals yet.</p> : null}
        </div>
      </section>

      <ReportHistoryPanel bills={bills} hasBillSummaries={hasBillSummaries} billHistoryPlaceholder={billHistoryPlaceholder} />

      <ItemSummary summary={summary} />
    </div>
  );
}

function ItemSummary({ summary }: { summary: ReportSummary }) {
  const [itemLimit, setItemLimit] = useState(DETAIL_PAGE_SIZE);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("report");
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const items = summary.itemSummaries ?? [];
  const needle = search.trim().toLowerCase();
  const matches = items.filter((item) => !needle
    || item.name.toLowerCase().includes(needle)
    || item.saleGroupName.toLowerCase().includes(needle));
  if (sort === "quantity") matches.sort((a, b) => b.quantity - a.quantity);
  if (sort === "gross") matches.sort((a, b) => b.grossSalesPaise - a.grossSalesPaise);
  if (sort === "name") matches.sort((a, b) => a.name.localeCompare(b.name));

  function changeSearch(value: string) {
    setSearch(value);
    setItemLimit(DETAIL_PAGE_SIZE);
  }

  function downloadItems() {
    try {
      const file = buildItemSummaryExport(summary);
      triggerDownload({ fileName: file.fileName, blob: new Blob([file.csv], { type: "text/csv;charset=utf-8" }) });
      setDownloadError(null);
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : "Could not download the item summary. Try again.");
    }
  }

  return (
    <section className="report-detail-card item-summary-panel">
      <div className="mini-title">
        <strong>Item summary</strong>
        <span role="status">Showing {Math.min(itemLimit, matches.length)} of {matches.length} {matches.length === 1 ? "item" : "items"}</span>
        <button type="button" className="secondary-inline compact" disabled={!items.length} onClick={downloadItems}>
          <Download aria-hidden="true" size={16} /> Download item summary
        </button>
      </div>
      {items.length ? (
        <div className="item-summary-tools">
          <label className="history-search">
            <Search size={15} aria-hidden="true" />
            <input type="search" value={search} placeholder="Item or category" aria-label="Search item summary"
              onChange={(event) => changeSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Escape" || !search) return;
                event.preventDefault();
                event.stopPropagation();
                changeSearch("");
              }} />
          </label>
          <select aria-label="Sort item summary" value={sort}
            onChange={(event) => { setSort(event.target.value); setItemLimit(DETAIL_PAGE_SIZE); }}>
            <option value="report">Report order</option>
            <option value="quantity">Most sold</option>
            <option value="gross">Highest gross sales</option>
            <option value="name">Name A–Z</option>
          </select>
          {needle ? <small>CSV includes all {items.length} {items.length === 1 ? "item" : "items"}.</small> : null}
        </div>
      ) : null}
      {downloadError ? <p role="alert" className="warning-text">{downloadError}</p> : null}
      <div className="report-table-wrap">
        <table className="data-table item-summary-table" aria-label="Item sales">
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col">Group</th>
              <th scope="col" className="numeric-cell">Sold</th>
              <th scope="col" className="numeric-cell">Gross</th>
            </tr>
          </thead>
          <tbody>
            {matches.slice(0, itemLimit).map((item) => (
              <tr key={item.menuItemId}>
                <td className="strong-cell">{item.name}</td>
                <td>{item.saleGroupName}</td>
                <td className="numeric-cell">{item.quantity}</td>
                <td className="numeric-cell">{formatInr(item.grossSalesPaise)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!items.length ? <p className="plain-state">No item totals yet.</p> : null}
        {items.length && !matches.length ? (
          <div className="plain-state">
            No matching items. <button type="button" className="secondary-inline compact" onClick={() => changeSearch("")}>Clear search</button>
          </div>
        ) : null}
        {matches.length > itemLimit ? (
          <button type="button" className="load-more-button compact" onClick={() => setItemLimit((limit) => limit + DETAIL_PAGE_SIZE)}>
            Load more items
          </button>
        ) : null}
      </div>
    </section>
  );
}

function PaymentBreakdown({ totals }: { totals: ReturnType<typeof getPaymentTotals> }) {
  const rows = [
    ["Cash", totals.cash],
    ["UPI", totals.upi],
    ["Card", totals.card],
    ["Online", totals.online],
  ] as const;

  return (
    <div className="report-table-wrap">
      <table className="data-table" aria-label="Payments by method">
        <thead>
          <tr>
            <th scope="col">Method</th>
            <th scope="col" className="numeric-cell">Amount</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([method, amount]) => {
            const share = totals.total > 0 && amount >= 0 ? amount / totals.total * 100 : null;
            return (
              <tr key={method}>
                <td>
                  <div className="report-payment-mix">
                    <strong>{method}</strong>
                    {share !== null ? <>
                      <span aria-hidden="true"><i style={{ width: `${Math.min(share, 100)}%` }} /></span>
                      <small>{share > 0 && share < 1 ? "<1" : Math.round(share)}%</small>
                    </> : null}
                  </div>
                </td>
                <td className="numeric-cell">{formatInr(amount)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function getPaymentTotals(summary: ReportSummary, bills: NonNullable<CloseSummary["billSummaries"]>) {
  if ("totalPaymentsPaise" in summary) {
    return {
      cash: summary.cashPaymentsPaise,
      upi: summary.upiPaymentsPaise,
      card: summary.cardPaymentsPaise,
      online: summary.onlinePaymentsPaise,
      total: summary.totalPaymentsPaise,
    };
  }
  const totals = { cash: 0, upi: 0, card: 0, online: 0, total: 0 };
  for (const bill of bills) {
    for (const payment of bill.payments) {
      if (payment.method === "cash") totals.cash += payment.amountPaise;
      if (payment.method === "upi") totals.upi += payment.amountPaise;
      if (payment.method === "card") totals.card += payment.amountPaise;
      if (payment.method === "online") totals.online += payment.amountPaise;
      totals.total += payment.amountPaise;
    }
  }
  return totals;
}
