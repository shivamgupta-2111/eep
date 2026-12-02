// Stock ageing: how long the stock we hold has been sitting, and what isn't moving at all.
// FIFO: what's left on hand is assumed to be the most recent receipts, so its age comes from them.

import type { ErpData, Section } from "@/lib/types";
import { legacyQty, recs, round2, warehousesFor } from "./ledger";
import { stores } from "./stores";
import { saleLines } from "./trends";

export const AGE_BUCKETS = [
  { key: "a30", label: "0–30 days", max: 30, color: "#10b981" },
  { key: "a60", label: "31–60 days", max: 60, color: "#f59e0b" },
  { key: "a90", label: "61–90 days", max: 90, color: "#f97316" },
  { key: "a90p", label: "90+ days", max: Infinity, color: "#ef4444" },
] as const;

const IN_TYPES = new Set([
  "Purchase Receipt",
  "Purchase Invoice",
  "Stock Entry",
  "Opening Stock",
  "Stock Reconciliation",
]);

export interface AgeRow {
  code: string;
  name: string;
  section: Section;
  uom: string;
  qty: number;
  value: number;
  oldestDays: number;
  buckets: Record<(typeof AGE_BUCKETS)[number]["key"], number>; // value in each bucket
  lastSold?: string;
  daysSinceSale: number | null;
  status: "Dead" | "Slow" | "Moving";
}

const dayDiff = (a: string, b: Date) => Math.max(0, Math.floor((b.getTime() - Date.parse(a)) / 864e5));

export function stockAgeing(d: ErpData, now = new Date(), deadAfter = 60): AgeRow[] {
  // where an item can sit: its section's warehouse(s) plus the 8 stores
  const storeWh = stores(d).map((s) => String(s.warehouse));
  // receipts per item, newest first
  const ins = new Map<string, { date: string; qty: number }[]>();
  for (const e of d.erp.sle) {
    if (e.qty <= 0) continue;
    if (!IN_TYPES.has(e.voucherType) && !e.voucherType.startsWith("Purchase")) continue;
    const l = ins.get(e.itemCode) ?? [];
    l.push({ date: e.date, qty: e.qty });
    ins.set(e.itemCode, l);
  }
  // last time each item went out to a customer (or to a store, for the warehouse)
  const lastOut = new Map<string, string>();
  for (const s of saleLines(d))
    if (s.qty > 0 && (lastOut.get(s.code) ?? "") < s.date) lastOut.set(s.code, s.date);
  for (const e of d.erp.sle)
    if (
      e.qty < 0 &&
      /Sales|Delivery|POS|Store Transfer/.test(e.voucherType) &&
      (lastOut.get(e.itemCode) ?? "") < e.date
    )
      lastOut.set(e.itemCode, e.date);
  const firstSeen = d.erp.sle.reduce((m, e) => (e.date < m ? e.date : m), "9999");

  return recs(d, "item")
    .filter((it) => !it.disabled)
    .map((it) => {
      const whs = [...warehousesFor(it.section), ...storeWh];
      const qty = round2(whs.reduce((s, w) => s + Math.max(0, legacyQty(d, it, w)), 0));
      const rate = Number(it.valuationRate ?? 0);
      const buckets = { a30: 0, a60: 0, a90: 0, a90p: 0 };
      let left = qty;
      let oldest = 0;
      const lots = [...(ins.get(it.name) ?? [])].sort((a, b) => b.date.localeCompare(a.date));
      for (const lot of lots) {
        if (left <= 0) break;
        const take = Math.min(left, lot.qty);
        const age = dayDiff(lot.date, now);
        const b = AGE_BUCKETS.find((x) => age <= x.max)!;
        buckets[b.key] += take * rate;
        oldest = Math.max(oldest, age);
        left -= take;
      }
      // anything not explained by receipts is opening stock: as old as the books
      if (left > 0) {
        const age = firstSeen === "9999" ? 365 : dayDiff(firstSeen, now);
        buckets[AGE_BUCKETS.find((x) => age <= x.max)!.key] += left * rate;
        oldest = Math.max(oldest, age);
      }
      const last = lastOut.get(it.name);
      const since = last ? dayDiff(last, now) : null;
      const status: AgeRow["status"] =
        qty <= 0 ? "Moving" : since === null || since > deadAfter ? "Dead" : since > 30 ? "Slow" : "Moving";
      return {
        code: it.name,
        name: it.itemName,
        section: it.section,
        uom: it.uom,
        qty,
        value: round2(qty * rate),
        oldestDays: qty > 0 ? oldest : 0,
        buckets: {
          a30: round2(buckets.a30),
          a60: round2(buckets.a60),
          a90: round2(buckets.a90),
          a90p: round2(buckets.a90p),
        },
        lastSold: last,
        daysSinceSale: since,
        status,
      };
    })
    .filter((r) => r.qty > 0);
}
