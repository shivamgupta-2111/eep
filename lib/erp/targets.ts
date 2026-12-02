// Target vs actual, for the board: monthly sales, gross margin and stock turns.

import type { ErpData } from "@/lib/types";
import { saleLines, salesTrends, ymd } from "./trends";
import { stockValues } from "@/lib/analytics";

export const DEFAULT_TARGETS = { salesTarget: 1500000, marginTarget: 22, stockTurnTarget: 6 };

export function targets(d: ErpData, now = new Date()) {
  const t = { ...DEFAULT_TARGETS, ...stripUndef(d.settings) };
  const mtd = salesTrends(d, "mtd", now);
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const day = now.getDate();

  // gross margin and cost of goods from invoice and POS lines, last 90 days
  const from = new Date(now);
  from.setDate(from.getDate() - 89);
  const since = ymd(from);
  const lines = saleLines(d).filter((l) => l.date >= since && l.date <= ymd(now));
  const rev = lines.reduce((s, l) => s + l.amount, 0);
  const cogs = lines.reduce((s, l) => s + l.cost, 0);
  const margin = rev ? ((rev - cogs) / rev) * 100 : 0;
  const stock = stockValues(d).total;
  const turns = stock ? (cogs * (365 / 90)) / stock : 0;

  return {
    sales: {
      actual: mtd.sales.cur,
      target: t.salesTarget,
      // where we should be by today if the month were even
      expected: (t.salesTarget * day) / daysInMonth,
      projected: day ? (mtd.sales.cur / day) * daysInMonth : 0,
    },
    margin: { actual: margin, target: t.marginTarget },
    turns: { actual: turns, target: t.stockTurnTarget },
  };
}

function stripUndef<T extends object>(o: T) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== 0)) as Partial<T>;
}
