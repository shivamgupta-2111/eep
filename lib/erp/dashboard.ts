// The admin dashboard's numbers for any period, section and store (the filter bar at the top).

import type { ErpData, Section } from "@/lib/types";
import { change, saleLines, ymd, type Mover, type SaleLine } from "./trends";
import { stores } from "./stores";

export type DashPeriod = "mtd" | "qtd" | "ytd" | "6m" | "custom";
export interface DashFilter {
  period: DashPeriod;
  from: string;
  to: string;
  section: Section | "all";
  store: string; // store id or "all"
}

export const DASH_PERIODS: { id: DashPeriod; label: string }[] = [
  { id: "mtd", label: "This month" },
  { id: "qtd", label: "This quarter" },
  { id: "ytd", label: "This year (FY)" },
  { id: "6m", label: "Last 6 months" },
  { id: "custom", label: "Custom" },
];

const shift = (d: Date, days: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + days);
  return x;
};
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;

/** the chosen range and the same-length range just before it */
export function dashRange(f: DashFilter, now = new Date()) {
  const t = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let from: Date;
  if (f.period === "mtd") from = new Date(t.getFullYear(), t.getMonth(), 1);
  else if (f.period === "qtd") {
    // Indian financial quarters: Apr–Jun, Jul–Sep, Oct–Dec, Jan–Mar
    const q = Math.floor(((t.getMonth() + 9) % 12) / 3);
    const startMonth = (q * 3 + 3) % 12;
    from = new Date(startMonth > t.getMonth() ? t.getFullYear() - 1 : t.getFullYear(), startMonth, 1);
  } else if (f.period === "ytd") from = new Date(t.getMonth() >= 3 ? t.getFullYear() : t.getFullYear() - 1, 3, 1);
  else if (f.period === "6m") from = new Date(t.getFullYear(), t.getMonth() - 5, 1);
  else from = new Date((f.from || ymd(t)) + "T00:00:00");
  const to = f.period === "custom" ? f.to || ymd(t) : ymd(t);
  const cur = { from: ymd(from), to };
  const n = days(cur.from, cur.to);
  const prev = { from: ymd(shift(new Date(cur.from + "T00:00:00"), -n)), to: ymd(shift(new Date(cur.from + "T00:00:00"), -1)) };
  return { cur, prev, n };
}

export function dashData(d: ErpData, f: DashFilter, now = new Date()) {
  const { cur, prev, n } = dashRange(f, now);
  const inR = (date: string, r: { from: string; to: string }) => date >= r.from && date <= r.to;
  const secOk = (s?: string) => f.section === "all" || s === f.section;
  const txns = d.transactions.filter((t) => !t.archived && secOk(t.section));
  const allLines = saleLines(d).filter((l) => secOk(l.section) && (f.store === "all" || l.storeId === f.store));
  const byStore = f.store !== "all";

  // sales: from the books (every sale), or from that store's bills when a store is picked
  const salesIn = (r: { from: string; to: string }) =>
    byStore
      ? allLines.filter((l) => inR(l.date, r)).reduce((s, l) => s + l.amount, 0)
      : txns.filter((t) => t.type === "selling" && inR(t.date, r)).reduce((s, t) => s + t.amount, 0);
  const buysIn = (r: { from: string; to: string }) =>
    txns.filter((t) => t.type === "buying" && inR(t.date, r)).reduce((s, t) => s + t.amount, 0);
  const expIn = (r: { from: string; to: string }) =>
    txns.filter((t) => t.type === "expense" && inR(t.date, r)).reduce((s, t) => s + t.amount, 0);

  const sales = { cur: salesIn(cur), prev: salesIn(prev) };
  const buys = { cur: buysIn(cur), prev: buysIn(prev) };
  const expense = expIn(cur);

  // the chart: by day for short ranges, by month for longer ones
  const daily = n <= 45;
  const buckets: { label: string; from: string; to: string; selling: number; buying: number }[] = [];
  if (daily) {
    // early in a period, show at least the last two weeks so the line has a shape
    const span = Math.max(n, 14);
    const start = shift(new Date(cur.to + "T00:00:00"), -(span - 1));
    for (let i = 0; i < span; i++) {
      const day = ymd(shift(start, i));
      buckets.push({
        label: new Date(day + "T00:00:00").toLocaleDateString("en-CA", { day: "numeric", month: "short" }),
        from: day,
        to: day,
        selling: 0,
        buying: 0,
      });
    }
  } else {
    const s = new Date(cur.from + "T00:00:00");
    for (let m = new Date(s.getFullYear(), s.getMonth(), 1); ymd(m) <= cur.to; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
      const end = new Date(m.getFullYear(), m.getMonth() + 1, 0);
      buckets.push({
        label: m.toLocaleDateString("en-CA", { month: "short", year: "2-digit" }),
        from: ymd(m) < cur.from ? cur.from : ymd(m),
        to: ymd(end) > cur.to ? cur.to : ymd(end),
        selling: 0,
        buying: 0,
      });
    }
  }
  for (const b of buckets) {
    b.selling = salesIn(b);
    b.buying = buysIn(b);
  }

  const sectionSales = (["grocery", "bright-idea", "raw-material"] as const).map((s) => ({
    key: s,
    value: byStore
      ? allLines.filter((l) => l.section === s && inR(l.date, cur)).reduce((t, l) => t + l.amount, 0)
      : d.transactions
          .filter((t) => !t.archived && t.type === "selling" && t.section === s && inR(t.date, cur))
          .reduce((t, x) => t + x.amount, 0),
  }));

  const storeSales = stores(d).map((st) => ({
    id: st.id as string,
    label: String(st.storeName ?? st.name).replace(/ Store$/, ""),
    value: saleLines(d)
      .filter((l) => l.storeId === st.id && secOk(l.section) && inR(l.date, cur))
      .reduce((s, l) => s + l.amount, 0),
  }));

  const lc = allLines.filter((l) => inR(l.date, cur));
  const lp = allLines.filter((l) => inR(l.date, prev));
  const items = itemMovers(lc, lp);

  return {
    cur,
    prev,
    sales: { ...sales, change: change(sales.cur, sales.prev) },
    buys: { ...buys, change: change(buys.cur, buys.prev) },
    net: sales.cur - buys.cur - expense,
    expense,
    buckets,
    daily,
    sectionSales,
    storeSales,
    top: items.filter((m) => m.cur > 0).sort((a, b) => b.cur - a.cur).slice(0, 5),
    falling: items
      .filter((m) => m.cur < m.prev)
      .sort((a, b) => a.cur - a.prev - (b.cur - b.prev))
      .slice(0, 5),
  };
}

const SECTION_LABEL: Record<string, string> = {
  grocery: "Grocery",
  "bright-idea": "Bright Idea",
  "raw-material": "Raw Material",
};

function itemMovers(cur: SaleLine[], prev: SaleLine[]): Mover[] {
  const m = new Map<string, Mover>();
  const get = (l: SaleLine) =>
    m.get(l.code) ??
    m
      .set(l.code, {
        key: l.code,
        label: l.name,
        sub: l.section ? SECTION_LABEL[l.section] : undefined,
        cur: 0,
        prev: 0,
        qty: 0,
        change: null,
      })
      .get(l.code)!;
  for (const l of cur) {
    const x = get(l);
    x.cur += l.amount;
    x.qty += l.qty;
  }
  for (const l of prev) get(l).prev += l.amount;
  for (const x of m.values()) x.change = change(x.cur, x.prev);
  return [...m.values()];
}
