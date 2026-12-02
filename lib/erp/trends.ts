// Sales trends: what's selling, what's growing, and what's dropping.
// Every number is "this period vs the period just before it", so a fall from $20K to $8K shows up as -60%.

import type { ErpData, Section } from "@/lib/types";
import { fmtMoney } from "@/lib/utils";
import { getRec, recs } from "./ledger";
import { stores } from "./stores";
import type { Rec } from "./types";

export type Period = "7d" | "30d" | "90d" | "mtd" | "6m" | "1y" | "2y" | "3y";

export const PERIODS: { id: Period; label: string }[] = [
  { id: "7d", label: "Last 7 days" },
  { id: "30d", label: "Last 30 days" },
  { id: "90d", label: "Last 90 days" },
  { id: "mtd", label: "This month" },
  { id: "6m", label: "Last 6 months" },
  { id: "1y", label: "Last 12 months" },
  { id: "2y", label: "Last 2 years" },
  { id: "3y", label: "Last 3 years" },
];

/** periods counted in months (shown month by month instead of day by day) */
export const LONG: Partial<Record<Period, number>> = { "6m": 6, "1y": 12, "2y": 24, "3y": 36 };

/** local yyyy-mm-dd (toISOString would slip a day in India before 5:30 am) */
export const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const shift = (d: Date, days: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + days);
  return x;
};

export interface Range {
  from: string;
  to: string;
}

/** the chosen period and the one just before it, the same length */
export function ranges(p: Period, now = new Date()) {
  const t = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (p === "mtd") {
    // 1st of this month to today, against the same days of last month (fair: not a full month vs 1 day)
    const day = t.getDate();
    const prevStart = new Date(t.getFullYear(), t.getMonth() - 1, 1);
    const prevLast = new Date(t.getFullYear(), t.getMonth(), 0).getDate();
    const prevEnd = new Date(t.getFullYear(), t.getMonth() - 1, Math.min(day, prevLast));
    return {
      cur: { from: ymd(new Date(t.getFullYear(), t.getMonth(), 1)), to: ymd(t) },
      prev: { from: ymd(prevStart), to: ymd(prevEnd) },
      days: day,
      vs: `${day === 1 ? "1" : `1–${day}`} ${prevStart.toLocaleDateString("en-CA", { month: "short" })}`,
    };
  }
  const months = LONG[p];
  if (months) {
    // whole months back to the 1st, up to today; against the same stretch one period earlier
    const back = (m: number, day = 1) => {
      const last = new Date(t.getFullYear(), t.getMonth() - m + 1, 0).getDate();
      return new Date(t.getFullYear(), t.getMonth() - m, Math.min(day, last));
    };
    const from = back(months - 1);
    const label = months % 12 === 0 ? `${months / 12} year${months > 12 ? "s" : ""}` : `${months} months`;
    return {
      cur: { from: ymd(from), to: ymd(t) },
      prev: { from: ymd(back(2 * months - 1)), to: ymd(back(months, t.getDate())) },
      days: Math.round((t.getTime() - from.getTime()) / 864e5) + 1,
      months,
      vs: `the ${label} before`,
    };
  }
  const n = p === "7d" ? 7 : p === "30d" ? 30 : 90;
  return {
    cur: { from: ymd(shift(t, -(n - 1))), to: ymd(t) },
    prev: { from: ymd(shift(t, -(2 * n - 1))), to: ymd(shift(t, -n)) },
    days: n,
    vs: `the ${n} days before`,
  };
}

const inRange = (date: string, r: Range) => date >= r.from && date <= r.to;

/** % change, or null when there was nothing before (shown as "New") */
export function change(cur: number, prev: number): number | null {
  if (!prev) return cur ? null : 0;
  return Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10;
}

export interface SaleLine {
  date: string;
  code: string;
  name: string;
  section?: Section;
  qty: number;
  amount: number;
  cost: number;
  customer: string;
  storeId?: string;
}

/** one line per item sold, from submitted sales invoices and POS bills (returns count as minus) */
export function saleLines(d: ErpData): SaleLine[] {
  const out: SaleLine[] = [];
  const add = (doc: Rec, sign: number, storeId?: string) => {
    for (const r of doc.rows ?? []) {
      const it = getRec(d, "item", r.itemCode);
      const amount = Number(r.netAmount ?? r.amount ?? 0);
      out.push({
        date: doc.postingDate,
        code: r.itemCode,
        name: r.itemName ?? it?.itemName ?? r.itemCode,
        section: it?.section,
        qty: sign * Number(r.qty ?? 0),
        amount: sign * amount,
        cost: sign * Number(r.qty ?? 0) * Number(r.costRate ?? it?.valuationRate ?? 0),
        customer: doc.customer ?? "Walk-in Customer",
        storeId,
      });
    }
  };
  for (const s of recs(d, "sales-invoice")) if (s.docstatus === 1) add(s, s.isReturn ? -1 : 1);
  for (const b of recs(d, "pos-invoice"))
    if (b.docstatus === 1) add(b, b.isReturn ? -1 : 1, getRec(d, "pos-profile", b.posProfile)?.storeId);
  return out;
}

export interface Mover {
  key: string;
  label: string;
  sub?: string;
  cur: number;
  prev: number;
  qty: number;
  change: number | null;
}

function group<T>(rows: T[], key: (r: T) => string, val: (r: T) => number) {
  const m = new Map<string, number>();
  for (const r of rows) m.set(key(r), (m.get(key(r)) ?? 0) + val(r));
  return m;
}

function movers(
  cur: SaleLine[],
  prev: SaleLine[],
  key: (l: SaleLine) => string,
  label: (k: string, l?: SaleLine) => string,
  sub?: (l?: SaleLine) => string | undefined,
): Mover[] {
  const c = group(cur, key, (l) => l.amount);
  const p = group(prev, key, (l) => l.amount);
  const q = group(cur, key, (l) => l.qty);
  const sample = new Map<string, SaleLine>();
  for (const l of [...cur, ...prev]) if (!sample.has(key(l))) sample.set(key(l), l);
  return [...new Set([...c.keys(), ...p.keys()])].map((k) => {
    const a = c.get(k) ?? 0,
      b = p.get(k) ?? 0;
    return {
      key: k,
      label: label(k, sample.get(k)),
      sub: sub?.(sample.get(k)),
      cur: a,
      prev: b,
      qty: q.get(k) ?? 0,
      change: change(a, b),
    };
  });
}

const SECTION_LABEL: Record<string, string> = {
  grocery: "Grocery",
  "bright-idea": "Bright Idea",
  "raw-material": "Raw Material",
};

export function salesTrends(d: ErpData, p: Period, now = new Date()) {
  const r = ranges(p, now);
  // the headline sales come from the books (every sale, including older imports and exports)
  const sells = d.transactions.filter((t) => t.type === "selling");
  const curT = sells.filter((t) => inRange(t.date, r.cur));
  const prevT = sells.filter((t) => inRange(t.date, r.prev));
  const sum = (xs: { amount: number }[]) => xs.reduce((s, x) => s + x.amount, 0);
  const long = !!LONG[p];
  const book = monthBook(d);
  const bc = book.total(r.cur.from, r.cur.to),
    bp = book.total(r.prev.from, r.prev.to);
  // long periods reach back past the live data, so they use the month book (live months + history)
  const sales = long ? { cur: bc.sales, prev: bp.sales } : { cur: sum(curT), prev: sum(prevT) };
  const orders = long ? { cur: bc.orders, prev: bp.orders } : { cur: curT.length, prev: prevT.length };
  const avg = {
    cur: orders.cur ? sales.cur / orders.cur : 0,
    prev: orders.prev ? sales.prev / orders.prev : 0,
  };

  // item-level detail comes from invoices and POS bills
  const lines = saleLines(d);
  const lc = lines.filter((l) => inRange(l.date, r.cur));
  const lp = lines.filter((l) => inRange(l.date, r.prev));
  const margin = (ls: SaleLine[]) => {
    const a = sum(ls);
    return a ? ((a - ls.reduce((s, l) => s + l.cost, 0)) / a) * 100 : 0;
  };

  const items = movers(
    lc,
    lp,
    (l) => l.code,
    (k, l) => l?.name ?? k,
    (l) => (l?.section ? SECTION_LABEL[l.section] : undefined),
  );
  const top = [...items].filter((m) => m.cur > 0).sort((a, b) => b.cur - a.cur);
  const rising = items
    .filter((m) => m.cur > m.prev && m.cur > 0)
    .sort((a, b) => b.cur - b.prev - (a.cur - a.prev))
    .slice(0, 6);
  const falling = items
    .filter((m) => m.cur < m.prev)
    .sort((a, b) => a.cur - a.prev - (b.cur - b.prev))
    .slice(0, 6);

  const customers = (() => {
    const c = group(
      curT,
      (t) => t.party || "—",
      (t) => t.amount,
    );
    const pr = group(
      prevT,
      (t) => t.party || "—",
      (t) => t.amount,
    );
    return [...c.entries()]
      .map(([k, v]) => ({
        key: k,
        label: k,
        cur: v,
        prev: pr.get(k) ?? 0,
        qty: 0,
        change: change(v, pr.get(k) ?? 0),
      }))
      .sort((a, b) => b.cur - a.cur)
      .slice(0, 8);
  })();

  const sections = (["grocery", "bright-idea", "raw-material"] as const).map((s) => {
    const a = long ? book.total(r.cur.from, r.cur.to, s).sales : sum(curT.filter((t) => t.section === s)),
      b = long ? book.total(r.prev.from, r.prev.to, s).sales : sum(prevT.filter((t) => t.section === s));
    return { key: s, label: SECTION_LABEL[s], cur: a, prev: b, qty: 0, change: change(a, b) };
  });

  const storeRows = stores(d).map((st) => {
    const mine = (ls: SaleLine[]) => sum(ls.filter((l) => l.storeId === st.id));
    const a = mine(lc),
      b = mine(lp);
    return {
      key: st.id as string,
      label: String(st.storeName ?? st.name),
      cur: a,
      prev: b,
      qty: 0,
      change: change(a, b),
    };
  });

  // day by day (or month by month for the long periods), this period laid over the last one
  const daily = long
    ? Array.from({ length: r.months! }, (_, i) => {
        const m = new Date(r.cur.from + "T00:00:00");
        m.setMonth(m.getMonth() + i);
        const pm = new Date(r.prev.from + "T00:00:00");
        pm.setMonth(pm.getMonth() + i);
        return {
          day: m.toLocaleDateString("en-CA", { month: "short", year: "2-digit" }),
          current: book.month(ymd(m).slice(0, 7)).sales,
          previous: book.month(ymd(pm).slice(0, 7)).sales,
        };
      })
    : Array.from({ length: r.days }, (_, i) => {
        const day = ymd(shift(new Date(r.cur.from + "T00:00:00"), i));
        const pday = ymd(shift(new Date(r.prev.from + "T00:00:00"), i));
        return {
          day: new Date(day + "T00:00:00").toLocaleDateString("en-CA", { day: "numeric", month: "short" }),
          current: sum(sells.filter((t) => t.date === day)),
          previous: pday <= r.prev.to ? sum(sells.filter((t) => t.date === pday)) : 0,
        };
      });

  return {
    range: r,
    long,
    liveFrom: book.liveFrom,
    sales: { ...sales, change: change(sales.cur, sales.prev) },
    orders: { ...orders, change: change(orders.cur, orders.prev) },
    avg: { ...avg, change: change(avg.cur, avg.prev) },
    margin: long
      ? {
          cur: bc.margin,
          prev: bp.margin,
          change: Math.round((bc.margin - bp.margin) * 10) / 10,
        }
      : { cur: margin(lc), prev: margin(lp), change: Math.round((margin(lc) - margin(lp)) * 10) / 10 },
    daily,
    top, // every item; the page shows the first 5 and the full report lists them all
    rising,
    falling,
    customers,
    sections,
    stores: storeRows.sort((a, b) => b.cur - a.cur),
  };
}

/** month by month (live months from the books, older months from the history), with each month's change */
export function monthlySales(d: ErpData, months = 12, now = new Date()) {
  const book = monthBook(d);
  const list = Array.from({ length: months }, (_, i) => {
    const m = new Date(now.getFullYear(), now.getMonth() - (months - 1 - i), 1);
    const key = ymd(m).slice(0, 7);
    return {
      key,
      month: m.toLocaleDateString("en-CA", { month: "short", year: "2-digit" }),
      sales: Math.round(book.month(key).sales * 100) / 100,
    };
  });
  return list.map((m, i) => ({
    ...m,
    month: i === list.length - 1 ? `${m.month} (so far)` : m.month,
    change: i ? change(m.sales, list[i - 1].sales) : null,
  }));
}

/** Jan–Dec for each of the last `years` calendar years, one line per year */
export function yearOverYear(d: ErpData, years = 3, now = new Date()) {
  const book = monthBook(d);
  const ys = Array.from({ length: years }, (_, i) => now.getFullYear() - (years - 1 - i));
  const rows = Array.from({ length: 12 }, (_, m) => {
    const row: Record<string, string | number> = {
      month: new Date(2000, m, 1).toLocaleDateString("en-CA", { month: "short" }),
    };
    for (const y of ys) {
      const key = `${y}-${String(m + 1).padStart(2, "0")}`;
      // the running month and the months after it stay off the line (a part month would look like a drop)
      if (y === now.getFullYear() && m >= now.getMonth()) continue;
      row[String(y)] = Math.round(book.month(key).sales * 100) / 100;
    }
    return row;
  });
  const today = ymd(now);
  const totals = ys.map((y) => {
    const toDate = y === now.getFullYear();
    const sales = book.total(`${y}-01-01`, toDate ? today : `${y}-12-31`).sales;
    // a year in progress is compared with the same days of the year before; a full year with the full year
    const prevEnd = toDate ? `${y - 1}${today.slice(4)}` : `${y - 1}-12-31`;
    const prev = book.total(`${y - 1}-01-01`, prevEnd).sales;
    return { year: y, sales, toDate, change: change(sales, prev) };
  });
  return { years: ys, rows, totals };
}

/**
 * Sales by month: months that start on or after the first live sale come from the books
 * (selling transactions); older months come from the imported monthly history.
 */
export function monthBook(d: ErpData) {
  const sells = d.transactions.filter((t) => t.type === "selling");
  let liveFrom = "";
  for (const t of sells) if (!liveFrom || t.date < liveFrom) liveFrom = t.date;
  // the margin of the live bills, used for the cost of live months
  const ls = saleLines(d);
  const lsAmt = ls.reduce((s, l) => s + l.amount, 0);
  const liveMargin = lsAmt ? (lsAmt - ls.reduce((s, l) => s + l.cost, 0)) / lsAmt : 0.25;
  const hist = new Map<string, { sales: number; cost: number; orders: number }>();
  for (const h of d.salesHistory ?? []) {
    for (const k of [h.month, `${h.month}|${h.section}`]) {
      const x = hist.get(k) ?? { sales: 0, cost: 0, orders: 0 };
      x.sales += h.sales;
      x.cost += h.cost;
      x.orders += h.orders;
      hist.set(k, x);
    }
  }
  const isLive = (key: string) => !!liveFrom && `${key}-01` >= liveFrom;
  const days = (key: string) => {
    const [y, m] = key.split("-").map(Number);
    return new Date(y, m, 0).getDate();
  };
  /** one month, or the days from..to of it */
  const part = (key: string, from: string, to: string, section?: Section) => {
    if (isLive(key)) {
      const xs = sells.filter((t) => t.date >= from && t.date <= to && (!section || t.section === section));
      const sales = xs.reduce((s, t) => s + t.amount, 0);
      return { sales, cost: sales * (1 - liveMargin), orders: xs.length };
    }
    const h = hist.get(section ? `${key}|${section}` : key);
    if (!h) return { sales: 0, cost: 0, orders: 0 };
    const f = (Number(to.slice(8, 10)) - Number(from.slice(8, 10)) + 1) / days(key);
    return { sales: h.sales * f, cost: h.cost * f, orders: Math.round(h.orders * f) };
  };
  const month = (key: string, section?: Section) =>
    part(key, `${key}-01`, `${key}-${String(days(key)).padStart(2, "0")}`, section);
  const total = (from: string, to: string, section?: Section) => {
    let sales = 0,
      cost = 0,
      orders = 0;
    const c = new Date(from.slice(0, 7) + "-01T00:00:00");
    while (ymd(c) <= to) {
      const key = ymd(c).slice(0, 7);
      const mStart = `${key}-01`,
        mEnd = `${key}-${String(days(key)).padStart(2, "0")}`;
      const x = part(key, from > mStart ? from : mStart, to < mEnd ? to : mEnd, section);
      sales += x.sales;
      cost += x.cost;
      orders += x.orders;
      c.setMonth(c.getMonth() + 1);
    }
    return { sales, cost, orders, margin: sales ? ((sales - cost) / sales) * 100 : 0 };
  };
  return { liveFrom, month, total };
}

/** for the bell: are sales running well behind the period before? (early in a month, look at 30 days) */
export function salesDrop(d: ErpData, now = new Date(), threshold = -25) {
  const period: Period = now.getDate() >= 7 ? "mtd" : "30d";
  const t = salesTrends(d, period, now);
  if (!t.sales.prev || (t.sales.change ?? 0) > threshold) return null;
  return { ...t, period };
}

/** the owner's end-of-day message: today's sales by store, how it was paid, and what needs a look */
export function daySummary(d: ErpData, now = new Date()) {
  const day = ymd(now);
  const fmt = (n: number) => fmtMoney(n);
  const sells = d.transactions.filter((t) => t.type === "selling" && !t.archived && t.date === day);
  const buys = d.transactions.filter((t) => t.type === "buying" && !t.archived && t.date === day);
  let cash = 0,
    digital = 0,
    returns = 0,
    bills = 0;
  const byStore = new Map<string, number>();
  for (const b of recs(d, "pos-invoice")) {
    if (b.docstatus !== 1 || b.postingDate !== day) continue;
    const sign = b.isReturn ? -1 : 1;
    if (b.isReturn) returns += b.roundedTotal;
    else bills++;
    for (const p of b.payments ?? []) {
      const v = sign * (p.amount - (p.mode === "Cash" ? b.changeAmount : 0));
      if (p.mode === "Cash") cash += v;
      else digital += v;
    }
    const st = getRec(d, "pos-profile", b.posProfile)?.storeId;
    const name = st ? String(stores(d).find((s) => s.id === st)?.storeName ?? "Store") : "Warehouse counters";
    byStore.set(name, (byStore.get(name) ?? 0) + sign * b.roundedTotal);
  }
  const mtd = salesTrends(d, "mtd", now);
  return [
    `*${d.settings.firmName}: day summary*`,
    now.toLocaleDateString("en-CA", { weekday: "long", day: "numeric", month: "long", year: "numeric" }),
    "",
    `Sales today: *${fmt(sells.reduce((s, t) => s + t.amount, 0))}* (${sells.length} entries)`,
    `Counter bills: ${bills} · Cash ${fmt(cash)} · Debit/card ${fmt(digital)}`,
    returns ? `Returns: ${fmt(returns)}` : "",
    `Purchases today: ${fmt(buys.reduce((s, t) => s + t.amount, 0))}`,
    "",
    byStore.size ? "*By store*" : "",
    ...[...byStore.entries()].sort((a, b) => b[1] - a[1]).map(([n, v]) => `• ${n}: ${fmt(v)}`),
    "",
    `Month so far: ${fmt(mtd.sales.cur)} (${mtd.sales.change === null ? "new" : `${mtd.sales.change > 0 ? "+" : ""}${mtd.sales.change}%`} vs ${mtd.range.vs})`,
  ]
    .filter((x, i, a) => x !== "" || (a[i - 1] !== "" && i < a.length - 1))
    .join("\n");
}
