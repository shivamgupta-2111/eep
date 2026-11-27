import type { ErpData } from "../types";
import { isoDate, today } from "../utils";
import { allGL, balance, batchBalances, item, outstanding, recs, stockBins, whName } from "./ledger";
import { REPORTS, defaultFilters, periods } from "./reports";
import { FY_START } from "./seed";
import { poValue } from "../perf";

const t = () => isoDate(today());
const monthStart = () => t().slice(0, 8) + "01";
const daysAgo = (n: number) => isoDate(new Date(today().getTime() - n * 86400000));

export function cashAndBank(d: ErpData) {
  return balance(d, "cash") + balance(d, "bank-accounts");
}

export function monthlyPL(d: ErpData, months = 8) {
  const from = isoDate(new Date(today().getFullYear(), today().getMonth() - months + 1, 1));
  const ps = periods(from < FY_START ? from : from, t(), "Monthly");
  const gl = allGL(d);
  return ps.map((p) => {
    let inc = 0,
      exp = 0,
      cogs = 0;
    for (const e of gl) {
      if (e.date < p.start || e.date > p.end) continue;
      if (e.account.startsWith("sales-") || e.account === "other-income") inc += e.credit - e.debit;
      else if (["cogs", "stock-adj", "eiv"].includes(e.account)) cogs += e.debit - e.credit;
      else if (d.erp.accounts.find((a) => a.id === e.account)?.rootType === "Expense")
        exp += e.debit - e.credit;
    }
    return {
      month: p.label,
      income: Math.round(inc),
      expenses: Math.round(exp + cogs),
      profit: Math.round(inc - exp - cogs),
    };
  });
}

export function salesKpis(d: ErpData) {
  const gl = allGL(d);
  const sum = (from: string, to: string) =>
    gl
      .filter((e) => e.account.startsWith("sales-") && e.date >= from && e.date <= to)
      .reduce((s, e) => s + e.credit - e.debit, 0);
  const ar = outstanding(d, "Customer").filter((o) => o.outstanding > 0.5);
  const overdue = ar.filter((o) => o.date < daysAgo(30)).reduce((s, o) => s + o.outstanding, 0);
  const openQ = recs(d, "quotation").filter(
    (q) => q.docstatus === 1 && q.status === "Open" && q.validTill >= t(),
  );
  const toBill = recs(d, "delivery-note").filter((x) => x.docstatus === 1 && !x.billedBy);
  return {
    thisMonth: sum(monthStart(), t()),
    ytd: sum(FY_START, t()),
    receivable: ar.reduce((s, o) => s + o.outstanding, 0),
    overdue,
    openQuotes: openQ.length,
    openQuoteValue: openQ.reduce((s, q) => s + (q.grandTotal ?? 0), 0),
    toBill: toBill.length,
    toBillValue: toBill.reduce((s, x) => s + (x.grandTotal ?? 0), 0),
  };
}

export function buyingKpis(d: ErpData) {
  const gl = allGL(d);
  const bought = gl
    .filter((e) => e.account === "stock" && e.voucherType === "Purchase Receipt" && e.date >= monthStart())
    .reduce((s, e) => s + e.debit - e.credit, 0);
  const openPO = d.purchaseOrders.filter((p) => p.status === "sent" || p.status === "partial");
  const ap = outstanding(d, "Supplier").filter((o) => o.outstanding > 0.5);
  const mr = recs(d, "material-request").filter((x) => x.docstatus === 1 && x.status === "Pending");
  return {
    thisMonth: bought,
    openPO: openPO.length,
    openPOValue: openPO.reduce((s, p) => s + poValue(p), 0),
    payable: ap.reduce((s, o) => s + o.outstanding, 0),
    payableOverdue: ap.filter((o) => o.date < daysAgo(30)).reduce((s, o) => s + o.outstanding, 0),
    pendingMR: mr.length,
  };
}

export function stockKpis(d: ErpData) {
  const bins = stockBins(d);
  let value = 0;
  const byWh = new Map<string, number>();
  const byItem = new Map<string, number>();
  for (const b of bins) {
    const it = item(d, b.itemCode);
    if (!it) continue;
    const v = b.qty * (it.valuationRate || 0);
    value += v;
    byWh.set(whName(d, b.warehouse), (byWh.get(whName(d, b.warehouse)) ?? 0) + v);
    byItem.set(it.itemName, (byItem.get(it.itemName) ?? 0) + v);
  }
  const low = recs(d, "item").filter(
    (it) =>
      !it.disabled &&
      bins.filter((b) => b.itemCode === it.name).reduce((s, b) => s + b.qty, 0) <= (it.reorderLevel ?? 0),
  ).length;
  const moves30 = d.erp.sle.filter((e) => e.date >= daysAgo(30));
  const bal = batchBalances(d);
  const expiring = recs(d, "batch").filter(
    (b) =>
      (bal.get(b.name) ?? 0) > 0 &&
      b.expiryDate &&
      b.expiryDate <= isoDate(new Date(today().getTime() + 30 * 86400000)),
  );
  const flow = periods(daysAgo(150), t(), "Monthly").map((p) => {
    let inV = 0,
      outV = 0;
    for (const e of d.erp.sle)
      if (e.date >= p.start && e.date <= p.end)
        e.qty > 0 ? (inV += e.qty * e.rate) : (outV -= e.qty * e.rate);
    return { month: p.label, in: Math.round(inV), out: Math.round(outV) };
  });
  return {
    value,
    low,
    moves30: moves30.length,
    expiring: expiring.length,
    expiringBatches: expiring,
    byWarehouse: [...byWh.entries()].map(([warehouse, v]) => ({ warehouse, value: Math.round(v) })),
    topItems: [...byItem.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([name, v]) => ({ name, value: Math.round(v) })),
    flow,
  };
}

export function accountingKpis(d: ErpData) {
  const pl = REPORTS["profit-and-loss"].run(d, { ...defaultFilters(), periodicity: "Yearly" });
  const np = pl.rows.find((r) => r.account === "Net profit / (loss)")?.total ?? 0;
  const inc = pl.rows.find((r) => r.account === "Income")?.total ?? 0;
  return {
    cash: cashAndBank(d),
    receivable: outstanding(d, "Customer").reduce((s, o) => s + Math.max(0, o.outstanding), 0),
    payable: outstanding(d, "Supplier").reduce((s, o) => s + Math.max(0, o.outstanding), 0),
    netProfit: np,
    income: inc,
    margin: inc ? (np / inc) * 100 : 0,
    gstPayable:
      -(balance(d, "out-cgst") + balance(d, "out-sgst")) - (balance(d, "in-cgst") + balance(d, "in-sgst")),
    draftDocs: ["sales-invoice", "payment-entry", "journal-entry"].reduce(
      (s, k) => s + recs(d, k).filter((x) => x.docstatus === 0).length,
      0,
    ),
  };
}

export function topParties(d: ErpData, kind: "Customer" | "Supplier", n = 6) {
  const res = REPORTS[kind === "Customer" ? "sales-analytics" : "purchase-analytics"].run(d, {
    ...defaultFilters(),
    periodicity: "Yearly",
    groupBy: kind,
  });
  return res.rows
    .filter((r) => !r._bold)
    .slice(0, n)
    .map((r) => ({ name: r.name, value: Math.round(r.total) }));
}

/** the shop counters: today's takings and who's on a till right now */
export function posKpis(d: ErpData, date = t()) {
  const bills = recs(d, "pos-invoice").filter((b) => b.docstatus === 1 && b.postingDate === date);
  const sign = (b: Record<string, any>) => (b.isReturn ? -1 : 1);
  const modes: Record<string, number> = {};
  for (const b of bills)
    for (const p of b.payments ?? [])
      modes[p.mode] = (modes[p.mode] ?? 0) + sign(b) * (p.amount - (p.mode === "Cash" ? b.changeAmount : 0));
  const sales = bills.filter((b) => !b.isReturn);
  const takings = bills.reduce((s, b) => s + sign(b) * b.roundedTotal, 0);
  const open = recs(d, "pos-opening-entry")
    .filter((x) => x.docstatus === 1 && x.status === "Open")
    .map((x) => {
      const mine = recs(d, "pos-invoice").filter((b) => b.openingEntry === x.name && b.docstatus === 1);
      return {
        name: x.name,
        cashier: x.cashier as string,
        counter: x.posProfile as string,
        since: x.periodStart as string,
        bills: mine.filter((b) => !b.isReturn).length,
        takings: mine.reduce((s, b) => s + sign(b) * b.roundedTotal, 0),
      };
    });
  return {
    takings,
    bills: sales.length,
    returns: bills.length - sales.length,
    avg: sales.length ? sales.reduce((s, b) => s + b.roundedTotal, 0) / sales.length : 0,
    modes,
    open,
  };
}
