// Cash flow forecast: the cash in the bank and tills today, plus what is due to come in and go out.
//
// Firm amounts come from the books: customer invoices and supplier bills that are still open, by due date,
// and purchase orders that will turn into bills. Two lines are estimates from the recent run rate:
// counter / cash sales (last 4 weeks) and running costs such as salaries, rent and power (last 90 days).

import type { ErpData } from "@/lib/types";
import { bankAccounts, balance, descendants, allGL, outstanding, recs, round2 } from "./ledger";
import { ymd } from "./trends";

export type FlowKind = "receivable" | "counter" | "payable" | "po" | "restock" | "running";

export interface FlowLine {
  date: string; // when the cash is expected (overdue items are expected today)
  due: string; // the real due date
  kind: FlowKind;
  dir: "in" | "out";
  party: string;
  voucherNo?: string;
  amount: number;
  overdue: boolean;
}

export const KIND_LABEL: Record<FlowKind, string> = {
  receivable: "Customer payments due",
  counter: "Counter & cash sales (estimate)",
  payable: "Supplier bills due",
  po: "Purchase orders to be billed",
  restock: "New stock purchases (estimate)",
  running: "Salaries, rent & running costs (estimate)",
};

export type Horizon = "week" | "month" | "30d" | "90d";
export const HORIZONS: { id: Horizon; label: string }[] = [
  { id: "week", label: "This week" },
  { id: "month", label: "This month" },
  { id: "30d", label: "Next 30 days" },
  { id: "90d", label: "Next 90 days" },
];

const addDays = (iso: string, n: number) => {
  const t = new Date(iso + "T00:00:00");
  t.setDate(t.getDate() + n);
  return ymd(t);
};
const daysBetween = (a: string, b: string) =>
  Math.round((new Date(b + "T00:00:00").getTime() - new Date(a + "T00:00:00").getTime()) / 864e5);

/** from today to the end of the horizon, both days included */
export function horizonRange(h: Horizon, now = new Date()) {
  const from = ymd(now);
  let to: string;
  if (h === "week") {
    const dow = now.getDay(); // 0 = Sunday: the week runs to Sunday
    to = addDays(from, dow === 0 ? 0 : 7 - dow);
  } else if (h === "month") to = ymd(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  else to = addDays(from, h === "30d" ? 29 : 89);
  return { from, to, days: daysBetween(from, to) + 1 };
}

export function cashForecast(d: ErpData, now = new Date()) {
  const today = ymd(now);

  /* cash today, account by account */
  const accounts = bankAccounts(d)
    .filter((a) => !a.isGroup)
    .map((a) => ({ id: a.id, name: a.name, type: a.accountType, balance: balance(d, a.id, { to: today }) }))
    .filter((a) => Math.abs(a.balance) > 0.005);
  const cashNow = round2(accounts.reduce((s, a) => s + a.balance, 0));

  /* open invoices and bills, by due date */
  const dueMap = new Map<string, string>();
  for (const r of recs(d, "sales-invoice")) if (r.dueDate) dueMap.set(r.name, r.dueDate);
  for (const r of recs(d, "purchase-invoice")) if (r.dueDate) dueMap.set(r.name, r.dueDate);
  const terms = (party: string, type: "Customer" | "Supplier") => {
    if (type === "Customer")
      return Number(recs(d, "customer").find((c) => c.name === party)?.paymentTermsDays ?? 30) || 30;
    return d.suppliers.find((s) => s.name === party)?.paymentTermsDays ?? 30;
  };
  const lines: FlowLine[] = [];
  for (const [type, kind, dir] of [
    ["Customer", "receivable", "in"],
    ["Supplier", "payable", "out"],
  ] as const) {
    for (const o of outstanding(d, type, today)) {
      if (o.outstanding <= 0.5) continue;
      const due = dueMap.get(o.voucherNo) ?? addDays(o.date, terms(o.party, type));
      const overdue = due < today;
      lines.push({
        date: overdue ? today : due,
        due,
        kind,
        dir,
        party: o.party || "—",
        voucherNo: o.voucherNo,
        amount: o.outstanding,
        overdue,
      });
    }
  }

  /* purchase orders still to be delivered: billed on delivery, paid after the supplier's credit days */
  for (const po of d.purchaseOrders) {
    if (po.status !== "sent" && po.status !== "partial") continue;
    const left = po.lines.reduce((s, l) => s + Math.max(0, l.qty - l.receivedQty) * l.unitPrice, 0);
    if (left <= 0.5) continue;
    const sup = d.suppliers.find((s) => s.id === po.supplierId);
    const due = addDays(po.expectedOn < today ? today : po.expectedOn, sup?.paymentTermsDays ?? 30);
    lines.push({
      date: due,
      due,
      kind: "po",
      dir: "out",
      party: sup?.name ?? "Supplier",
      voucherNo: po.poNo,
      amount: round2(left),
      overdue: false,
    });
  }

  /* run rates for the estimates */
  const from28 = addDays(today, -28);
  const counterPerDay =
    d.transactions
      .filter((t) => t.type === "selling" && t.paid && t.date >= from28 && t.date < today)
      .reduce((s, t) => s + t.amount, 0) / 28;
  const from90 = addDays(today, -90);
  const running = descendants(d, "indirect-expenses");
  running.delete("depreciation"); // not a cash cost
  const runningPerDay =
    allGL(d)
      .filter((e) => running.has(e.account) && e.date >= from90 && e.date < today)
      .reduce((s, e) => s + e.debit - e.credit, 0) / 90;

  // new stock bought from now on is paid after about 30 days of credit, so it only counts from day 31
  const buyPerDay =
    d.transactions
      .filter((t) => t.type === "buying" && t.date >= from90 && t.date < today)
      .reduce((s, t) => s + t.amount, 0) / 90;
  const restockFrom = addDays(today, 30);

  /** totals for a date range */
  const total = (from: string, to: string) => {
    const days = daysBetween(from, to) + 1;
    const pick = (k: FlowKind) =>
      lines.filter((l) => l.kind === k && l.date >= from && l.date <= to).reduce((s, l) => s + l.amount, 0);
    const parts: Record<FlowKind, number> = {
      receivable: pick("receivable"),
      counter: counterPerDay * days,
      payable: pick("payable"),
      po: pick("po"),
      restock:
        to < restockFrom ? 0 : buyPerDay * (daysBetween(from > restockFrom ? from : restockFrom, to) + 1),
      running: Math.max(0, runningPerDay) * days,
    };
    const cashIn = parts.receivable + parts.counter;
    const cashOut = parts.payable + parts.po + parts.restock + parts.running;
    return { from, to, days, parts, cashIn, cashOut, net: cashIn - cashOut };
  };

  const horizons = Object.fromEntries(
    HORIZONS.map((h) => {
      const r = horizonRange(h.id, now);
      return [h.id, total(r.from, r.to)];
    }),
  ) as Record<Horizon, ReturnType<typeof total>>;

  /* 13 weeks ahead, Monday to Sunday, with the balance carried forward */
  const weeks: {
    week: string;
    from: string;
    to: string;
    cashIn: number;
    cashOut: number;
    balance: number;
  }[] = [];
  let run = cashNow;
  let start = today;
  for (let i = 0; i < 13; i++) {
    const dow = new Date(start + "T00:00:00").getDay();
    const end = addDays(start, dow === 0 ? 0 : 7 - dow);
    const t = total(start, end);
    run += t.net;
    weeks.push({
      week:
        i === 0
          ? "This week"
          : new Date(start + "T00:00:00").toLocaleDateString("en-CA", { day: "numeric", month: "short" }),
      from: start,
      to: end,
      cashIn: round2(t.cashIn),
      cashOut: round2(t.cashOut),
      balance: round2(run),
    });
    start = addDays(end, 1);
  }

  const overdueIn = lines.filter((l) => l.dir === "in" && l.overdue).reduce((s, l) => s + l.amount, 0);
  const overdueOut = lines.filter((l) => l.dir === "out" && l.overdue).reduce((s, l) => s + l.amount, 0);
  const lowest = weeks.reduce((m, w) => (w.balance < m.balance ? w : m), weeks[0]);

  return {
    today,
    cashNow,
    accounts,
    lines: lines.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount),
    horizons,
    weeks,
    counterPerDay,
    runningPerDay,
    buyPerDay,
    overdueIn,
    overdueOut,
    lowest,
    total,
  };
}
