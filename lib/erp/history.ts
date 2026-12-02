// Monthly sales history from before the live data starts, so trends can look back up to 3 years
// (and compare with the 3 years before that). In a real roll-out this is imported from the old system;
// the demo builds it from the live months with yearly growth, seasonality and some noise.

import type { ErpData, SalesMonth, Section } from "../types";

const SECTIONS: Section[] = ["grocery", "bright-idea", "raw-material"];
const MARGIN: Record<string, number> = { grocery: 0.24, "bright-idea": 0.32, "raw-material": 0.18 };
// Canadian retail: quiet January / February, busy summer, strong November / December
const SEASON = [0.86, 0.84, 0.95, 0.97, 1.0, 1.03, 1.05, 1.04, 0.98, 1.01, 1.08, 1.2];
const GROWTH = 0.12; // a year

const mkey = (y: number, m: number) => `${y}-${String(m + 1).padStart(2, "0")}`;

/** the first day with live sales; months starting on or after it come from the live data */
export function liveStart(d: ErpData) {
  let first = "";
  for (const t of d.transactions) if (t.type === "selling" && (!first || t.date < first)) first = t.date;
  return first;
}

export function buildSalesHistory(d: ErpData, now = new Date(), monthsBack = 72): SalesMonth[] {
  const start = liveStart(d);
  if (!start) return [];
  const [sy, sm] = start.split("-").map(Number);
  // the first month that is fully live
  const firstLive = start.endsWith("-01") ? { y: sy, m: sm - 1 } : { y: sm === 12 ? sy + 1 : sy, m: sm % 12 };

  // the average month in the live data, per section
  const base: Record<string, { sales: number; orders: number; n: number }> = {};
  const curKey = mkey(now.getFullYear(), now.getMonth());
  for (const s of SECTIONS) base[s] = { sales: 0, orders: 0, n: 0 };
  const months = new Set<string>();
  for (const t of d.transactions) {
    if (t.type !== "selling" || t.section === "general") continue;
    const k = t.date.slice(0, 7);
    if (k < mkey(firstLive.y, firstLive.m) || k >= curKey) continue;
    months.add(k);
    base[t.section].sales += t.amount;
    base[t.section].orders++;
  }
  const n = Math.max(1, months.size);

  let seed = 20240917;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const out: SalesMonth[] = [];
  for (let k = 1; k <= monthsBack; k++) {
    const t = new Date(firstLive.y, firstLive.m - k, 1);
    const yearsAgo = (k + 3) / 12; // the live average sits a few months after firstLive
    for (const s of SECTIONS) {
      const avg = base[s].sales / n;
      if (!avg) continue;
      const level = avg / Math.pow(1 + GROWTH, yearsAgo);
      const noise = 0.9 + rnd() * 0.2;
      const sales = Math.round(level * SEASON[t.getMonth()] * noise * 100) / 100;
      const margin = MARGIN[s] + (rnd() - 0.5) * 0.04;
      out.push({
        month: mkey(t.getFullYear(), t.getMonth()),
        section: s,
        sales,
        cost: Math.round(sales * (1 - margin) * 100) / 100,
        orders: Math.max(1, Math.round(((base[s].orders / n) * sales) / avg)),
      });
    }
  }
  return out.sort((a, b) => a.month.localeCompare(b.month));
}
