import type { ErpData, RawCategory, Section, Transaction } from "../types";
import type { Account, GLEntry, Rec, RootType, SLE } from "./types";
import { isoDate, uid } from "../utils";

/* ---------- fixed ids ---------- */

export const CC: Record<Section | "general", string> = {
  grocery: "cc-grocery",
  "bright-idea": "cc-bright",
  "raw-material": "cc-raw",
  general: "cc-main",
};

export const WH = {
  groceryStore: "WH-GS",
  groceryShelf: "WH-GSH",
  bright: "WH-BI",
  raw: "WH-RM",
  transit: "WH-GIT",
} as const;

/** store shelves (WH-S01…) and goods in transit hold any section; their stock lives in erp.bins */
export const isOutsideWh = (wh: string) => wh === WH.transit || /^WH-S\d+$/.test(wh);
const binKey = (code: string, wh: string) => `${code}|${wh}`;
export const binQty = (d: ErpData, code: string, wh: string) => d.erp.bins?.[binKey(code, wh)] ?? 0;
/** internal moves don't change the moving-average cost */
const INTERNAL_MOVES = new Set([
  "Stock Entry Transfer",
  "Store Transfer",
  "Store Transfer Loss",
  "Store Stock Count",
  "Store Write-off",
]);

export const SALES_ACC: Record<Section, string> = {
  grocery: "sales-grocery",
  "bright-idea": "sales-bright",
  "raw-material": "sales-raw",
};

// rough cost-of-goods share for old (pre-ERP) sales that have no cost recorded
const LEGACY_COGS: Record<string, number> = {
  grocery: 0.7,
  "bright-idea": 0.6,
  "raw-material": 0.7,
  general: 0.7,
};

export const round2 = (n: number) => Math.round(n * 100) / 100;

/* ---------- records ---------- */

export function recs(d: ErpData, doctype: string): Rec[] {
  return (d.erp.records[doctype] ??= []);
}

export function getRec(d: ErpData, doctype: string, name: string): Rec | undefined {
  return recs(d, doctype).find((r) => r.name === name || r.id === name);
}

export function nextName(d: ErpData, prefix: string) {
  const n = (d.erp.counters[prefix] ?? 0) + 1;
  d.erp.counters[prefix] = n;
  return `${prefix}-${String(n).padStart(4, "0")}`;
}

export const accountById = (d: ErpData, id: string) => d.erp.accounts.find((a) => a.id === id);
export const accountName = (d: ErpData, id: string) => accountById(d, id)?.name ?? id;

export function item(d: ErpData, code: string): Rec | undefined {
  return recs(d, "item").find((i) => i.name === code);
}

export function itemByRef(d: ErpData, refId: string): Rec | undefined {
  return recs(d, "item").find((i) => i.refId === refId);
}

export const warehousesFor = (section: Section): string[] =>
  section === "grocery"
    ? [WH.groceryStore, WH.groceryShelf]
    : section === "bright-idea"
      ? [WH.bright]
      : [WH.raw];

/* ---------- general ledger ---------- */

const glCache = new WeakMap<ErpData, GLEntry[]>();

function legacyExpenseAccount(desc: string) {
  if (/salar/i.test(desc)) return "salary";
  if (/rent/i.test(desc)) return "rent";
  if (/electric/i.test(desc)) return "electricity";
  return "office";
}

export function normParty(p: string) {
  if (/^walk-in/i.test(p)) return "Walk-in Customer";
  if (/dealer \/ counter/i.test(p)) return "Counter Sales";
  return p;
}

/** old transactions (before the ERP modules) turned into GL entries on the fly */
function legacyGL(d: ErpData): GLEntry[] {
  const out: GLEntry[] = [];
  const add = (e: Omit<GLEntry, "id">) => out.push({ id: `lg-${out.length}`, ...e });
  for (const t of d.transactions) {
    if (t.fromDoc) continue;
    const cc = CC[t.section];
    const vno = `LEG-${t.id}`;
    const party = normParty(t.party);
    if (t.type === "selling") {
      const sec = t.section === "general" ? "grocery" : t.section;
      add({
        date: t.date,
        account: "debtors",
        debit: t.amount,
        credit: 0,
        partyType: "Customer",
        party,
        voucherType: "Sales Invoice",
        voucherNo: vno,
        againstVoucher: vno,
        costCenter: cc,
        remarks: t.description,
      });
      add({
        date: t.date,
        account: SALES_ACC[sec],
        debit: 0,
        credit: t.amount,
        voucherType: "Sales Invoice",
        voucherNo: vno,
        costCenter: cc,
        remarks: t.description,
      });
      const cogs = round2(t.amount * LEGACY_COGS[t.section]);
      add({
        date: t.date,
        account: "cogs",
        debit: cogs,
        credit: 0,
        voucherType: "Sales Invoice",
        voucherNo: vno,
        costCenter: cc,
      });
      add({
        date: t.date,
        account: "stock",
        debit: 0,
        credit: cogs,
        voucherType: "Sales Invoice",
        voucherNo: vno,
        costCenter: cc,
      });
      if (t.paid) {
        const via = t.paidVia ?? {
          voucherNo: `${vno}-RCPT`,
          date: t.date,
          account: /walk-in/i.test(t.party) ? "cash" : "hdfc",
        };
        add({
          date: via.date,
          account: via.account,
          debit: t.amount,
          credit: 0,
          voucherType: "Payment Entry",
          voucherNo: via.voucherNo,
          costCenter: cc,
        });
        add({
          date: via.date,
          account: "debtors",
          debit: 0,
          credit: t.amount,
          partyType: "Customer",
          party,
          voucherType: "Payment Entry",
          voucherNo: via.voucherNo,
          againstVoucher: vno,
          costCenter: cc,
        });
      }
    } else if (t.type === "buying") {
      add({
        date: t.date,
        account: "stock",
        debit: t.amount,
        credit: 0,
        voucherType: "Purchase Receipt",
        voucherNo: vno,
        costCenter: cc,
        remarks: t.description,
      });
      add({
        date: t.date,
        account: "creditors",
        debit: 0,
        credit: t.amount,
        partyType: "Supplier",
        party,
        voucherType: "Purchase Receipt",
        voucherNo: vno,
        againstVoucher: vno,
        costCenter: cc,
      });
      if (t.paid) {
        const via = t.paidVia ?? { voucherNo: `${vno}-PAY`, date: t.date, account: "hdfc" };
        add({
          date: via.date,
          account: "creditors",
          debit: t.amount,
          credit: 0,
          partyType: "Supplier",
          party,
          voucherType: "Payment Entry",
          voucherNo: via.voucherNo,
          againstVoucher: vno,
          costCenter: cc,
        });
        add({
          date: via.date,
          account: via.account,
          debit: 0,
          credit: t.amount,
          voucherType: "Payment Entry",
          voucherNo: via.voucherNo,
          costCenter: cc,
        });
      }
    } else {
      const acc = legacyExpenseAccount(t.description);
      add({
        date: t.date,
        account: acc,
        debit: t.amount,
        credit: 0,
        voucherType: "Journal Entry",
        voucherNo: vno,
        costCenter: cc,
        remarks: t.description,
      });
      if (t.paid)
        add({
          date: t.date,
          account: "hdfc",
          debit: 0,
          credit: t.amount,
          voucherType: "Journal Entry",
          voucherNo: vno,
          costCenter: cc,
        });
      else
        add({
          date: t.date,
          account: "creditors",
          debit: 0,
          credit: t.amount,
          partyType: "Supplier",
          party,
          voucherType: "Journal Entry",
          voucherNo: vno,
          againstVoucher: vno,
          costCenter: cc,
        });
    }
  }
  return out;
}

export function allGL(d: ErpData): GLEntry[] {
  let g = glCache.get(d);
  if (!g) {
    g = [...d.erp.gl, ...legacyGL(d)].sort((a, b) => a.date.localeCompare(b.date));
    glCache.set(d, g);
  }
  return g;
}

export function postGL(d: ErpData, entries: Omit<GLEntry, "id">[]): string | null {
  const rows = entries.filter((e) => round2(e.debit) !== 0 || round2(e.credit) !== 0);
  const dr = round2(rows.reduce((s, e) => s + e.debit, 0));
  const cr = round2(rows.reduce((s, e) => s + e.credit, 0));
  if (Math.abs(dr - cr) > 0.05) return `Debit (${dr}) and credit (${cr}) don't match`;
  for (const e of rows) d.erp.gl.push({ id: uid(), ...e, debit: round2(e.debit), credit: round2(e.credit) });
  glCache.delete(d);
  return null;
}

/** after changing stored GL entries directly */
export const invalidateGL = (d: ErpData) => glCache.delete(d);

export function cancelGL(d: ErpData, voucherNo: string) {
  d.erp.gl = d.erp.gl.filter((e) => e.voucherNo !== voucherNo);
  glCache.delete(d);
}

/** sign: positive = normal balance side for the root type */
export const isDebitNormal = (r: RootType) => r === "Asset" || r === "Expense";

export function descendants(d: ErpData, id: string): Set<string> {
  const out = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const a of d.erp.accounts)
      if (a.parent && out.has(a.parent) && !out.has(a.id)) {
        out.add(a.id);
        grew = true;
      }
  }
  return out;
}

/** debit minus credit for an account (and its children) within a date range */
export function balance(
  d: ErpData,
  accountId: string,
  opts: { from?: string; to?: string; costCenter?: string } = {},
) {
  const ids = descendants(d, accountId);
  let b = 0;
  for (const e of allGL(d)) {
    if (!ids.has(e.account)) continue;
    if (opts.from && e.date < opts.from) continue;
    if (opts.to && e.date > opts.to) continue;
    if (opts.costCenter && opts.costCenter !== "all" && e.costCenter !== opts.costCenter) continue;
    b += e.debit - e.credit;
  }
  return round2(b);
}

export function bankAccounts(d: ErpData): Account[] {
  return d.erp.accounts.filter((a) => a.accountType === "Bank" || a.accountType === "Cash");
}

/** what is still owed on each invoice: { voucherNo, party, date, amount, outstanding } */
export function outstanding(d: ErpData, partyType: "Customer" | "Supplier", asOf?: string) {
  const acc = partyType === "Customer" ? "debtors" : "creditors";
  const map = new Map<
    string,
    { voucherNo: string; voucherType: string; party: string; date: string; amount: number; paid: number }
  >();
  for (const e of allGL(d)) {
    if (e.account !== acc || !e.againstVoucher) continue;
    if (asOf && e.date > asOf) continue;
    const key = e.againstVoucher;
    const row = map.get(key) ?? {
      voucherNo: key,
      voucherType: "",
      party: e.party ?? "",
      date: e.date,
      amount: 0,
      paid: 0,
    };
    const amt = partyType === "Customer" ? e.debit - e.credit : e.credit - e.debit;
    if (e.voucherNo === key) {
      row.amount += amt;
      row.date = e.date;
      row.voucherType = e.voucherType;
      row.party = e.party ?? row.party;
    } else row.paid -= amt;
    map.set(key, row);
  }
  return [...map.values()]
    .map((r) => ({
      ...r,
      amount: round2(r.amount),
      paid: round2(r.paid),
      outstanding: round2(r.amount - r.paid),
    }))
    .filter((r) => r.amount > 0);
}

/* ---------- stock ---------- */

const rawCat = (it: Rec) => it.itemGroup as RawCategory;

export function legacyQty(d: ErpData, it: Rec, wh: string): number {
  if (isOutsideWh(wh)) return binQty(d, it.name, wh);
  if (it.section === "grocery") {
    const g = d.grocery.find((x) => x.id === it.refId);
    if (!g) return 0;
    return wh === WH.groceryShelf ? g.shelfQty : wh === WH.groceryStore ? g.storeQty : 0;
  }
  if (it.section === "bright-idea") {
    if (wh !== WH.bright) return 0;
    return d.bright.find((x) => x.id === it.refId)?.quantity ?? 0;
  }
  if (wh !== WH.raw) return 0;
  const p = it.refId;
  return (
    d.imports.filter((i) => i.product === p).reduce((s, i) => s + i.quantity, 0) -
    d.exports.filter((x) => x.product === p).reduce((s, x) => s + x.quantity, 0)
  );
}

export const totalItemQty = (d: ErpData, it: Rec) =>
  warehousesFor(it.section).reduce((s, w) => s + legacyQty(d, it, w), 0) +
  Object.entries(d.erp.bins ?? {}).reduce((s, [k, q]) => (k.startsWith(it.name + "|") ? s + q : s), 0);

/** append a stock ledger row only (the quantity was already changed elsewhere) */
export function recordSLE(d: ErpData, e: Omit<SLE, "id">) {
  if (!e.qty) return;
  d.erp.sle.push({ id: uid(), ...e });
}

export interface StockMove {
  itemCode: string;
  warehouse: string;
  qty: number;
  rate?: number;
  date: string;
  voucherType: string;
  voucherNo: string;
  party?: string;
  serialNos?: string[];
  batchNo?: string;
}

/** the one place that changes stock: updates the section's quantities and writes the stock ledger */
export function moveStock(d: ErpData, m: StockMove): string | null {
  const it = item(d, m.itemCode);
  if (!it) return `Item ${m.itemCode} not found`;
  const outside = isOutsideWh(m.warehouse);
  if (!outside && !warehousesFor(it.section).includes(m.warehouse))
    return `${it.itemName} can't be stored in ${whName(d, m.warehouse)}`;
  if (!m.qty) return null;
  const have = legacyQty(d, it, m.warehouse);
  if (have + m.qty < -1e-9)
    return `Not enough ${it.itemName} in ${whName(d, m.warehouse)}: have ${have}, need ${-m.qty}`;

  // moving-average valuation on incoming stock
  if (m.qty > 0 && m.rate && !INTERNAL_MOVES.has(m.voucherType)) {
    const total = totalItemQty(d, it);
    it.valuationRate = round2(
      total + m.qty > 0 ? (total * (it.valuationRate || 0) + m.qty * m.rate) / (total + m.qty) : m.rate,
    );
  }
  const rate = m.rate ?? it.valuationRate ?? 0;

  if (outside) {
    d.erp.bins ??= {};
    const k = binKey(it.name, m.warehouse);
    d.erp.bins[k] = round2((d.erp.bins[k] ?? 0) + m.qty);
    if (Math.abs(d.erp.bins[k]) < 1e-9) delete d.erp.bins[k];
  } else if (it.section === "grocery") {
    const g = d.grocery.find((x) => x.id === it.refId)!;
    if (m.warehouse === WH.groceryShelf) g.shelfQty += m.qty;
    else g.storeQty += m.qty;
    if (m.qty > 0) g.costPrice = round2(it.valuationRate);
  } else if (it.section === "bright-idea") {
    d.bright.find((x) => x.id === it.refId)!.quantity += m.qty;
  } else if (m.qty > 0) {
    d.imports.unshift({
      id: uid(),
      product: it.refId,
      category: rawCat(it),
      supplier: m.party || "Stock entry",
      origin: "-",
      arrivalDate: m.date,
      shelfLifeDays: it.shelfLifeDays || 180,
      quantity: m.qty,
      costPerKg: rate,
    });
  } else {
    d.exports.unshift({
      id: uid(),
      shipmentNo: m.voucherNo,
      product: it.refId,
      category: rawCat(it),
      quantity: -m.qty,
      destination:
        m.voucherType === "Store Transfer" ? (m.party ?? "Store") : m.party ? "Customer" : "Internal",
      buyer: m.voucherType === "Store Transfer" ? "Store transfer" : m.party || "Internal use",
      carrier: "-",
      vehicleNo: "-",
      exportDate: m.date,
      pricePerKg: rate,
      status: "delivered",
    });
  }

  // serial numbers follow the stock
  if (it.hasSerial && m.serialNos?.length) {
    for (const s of m.serialNos) {
      const sr = recs(d, "serial-no").find((x) => x.name === s);
      if (m.qty > 0) {
        if (sr) Object.assign(sr, { warehouse: m.warehouse, status: "Active" });
        else
          recs(d, "serial-no").push({
            id: uid(),
            name: s,
            itemCode: it.name,
            warehouse: m.warehouse,
            status: "Active",
            purchaseDoc: m.voucherNo,
            purchaseDate: m.date,
            supplier: m.party ?? "",
            warrantyExpiry: isoAdd(m.date, 365),
          });
      } else if (sr && INTERNAL_MOVES.has(m.voucherType) && m.voucherType !== "Store Transfer Loss")
        Object.assign(sr, { warehouse: "", status: "In transit" });
      else if (sr)
        Object.assign(sr, {
          warehouse: "",
          status: m.party ? "Delivered" : "Issued",
          deliveryDoc: m.voucherNo,
          customer: m.party ?? "",
        });
    }
  }

  recordSLE(d, {
    itemCode: it.name,
    warehouse: m.warehouse,
    qty: m.qty,
    rate,
    date: m.date,
    voucherType: m.voucherType,
    voucherNo: m.voucherNo,
    serialNos: m.serialNos,
    batchNo: m.batchNo,
  });
  return null;
}

export const whName = (d: ErpData, id: string) => getRec(d, "warehouse", id)?.warehouseName ?? id;

export function isoAdd(date: string, days: number) {
  const t = new Date(date + "T00:00:00");
  t.setDate(t.getDate() + days);
  return isoDate(t);
}

/** qty and value per item+warehouse from the stock ledger */
export function stockBins(d: ErpData, asOf?: string) {
  const bins = new Map<string, { itemCode: string; warehouse: string; qty: number }>();
  for (const e of d.erp.sle) {
    if (asOf && e.date > asOf) continue;
    const k = e.itemCode + "|" + e.warehouse;
    const b = bins.get(k) ?? { itemCode: e.itemCode, warehouse: e.warehouse, qty: 0 };
    b.qty += e.qty;
    bins.set(k, b);
  }
  return [...bins.values()];
}

/** remaining quantity per batch, consuming oldest batches first when an outgoing row names none */
export function batchBalances(d: ErpData) {
  const res = new Map<string, number>();
  const queues = new Map<string, { batch: string; qty: number }[]>();
  const rows = [...d.erp.sle].sort((a, b) => a.date.localeCompare(b.date) || (b.qty > 0 ? 1 : -1));
  for (const e of rows) {
    const q = queues.get(e.itemCode) ?? [];
    queues.set(e.itemCode, q);
    if (e.qty > 0 && e.batchNo) {
      q.push({ batch: e.batchNo, qty: e.qty });
      res.set(e.batchNo, (res.get(e.batchNo) ?? 0) + e.qty);
    } else if (e.qty < 0) {
      let need = -e.qty;
      const pool = e.batchNo ? q.filter((x) => x.batch === e.batchNo) : q;
      for (const b of pool) {
        if (!need) break;
        const take = Math.min(b.qty, need);
        b.qty -= take;
        need -= take;
        res.set(b.batch, (res.get(b.batch) ?? 0) - take);
      }
    }
  }
  return res;
}

/** link a legacy transaction to a document so its GL isn't counted twice */
export function pushDocTxn(d: ErpData, t: Omit<Transaction, "id" | "archived" | "fromDoc">) {
  d.transactions.unshift({ id: uid(), archived: false, fromDoc: true, ...t });
  d.transactions.sort((a, b) => b.date.localeCompare(a.date));
}
