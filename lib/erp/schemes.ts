// Schemes & offers: set once by the admin, applied by themselves at every POS counter.
// e.g. "10% off all LED bulbs this week", "Buy 2 get 1 free on Marie Biscuits", "5% off bills above ₹2,000",
// "Happy hours: 4–6 pm, 8% off bakery".

import type { ErpData } from "@/lib/types";
import type { Cart, CartLine } from "./pos";
import { getRec, recs } from "./ledger";
import type { Rec } from "./types";

export const SCHEME_KINDS = ["% off", "₹ off per unit", "Buy X get Y free", "% off the bill above"] as const;
export const SCHEME_SCOPES = ["All items", "Section", "Item group", "Item"] as const;

const ymdLocal = (t: Date) =>
  `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;

/** schemes switched on, inside their dates and (if set) their happy-hours window */
export function liveSchemes(d: ErpData, now = new Date()): Rec[] {
  const day = ymdLocal(now);
  const hm = now.toTimeString().slice(0, 5);
  return recs(d, "scheme").filter(
    (s) =>
      s.active &&
      (!s.validFrom || s.validFrom <= day) &&
      (!s.validTo || s.validTo >= day) &&
      (!s.fromTime || !s.toTime || (hm >= s.fromTime && hm <= s.toTime)),
  );
}

function covers(d: ErpData, s: Rec, code: string) {
  const it = getRec(d, "item", code);
  switch (s.appliesTo) {
    case "Section":
      return it?.section === s.section;
    case "Item group":
      return it?.itemGroup === s.itemGroup;
    case "Item":
      return code === s.item;
    default:
      return true;
  }
}

/** the % a scheme takes off one cart line (0 if it doesn't apply) */
function linePct(s: Rec, l: CartLine) {
  const v = Number(s.value ?? 0);
  if (s.kind === "% off") return v;
  if (s.kind === "₹ off per unit") return l.rate ? Math.min(100, (v / l.rate) * 100) : 0;
  if (s.kind === "Buy X get Y free") {
    const x = Number(s.buyQty ?? 0),
      y = Number(s.freeQty ?? 0);
    if (x <= 0 || y <= 0 || l.qty < x + y) return 0;
    const free = Math.floor(l.qty / (x + y)) * y;
    return (free / l.qty) * 100;
  }
  return 0;
}

export interface Applied {
  scheme: string;
  itemCode?: string;
  label: string;
}

/**
 * The cart with offers applied. A discount the cashier typed in by hand always wins;
 * otherwise each line gets the best scheme that covers it, and the bill gets the best slab it reaches.
 */
export function withSchemes(d: ErpData, cart: Cart, now = new Date()): { cart: Cart; applied: Applied[] } {
  if (cart.isReturn) return { cart, applied: [] };
  const live = liveSchemes(d, now);
  if (!live.length) return { cart, applied: [] };
  const applied: Applied[] = [];
  const lines = cart.lines.map((l) => {
    if (l.discountPct > 0 && !l.scheme) return l; // typed by hand
    let best: { s: Rec; pct: number } | null = null;
    for (const s of live)
      if (s.kind !== "% off the bill above" && covers(d, s, l.itemCode)) {
        const pct = linePct(s, l);
        if (pct > 0 && (!best || pct > best.pct)) best = { s, pct };
      }
    if (!best) return { ...l, discountPct: l.scheme ? 0 : l.discountPct, scheme: undefined };
    const pct = Math.round(best.pct * 100) / 100;
    applied.push({ scheme: best.s.name, itemCode: l.itemCode, label: `${best.s.name} on ${l.itemName}` });
    return { ...l, discountPct: pct, scheme: best.s.name };
  });
  let billDiscountPct = cart.billDiscountPct;
  if (!cart.billDiscountPct || cart.billScheme) {
    const gross = lines.reduce((s, l) => s + l.qty * l.rate * (1 - l.discountPct / 100), 0);
    const slab = live
      .filter((s) => s.kind === "% off the bill above" && gross >= Number(s.minBill ?? 0))
      .sort((a, b) => Number(b.value) - Number(a.value))[0];
    billDiscountPct = slab ? Number(slab.value) : cart.billScheme ? 0 : cart.billDiscountPct;
    if (slab)
      applied.push({
        scheme: slab.name,
        label: `${slab.name} (bill above ₹${Number(slab.minBill).toLocaleString("en-IN")})`,
      });
    return { cart: { ...cart, lines, billDiscountPct, billScheme: slab?.name }, applied };
  }
  return { cart: { ...cart, lines, billDiscountPct }, applied };
}

/** a few offers to start with, so the counter shows how it works */
export function seedSchemes(d: ErpData, now = new Date()) {
  if (d.erp.records.scheme?.length) return;
  const day = (n: number) => {
    const t = new Date(now);
    t.setDate(t.getDate() + n);
    return ymdLocal(t);
  };
  const id = () => Math.random().toString(36).slice(2, 10);
  d.erp.records.scheme = [
    {
      id: id(),
      name: "LED Week: 10% off Bright Idea",
      docstatus: 0,
      active: true,
      kind: "% off",
      appliesTo: "Section",
      section: "bright-idea",
      value: 10,
      validFrom: day(-3),
      validTo: day(10),
    },
    {
      id: id(),
      name: "Marie Biscuits: buy 2 get 1 free",
      docstatus: 0,
      active: true,
      kind: "Buy X get Y free",
      appliesTo: "Item",
      item: "GR-1012",
      buyQty: 2,
      freeQty: 1,
      validFrom: day(-1),
      validTo: day(30),
    },
    {
      id: id(),
      name: "5% off bills above ₹2,000",
      docstatus: 0,
      active: true,
      kind: "% off the bill above",
      appliesTo: "All items",
      value: 5,
      minBill: 2000,
      validFrom: day(-7),
      validTo: day(60),
    },
    {
      id: id(),
      name: "Happy hours: 8% off bakery, 4–7 pm",
      docstatus: 0,
      active: true,
      kind: "% off",
      appliesTo: "Item group",
      itemGroup: "Bakery",
      value: 8,
      fromTime: "16:00",
      toTime: "19:00",
      validFrom: day(-7),
      validTo: day(60),
    },
  ];
}
