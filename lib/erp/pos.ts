// point of sale: everything the counter screen does, on top of the POS doctypes
import type { ErpData, Section, User } from "../types";
import type { Rec, Row } from "./types";
import { DOCTYPES, gstOf, newRec, priceOf, saveRec, shiftSummary, submitRec } from "./doctypes";
import { getRec, item, legacyQty, nextName, recs, round2 } from "./ledger";
import { pushActivity } from "../actions";

export interface CartLine {
  itemCode: string;
  itemName: string;
  qty: number;
  rate: number;
  discountPct: number;
  gstRate: number;
  uom: string;
  serialNos?: string;
  scheme?: string; // the offer that set discountPct (not typed by hand)
}

export interface Cart {
  customer: string;
  lines: CartLine[];
  billDiscountPct: number;
  holdId?: string; // the held draft this cart came from
  otherCustomer?: boolean; // a name typed in at the counter, not a saved customer
  isReturn?: boolean;
  returnAgainst?: string;
  billScheme?: string; // the bill-slab offer behind billDiscountPct
  member?: string; // loyalty member id
}

export interface Payment {
  mode: string;
  account: string;
  amount: number;
  reference?: string;
}

export const emptyCart = (customer = "Walk-in Customer"): Cart => ({
  customer,
  lines: [],
  billDiscountPct: 0,
});

/** shop counters for reps, the store's own counter for its manager, everything for admins */
export const profilesFor = (d: ErpData, u: User) =>
  recs(d, "pos-profile").filter((p) =>
    p.disabled
      ? false
      : u.role === "store"
        ? p.storeId === u.storeId
        : p.section === "all"
          ? u.role === "admin"
          : u.sections.includes(p.section as Section),
  );

export const openShiftOf = (d: ErpData, u: User) =>
  recs(d, "pos-opening-entry").find((x) => x.cashier === u.name && x.docstatus === 1 && x.status === "Open");

export function openShift(
  d: ErpData,
  u: User,
  profile: string,
  balances: { mode: string; openingAmount: number }[],
): string | null {
  const dt = DOCTYPES["pos-opening-entry"];
  const r = newRec(d, dt, u, { posProfile: profile, balances });
  return saveRec(d, dt, r) ?? submitRec(d, dt, r.id, u);
}

/** items a counter can sell, with price, tax and what's on hand */
export function posItems(d: ErpData, prof: Rec) {
  return recs(d, "item")
    .filter((i) => (prof.section === "all" || i.section === prof.section) && !i.disabled)
    .map((i) => ({
      code: i.name as string,
      name: i.itemName as string,
      group: i.itemGroup as string,
      uom: i.uom as string,
      barcode: (i.barcode ?? "") as string,
      price: priceOf(d, prof.priceList, i.name, "selling"),
      gst: gstOf(d, i.name),
      stock: legacyQty(d, i, prof.warehouse),
      serial: !!i.hasSerial,
    }));
}
export type PosItem = ReturnType<typeof posItems>[number];

/** totals for a cart, worked out the same way the invoice will */
export function cartTotals(d: ErpData, cart: Cart, payments: Payment[] = []) {
  const r = toRec(cart, payments);
  DOCTYPES["pos-invoice"].compute!(d, r);
  return r;
}

function toRec(cart: Cart, payments: Payment[]): Rec {
  return {
    id: "preview",
    name: "",
    docstatus: 0,
    customer: cart.customer,
    additionalDiscountPct: cart.billDiscountPct,
    isReturn: !!cart.isReturn,
    returnAgainst: cart.returnAgainst,
    loyaltyMember: cart.member,
    rows: cart.lines.map((l) => ({ ...l })),
    payments: payments.filter((p) => p.amount).map((p) => ({ ...p })),
  };
}

const rowsOf = (cart: Cart, prof: Rec): Row[] =>
  cart.lines.map((l) => ({
    itemCode: l.itemCode,
    itemName: l.itemName,
    qty: l.qty,
    uom: l.uom,
    rate: l.rate,
    discountPct: l.discountPct,
    gstRate: l.gstRate,
    warehouse: prof.warehouse,
    serialNos: l.serialNos ?? "",
  }));

/** rings up the cart; returns the bill number or an error */
export function completeSale(
  d: ErpData,
  u: User,
  shift: Rec,
  cart: Cart,
  payments: Payment[],
): { name: string } | { error: string } {
  const dt = DOCTYPES["pos-invoice"];
  const prof = getRec(d, "pos-profile", shift.posProfile);
  if (!prof) return { error: "This counter's profile is missing" };
  if (!cart.lines.length) return { error: "The cart is empty" };
  const fields = {
    customer: cart.customer || prof.customer,
    posProfile: prof.name,
    openingEntry: shift.name,
    cashier: u.name,
    postingTime: new Date().toTimeString().slice(0, 5),
    additionalDiscountPct: cart.billDiscountPct,
    isReturn: !!cart.isReturn,
    returnAgainst: cart.returnAgainst ?? "",
    loyaltyMember: cart.isReturn ? "" : (cart.member ?? ""),
    rows: rowsOf(cart, prof),
    payments: payments.filter((p) => p.amount).map((p) => ({ ...p })),
  };
  let r: Rec;
  const held = cart.holdId
    ? recs(d, "pos-invoice").find((x) => x.id === cart.holdId && x.docstatus === 0)
    : null;
  if (held) {
    r = { ...held, ...fields, postingDate: newRec(d, dt, u).postingDate };
  } else r = newRec(d, dt, u, fields);
  const e = saveRec(d, dt, r);
  if (e) return { error: e };
  const s = submitRec(d, dt, r.id, u);
  if (s) return { error: s };
  for (const l of cart.lines)
    pushActivity(d, {
      section: prof.section,
      action: cart.isReturn ? `POS return (${r.name})` : `POS sale (${r.name})`,
      itemName: l.itemName,
      delta: cart.isReturn ? l.qty : -l.qty,
      userName: u.name,
    });
  return { name: r.name };
}

/** parks the cart as a draft bill so the next customer can be served */
export function holdCart(d: ErpData, u: User, shift: Rec, cart: Cart, note: string): string | null {
  const dt = DOCTYPES["pos-invoice"];
  const prof = getRec(d, "pos-profile", shift.posProfile);
  if (!prof || !cart.lines.length) return "Nothing to hold";
  const list = recs(d, "pos-invoice");
  const existing = cart.holdId ? list.find((x) => x.id === cart.holdId) : undefined;
  const r = existing ?? newRec(d, dt, u);
  Object.assign(r, {
    customer: cart.customer || prof.customer,
    posProfile: prof.name,
    openingEntry: shift.name,
    cashier: u.name,
    additionalDiscountPct: cart.billDiscountPct,
    loyaltyMember: cart.member ?? "",
    rows: rowsOf(cart, prof),
    payments: [],
    remarks: note,
    heldAt: new Date().toISOString(),
  });
  dt.compute!(d, r);
  if (!existing) {
    r.name = nextName(d, "POS");
    list.unshift(r);
  }
  return null;
}

export const heldBills = (d: ErpData, shift: Rec) =>
  recs(d, "pos-invoice").filter(
    (x) => x.docstatus === 0 && x.posProfile === shift.posProfile && x.heldAt && !x.isReturn,
  );

export function cartFromHeld(r: Rec): Cart {
  return {
    customer: r.customer,
    billDiscountPct: r.additionalDiscountPct ?? 0,
    holdId: r.id,
    member: r.loyaltyMember || undefined,
    lines: (r.rows ?? []).map((x) => ({
      itemCode: x.itemCode,
      itemName: x.itemName,
      qty: x.qty,
      rate: x.rate,
      discountPct: x.discountPct ?? 0,
      gstRate: x.gstRate ?? 0,
      uom: x.uom,
      serialNos: x.serialNos,
    })),
  };
}

export function dropHeld(d: ErpData, id: string) {
  d.erp.records["pos-invoice"] = recs(d, "pos-invoice").filter((x) => !(x.id === id && x.docstatus === 0));
}

/** what's still returnable on a bill */
export function returnableLines(d: ErpData, billName: string): CartLine[] {
  const bill = recs(d, "pos-invoice").find((x) => x.name === billName && x.docstatus === 1 && !x.isReturn);
  if (!bill) return [];
  const back = new Map<string, number>();
  for (const x of recs(d, "pos-invoice"))
    if (x.isReturn && x.returnAgainst === billName && x.docstatus === 1)
      for (const row of x.rows ?? []) back.set(row.itemCode, (back.get(row.itemCode) ?? 0) + row.qty);
  const out: CartLine[] = [];
  for (const row of bill.rows ?? []) {
    const left = row.qty - (back.get(row.itemCode) ?? 0);
    back.set(row.itemCode, Math.max(0, (back.get(row.itemCode) ?? 0) - row.qty));
    if (left > 0)
      out.push({
        itemCode: row.itemCode,
        itemName: row.itemName,
        qty: left,
        rate: row.rate,
        // the original bill discount is carried into the line so the refund matches what was paid
        discountPct: round2(
          100 - (100 - (row.discountPct ?? 0)) * (1 - (bill.additionalDiscountPct ?? 0) / 100),
        ),
        gstRate: row.gstRate ?? 0,
        uom: row.uom,
      });
  }
  return out;
}

export function closeShift(
  d: ErpData,
  u: User,
  shift: Rec,
  counted: Record<string, number>,
  remarks: string,
): { name: string } | { error: string } {
  const dt = DOCTYPES["pos-closing-entry"];
  const r = newRec(d, dt, u, { openingEntry: shift.name, remarks });
  r.payments = (r.payments ?? []).map((p: Row) => ({ ...p, counted: counted[p.mode] ?? p.expected }));
  const e = saveRec(d, dt, r) ?? submitRec(d, dt, r.id, u);
  if (e) return { error: e };
  // anything still on hold goes with the shift
  d.erp.records["pos-invoice"] = recs(d, "pos-invoice").filter(
    (x) => !(x.docstatus === 0 && x.heldAt && x.openingEntry === shift.name),
  );
  return { name: r.name };
}

export { shiftSummary };

export const itemOf = item;
