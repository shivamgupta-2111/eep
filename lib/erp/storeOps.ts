// a store's back office: stock counts, write-offs, sending stock back, expenses, bank deposits, P&L
import type { ErpData, Section, User } from "../types";
import type { Rec, Row } from "./types";
import { CC, WH, allGL, getRec, item, legacyQty, moveStock, nextName, postGL, recs, round2 } from "./ledger";
import { sourceOf, storeById } from "./stores";
import { pushActivity } from "../actions";

const uid = () => Math.random().toString(36).slice(2, 10);
const today = () => new Date().toISOString().slice(0, 10);
const stamp = (when?: Date) => (when ?? new Date()).toISOString();
const dateOf = (when?: Date) => (when ?? new Date()).toISOString().slice(0, 10);

/** each store has its own cash-in-hand account */
export const storeCashAccount = (st: Rec) => `cash-${String(st.name).toLowerCase()}`;

export const EXPENSE_TYPES: { label: string; account: string }[] = [
  { label: "Electricity", account: "electricity" },
  { label: "Rent", account: "rent" },
  { label: "Staff wages", account: "salary" },
  { label: "Transport / delivery", account: "transport" },
  { label: "Cleaning & supplies", account: "office" },
  { label: "Tea & staff welfare", account: "office" },
  { label: "Repairs", account: "office" },
  { label: "Local promotion", account: "marketing" },
  { label: "Other", account: "office" },
];
export const WRITE_OFF_REASONS = ["Damaged", "Expired", "Theft / missing", "Other"];

/** only the store's own manager (or an admin) can change its books */
export const canManage = (u: User, st: Rec) =>
  u.role === "admin" || (u.role === "store" && u.storeId === st.id);

function lossLines(
  d: ErpData,
  rows: { itemCode: string; value: number }[],
  base: { date: string; voucherType: string; voucherNo: string; remarks: string },
) {
  // value > 0 = loss (stock goes down), < 0 = gain
  const bySec = new Map<string, number>();
  for (const r of rows) {
    const sec = item(d, r.itemCode)?.section ?? "grocery";
    bySec.set(sec, (bySec.get(sec) ?? 0) + r.value);
  }
  return [...bySec].flatMap(([sec, v]) => {
    const x = round2(v);
    if (!x) return [];
    const cc = CC[sec as Section];
    return x > 0
      ? [
          { ...base, account: "stock-adj", debit: x, credit: 0, costCenter: cc },
          { ...base, account: "stock", debit: 0, credit: x, costCenter: cc },
        ]
      : [
          { ...base, account: "stock", debit: -x, credit: 0, costCenter: cc },
          { ...base, account: "stock-adj", debit: 0, credit: -x, costCenter: cc },
        ];
  });
}

/* ---------- stock count ---------- */

export function postStoreCount(
  d: ErpData,
  u: User,
  storeId: string,
  counted: Record<string, number>,
  note = "",
  when?: Date,
): { name: string } | { error: string } {
  const st = storeById(d, storeId);
  if (!st) return { error: "Store not found" };
  if (!canManage(u, st)) return { error: "Only this store's manager can count its stock" };
  const lines = Object.entries(counted).filter(([, q]) => q !== undefined && !isNaN(q));
  if (!lines.length) return { error: "Count at least one item" };
  const name = nextName(d, "SCNT");
  const date = dateOf(when);
  const rows: Row[] = [];
  for (const [code, q] of lines) {
    const it = item(d, code);
    if (!it) continue;
    if (q < 0) return { error: `${it.itemName}: a count can't be negative` };
    const sys = legacyQty(d, it, st.warehouse);
    const diff = round2(q - sys);
    const rate = it.valuationRate ?? 0;
    rows.push({
      itemCode: code,
      itemName: it.itemName,
      uom: it.uom,
      systemQty: sys,
      countedQty: q,
      diff,
      rate,
      value: round2(diff * rate),
    });
    if (diff) {
      const e = moveStock(d, {
        itemCode: code,
        warehouse: st.warehouse,
        qty: diff,
        rate,
        date,
        voucherType: "Store Stock Count",
        voucherNo: name,
      });
      if (e) return { error: e };
    }
  }
  const gl = lossLines(
    d,
    rows.map((r) => ({ itemCode: r.itemCode, value: -r.value })),
    { date, voucherType: "Store Stock Count", voucherNo: name, remarks: `Stock count at ${st.storeName}` },
  );
  if (gl.length) {
    const e = postGL(d, gl);
    if (e) return { error: e };
  }
  recs(d, "store-count").unshift({
    id: uid(),
    name,
    docstatus: 1,
    storeId: st.id,
    store: st.name,
    storeName: st.storeName,
    postingDate: date,
    countedBy: u.name,
    countedAt: stamp(when),
    note,
    rows,
    items: rows.length,
    mismatches: rows.filter((r) => r.diff).length,
    gainValue: round2(rows.filter((r) => r.value > 0).reduce((s, r) => s + r.value, 0)),
    lossValue: round2(-rows.filter((r) => r.value < 0).reduce((s, r) => s + r.value, 0)),
  });
  if (!when)
    for (const r of rows.filter((x) => x.diff))
      pushActivity(d, {
        section: item(d, r.itemCode)!.section,
        action: `Store count at ${st.storeName} (${name})`,
        itemName: r.itemName,
        delta: r.diff,
        userName: u.name,
      });
  return { name };
}

/* ---------- write off damaged / expired ---------- */

export function writeOff(
  d: ErpData,
  u: User,
  storeId: string,
  lines: { itemCode: string; qty: number }[],
  reason: string,
  note = "",
  when?: Date,
): { name: string } | { error: string } {
  const st = storeById(d, storeId);
  if (!st) return { error: "Store not found" };
  if (!canManage(u, st)) return { error: "Only this store's manager can write off its stock" };
  const good = lines.filter((l) => l.qty > 0);
  if (!good.length) return { error: "Add at least one item" };
  const name = nextName(d, "SWO");
  const date = dateOf(when);
  const rows: Row[] = [];
  for (const l of good) {
    const it = item(d, l.itemCode)!;
    const rate = it.valuationRate ?? 0;
    const e = moveStock(d, {
      itemCode: l.itemCode,
      warehouse: st.warehouse,
      qty: -l.qty,
      rate,
      date,
      voucherType: "Store Write-off",
      voucherNo: name,
    });
    if (e) return { error: e };
    rows.push({
      itemCode: l.itemCode,
      itemName: it.itemName,
      uom: it.uom,
      qty: l.qty,
      rate,
      value: round2(l.qty * rate),
    });
  }
  const e = postGL(
    d,
    lossLines(
      d,
      rows.map((r) => ({ itemCode: r.itemCode, value: r.value })),
      {
        date,
        voucherType: "Store Write-off",
        voucherNo: name,
        remarks: `${reason} at ${st.storeName}`,
      },
    ),
  );
  if (e) return { error: e };
  recs(d, "store-writeoff").unshift({
    id: uid(),
    name,
    docstatus: 1,
    storeId: st.id,
    store: st.name,
    storeName: st.storeName,
    postingDate: date,
    reason,
    note,
    by: u.name,
    at: stamp(when),
    rows,
    totalValue: round2(rows.reduce((s, r) => s + r.value, 0)),
  });
  if (!when)
    for (const r of rows)
      pushActivity(d, {
        section: item(d, r.itemCode)!.section,
        action: `Written off at ${st.storeName}: ${reason}`,
        itemName: r.itemName,
        delta: -r.qty,
        userName: u.name,
      });
  return { name };
}

/* ---------- send stock back to the warehouse ---------- */

export function sendBack(
  d: ErpData,
  u: User,
  storeId: string,
  lines: { itemCode: string; qty: number }[],
  info: { reason: string; vehicleNo?: string; note?: string },
  when?: Date,
): { name: string } | { error: string } {
  const st = storeById(d, storeId);
  if (!st) return { error: "Store not found" };
  if (!canManage(u, st)) return { error: "Only this store's manager can send its stock back" };
  const good = lines.filter((l) => l.qty > 0);
  if (!good.length) return { error: "Add at least one item" };
  const name = nextName(d, "SRET");
  const date = dateOf(when);
  const rows: Row[] = [];
  for (const l of good) {
    const it = item(d, l.itemCode)!;
    const rate = it.valuationRate ?? 0;
    const base = {
      itemCode: l.itemCode,
      rate,
      date,
      voucherType: "Store Transfer",
      voucherNo: name,
      party: st.storeName,
    };
    const e =
      moveStock(d, { ...base, warehouse: st.warehouse, qty: -l.qty }) ??
      moveStock(d, { ...base, warehouse: WH.transit, qty: l.qty });
    if (e) return { error: e };
    rows.push({
      itemCode: l.itemCode,
      itemName: it.itemName,
      uom: it.uom,
      qty: l.qty,
      rate,
      toWarehouse: sourceOf(d, l.itemCode),
      value: round2(l.qty * rate),
    });
  }
  recs(d, "store-return").unshift({
    id: uid(),
    name,
    docstatus: 1,
    storeId: st.id,
    store: st.name,
    storeName: st.storeName,
    postingDate: date,
    reason: info.reason,
    vehicleNo: info.vehicleNo ?? "",
    note: info.note ?? "",
    stage: "On the way back",
    sentBy: u.name,
    sentAt: stamp(when),
    rows,
    totalValue: round2(rows.reduce((s, r) => s + r.value, 0)),
  });
  return { name };
}

export function receiveBack(d: ErpData, u: User, id: string, when?: Date): string | null {
  const r = recs(d, "store-return").find((x) => x.id === id || x.name === id);
  if (!r || r.stage !== "On the way back") return "Nothing to receive";
  if (u.role !== "admin" && u.role !== "rep") return "The warehouse receives returns";
  const date = dateOf(when);
  for (const row of r.rows!) {
    const base = {
      itemCode: row.itemCode,
      rate: row.rate,
      date,
      voucherType: "Store Transfer",
      voucherNo: r.name,
      party: r.storeName,
    };
    const e =
      moveStock(d, { ...base, warehouse: WH.transit, qty: -row.qty }) ??
      moveStock(d, { ...base, warehouse: row.toWarehouse, qty: row.qty });
    if (e) return e;
  }
  r.stage = "Back in warehouse";
  r.receivedBy = u.name;
  r.receivedAt = stamp(when);
  return null;
}

/* ---------- cash: expenses and bank deposits ---------- */

export function storeCashEntry(
  d: ErpData,
  u: User,
  storeId: string,
  e: {
    kind: "Expense" | "Deposit";
    amount: number;
    category?: string;
    bank?: string;
    reference?: string;
    note?: string;
  },
  when?: Date,
): { name: string } | { error: string } {
  const st = storeById(d, storeId);
  if (!st) return { error: "Store not found" };
  if (!canManage(u, st)) return { error: "Only this store's manager can enter its cash" };
  const amount = round2(Number(e.amount) || 0);
  if (!(amount > 0)) return { error: "Enter an amount" };
  const cashAcc = storeCashAccount(st);
  // a back-dated entry can't spend cash that later entries already used
  const inHand = Math.min(cashInHand(d, st, dateOf(when)), cashInHand(d, st));
  if (amount > inHand + 0.001) return { error: `Only ${fmt(inHand)} cash is recorded in the store` };
  const name = nextName(d, "SCE");
  const date = dateOf(when);
  let to = "";
  let label = "";
  if (e.kind === "Expense") {
    const t = EXPENSE_TYPES.find((x) => x.label === e.category);
    if (!t) return { error: "Pick what the money was spent on" };
    to = t.account;
    label = t.label;
  } else {
    if (!getRec(d, "bank-account", e.bank ?? "") && !["hdfc", "sbi"].includes(e.bank ?? ""))
      return { error: "Pick the bank" };
    to = e.bank!;
    label = "Bank deposit";
  }
  const base = {
    date,
    voucherType: e.kind === "Expense" ? "Store Expense" : "Store Deposit",
    voucherNo: name,
    costCenter: CC.general,
    remarks: `${label} · ${st.storeName}${e.note ? " · " + e.note : ""}`,
  };
  const err = postGL(d, [
    { ...base, account: to, debit: amount, credit: 0 },
    { ...base, account: cashAcc, debit: 0, credit: amount },
  ]);
  if (err) return { error: err };
  recs(d, "store-cash").unshift({
    id: uid(),
    name,
    docstatus: 1,
    storeId: st.id,
    store: st.name,
    storeName: st.storeName,
    postingDate: date,
    kind: e.kind,
    category: label,
    account: to,
    amount,
    reference: e.reference ?? "",
    note: e.note ?? "",
    by: u.name,
    at: stamp(when),
  });
  return { name };
}

const fmt = (n: number) => "₹" + round2(n).toLocaleString("en-IN");

/** cash recorded in the store's drawer account, as of a date (default: everything so far) */
export const cashInHand = (d: ErpData, st: Rec, asOf?: string) => {
  const acc = storeCashAccount(st);
  return round2(
    allGL(d)
      .filter((g) => g.account === acc && (!asOf || g.date <= asOf))
      .reduce((s, g) => s + g.debit - g.credit, 0),
  );
};

/** every voucher that belongs to a store: its bills, deliveries, counts, write-offs, cash and shift closings */
export function storeVouchers(d: ErpData, st: Rec) {
  const profiles = new Set(
    recs(d, "pos-profile")
      .filter((p) => p.storeId === st.id)
      .map((p) => p.name),
  );
  const out = new Set<string>();
  for (const b of recs(d, "pos-invoice")) if (profiles.has(b.posProfile)) out.add(b.name);
  for (const c of recs(d, "pos-closing-entry")) if (profiles.has(c.posProfile)) out.add(c.name);
  for (const t of recs(d, "store-transfer")) if (t.storeId === st.id || t.store === st.name) out.add(t.name);
  for (const k of ["store-count", "store-writeoff", "store-cash", "store-return"])
    for (const x of recs(d, k)) if (x.storeId === st.id) out.add(x.name);
  return out;
}

/** cash book: every movement of the store's cash account, newest first, with a running balance */
export function cashBook(d: ErpData, st: Rec, from: string, to = today()) {
  const acc = storeCashAccount(st);
  const all = allGL(d)
    .filter((g) => g.account === acc)
    .sort((a, b) => a.date.localeCompare(b.date) || a.voucherNo.localeCompare(b.voucherNo));
  let bal = 0;
  const rows: {
    date: string;
    voucherNo: string;
    what: string;
    cashIn: number;
    cashOut: number;
    balance: number;
  }[] = [];
  const opening = { value: 0 };
  for (const g of all) {
    bal += g.debit - g.credit;
    if (g.date < from) {
      opening.value = bal;
      continue;
    }
    if (g.date > to) break;
    rows.push({
      date: g.date,
      voucherNo: g.voucherNo,
      what:
        g.voucherType === "POS Invoice"
          ? g.debit
            ? "Cash sale"
            : "Cash refund"
          : g.voucherType === "POS Closing Entry"
            ? "Drawer count difference"
            : (g.remarks ?? g.voucherType).split(" · ")[0],
      cashIn: g.debit,
      cashOut: g.credit,
      balance: round2(bal),
    });
  }
  return { opening: round2(opening.value), rows: rows.reverse(), closing: round2(bal) };
}

/** a store's profit and loss for a period, worked out from its own vouchers */
export function storePL(d: ErpData, st: Rec, from: string, to: string) {
  const mine = storeVouchers(d, st);
  const accName = new Map(d.erp.accounts.map((a) => [a.id, a.name]));
  let sales = 0;
  let cogs = 0;
  let losses = 0;
  const expenses = new Map<string, number>();
  for (const g of allGL(d)) {
    if (g.date < from || g.date > to || !mine.has(g.voucherNo)) continue;
    if (g.account.startsWith("sales-")) sales += g.credit - g.debit;
    else if (g.account === "cogs") cogs += g.debit - g.credit;
    else if (g.account === "stock-adj") losses += g.debit - g.credit;
    else if (
      [
        "electricity",
        "rent",
        "salary",
        "transport",
        "office",
        "marketing",
        "cash-short",
        "round-off",
      ].includes(g.account)
    ) {
      const k = accName.get(g.account) ?? g.account;
      expenses.set(k, (expenses.get(k) ?? 0) + g.debit - g.credit);
    }
  }
  const exp = [...expenses].map(([k, v]) => ({ name: k, value: round2(v) })).filter((x) => x.value);
  const totalExp = exp.reduce((s, x) => s + x.value, 0);
  return {
    sales: round2(sales),
    cogs: round2(cogs),
    gross: round2(sales - cogs),
    losses: round2(losses),
    expenses: exp,
    totalExpenses: round2(totalExp),
    net: round2(sales - cogs - losses - totalExp),
  };
}
