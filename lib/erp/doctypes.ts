import type { ErpData, Role, Section, User } from "../types";
import type { Rec, Row } from "./types";
import { isoDate, today, uid } from "../utils";
import {
  CC,
  SALES_ACC,
  WH,
  balance,
  cancelGL,
  descendants,
  getRec,
  isOutsideWh,
  isoAdd,
  item,
  itemByRef,
  legacyQty,
  moveStock,
  nextName,
  outstanding,
  postGL,
  pushDocTxn,
  recs,
  round2,
  totalItemQty,
  warehousesFor,
} from "./ledger";
import { checkPointsPayment, pointsAfterBill } from "./loyalty";
import { creditBlock } from "./credit";
import { FY_LABEL, FY_START } from "./seed";

/* ---------- field definitions ---------- */

export type LinkTarget =
  | "item"
  | "customer"
  | "supplier"
  | "account"
  | "warehouse"
  | "cost-center"
  | "price-list-selling"
  | "price-list-buying"
  | "item-group"
  | "tax-sales"
  | "tax-purchase"
  | "bank-account"
  | "bank-gl"
  | "purchase-order"
  | "delivery-note-draft"
  | "purchase-receipt"
  | "material-request"
  | "pos-profile"
  | "pos-opening"
  | "store";

export interface Field {
  key: string;
  label: string;
  type: "text" | "textarea" | "number" | "currency" | "date" | "select" | "link" | "check" | "readonly";
  options?: string[];
  link?: LinkTarget;
  linkFor?: (r: Rec) => LinkTarget;
  required?: boolean;
  wide?: boolean;
  hidden?: (r: Rec) => boolean;
  width?: number; // table column width in px
}

export interface Table {
  key: string;
  label: string;
  fields: Field[];
}

export interface MakeAction {
  label: string;
  target: string; // doctype key, or "purchase-order" for the existing PO screen
  when?: (d: ErpData, r: Rec) => boolean;
  map: (d: ErpData, r: Rec) => Partial<Rec>;
}

export type Tone = "good" | "warn" | "danger" | "info" | "muted";

export interface DocType {
  key: string;
  label: string;
  plural: string;
  module: "Accounting" | "Stock" | "Buying" | "Selling" | "Items";
  prefix?: string;
  submittable: boolean;
  description: string;
  title: (r: Rec) => string;
  fields: Field[];
  tables?: Table[];
  list: { key: string; label: string; money?: boolean; date?: boolean }[];
  rateSource?: "selling" | "buying" | "valuation";
  defaults?: (d: ErpData, u: User) => Partial<Rec>;
  compute?: (d: ErpData, r: Rec) => void;
  validate?: (d: ErpData, r: Rec) => string | null;
  onSave?: (d: ErpData, r: Rec, isNew: boolean) => string | null;
  onSubmit?: (d: ErpData, r: Rec, u: User) => string | null;
  onCancel?: (d: ErpData, r: Rec, u: User) => string | null;
  status?: (d: ErpData, r: Rec) => { label: string; tone: Tone };
  makes?: MakeAction[];
  view: Role[];
  edit: Role[];
}

const f = (key: string, label: string, type: Field["type"] = "text", extra: Partial<Field> = {}): Field => ({
  key,
  label,
  type,
  ...extra,
});
const today_ = () => isoDate(today());
const serialList = (s: unknown) =>
  String(s ?? "")
    .split(/[\s,]+/)
    .filter(Boolean);

/* ---------- shared helpers ---------- */

export function priceOf(
  d: ErpData,
  priceList: string | undefined,
  code: string,
  source: "selling" | "buying" | "valuation",
) {
  const it = item(d, code);
  if (!it) return 0;
  if (source === "valuation") return it.valuationRate ?? 0;
  const pl = getRec(
    d,
    "price-list",
    priceList || (source === "selling" ? "Standard Selling" : "Standard Buying"),
  );
  const p = pl?.rows?.find((r) => r.itemCode === code)?.rate;
  return p ?? (source === "selling" ? it.standardRate : it.valuationRate) ?? 0;
}

export function fillItemRow(d: ErpData, dt: DocType, r: Rec, row: Row) {
  const it = item(d, row.itemCode);
  if (!it) return;
  row.itemName = it.itemName;
  row.uom = it.uom;
  if ("warehouse" in row || dt.tables?.[0].fields.some((x) => x.key === "warehouse"))
    row.warehouse ||= it.defaultWarehouse;
  if (dt.rateSource) row.rate = priceOf(d, r.priceList, it.name, dt.rateSource);
  if (dt.key === "stock-entry") {
    row.basicRate = it.valuationRate;
    if (r.purpose !== "Material Receipt") row.sWarehouse ||= it.defaultWarehouse;
    if (r.purpose !== "Material Issue")
      row.tWarehouse ||=
        r.purpose === "Material Transfer"
          ? (warehousesFor(it.section).find((w) => w !== row.sWarehouse) ?? it.defaultWarehouse)
          : it.defaultWarehouse;
  }
  if (dt.key === "stock-reconciliation") {
    row.warehouse ||= it.defaultWarehouse;
    row.currentQty = legacyQty(d, it, row.warehouse);
    row.qty ??= row.currentQty;
    row.valuationRate = it.valuationRate;
  }
  if (dt.key === "packing-slip") row.netWeight ||= it.section === "raw-material" ? 1 : 0.5;
}

function computeTrade(d: ErpData, r: Rec) {
  r.rows ??= [];
  for (const row of r.rows) {
    row.qty = Number(row.qty) || 0;
    row.rate = Number(row.rate) || 0;
    row.amount = round2(row.qty * row.rate);
  }
  r.netTotal = round2(r.rows.reduce((s, x) => s + x.amount, 0));
  const tpl = r.taxTemplate ? getRec(d, "tax-template", r.taxTemplate) : undefined;
  r.taxes = (tpl?.rows ?? []).map((t) => ({
    account: t.account,
    description: t.description,
    rate: t.rate,
    amount: round2((r.netTotal * t.rate) / 100),
  }));
  r.totalTaxes = round2(r.taxes.reduce((s: number, t: Row) => s + t.amount, 0));
  r.grandTotal = round2(r.netTotal + r.totalTaxes);
  r.totalQty = r.rows.reduce((s, x) => s + x.qty, 0);
}

function needRows(r: Rec): string | null {
  if (!r.rows?.length) return "Add at least one item";
  for (const [i, row] of r.rows.entries()) {
    if (!row.itemCode && !row.account) return `Row ${i + 1}: pick an item`;
    if ("qty" in row && !(Number(row.qty) > 0)) return `Row ${i + 1}: quantity must be more than 0`;
  }
  return null;
}

/** finds serial numbers to use: the typed ones, or the oldest active ones in the warehouse */
export function pickSerials(
  d: ErpData,
  code: string,
  wh: string,
  qty: number,
  typed: string[],
): string[] | string {
  if (typed.length) {
    if (typed.length !== qty) return `${code}: ${qty} serial numbers needed, ${typed.length} given`;
    for (const s of typed) {
      const sr = recs(d, "serial-no").find((x) => x.name === s);
      if (!sr || sr.status !== "Active" || sr.warehouse !== wh)
        return `Serial ${s} is not in stock in this warehouse`;
    }
    return typed;
  }
  const pool = recs(d, "serial-no")
    .filter((x) => x.itemCode === code && x.status === "Active" && x.warehouse === wh)
    .slice(0, qty)
    .map((x) => x.name);
  if (pool.length < qty) return `${code}: only ${pool.length} serial numbers in stock`;
  return pool;
}

function newSerials(d: ErpData, code: string, qty: number, typed: string[]): string[] {
  if (typed.length) return typed;
  const base = recs(d, "serial-no").filter((x) => x.itemCode === code).length;
  return Array.from({ length: qty }, (_, k) => `${code}-${String(base + k + 1).padStart(5, "0")}`);
}

function ensureBatch(d: ErpData, code: string, date: string, supplier: string, typed?: string) {
  const it = item(d, code)!;
  if (!it.hasBatch) return undefined;
  const name = typed || `${code}-${date.replace(/-/g, "").slice(2)}-${uid().slice(0, 3).toUpperCase()}`;
  if (!recs(d, "batch").some((b) => b.name === name))
    recs(d, "batch").push({
      id: uid(),
      name,
      itemCode: code,
      mfgDate: date,
      expiryDate: isoAdd(date, it.shelfLifeDays || 180),
      supplier,
    });
  return name;
}

const sectionOfItem = (d: ErpData, code: string): Section => (item(d, code)?.section ?? "grocery") as Section;

/** stock out for selling docs, with serial handling; returns cost of goods */
function stockOut(d: ErpData, r: Rec, voucherType: string, party: string): number | string {
  let cogs = 0;
  for (const row of r.rows!) {
    const it = item(d, row.itemCode)!;
    let serials: string[] | undefined;
    if (it.hasSerial) {
      const s = pickSerials(d, it.name, row.warehouse, row.qty, serialList(row.serialNos));
      if (typeof s === "string") return s;
      serials = s;
      row.serialNos = s.join(", ");
    }
    const rate = it.valuationRate || 0;
    const err = moveStock(d, {
      itemCode: it.name,
      warehouse: row.warehouse,
      qty: -row.qty,
      rate,
      date: r.postingDate,
      voucherType,
      voucherNo: r.name,
      party,
      serialNos: serials,
      batchNo: row.batchNo || undefined,
    });
    if (err) return err;
    row.costRate = rate;
    cogs += row.qty * rate;
  }
  return round2(cogs);
}

function reverseStock(d: ErpData, r: Rec, voucherType: string, sign: 1 | -1) {
  for (const row of [...(r.rows ?? [])].reverse()) {
    const err = moveStock(d, {
      itemCode: row.itemCode,
      warehouse: row.warehouse,
      qty: sign * row.qty,
      rate: row.costRate ?? row.rate,
      date: today_(),
      voucherType: `${voucherType} (cancelled)`,
      voucherNo: r.name,
      serialNos: serialList(row.serialNos),
    });
    if (err) return err;
  }
  return null;
}

function cogsGL(d: ErpData, r: Rec, voucherType: string) {
  const bySec = new Map<string, number>();
  for (const row of r.rows!) {
    const sec = sectionOfItem(d, row.itemCode);
    bySec.set(sec, (bySec.get(sec) ?? 0) + row.qty * (row.costRate ?? 0));
  }
  return [...bySec.entries()].flatMap(([sec, amt]) => [
    {
      date: r.postingDate,
      account: "cogs",
      debit: amt,
      credit: 0,
      voucherType,
      voucherNo: r.name,
      costCenter: CC[sec as Section],
    },
    {
      date: r.postingDate,
      account: "stock",
      debit: 0,
      credit: amt,
      voucherType,
      voucherNo: r.name,
      costCenter: CC[sec as Section],
    },
  ]);
}

function budgetCheck(d: ErpData, rows: Row[]): string | null {
  for (const b of recs(d, "budget")) {
    if (b.action !== "Stop" || b.fiscalYear !== FY_LABEL) continue;
    for (const line of b.rows ?? []) {
      const add = rows
        .filter(
          (x) => x.account === line.account && (x.costCenter === b.costCenter || b.costCenter === CC.general),
        )
        .reduce((s, x) => s + (Number(x.debit) || 0) - (Number(x.credit) || 0), 0);
      if (add <= 0) continue;
      const spent = balance(d, line.account, {
        from: FY_START,
        costCenter: b.costCenter === CC.general ? "all" : b.costCenter,
      });
      if (spent + add > line.amount)
        return `Budget exceeded for ${line.account} (${b.name}): limit $${line.amount.toLocaleString("en-CA")}`;
    }
  }
  return null;
}

const partyStatus = (d: ErpData, r: Rec, pt: "Customer" | "Supplier") => {
  if (r.docstatus === 2) return { label: "Cancelled", tone: "muted" as const };
  if (r.docstatus !== 1) return { label: "Draft", tone: "danger" as const };
  const o = outstanding(d, pt).find((x) => x.voucherNo === r.name);
  const left = o?.outstanding ?? 0;
  if (left <= 0.5) return { label: "Paid", tone: "good" as const };
  if (left < (r.grandTotal ?? 0) - 0.5) return { label: "Partly paid", tone: "warn" as const };
  if (r.dueDate && r.dueDate < today_()) return { label: "Overdue", tone: "danger" as const };
  return { label: "Unpaid", tone: "warn" as const };
};

const basicStatus = (r: Rec, submitted = "Submitted") =>
  r.docstatus === 2
    ? { label: "Cancelled", tone: "muted" as const }
    : r.docstatus === 1
      ? { label: r.status || submitted, tone: "info" as const }
      : { label: "Draft", tone: "danger" as const };

const tradeRowFields = (withSerial: boolean, withWarehouse = true): Field[] => [
  f("itemCode", "Item", "link", { link: "item", width: 220 }),
  f("itemName", "Item name", "readonly", { width: 200 }),
  f("qty", "Qty", "number", { width: 90 }),
  f("uom", "UOM", "readonly", { width: 70 }),
  f("rate", "Rate", "currency", { width: 110 }),
  f("amount", "Amount", "readonly", { width: 120 }),
  ...(withWarehouse ? [f("warehouse", "Warehouse", "link", { link: "warehouse", width: 190 })] : []),
  ...(withSerial
    ? [f("batchNo", "Batch", "text", { width: 150 }), f("serialNos", "Serial nos", "text", { width: 200 })]
    : []),
];

const owner = (u: User) => ({ createdBy: u.name });

/* ---------- document types ---------- */

const SALES_INVOICE: DocType = {
  key: "sales-invoice",
  label: "Sales Invoice",
  plural: "Sales Invoices",
  module: "Selling",
  prefix: "SINV",
  submittable: true,
  description: "Bill a customer. Posts sales, GST and the amount due to the ledger.",
  title: (r) => r.customer || "New invoice",
  rateSource: "selling",
  fields: [
    f("customer", "Customer", "link", { link: "customer", required: true }),
    f("postingDate", "Posting date", "date", { required: true }),
    f("dueDate", "Due date", "date"),
    f("priceList", "Price list", "link", { link: "price-list-selling" }),
    f("taxTemplate", "Taxes", "link", { link: "tax-sales" }),
    f("updateStock", "Update stock (deliver now)", "check"),
    f("deliveryNote", "From delivery note", "readonly", { hidden: (r) => !r.deliveryNote }),
    f("remarks", "Remarks", "textarea", { wide: true }),
  ],
  tables: [{ key: "rows", label: "Items", fields: tradeRowFields(true) }],
  list: [
    { key: "customer", label: "Customer" },
    { key: "postingDate", label: "Posting Date", date: true },
    { key: "dueDate", label: "Due Date", date: true },
    { key: "grandTotal", label: "Grand Total", money: true },
  ],
  defaults: (d, u) => ({
    postingDate: today_(),
    dueDate: isoAdd(today_(), 30),
    priceList: "Standard Selling",
    taxTemplate: "Output GST 5%",
    updateStock: false,
    ...owner(u),
  }),
  compute: computeTrade,
  validate: (d, r) => (!r.customer ? "Pick a customer" : needRows(r)),
  onSubmit: (d, r) => {
    // credit control: no bill past the customer's limit (raise the limit on the customer to allow it)
    const block = creditBlock(d, r.customer, r.grandTotal ?? 0);
    if (block) return block;
    const gl: Parameters<typeof postGL>[1] = [];
    if (r.updateStock) {
      const c = stockOut(d, r, "Sales Invoice", r.customer);
      if (typeof c === "string") return c;
      gl.push(...cogsGL(d, r, "Sales Invoice"));
    }
    gl.push({
      date: r.postingDate,
      account: "debtors",
      debit: r.grandTotal,
      credit: 0,
      partyType: "Customer",
      party: r.customer,
      voucherType: "Sales Invoice",
      voucherNo: r.name,
      againstVoucher: r.name,
      costCenter: CC.general,
    });
    for (const row of r.rows!) {
      const sec = sectionOfItem(d, row.itemCode);
      gl.push({
        date: r.postingDate,
        account: SALES_ACC[sec],
        debit: 0,
        credit: row.amount,
        voucherType: "Sales Invoice",
        voucherNo: r.name,
        costCenter: CC[sec],
      });
    }
    for (const t of r.taxes ?? [])
      gl.push({
        date: r.postingDate,
        account: t.account,
        debit: 0,
        credit: t.amount,
        voucherType: "Sales Invoice",
        voucherNo: r.name,
        costCenter: CC.general,
      });
    const err = postGL(d, gl);
    if (err) return err;
    if (r.deliveryNote) {
      const dn = getRec(d, "delivery-note", r.deliveryNote);
      if (dn) dn.billedBy = r.name;
    }
    pushDocTxn(d, {
      date: r.postingDate,
      type: "selling",
      section: sectionOfItem(d, r.rows![0].itemCode),
      description: `${r.name}: ${r.rows!.length} item(s)`,
      party: r.customer,
      amount: r.grandTotal,
      paid: false,
      docRef: r.name,
    });
    return null;
  },
  onCancel: (d, r) => {
    const o = outstanding(d, "Customer").find((x) => x.voucherNo === r.name);
    if (o && o.paid > 0) return "Cancel the payment entries for this invoice first";
    if (r.updateStock) {
      const e = reverseStock(d, r, "Sales Invoice", 1);
      if (e) return e;
    }
    cancelGL(d, r.name);
    d.transactions = d.transactions.filter((t) => t.docRef !== r.name);
    if (r.deliveryNote) {
      const dn = getRec(d, "delivery-note", r.deliveryNote);
      if (dn) delete dn.billedBy;
    }
    return null;
  },
  status: (d, r) => partyStatus(d, r, "Customer"),
  makes: [
    {
      label: "Payment",
      target: "payment-entry",
      when: (d, r) =>
        r.docstatus === 1 &&
        (outstanding(d, "Customer").find((x) => x.voucherNo === r.name)?.outstanding ?? 0) > 0,
      map: (d, r) => {
        const o = outstanding(d, "Customer").find((x) => x.voucherNo === r.name)!;
        return {
          paymentType: "Receive",
          party: r.customer,
          amount: o.outstanding,
          rows: [
            {
              voucherNo: r.name,
              voucherType: "Sales Invoice",
              outstanding: o.outstanding,
              allocated: o.outstanding,
            },
          ],
        };
      },
    },
  ],
  view: ["admin"],
  edit: ["admin"],
};

const DELIVERY_NOTE: DocType = {
  key: "delivery-note",
  label: "Delivery Note",
  plural: "Delivery Notes",
  module: "Stock",
  prefix: "DN",
  submittable: true,
  description: "Goods leaving the warehouse for a customer. Reduces stock and books cost of goods.",
  title: (r) => r.customer || "New delivery",
  rateSource: "selling",
  fields: [
    f("customer", "Customer", "link", { link: "customer", required: true }),
    f("postingDate", "Posting date", "date", { required: true }),
    f("priceList", "Price list", "link", { link: "price-list-selling" }),
    f("taxTemplate", "Taxes", "link", { link: "tax-sales" }),
    f("vehicleNo", "Vehicle no.", "text"),
    f("driver", "Driver / transporter", "text"),
    f("remarks", "Remarks", "textarea", { wide: true }),
  ],
  tables: [{ key: "rows", label: "Items", fields: tradeRowFields(true) }],
  list: [
    { key: "customer", label: "Customer" },
    { key: "postingDate", label: "Posting Date", date: true },
    { key: "totalQty", label: "Quantity" },
    { key: "grandTotal", label: "Value ($)", money: true },
  ],
  defaults: (d, u) => ({
    postingDate: today_(),
    priceList: "Standard Selling",
    taxTemplate: "Output GST 5%",
    ...owner(u),
  }),
  compute: computeTrade,
  validate: (d, r) => (!r.customer ? "Pick a customer" : needRows(r)),
  onSubmit: (d, r) => {
    const c = stockOut(d, r, "Delivery Note", r.customer);
    if (typeof c === "string") return c;
    return postGL(d, cogsGL(d, r, "Delivery Note"));
  },
  onCancel: (d, r) => {
    if (r.billedBy) return `Already billed on ${r.billedBy}. Cancel that invoice first.`;
    const e = reverseStock(d, r, "Delivery Note", 1);
    if (e) return e;
    cancelGL(d, r.name);
    return null;
  },
  status: (d, r) =>
    r.docstatus === 1
      ? r.billedBy
        ? { label: "Completed", tone: "good" }
        : { label: "To bill", tone: "warn" }
      : basicStatus(r),
  makes: [
    {
      label: "Sales Invoice",
      target: "sales-invoice",
      when: (d, r) => r.docstatus === 1 && !r.billedBy,
      map: (d, r) => ({
        customer: r.customer,
        priceList: r.priceList,
        taxTemplate: r.taxTemplate,
        deliveryNote: r.name,
        updateStock: false,
        rows: r.rows!.map((x) => ({ ...x })),
      }),
    },
    {
      label: "Packing Slip",
      target: "packing-slip",
      when: (d, r) => r.docstatus === 0,
      map: (d, r) => ({
        deliveryNote: r.name,
        rows: r.rows!.map((x, i) => ({
          itemCode: x.itemCode,
          itemName: x.itemName,
          qty: x.qty,
          netWeight: item(d, x.itemCode)?.section === "raw-material" ? 1 : 0.5,
          packageNo: i + 1,
        })),
      }),
    },
    {
      label: "Pick List",
      target: "pick-list",
      when: (d, r) => r.docstatus === 0,
      map: (d, r) => ({
        purpose: "Delivery",
        against: r.name,
        rows: r.rows!.map((x) => ({
          itemCode: x.itemCode,
          itemName: x.itemName,
          warehouse: x.warehouse,
          qty: x.qty,
          pickedQty: 0,
          location: binLocation(d, x.itemCode),
        })),
      }),
    },
  ],
  view: ["admin", "rep"],
  edit: ["admin", "rep"],
};

function binLocation(d: ErpData, code: string) {
  const it = item(d, code);
  if (!it) return "";
  const n = recs(d, "item").indexOf(it);
  const aisle = it.section === "grocery" ? "A" : it.section === "bright-idea" ? "B" : "G";
  return `${aisle}-${String(Math.floor(n / 6) + 1).padStart(2, "0")}-${(n % 6) + 1}`;
}

const QUOTATION: DocType = {
  key: "quotation",
  label: "Quotation",
  plural: "Quotations",
  module: "Selling",
  prefix: "QTN",
  submittable: true,
  description: "A price offer to a customer. Turn it into a delivery or an invoice when they accept.",
  title: (r) => r.customer || "New quotation",
  rateSource: "selling",
  fields: [
    f("customer", "Customer", "link", { link: "customer", required: true }),
    f("postingDate", "Date", "date"),
    f("validTill", "Valid till", "date"),
    f("priceList", "Price list", "link", { link: "price-list-selling" }),
    f("taxTemplate", "Taxes", "link", { link: "tax-sales" }),
    f("terms", "Terms", "textarea", { wide: true }),
  ],
  tables: [{ key: "rows", label: "Items", fields: tradeRowFields(false, false) }],
  list: [
    { key: "customer", label: "Customer" },
    { key: "postingDate", label: "Posting Date", date: true },
    { key: "validTill", label: "Valid Until", date: true },
    { key: "grandTotal", label: "Grand Total", money: true },
  ],
  defaults: (d, u) => ({
    postingDate: today_(),
    validTill: isoAdd(today_(), 15),
    priceList: "Standard Selling",
    taxTemplate: "Output GST 5%",
    terms: "Prices valid for 15 days. Delivery within 3 working days of order.",
    ...owner(u),
  }),
  compute: computeTrade,
  validate: (d, r) => (!r.customer ? "Pick a customer" : needRows(r)),
  onSubmit: (d, r) => {
    r.status = "Open";
    return null;
  },
  status: (d, r) => {
    if (r.docstatus !== 1) return basicStatus(r);
    if (r.status === "Ordered") return { label: "Ordered", tone: "good" };
    if (r.status === "Lost") return { label: "Lost", tone: "muted" };
    if (r.validTill && r.validTill < today_()) return { label: "Expired", tone: "muted" };
    return { label: "Open", tone: "info" };
  },
  makes: [
    {
      label: "Delivery Note",
      target: "delivery-note",
      when: (d, r) => r.docstatus === 1 && r.status !== "Ordered",
      map: (d, r) => ({
        customer: r.customer,
        priceList: r.priceList,
        taxTemplate: r.taxTemplate,
        fromQuotation: r.name,
        rows: r.rows!.map((x) => ({ ...x, warehouse: item(d, x.itemCode)?.defaultWarehouse })),
      }),
    },
    {
      label: "Sales Invoice",
      target: "sales-invoice",
      when: (d, r) => r.docstatus === 1 && r.status !== "Ordered",
      map: (d, r) => ({
        customer: r.customer,
        priceList: r.priceList,
        taxTemplate: r.taxTemplate,
        fromQuotation: r.name,
        updateStock: true,
        rows: r.rows!.map((x) => ({ ...x, warehouse: item(d, x.itemCode)?.defaultWarehouse })),
      }),
    },
  ],
  view: ["admin", "rep"],
  edit: ["admin", "rep"],
};

const PAYMENT_ENTRY: DocType = {
  key: "payment-entry",
  label: "Payment Entry",
  plural: "Payment Entries",
  module: "Accounting",
  prefix: "PAY",
  submittable: true,
  description: "Money received from customers, paid to suppliers, or moved between bank and cash.",
  title: (r) => (r.paymentType === "Internal Transfer" ? "Internal transfer" : r.party || "New payment"),
  fields: [
    f("paymentType", "Payment type", "select", {
      options: ["Receive", "Pay", "Internal Transfer"],
      required: true,
    }),
    f("postingDate", "Posting date", "date", { required: true }),
    f("party", "Party", "link", {
      link: "customer",
      linkFor: (r) => (r.paymentType === "Pay" ? "supplier" : "customer"),
      hidden: (r) => r.paymentType === "Internal Transfer",
    }),
    f("account", "Bank / cash account", "link", { link: "bank-gl", required: true }),
    f("toAccount", "Transfer to", "link", {
      link: "bank-gl",
      hidden: (r) => r.paymentType !== "Internal Transfer",
    }),
    f("amount", "Amount", "currency", { required: true }),
    f("mode", "Mode of payment", "select", { options: ["Bank Transfer", "UPI", "Cheque", "Cash", "Card"] }),
    f("referenceNo", "Reference / cheque no.", "text"),
    f("remarks", "Remarks", "textarea", { wide: true }),
  ],
  tables: [
    {
      key: "rows",
      label: "Invoices this payment settles",
      fields: [
        f("voucherNo", "Invoice", "readonly", { width: 200 }),
        f("voucherType", "Type", "readonly", { width: 170 }),
        f("date", "Date", "readonly", { width: 120 }),
        f("outstanding", "Outstanding", "readonly", { width: 140 }),
        f("allocated", "Allocated", "currency", { width: 140 }),
      ],
    },
  ],
  list: [
    { key: "paymentType", label: "Transaction Type" },
    { key: "party", label: "Counterparty" },
    { key: "postingDate", label: "Posting Date", date: true },
    { key: "amount", label: "Net Amount", money: true },
  ],
  defaults: (d, u) => ({
    paymentType: "Receive",
    postingDate: today_(),
    account: "hdfc",
    mode: "Bank Transfer",
    amount: 0,
    rows: [],
    ...owner(u),
  }),
  compute: (d, r) => {
    r.amount = Number(r.amount) || 0;
    for (const row of r.rows ?? []) row.allocated = Number(row.allocated) || 0;
    r.allocatedTotal = round2((r.rows ?? []).reduce((s, x) => s + x.allocated, 0));
    r.partyType = r.paymentType === "Pay" ? "Supplier" : r.paymentType === "Receive" ? "Customer" : undefined;
  },
  validate: (d, r) => {
    if (!(r.amount > 0)) return "Enter the amount";
    if (r.paymentType === "Internal Transfer")
      return !r.toAccount || r.toAccount === r.account ? "Pick a different account to transfer to" : null;
    if (!r.party) return "Pick the party";
    if (r.allocatedTotal > r.amount + 0.5) return "Allocated more than the amount paid";
    for (const row of r.rows ?? []) {
      if (row.allocated > row.outstanding + 0.5) return `${row.voucherNo}: allocated more than outstanding`;
      if (
        String(row.voucherNo).startsWith("LEG-") &&
        row.allocated > 0 &&
        Math.abs(row.allocated - row.outstanding) > 0.5
      )
        return `${row.voucherNo}: older invoices must be paid in full`;
    }
    return null;
  },
  onSubmit: (d, r) => {
    const gl: Parameters<typeof postGL>[1] = [];
    const base = {
      date: r.postingDate,
      voucherType: "Payment Entry",
      voucherNo: r.name,
      costCenter: CC.general,
    };
    if (r.paymentType === "Internal Transfer") {
      gl.push(
        { ...base, account: r.toAccount, debit: r.amount, credit: 0 },
        { ...base, account: r.account, debit: 0, credit: r.amount },
      );
      return postGL(d, gl);
    }
    const receive = r.paymentType === "Receive";
    const partyAcc = receive ? "debtors" : "creditors";
    let legacy = 0;
    let fresh = 0;
    for (const row of r.rows ?? []) {
      if (!(row.allocated > 0)) continue;
      if (String(row.voucherNo).startsWith("LEG-")) {
        const t = d.transactions.find((x) => `LEG-${x.id}` === row.voucherNo);
        if (t) {
          t.paid = true;
          t.paidVia = { voucherNo: r.name, date: r.postingDate, account: r.account };
          legacy += row.allocated;
        }
      } else {
        fresh += row.allocated;
        gl.push({
          ...base,
          account: partyAcc,
          debit: receive ? 0 : row.allocated,
          credit: receive ? row.allocated : 0,
          partyType: r.partyType,
          party: r.party,
          againstVoucher: row.voucherNo,
        });
        const t = d.transactions.find((x) => x.docRef === row.voucherNo);
        if (t && Math.abs(row.allocated - row.outstanding) < 0.5) {
          t.paid = true;
          t.paidVia = { voucherNo: r.name, date: r.postingDate, account: r.account };
        }
      }
    }
    const advance = round2(r.amount - legacy - fresh);
    if (advance > 0)
      gl.push({
        ...base,
        account: partyAcc,
        debit: receive ? 0 : advance,
        credit: receive ? advance : 0,
        partyType: r.partyType,
        party: r.party,
      });
    const bankAmt = round2(r.amount - legacy);
    if (bankAmt > 0)
      gl.push({ ...base, account: r.account, debit: receive ? bankAmt : 0, credit: receive ? 0 : bankAmt });
    return postGL(d, gl);
  },
  onCancel: (d, r) => {
    for (const t of d.transactions)
      if (t.paidVia?.voucherNo === r.name) {
        t.paid = false;
        delete t.paidVia;
      }
    cancelGL(d, r.name);
    return null;
  },
  status: (d, r) => basicStatus(r),
  view: ["admin"],
  edit: ["admin"],
};

const JOURNAL_ENTRY: DocType = {
  key: "journal-entry",
  label: "Journal Entry",
  plural: "Journal Entries",
  module: "Accounting",
  prefix: "JV",
  submittable: true,
  description: "General entries: expenses, accruals, depreciation, corrections and opening balances.",
  title: (r) => r.entryType || "Journal Entry",
  fields: [
    f("entryType", "Entry type", "select", {
      options: [
        "Journal Entry",
        "Bank Entry",
        "Cash Entry",
        "Contra Entry",
        "Depreciation Entry",
        "Write Off Entry",
        "Opening Entry",
      ],
    }),
    f("postingDate", "Posting date", "date", { required: true }),
    f("chequeNo", "Reference no.", "text"),
    f("remark", "Remark", "textarea", { wide: true }),
  ],
  tables: [
    {
      key: "rows",
      label: "Accounts",
      fields: [
        f("account", "Account", "link", { link: "account", width: 260 }),
        f("party", "Party (debtors / creditors)", "text", { width: 200 }),
        f("costCenter", "Cost center", "link", { link: "cost-center", width: 150 }),
        f("debit", "Debit", "currency", { width: 140 }),
        f("credit", "Credit", "currency", { width: 140 }),
      ],
    },
  ],
  list: [
    { key: "entryType", label: "Transaction Type" },
    { key: "postingDate", label: "Posting Date", date: true },
    { key: "remark", label: "Remarks" },
    { key: "totalDebit", label: "Net Amount", money: true },
  ],
  defaults: (d, u) => ({
    entryType: "Journal Entry",
    postingDate: today_(),
    rows: [
      { costCenter: CC.general, debit: 0, credit: 0 },
      { costCenter: CC.general, debit: 0, credit: 0 },
    ],
    ...owner(u),
  }),
  compute: (d, r) => {
    for (const row of r.rows ?? []) {
      row.debit = Number(row.debit) || 0;
      row.credit = Number(row.credit) || 0;
      row.costCenter ||= CC.general;
    }
    r.totalDebit = round2((r.rows ?? []).reduce((s, x) => s + x.debit, 0));
    r.totalCredit = round2((r.rows ?? []).reduce((s, x) => s + x.credit, 0));
    r.difference = round2(r.totalDebit - r.totalCredit);
  },
  validate: (d, r) => {
    if (!r.rows?.length || r.rows.length < 2) return "A journal entry needs at least two rows";
    for (const [i, row] of r.rows.entries()) {
      if (!row.account) return `Row ${i + 1}: pick an account`;
      const a = d.erp.accounts.find((x) => x.id === row.account);
      if (a?.isGroup) return `Row ${i + 1}: ${a.name} is a group, pick a ledger account`;
      if ((a?.accountType === "Receivable" || a?.accountType === "Payable") && !row.party)
        return `Row ${i + 1}: ${a.name} needs a party`;
      if (row.debit && row.credit) return `Row ${i + 1}: use either debit or credit`;
    }
    if (Math.abs(r.difference) > 0.05)
      return `Debit and credit differ by $${r.difference.toLocaleString("en-CA")}`;
    return null;
  },
  onSubmit: (d, r) => {
    const b = budgetCheck(d, r.rows!);
    if (b) return b;
    return postGL(
      d,
      r.rows!.map((row) => {
        const a = d.erp.accounts.find((x) => x.id === row.account)!;
        const pt =
          a.accountType === "Receivable"
            ? ("Customer" as const)
            : a.accountType === "Payable"
              ? ("Supplier" as const)
              : undefined;
        return {
          date: r.postingDate,
          account: row.account,
          debit: row.debit,
          credit: row.credit,
          partyType: pt,
          party: pt ? row.party : undefined,
          againstVoucher:
            pt && ((pt === "Supplier" && row.credit) || (pt === "Customer" && row.debit))
              ? r.name
              : undefined,
          voucherType: "Journal Entry",
          voucherNo: r.name,
          costCenter: row.costCenter || CC.general,
          remarks: r.remark,
        };
      }),
    );
  },
  onCancel: (d, r) => {
    cancelGL(d, r.name);
    return null;
  },
  status: (d, r) => basicStatus(r),
  view: ["admin"],
  edit: ["admin"],
};

const STOCK_ENTRY: DocType = {
  key: "stock-entry",
  label: "Stock Entry",
  plural: "Stock Entries",
  module: "Stock",
  prefix: "STE",
  submittable: true,
  description: "Receive stock without a purchase, issue it for internal use, or move it between warehouses.",
  title: (r) => r.purpose || "Stock Entry",
  fields: [
    f("purpose", "Purpose", "select", {
      options: ["Material Receipt", "Material Issue", "Material Transfer"],
      required: true,
    }),
    f("postingDate", "Posting date", "date", { required: true }),
    f("materialRequest", "Against material request", "readonly", { hidden: (r) => !r.materialRequest }),
    f("remarks", "Remarks", "textarea", { wide: true }),
  ],
  tables: [
    {
      key: "rows",
      label: "Items",
      fields: [
        f("itemCode", "Item", "link", { link: "item", width: 220 }),
        f("itemName", "Item name", "readonly", { width: 190 }),
        f("qty", "Qty", "number", { width: 90 }),
        f("sWarehouse", "From warehouse", "link", { link: "warehouse", width: 190 }),
        f("tWarehouse", "To warehouse", "link", { link: "warehouse", width: 190 }),
        f("basicRate", "Rate", "currency", { width: 110 }),
        f("amount", "Amount", "readonly", { width: 120 }),
        f("batchNo", "Batch", "text", { width: 150 }),
        f("serialNos", "Serial nos", "text", { width: 200 }),
      ],
    },
  ],
  list: [
    { key: "purpose", label: "Entry Purpose" },
    { key: "postingDate", label: "Posting Date", date: true },
    { key: "totalQty", label: "Quantity" },
    { key: "totalValue", label: "Value ($)", money: true },
  ],
  defaults: (d, u) => ({ purpose: "Material Transfer", postingDate: today_(), ...owner(u) }),
  compute: (d, r) => {
    for (const row of r.rows ?? []) {
      row.qty = Number(row.qty) || 0;
      row.basicRate = Number(row.basicRate) || 0;
      row.amount = round2(row.qty * row.basicRate);
      if (r.purpose === "Material Receipt") row.sWarehouse = "";
      if (r.purpose === "Material Issue") row.tWarehouse = "";
    }
    r.totalQty = (r.rows ?? []).reduce((s, x) => s + x.qty, 0);
    r.totalValue = round2((r.rows ?? []).reduce((s, x) => s + x.amount, 0));
  },
  validate: (d, r) => {
    const e = needRows(r);
    if (e) return e;
    for (const [i, row] of r.rows!.entries()) {
      if (r.purpose !== "Material Receipt" && !row.sWarehouse)
        return `Row ${i + 1}: pick the source warehouse`;
      if (r.purpose !== "Material Issue" && !row.tWarehouse) return `Row ${i + 1}: pick the target warehouse`;
      if (r.purpose === "Material Transfer" && row.sWarehouse === row.tWarehouse)
        return `Row ${i + 1}: source and target are the same`;
    }
    return null;
  },
  onSubmit: (d, r) => {
    const gl: Parameters<typeof postGL>[1] = [];
    for (const row of r.rows!) {
      const it = item(d, row.itemCode)!;
      const cc = CC[it.section as Section];
      let serials: string[] | undefined;
      if (r.purpose === "Material Receipt") {
        if (it.hasSerial) serials = newSerials(d, it.name, row.qty, serialList(row.serialNos));
        const batch = ensureBatch(d, it.name, r.postingDate, "Stock entry", row.batchNo);
        row.batchNo = batch ?? "";
        const err = moveStock(d, {
          itemCode: it.name,
          warehouse: row.tWarehouse,
          qty: row.qty,
          rate: row.basicRate,
          date: r.postingDate,
          voucherType: "Stock Entry",
          voucherNo: r.name,
          serialNos: serials,
          batchNo: batch,
        });
        if (err) return err;
        gl.push(
          {
            date: r.postingDate,
            account: "stock",
            debit: row.amount,
            credit: 0,
            voucherType: "Stock Entry",
            voucherNo: r.name,
            costCenter: cc,
          },
          {
            date: r.postingDate,
            account: "stock-adj",
            debit: 0,
            credit: row.amount,
            voucherType: "Stock Entry",
            voucherNo: r.name,
            costCenter: cc,
          },
        );
      } else {
        if (it.hasSerial) {
          const s = pickSerials(d, it.name, row.sWarehouse, row.qty, serialList(row.serialNos));
          if (typeof s === "string") return s;
          serials = s;
        }
        row.basicRate = it.valuationRate;
        row.amount = round2(row.qty * it.valuationRate);
        const out = moveStock(d, {
          itemCode: it.name,
          warehouse: row.sWarehouse,
          qty: -row.qty,
          rate: it.valuationRate,
          date: r.postingDate,
          voucherType: r.purpose === "Material Issue" ? "Stock Entry" : "Stock Entry Transfer",
          voucherNo: r.name,
          serialNos: serials,
          batchNo: row.batchNo || undefined,
        });
        if (out) return out;
        if (r.purpose === "Material Transfer") {
          const inn = moveStock(d, {
            itemCode: it.name,
            warehouse: row.tWarehouse,
            qty: row.qty,
            rate: it.valuationRate,
            date: r.postingDate,
            voucherType: "Stock Entry Transfer",
            voucherNo: r.name,
            serialNos: serials,
            batchNo: row.batchNo || undefined,
          });
          if (inn) return inn;
        } else {
          gl.push(
            {
              date: r.postingDate,
              account: "stock-adj",
              debit: row.amount,
              credit: 0,
              voucherType: "Stock Entry",
              voucherNo: r.name,
              costCenter: cc,
            },
            {
              date: r.postingDate,
              account: "stock",
              debit: 0,
              credit: row.amount,
              voucherType: "Stock Entry",
              voucherNo: r.name,
              costCenter: cc,
            },
          );
        }
      }
      if (serials) row.serialNos = serials.join(", ");
    }
    r.totalValue = round2(r.rows!.reduce((s, x) => s + x.amount, 0));
    if (r.materialRequest) {
      const mr = getRec(d, "material-request", r.materialRequest);
      if (mr) mr.status = "Transferred";
    }
    return gl.length ? postGL(d, gl) : null;
  },
  onCancel: (d, r) => {
    for (const row of [...r.rows!].reverse()) {
      const serials = serialList(row.serialNos);
      if (r.purpose !== "Material Issue") {
        const e = moveStock(d, {
          itemCode: row.itemCode,
          warehouse: row.tWarehouse,
          qty: -row.qty,
          rate: row.basicRate,
          date: today_(),
          voucherType: "Stock Entry (cancelled)",
          voucherNo: r.name,
          serialNos: serials,
        });
        if (e) return e;
      }
      if (r.purpose !== "Material Receipt") {
        const e = moveStock(d, {
          itemCode: row.itemCode,
          warehouse: row.sWarehouse,
          qty: row.qty,
          rate: row.basicRate,
          date: today_(),
          voucherType: "Stock Entry (cancelled)",
          voucherNo: r.name,
          serialNos: serials,
        });
        if (e) return e;
      }
    }
    cancelGL(d, r.name);
    return null;
  },
  status: (d, r) => basicStatus(r),
  view: ["admin", "rep"],
  edit: ["admin", "rep"],
};

const STOCK_RECO: DocType = {
  key: "stock-reconciliation",
  label: "Stock Reconciliation",
  plural: "Stock Reconciliations",
  module: "Stock",
  prefix: "SR",
  submittable: true,
  description:
    "Set the system quantity to what was physically counted. Differences are booked to Stock Adjustment.",
  title: (r) => r.purpose || "Stock Reconciliation",
  fields: [
    f("purpose", "Purpose", "select", { options: ["Stock Reconciliation", "Opening Stock"] }),
    f("postingDate", "Posting date", "date", { required: true }),
    f("remarks", "Remarks", "textarea", { wide: true }),
  ],
  tables: [
    {
      key: "rows",
      label: "Items",
      fields: [
        f("itemCode", "Item", "link", { link: "item", width: 220 }),
        f("itemName", "Item name", "readonly", { width: 190 }),
        f("warehouse", "Warehouse", "link", { link: "warehouse", width: 190 }),
        f("currentQty", "System qty", "readonly", { width: 110 }),
        f("qty", "Counted qty", "number", { width: 110 }),
        f("valuationRate", "Valuation rate", "currency", { width: 130 }),
        f("diffQty", "Difference", "readonly", { width: 110 }),
        f("diffAmount", "Value change", "readonly", { width: 130 }),
      ],
    },
  ],
  list: [
    { key: "purpose", label: "Entry Purpose" },
    { key: "postingDate", label: "Posting Date", date: true },
    { key: "rowsCount", label: "Line Items" },
    { key: "totalDiff", label: "Value Adjustment", money: true },
  ],
  defaults: (d, u) => ({ purpose: "Stock Reconciliation", postingDate: today_(), ...owner(u) }),
  compute: (d, r) => {
    for (const row of r.rows ?? []) {
      const it = item(d, row.itemCode);
      if (it && r.docstatus !== 1) row.currentQty = legacyQty(d, it, row.warehouse);
      row.qty = Number(row.qty) || 0;
      row.valuationRate = Number(row.valuationRate) || 0;
      row.diffQty = row.qty - (row.currentQty ?? 0);
      row.diffAmount = round2(row.diffQty * row.valuationRate);
    }
    r.rowsCount = r.rows?.length ?? 0;
    r.totalDiff = round2((r.rows ?? []).reduce((s, x) => s + x.diffAmount, 0));
  },
  validate: (d, r) => {
    if (!r.rows?.length) return "Add at least one item";
    for (const row of r.rows) {
      const it = item(d, row.itemCode);
      if (it?.hasSerial && row.diffQty)
        return `${it.itemName} uses serial numbers: reconcile with a Stock Entry instead`;
    }
    return null;
  },
  onSubmit: (d, r) => {
    const gl: Parameters<typeof postGL>[1] = [];
    for (const row of r.rows!) {
      if (!row.diffQty) continue;
      const it = item(d, row.itemCode)!;
      const err = moveStock(d, {
        itemCode: it.name,
        warehouse: row.warehouse,
        qty: row.diffQty,
        rate: row.valuationRate,
        date: r.postingDate,
        voucherType: "Stock Reconciliation",
        voucherNo: r.name,
      });
      if (err) return err;
      const cc = CC[it.section as Section];
      const a = Math.abs(row.diffAmount);
      if (row.diffAmount > 0)
        gl.push(
          {
            date: r.postingDate,
            account: "stock",
            debit: a,
            credit: 0,
            voucherType: "Stock Reconciliation",
            voucherNo: r.name,
            costCenter: cc,
          },
          {
            date: r.postingDate,
            account: "stock-adj",
            debit: 0,
            credit: a,
            voucherType: "Stock Reconciliation",
            voucherNo: r.name,
            costCenter: cc,
          },
        );
      else
        gl.push(
          {
            date: r.postingDate,
            account: "stock-adj",
            debit: a,
            credit: 0,
            voucherType: "Stock Reconciliation",
            voucherNo: r.name,
            costCenter: cc,
          },
          {
            date: r.postingDate,
            account: "stock",
            debit: 0,
            credit: a,
            voucherType: "Stock Reconciliation",
            voucherNo: r.name,
            costCenter: cc,
          },
        );
    }
    return postGL(d, gl);
  },
  onCancel: (d, r) => {
    for (const row of r.rows!) {
      if (!row.diffQty) continue;
      const e = moveStock(d, {
        itemCode: row.itemCode,
        warehouse: row.warehouse,
        qty: -row.diffQty,
        rate: row.valuationRate,
        date: today_(),
        voucherType: "Stock Reconciliation (cancelled)",
        voucherNo: r.name,
      });
      if (e) return e;
    }
    cancelGL(d, r.name);
    return null;
  },
  status: (d, r) => basicStatus(r),
  view: ["admin", "rep"],
  edit: ["admin"],
};

const PICK_LIST: DocType = {
  key: "pick-list",
  label: "Pick List",
  plural: "Pick Lists",
  module: "Stock",
  prefix: "PICK",
  submittable: true,
  description: "Tells floor staff what to pick, from where, for a delivery or a transfer.",
  title: (r) => (r.against ? `For ${r.against}` : r.purpose || "Pick List"),
  fields: [
    f("purpose", "Purpose", "select", { options: ["Delivery", "Material Transfer"] }),
    f("against", "Against (delivery note / request)", "text"),
    f("assignedTo", "Picker", "text"),
    f("postingDate", "Date", "date"),
  ],
  tables: [
    {
      key: "rows",
      label: "Items to pick",
      fields: [
        f("itemCode", "Item", "link", { link: "item", width: 220 }),
        f("itemName", "Item name", "readonly", { width: 200 }),
        f("warehouse", "Warehouse", "link", { link: "warehouse", width: 190 }),
        f("location", "Bin / rack", "text", { width: 110 }),
        f("qty", "To pick", "number", { width: 100 }),
        f("pickedQty", "Picked", "number", { width: 100 }),
      ],
    },
  ],
  list: [
    { key: "purpose", label: "Entry Purpose" },
    { key: "against", label: "Against" },
    { key: "assignedTo", label: "Picked By" },
    { key: "postingDate", label: "Posting Date", date: true },
  ],
  defaults: (d, u) => ({ purpose: "Delivery", postingDate: today_(), assignedTo: u.name, ...owner(u) }),
  compute: (d, r) => {
    for (const row of r.rows ?? []) {
      row.qty = Number(row.qty) || 0;
      row.pickedQty = Number(row.pickedQty) || 0;
      if (!row.location && row.itemCode) row.location = binLocation(d, row.itemCode);
    }
  },
  validate: (d, r) => {
    const e = needRows(r);
    if (e) return e;
    for (const row of r.rows!) if (row.pickedQty > row.qty) return `${row.itemName}: picked more than needed`;
    return null;
  },
  onSubmit: (d, r) => {
    r.status = r.rows!.every((x) => x.pickedQty >= x.qty) ? "Completed" : "Open";
    return null;
  },
  status: (d, r) =>
    r.docstatus === 1
      ? r.status === "Completed"
        ? { label: "Completed", tone: "good" }
        : { label: "Partly picked", tone: "warn" }
      : basicStatus(r),
  makes: [
    {
      label: "Delivery Note",
      target: "delivery-note",
      when: (d, r) => r.docstatus === 1 && r.purpose === "Delivery" && !getRec(d, "delivery-note", r.against),
      map: (d, r) => ({
        rows: r.rows!.map((x) => ({
          itemCode: x.itemCode,
          itemName: x.itemName,
          qty: x.pickedQty || x.qty,
          warehouse: x.warehouse,
        })),
      }),
    },
  ],
  view: ["admin", "rep"],
  edit: ["admin", "rep"],
};

const PACKING_SLIP: DocType = {
  key: "packing-slip",
  label: "Packing Slip",
  plural: "Packing Slips",
  module: "Stock",
  prefix: "PS",
  submittable: true,
  description: "Which items go in which carton, with weights, for a delivery note.",
  title: (r) => (r.deliveryNote ? `For ${r.deliveryNote}` : "Packing Slip"),
  fields: [
    f("deliveryNote", "Delivery note", "link", { link: "delivery-note-draft", required: true }),
    f("fromCase", "From case no.", "number"),
    f("toCase", "To case no.", "number"),
    f("packageWeight", "Empty carton weight (kg)", "number"),
  ],
  tables: [
    {
      key: "rows",
      label: "Packed items",
      fields: [
        f("itemCode", "Item", "link", { link: "item", width: 220 }),
        f("itemName", "Item name", "readonly", { width: 200 }),
        f("packageNo", "Case no.", "number", { width: 90 }),
        f("qty", "Qty", "number", { width: 90 }),
        f("netWeight", "Net weight / unit (kg)", "number", { width: 150 }),
        f("totalWeight", "Net weight (kg)", "readonly", { width: 130 }),
      ],
    },
  ],
  list: [
    { key: "deliveryNote", label: "Delivery Note" },
    { key: "cases", label: "Cases" },
    { key: "netWeight", label: "Net Weight (kg)" },
    { key: "grossWeight", label: "Gross Weight (kg)" },
  ],
  defaults: (d, u) => ({ fromCase: 1, toCase: 1, packageWeight: 0.8, ...owner(u) }),
  compute: (d, r) => {
    for (const row of r.rows ?? []) {
      row.qty = Number(row.qty) || 0;
      row.netWeight = Number(row.netWeight) || 0;
      row.totalWeight = round2(row.qty * row.netWeight);
    }
    r.fromCase = Number(r.fromCase) || 1;
    r.toCase = Math.max(
      r.fromCase,
      Number(r.toCase) || r.fromCase,
      ...(r.rows ?? []).map((x) => Number(x.packageNo) || 0),
    );
    r.cases = r.toCase - r.fromCase + 1;
    r.netWeight = round2((r.rows ?? []).reduce((s, x) => s + x.totalWeight, 0));
    r.grossWeight = round2(r.netWeight + r.cases * (Number(r.packageWeight) || 0));
  },
  validate: (d, r) => (!r.deliveryNote ? "Pick the delivery note" : needRows(r)),
  status: (d, r) => basicStatus(r, "Packed"),
  view: ["admin", "rep"],
  edit: ["admin", "rep"],
};

const MATERIAL_REQUEST: DocType = {
  key: "material-request",
  label: "Material Request",
  plural: "Material Requests",
  module: "Buying",
  prefix: "MR",
  submittable: true,
  description: "Ask for items to be bought, moved between warehouses or issued.",
  title: (r) => r.requestType || "Material Request",
  fields: [
    f("requestType", "Type", "select", { options: ["Purchase", "Material Transfer", "Material Issue"] }),
    f("postingDate", "Date", "date"),
    f("scheduleDate", "Required by", "date", { required: true }),
    f("reason", "Reason", "textarea", { wide: true }),
  ],
  tables: [
    {
      key: "rows",
      label: "Items",
      fields: [
        f("itemCode", "Item", "link", { link: "item", width: 220 }),
        f("itemName", "Item name", "readonly", { width: 200 }),
        f("qty", "Qty", "number", { width: 100 }),
        f("uom", "UOM", "readonly", { width: 80 }),
        f("warehouse", "For warehouse", "link", { link: "warehouse", width: 200 }),
      ],
    },
  ],
  list: [
    { key: "requestType", label: "Transaction Type" },
    { key: "scheduleDate", label: "Required By", date: true },
    { key: "totalQty", label: "Quantity" },
    { key: "createdBy", label: "Requested By" },
  ],
  defaults: (d, u) => ({
    requestType: "Purchase",
    postingDate: today_(),
    scheduleDate: isoAdd(today_(), 7),
    ...owner(u),
  }),
  compute: (d, r) => {
    for (const row of r.rows ?? []) row.qty = Number(row.qty) || 0;
    r.totalQty = (r.rows ?? []).reduce((s, x) => s + x.qty, 0);
  },
  validate: (d, r) => needRows(r),
  onSubmit: (d, r) => {
    r.status = "Pending";
    return null;
  },
  status: (d, r) =>
    r.docstatus !== 1
      ? basicStatus(r)
      : r.status === "Ordered" || r.status === "Transferred"
        ? { label: r.status, tone: "good" }
        : r.scheduleDate < today_()
          ? { label: "Overdue", tone: "danger" }
          : { label: "Pending", tone: "warn" },
  makes: [
    {
      label: "Purchase Order",
      target: "purchase-order",
      when: (d, r) => r.docstatus === 1 && r.requestType === "Purchase" && r.status === "Pending",
      map: (d, r) => ({ materialRequest: r.name, rows: r.rows }),
    },
    {
      label: "Supplier Quotation",
      target: "supplier-quotation",
      when: (d, r) => r.docstatus === 1 && r.requestType === "Purchase" && r.status === "Pending",
      map: (d, r) => ({
        materialRequest: r.name,
        rows: r.rows!.map((x) => ({
          itemCode: x.itemCode,
          itemName: x.itemName,
          qty: x.qty,
          uom: x.uom,
          rate: priceOf(d, "Standard Buying", x.itemCode, "buying"),
        })),
      }),
    },
    {
      label: "Stock Entry",
      target: "stock-entry",
      when: (d, r) => r.docstatus === 1 && r.requestType !== "Purchase" && r.status === "Pending",
      map: (d, r) => ({
        purpose: r.requestType,
        materialRequest: r.name,
        rows: r.rows!.map((x) => {
          const it = item(d, x.itemCode)!;
          const from = warehousesFor(it.section).find((w) => w !== x.warehouse) ?? it.defaultWarehouse;
          return {
            itemCode: x.itemCode,
            itemName: x.itemName,
            qty: x.qty,
            basicRate: it.valuationRate,
            sWarehouse: r.requestType === "Material Transfer" ? from : x.warehouse,
            tWarehouse: r.requestType === "Material Transfer" ? x.warehouse : "",
          };
        }),
      }),
    },
  ],
  view: ["admin", "rep"],
  edit: ["admin", "rep"],
};

const SUPPLIER_QUOTATION: DocType = {
  key: "supplier-quotation",
  label: "Supplier Quotation",
  plural: "Supplier Quotations",
  module: "Buying",
  prefix: "SQ",
  submittable: true,
  description: "Prices offered by suppliers. Compare them, then turn the best one into a purchase order.",
  title: (r) => r.supplier || "New supplier quotation",
  rateSource: "buying",
  fields: [
    f("supplier", "Supplier", "link", { link: "supplier", required: true }),
    f("postingDate", "Date", "date"),
    f("validTill", "Valid till", "date"),
    f("taxTemplate", "Taxes", "link", { link: "tax-purchase" }),
    f("materialRequest", "Against request", "readonly", { hidden: (r) => !r.materialRequest }),
    f("terms", "Terms", "textarea", { wide: true }),
  ],
  tables: [{ key: "rows", label: "Items", fields: tradeRowFields(false, false) }],
  list: [
    { key: "supplier", label: "Vendor" },
    { key: "postingDate", label: "Posting Date", date: true },
    { key: "validTill", label: "Valid Until", date: true },
    { key: "grandTotal", label: "Grand Total", money: true },
  ],
  defaults: (d, u) => ({
    postingDate: today_(),
    validTill: isoAdd(today_(), 20),
    taxTemplate: "Input GST 5%",
    ...owner(u),
  }),
  compute: computeTrade,
  validate: (d, r) => (!r.supplier ? "Pick a supplier" : needRows(r)),
  onSubmit: (d, r) => {
    r.status = "Submitted";
    return null;
  },
  status: (d, r) =>
    r.docstatus === 1
      ? r.status === "Ordered"
        ? { label: "Ordered", tone: "good" }
        : r.validTill < today_()
          ? { label: "Expired", tone: "muted" }
          : { label: "Open", tone: "info" }
      : basicStatus(r),
  makes: [
    {
      label: "Purchase Order",
      target: "purchase-order",
      when: (d, r) => r.docstatus === 1 && r.status !== "Ordered",
      map: (d, r) => ({ supplierQuotation: r.name, supplier: r.supplier, rows: r.rows }),
    },
  ],
  view: ["admin"],
  edit: ["admin"],
};

const PURCHASE_RECEIPT: DocType = {
  key: "purchase-receipt",
  label: "Purchase Receipt",
  plural: "Purchase Receipts",
  module: "Buying",
  prefix: "PR",
  submittable: true,
  description: "Goods received from a supplier. Adds stock and books the amount owed.",
  title: (r) => r.supplier || "New receipt",
  rateSource: "buying",
  fields: [
    f("supplier", "Supplier", "link", { link: "supplier", required: true }),
    f("postingDate", "Posting date", "date", { required: true }),
    f("purchaseOrder", "Purchase order", "link", { link: "purchase-order" }),
    f("supplierInvoiceNo", "Supplier invoice no.", "text"),
    f("taxTemplate", "Taxes", "link", { link: "tax-purchase" }),
    f("remarks", "Remarks", "textarea", { wide: true }),
  ],
  tables: [{ key: "rows", label: "Items", fields: tradeRowFields(true) }],
  list: [
    { key: "supplier", label: "Vendor" },
    { key: "postingDate", label: "Posting Date", date: true },
    { key: "purchaseOrder", label: "PO Number" },
    { key: "grandTotal", label: "Grand Total", money: true },
  ],
  defaults: (d, u) => ({ postingDate: today_(), taxTemplate: "Input GST 5%", ...owner(u) }),
  compute: computeTrade,
  validate: (d, r) => (!r.supplier ? "Pick a supplier" : needRows(r)),
  onSubmit: (d, r) => {
    const gl: Parameters<typeof postGL>[1] = [];
    for (const row of r.rows!) {
      const it = item(d, row.itemCode)!;
      const serials = it.hasSerial ? newSerials(d, it.name, row.qty, serialList(row.serialNos)) : undefined;
      const batch = ensureBatch(d, it.name, r.postingDate, r.supplier, row.batchNo);
      row.batchNo = batch ?? "";
      if (serials) row.serialNos = serials.join(", ");
      const err = moveStock(d, {
        itemCode: it.name,
        warehouse: row.warehouse,
        qty: row.qty,
        rate: row.rate,
        date: r.postingDate,
        voucherType: "Purchase Receipt",
        voucherNo: r.name,
        party: r.supplier,
        serialNos: serials,
        batchNo: batch,
      });
      if (err) return err;
      gl.push({
        date: r.postingDate,
        account: "stock",
        debit: row.amount,
        credit: 0,
        voucherType: "Purchase Receipt",
        voucherNo: r.name,
        costCenter: CC[it.section as Section],
      });
    }
    for (const t of r.taxes ?? [])
      gl.push({
        date: r.postingDate,
        account: t.account,
        debit: t.amount,
        credit: 0,
        voucherType: "Purchase Receipt",
        voucherNo: r.name,
        costCenter: CC.general,
      });
    gl.push({
      date: r.postingDate,
      account: "creditors",
      debit: 0,
      credit: r.grandTotal,
      partyType: "Supplier",
      party: r.supplier,
      voucherType: "Purchase Receipt",
      voucherNo: r.name,
      againstVoucher: r.name,
      costCenter: CC.general,
    });
    const err = postGL(d, gl);
    if (err) return err;
    // keep the purchase order in step
    const po = d.purchaseOrders.find((p) => p.id === r.purchaseOrder || p.poNo === r.purchaseOrder);
    if (po) {
      for (const row of r.rows!) {
        const it = item(d, row.itemCode)!;
        const line = po.lines.find((l) => l.refId === it.refId);
        if (line) line.receivedQty = Math.min(line.qty, line.receivedQty + row.qty);
      }
      const complete = po.lines.every((l) => l.receivedQty >= l.qty);
      po.status = complete ? "received" : "partial";
      if (complete) po.receivedOn = r.postingDate;
    }
    pushDocTxn(d, {
      date: r.postingDate,
      type: "buying",
      section: sectionOfItem(d, r.rows![0].itemCode),
      description: `${r.name}${po ? ` (${po.poNo})` : ""}: goods received`,
      party: r.supplier,
      amount: r.grandTotal,
      paid: false,
      docRef: r.name,
    });
    return null;
  },
  onCancel: (d, r) => {
    const o = outstanding(d, "Supplier").find((x) => x.voucherNo === r.name);
    if (o && o.paid > 0) return "Cancel the payments made against this receipt first";
    const e = reverseStock(d, r, "Purchase Receipt", -1);
    if (e) return e;
    cancelGL(d, r.name);
    d.transactions = d.transactions.filter((t) => t.docRef !== r.name);
    const po = d.purchaseOrders.find((p) => p.id === r.purchaseOrder || p.poNo === r.purchaseOrder);
    if (po) {
      for (const row of r.rows!) {
        const line = po.lines.find((l) => l.refId === item(d, row.itemCode)?.refId);
        if (line) line.receivedQty = Math.max(0, line.receivedQty - row.qty);
      }
      po.status = po.lines.some((l) => l.receivedQty > 0) ? "partial" : "sent";
      delete po.receivedOn;
    }
    return null;
  },
  status: (d, r) => partyStatus(d, r, "Supplier"),
  makes: [
    {
      label: "Landed Cost Voucher",
      target: "landed-cost-voucher",
      when: (d, r) => r.docstatus === 1,
      map: (d, r) => ({
        receipts: [{ purchaseReceipt: r.name, supplier: r.supplier, grandTotal: r.netTotal }],
      }),
    },
    {
      label: "Payment",
      target: "payment-entry",
      when: (d, r) =>
        r.docstatus === 1 &&
        (outstanding(d, "Supplier").find((x) => x.voucherNo === r.name)?.outstanding ?? 0) > 0,
      map: (d, r) => {
        const o = outstanding(d, "Supplier").find((x) => x.voucherNo === r.name)!;
        return {
          paymentType: "Pay",
          party: r.supplier,
          amount: o.outstanding,
          rows: [
            {
              voucherNo: r.name,
              voucherType: "Purchase Receipt",
              date: r.postingDate,
              outstanding: o.outstanding,
              allocated: o.outstanding,
            },
          ],
        };
      },
    },
  ],
  view: ["admin", "rep"],
  edit: ["admin", "rep"],
};

const LANDED_COST: DocType = {
  key: "landed-cost-voucher",
  label: "Landed Cost Voucher",
  plural: "Landed Cost Vouchers",
  module: "Stock",
  prefix: "LCV",
  submittable: true,
  description:
    "Add freight, customs or unloading to the cost of received goods, so stock is valued at its true landed cost.",
  title: (r) => `${r.receipts?.length ?? 0} receipt(s)`,
  fields: [
    f("postingDate", "Posting date", "date", { required: true }),
    f("distributeBy", "Spread charges by", "select", { options: ["Amount", "Qty"] }),
    f("transporter", "Charges payable to (optional supplier)", "link", { link: "supplier" }),
  ],
  tables: [
    {
      key: "receipts",
      label: "Purchase receipts",
      fields: [
        f("purchaseReceipt", "Purchase receipt", "link", { link: "purchase-receipt", width: 220 }),
        f("supplier", "Supplier", "readonly", { width: 220 }),
        f("grandTotal", "Goods value", "readonly", { width: 140 }),
      ],
    },
    {
      key: "charges",
      label: "Charges",
      fields: [
        f("description", "Description", "text", { width: 260 }),
        f("account", "Expense account", "link", { link: "account", width: 240 }),
        f("amount", "Amount", "currency", { width: 140 }),
      ],
    },
  ],
  list: [
    { key: "postingDate", label: "Posting Date", date: true },
    { key: "receiptNames", label: "Receipts" },
    { key: "totalCharges", label: "Charges", money: true },
  ],
  defaults: (d, u) => ({
    postingDate: today_(),
    distributeBy: "Amount",
    receipts: [],
    charges: [{ description: "Freight", account: "eiv", amount: 0 }],
    ...owner(u),
  }),
  compute: (d, r) => {
    for (const x of r.receipts ?? []) {
      const pr = getRec(d, "purchase-receipt", x.purchaseReceipt);
      if (pr) {
        x.supplier = pr.supplier;
        x.grandTotal = pr.netTotal;
      }
    }
    for (const c of r.charges ?? []) {
      c.amount = Number(c.amount) || 0;
      c.account ||= "eiv";
    }
    r.totalCharges = round2(((r.charges ?? []) as Row[]).reduce((s, c) => s + c.amount, 0));
    r.receiptNames = ((r.receipts ?? []) as Row[]).map((x) => x.purchaseReceipt).join(", ");
  },
  validate: (d, r) => {
    if (!r.receipts?.length) return "Add a purchase receipt";
    for (const x of r.receipts) {
      const pr = getRec(d, "purchase-receipt", x.purchaseReceipt);
      if (!pr || pr.docstatus !== 1)
        return `${x.purchaseReceipt || "Row"}: pick a submitted purchase receipt`;
    }
    if (!(r.totalCharges > 0)) return "Enter the charges";
    return null;
  },
  onSubmit: (d, r) => {
    const lines: Row[] = (r.receipts as Row[]).flatMap(
      (x) => getRec(d, "purchase-receipt", x.purchaseReceipt)!.rows!,
    );
    const basis = lines.reduce((s, l) => s + (r.distributeBy === "Qty" ? l.qty : l.amount), 0) || 1;
    r.applied = [];
    const bySec = new Map<string, number>();
    for (const l of lines) {
      const share = round2((r.totalCharges * (r.distributeBy === "Qty" ? l.qty : l.amount)) / basis);
      const it = item(d, l.itemCode)!;
      const qty = totalItemQty(d, it) || l.qty;
      const add = round2(share / qty);
      it.valuationRate = round2((it.valuationRate || 0) + add);
      r.applied.push({ itemCode: it.name, share, perUnit: add });
      bySec.set(it.section, (bySec.get(it.section) ?? 0) + share);
    }
    const gl: Parameters<typeof postGL>[1] = [...bySec.entries()].map(([sec, amt]) => ({
      date: r.postingDate,
      account: "stock",
      debit: amt,
      credit: 0,
      voucherType: "Landed Cost Voucher",
      voucherNo: r.name,
      costCenter: CC[sec as Section],
    }));
    const totalShared = round2([...bySec.values()].reduce((s, v) => s + v, 0));
    const diff = round2(totalShared - r.totalCharges);
    (r.charges as Row[]).forEach((c, i) =>
      gl.push(
        r.transporter
          ? {
              date: r.postingDate,
              account: "creditors",
              debit: 0,
              credit: c.amount + (i === 0 ? diff : 0),
              partyType: "Supplier",
              party: r.transporter,
              voucherType: "Landed Cost Voucher",
              voucherNo: r.name,
              againstVoucher: r.name,
              costCenter: CC.general,
              remarks: c.description,
            }
          : {
              date: r.postingDate,
              account: c.account,
              debit: 0,
              credit: c.amount + (i === 0 ? diff : 0),
              voucherType: "Landed Cost Voucher",
              voucherNo: r.name,
              costCenter: CC.general,
              remarks: c.description,
            },
      ),
    );
    return postGL(d, gl);
  },
  onCancel: (d, r) => {
    for (const a of r.applied ?? []) {
      const it = item(d, a.itemCode);
      if (it) it.valuationRate = round2(it.valuationRate - a.perUnit);
    }
    cancelGL(d, r.name);
    return null;
  },
  status: (d, r) => basicStatus(r),
  view: ["admin"],
  edit: ["admin"],
};

/* ---------- masters ---------- */

const ITEM: DocType = {
  key: "item",
  label: "Item",
  plural: "Items",
  module: "Items",
  submittable: false,
  description: "Everything you buy, stock or sell, across all three sections.",
  title: (r) => r.itemName || "New item",
  fields: [
    f("name", "Item code", "text", { required: true }),
    f("itemName", "Item name", "text", { required: true }),
    f("itemGroup", "Item group", "link", { link: "item-group", required: true }),
    f("section", "Section", "select", {
      options: ["grocery", "bright-idea", "raw-material"],
      required: true,
    }),
    f("uom", "Unit", "text"),
    f("defaultWarehouse", "Default warehouse", "link", { link: "warehouse" }),
    f("standardRate", "Selling rate", "currency"),
    f("valuationRate", "Valuation rate", "currency"),
    f("reorderLevel", "Re-order level", "number"),
    f("shelfLifeDays", "Shelf life (days)", "number"),
    f("barcode", "Barcode", "text"),
    f("hasBatch", "Track batches", "check"),
    f("hasSerial", "Track serial numbers", "check"),
    f("disabled", "Disabled", "check"),
    f("description", "Description", "textarea", { wide: true }),
  ],
  list: [
    { key: "itemName", label: "Item Description" },
    { key: "itemGroup", label: "Group" },
    { key: "uom", label: "UoM" },
    { key: "standardRate", label: "Selling Rate", money: true },
  ],
  defaults: () => ({
    section: "grocery",
    uom: "Nos",
    defaultWarehouse: WH.groceryStore,
    hasBatch: false,
    hasSerial: false,
    disabled: false,
    reorderLevel: 10,
    shelfLifeDays: 180,
  }),
  validate: (d, r) => {
    if (!/^[A-Za-z0-9-]{2,24}$/.test(r.name || "")) return "Item code: 2–24 letters, numbers or dashes";
    if (!warehousesFor(r.section).includes(r.defaultWarehouse))
      r.defaultWarehouse = warehousesFor(r.section)[0];
    return null;
  },
  onSave: (d, r, isNew) => {
    r.standardRate = Number(r.standardRate) || 0;
    r.valuationRate = Number(r.valuationRate) || 0;
    if (isNew) {
      if (r.section === "grocery") {
        const gid = uid();
        d.grocery.unshift({
          id: gid,
          sku: r.name,
          name: r.itemName,
          category: r.itemGroup,
          supplier: "",
          storeQty: 0,
          shelfQty: 0,
          reorderLevel: Number(r.reorderLevel) || 10,
          unit: r.uom,
          costPrice: r.valuationRate,
          sellPrice: r.standardRate,
          expiryDate: isoAdd(today_(), Number(r.shelfLifeDays) || 180),
          addedOn: today_(),
          barcode: r.barcode || "",
        });
        r.refId = gid;
      } else if (r.section === "bright-idea") {
        const bid = uid();
        d.bright.unshift({
          id: bid,
          productName: r.itemName,
          supplierName: "",
          region: "Central",
          quantity: 0,
          minQuantity: Number(r.reorderLevel) || 10,
          unitPrice: r.standardRate,
          barcode: r.barcode || "",
        });
        r.refId = bid;
      } else r.refId = r.itemName;
      for (const pl of recs(d, "price-list"))
        pl.rows = [
          ...(pl.rows ?? []),
          { itemCode: r.name, rate: pl.priceListType === "Buying" ? r.valuationRate : r.standardRate },
        ];
    } else {
      const g = d.grocery.find((x) => x.id === r.refId);
      if (g)
        Object.assign(g, {
          name: r.itemName,
          sellPrice: r.standardRate,
          reorderLevel: Number(r.reorderLevel) || g.reorderLevel,
          category: r.itemGroup,
        });
      const b = d.bright.find((x) => x.id === r.refId);
      if (b)
        Object.assign(b, {
          productName: r.itemName,
          unitPrice: r.standardRate,
          minQuantity: Number(r.reorderLevel) || b.minQuantity,
        });
    }
    return null;
  },
  view: ["admin", "rep"],
  edit: ["admin"],
};

const ITEM_GROUP: DocType = {
  key: "item-group",
  label: "Item Group",
  plural: "Item Groups",
  module: "Items",
  submittable: false,
  description: "The tree items are sorted into. Used for reports and tax rates.",
  title: (r) => r.name,
  fields: [
    f("name", "Group name", "text", { required: true }),
    f("parent", "Parent group", "link", { link: "item-group" }),
    f("isGroup", "Has sub-groups", "check"),
    f("taxRate", "Default GST %", "number"),
  ],
  list: [
    { key: "parent", label: "Parent Group" },
    { key: "taxRate", label: "GST Rate %" },
  ],
  defaults: () => ({ parent: "All Item Groups", isGroup: false }),
  view: ["admin", "rep"],
  edit: ["admin"],
};

const PRICE_LIST: DocType = {
  key: "price-list",
  label: "Price List",
  plural: "Price Lists",
  module: "Items",
  submittable: false,
  description: "Selling and buying rates per item. Invoices pick their rates from here.",
  title: (r) => r.name,
  fields: [
    f("name", "Price list name", "text", { required: true }),
    f("priceListType", "Type", "select", { options: ["Selling", "Buying"] }),
    f("currency", "Currency", "select", { options: ["CAD", "USD", "INR"] }),
    f("enabled", "Enabled", "check"),
  ],
  tables: [
    {
      key: "rows",
      label: "Item prices",
      fields: [
        f("itemCode", "Item", "link", { link: "item", width: 240 }),
        f("itemName", "Item name", "readonly", { width: 260 }),
        f("rate", "Rate", "currency", { width: 140 }),
      ],
    },
  ],
  list: [
    { key: "priceListType", label: "Transaction Type" },
    { key: "currency", label: "Currency" },
    { key: "count", label: "Line Items" },
  ],
  defaults: () => ({ priceListType: "Selling", currency: "CAD", enabled: true, rows: [] }),
  compute: (d, r) => {
    for (const row of r.rows ?? []) {
      row.rate = Number(row.rate) || 0;
      row.itemName = item(d, row.itemCode)?.itemName ?? "";
    }
    r.count = r.rows?.length ?? 0;
  },
  view: ["admin", "rep"],
  edit: ["admin"],
};

const CUSTOMER: DocType = {
  key: "customer",
  label: "Customer",
  plural: "Customers",
  module: "Selling",
  submittable: false,
  description: "People and businesses you sell to.",
  title: (r) => r.name,
  fields: [
    f("name", "Customer name", "text", { required: true }),
    f("customerGroup", "Customer group", "select", {
      options: ["Individual", "Retail", "Dealer", "Commercial"],
    }),
    f("territory", "Territory", "select", { options: ["Local", "North", "South", "East", "West", "Export"] }),
    f("gstin", "GSTIN", "text"),
    f("phone", "Phone", "text"),
    f("email", "Email", "text"),
    f("creditLimit", "Credit limit", "currency"),
    f("paymentTermsDays", "Payment terms (days)", "number"),
  ],
  list: [
    { key: "customerGroup", label: "Group" },
    { key: "territory", label: "Territory" },
    { key: "phone", label: "Contact No." },
    { key: "creditLimit", label: "Credit Limit", money: true },
  ],
  defaults: () => ({ customerGroup: "Retail", territory: "Local", creditLimit: 0, paymentTermsDays: 30 }),
  view: ["admin", "rep", "executive"],
  edit: ["admin"],
};

const WAREHOUSE: DocType = {
  key: "warehouse",
  label: "Warehouse",
  plural: "Warehouses",
  module: "Stock",
  submittable: false,
  description: "Where stock is kept. Each belongs to one section.",
  title: (r) => r.warehouseName,
  fields: [
    f("name", "Warehouse code", "text", { required: true }),
    f("warehouseName", "Warehouse name", "text", { required: true }),
    f("section", "Section", "select", {
      options: ["grocery", "bright-idea", "raw-material", "store", "transit"],
    }),
    f("address", "Address", "text", { wide: true }),
  ],
  list: [
    { key: "warehouseName", label: "Name" },
    { key: "section", label: "Business Unit" },
    { key: "address", label: "Address" },
  ],
  view: ["admin", "rep"],
  edit: ["admin"],
};

const COST_CENTER: DocType = {
  key: "cost-center",
  label: "Cost Center",
  plural: "Cost Centers",
  module: "Accounting",
  submittable: false,
  description: "Profit is tracked per section using cost centers.",
  title: (r) => r.costCenterName,
  fields: [
    f("name", "Cost center", "text", { required: true }),
    f("costCenterName", "Display name", "text"),
    f("parent", "Parent", "text"),
    f("isGroup", "Group", "check"),
  ],
  list: [{ key: "parent", label: "Parent Group" }],
  view: ["admin"],
  edit: ["admin"],
};

const TAX_TEMPLATE: DocType = {
  key: "tax-template",
  label: "Tax Template",
  plural: "Tax Templates",
  module: "Accounting",
  submittable: false,
  description: "GST rates and the accounts they post to.",
  title: (r) => r.name,
  fields: [
    f("name", "Template name", "text", { required: true }),
    f("templateType", "Used on", "select", { options: ["Sales", "Purchase"] }),
  ],
  tables: [
    {
      key: "rows",
      label: "Tax rows",
      fields: [
        f("account", "Tax account", "link", { link: "account", width: 240 }),
        f("description", "Description", "text", { width: 200 }),
        f("rate", "Rate %", "number", { width: 100 }),
      ],
    },
  ],
  list: [
    { key: "templateType", label: "Applied On" },
    { key: "totalRate", label: "Total %" },
  ],
  compute: (d, r) => {
    for (const row of r.rows ?? []) row.rate = Number(row.rate) || 0;
    r.totalRate = (r.rows ?? []).reduce((s, x) => s + x.rate, 0);
  },
  defaults: () => ({ templateType: "Sales", rows: [] }),
  view: ["admin"],
  edit: ["admin"],
};

const BANK_ACCOUNT: DocType = {
  key: "bank-account",
  label: "Bank Account",
  plural: "Bank Accounts",
  module: "Accounting",
  submittable: false,
  description: "Your bank accounts and the ledger account each one posts to.",
  title: (r) => r.name,
  fields: [
    f("name", "Account title", "text", { required: true }),
    f("bank", "Bank", "text"),
    f("accountNo", "Account no.", "text"),
    f("ifsc", "Transit / institution no.", "text"),
    f("account", "Ledger account", "link", { link: "bank-gl" }),
    f("isDefault", "Default account", "check"),
  ],
  list: [
    { key: "bank", label: "Bank" },
    { key: "accountNo", label: "Account No." },
    { key: "ifsc", label: "Transit No." },
  ],
  view: ["admin"],
  edit: ["admin"],
};

const BUDGET: DocType = {
  key: "budget",
  label: "Budget",
  plural: "Budgets",
  module: "Accounting",
  submittable: false,
  description: "Spending limits per section for the year. Warn or block entries that go over.",
  title: (r) => r.name,
  fields: [
    f("name", "Budget name", "text", { required: true }),
    f("costCenter", "Cost center", "link", { link: "cost-center" }),
    f("fiscalYear", "Financial year", "text"),
    f("action", "If exceeded", "select", { options: ["Warn", "Stop"] }),
  ],
  tables: [
    {
      key: "rows",
      label: "Budget lines",
      fields: [
        f("account", "Expense account", "link", { link: "account", width: 280 }),
        f("amount", "Annual budget", "currency", { width: 160 }),
      ],
    },
  ],
  list: [
    { key: "costCenter", label: "Cost Centre" },
    { key: "fiscalYear", label: "Fiscal Year" },
    { key: "action", label: "Action if Exceeded" },
    { key: "total", label: "Grand Total", money: true },
  ],
  defaults: () => ({ fiscalYear: FY_LABEL, action: "Warn", costCenter: CC.general, rows: [] }),
  compute: (d, r) => {
    for (const row of r.rows ?? []) row.amount = Number(row.amount) || 0;
    r.total = (r.rows ?? []).reduce((s, x) => s + x.amount, 0);
  },
  view: ["admin", "executive"],
  edit: ["admin"],
};

const SERIAL_NO: DocType = {
  key: "serial-no",
  label: "Serial No",
  plural: "Serial Numbers",
  module: "Stock",
  submittable: false,
  description: "Every unit of a serial-tracked item, where it is and who bought it.",
  title: (r) => r.name,
  fields: [
    f("name", "Serial no.", "text", { required: true }),
    f("itemCode", "Item", "link", { link: "item" }),
    f("status", "Status", "select", { options: ["Active", "Delivered", "Issued", "Expired"] }),
    f("warehouse", "Warehouse", "link", { link: "warehouse" }),
    f("purchaseDoc", "Received on", "readonly"),
    f("purchaseDate", "Received date", "readonly"),
    f("supplier", "Supplier", "readonly"),
    f("deliveryDoc", "Delivered on", "readonly"),
    f("customer", "Customer", "readonly"),
    f("warrantyExpiry", "Warranty until", "date"),
  ],
  list: [
    { key: "itemCode", label: "SKU / Item" },
    { key: "status", label: "Status" },
    { key: "warehouse", label: "Warehouse" },
    { key: "warrantyExpiry", label: "Warranty Expiry", date: true },
  ],
  view: ["admin", "rep"],
  edit: ["admin"],
};

const BATCH: DocType = {
  key: "batch",
  label: "Batch",
  plural: "Batches",
  module: "Stock",
  submittable: false,
  description: "Lots with manufacture and expiry dates, so the oldest stock leaves first.",
  title: (r) => r.name,
  fields: [
    f("name", "Batch no.", "text", { required: true }),
    f("itemCode", "Item", "link", { link: "item" }),
    f("mfgDate", "Manufacture / arrival date", "date"),
    f("expiryDate", "Expiry date", "date"),
    f("supplier", "Supplier", "text"),
  ],
  list: [
    { key: "itemCode", label: "SKU / Item" },
    { key: "mfgDate", label: "Arrival Date", date: true },
    { key: "expiryDate", label: "Expiry Date", date: true },
  ],
  view: ["admin", "rep"],
  edit: ["admin"],
};

const BANK_TRANSACTION: DocType = {
  key: "bank-transaction",
  label: "Bank Transaction",
  plural: "Bank Transactions",
  module: "Accounting",
  submittable: false,
  description: "Lines from your bank statement, matched against payments during reconciliation.",
  title: (r) => r.description || r.name,
  fields: [
    f("name", "Reference", "text", { required: true }),
    f("bankAccount", "Bank account", "link", { link: "bank-account" }),
    f("date", "Date", "date"),
    f("description", "Description", "text", { wide: true }),
    f("deposit", "Deposit", "currency"),
    f("withdrawal", "Withdrawal", "currency"),
    f("reference", "Cheque / UTR", "text"),
    f("matchedVoucher", "Matched with", "readonly"),
  ],
  list: [
    { key: "date", label: "Posting Date", date: true },
    { key: "description", label: "Description" },
    { key: "deposit", label: "Deposit", money: true },
    { key: "withdrawal", label: "Withdrawal", money: true },
    { key: "matchedVoucher", label: "Reconciled" },
  ],
  defaults: () => ({ date: today_(), deposit: 0, withdrawal: 0, bankAccount: "RBC Chequing 1002-5012345" }),
  view: ["admin"],
  edit: ["admin"],
};

/* ---------- point of sale ---------- */

export const POS_MODES = ["Cash", "UPI", "Card"] as const;

/** GST % for an item: its own group, else the parent group */
export function gstOf(d: ErpData, code: string): number {
  const it = item(d, code);
  let g = it ? getRec(d, "item-group", it.itemGroup) : undefined;
  for (let i = 0; g && i < 4; i++) {
    if (typeof g.taxRate === "number") return g.taxRate;
    g = g.parent ? getRec(d, "item-group", g.parent) : undefined;
  }
  return 0;
}

const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
const isCash = (p: Row) => p.mode === "Cash" || p.account === "cash";

/* shelf prices are MRP, so GST is already inside them */
function computePOS(d: ErpData, r: Rec) {
  r.rows ??= [];
  r.payments ??= [];
  const addPct = clamp(Number(r.additionalDiscountPct) || 0, 0, 100);
  r.additionalDiscountPct = addPct;
  let gross = 0;
  let net = 0;
  let tax = 0;
  const byRate = new Map<number, number>();
  for (const row of r.rows) {
    row.qty = Number(row.qty) || 0;
    row.rate = Number(row.rate) || 0;
    row.discountPct = clamp(Number(row.discountPct) || 0, 0, 100);
    if (row.gstRate === undefined || row.gstRate === "") row.gstRate = gstOf(d, row.itemCode);
    row.gstRate = Number(row.gstRate) || 0;
    const lineGross = round2(row.qty * row.rate);
    row.amount = round2(lineGross * (1 - row.discountPct / 100));
    const after = round2(row.amount * (1 - addPct / 100));
    row.netAmount = round2(after / (1 + row.gstRate / 100));
    row.taxAmount = round2(after - row.netAmount);
    gross += lineGross;
    net += row.netAmount;
    tax += row.taxAmount;
    if (row.taxAmount) byRate.set(row.gstRate, (byRate.get(row.gstRate) ?? 0) + row.taxAmount);
  }
  r.totalQty = r.rows.reduce((s, x) => s + x.qty, 0);
  r.grossTotal = round2(gross);
  r.netTotal = round2(net);
  r.totalTaxes = round2(tax);
  r.grandTotal = round2(net + tax);
  r.discountAmount = round2(gross - r.grandTotal);
  r.taxes = [...byRate.entries()]
    .sort((a, b) => a[0] - b[0])
    .flatMap(([rate, amt]) => {
      const half = round2(amt / 2);
      return [
        { account: "out-cgst", description: `CGST ${rate / 2}%`, rate: rate / 2, amount: half },
        { account: "out-sgst", description: `SGST ${rate / 2}%`, rate: rate / 2, amount: round2(amt - half) },
      ];
    });
  r.roundedTotal = round2(r.grandTotal);
  r.roundingAdjustment = round2(r.roundedTotal - r.grandTotal);
  for (const p of r.payments) p.amount = round2(Number(p.amount) || 0);
  r.paidAmount = round2(r.payments.reduce((s: number, p: Row) => s + p.amount, 0));
  const cashPaid = r.payments.filter(isCash).reduce((s: number, p: Row) => s + p.amount, 0);
  r.changeAmount = round2(clamp(r.paidAmount - r.roundedTotal, 0, cashPaid));
  r.outstandingAmount = round2(Math.max(0, r.roundedTotal - (r.paidAmount - r.changeAmount)));
}

/** how many of each original row have already come back */
function returnedSoFar(d: ErpData, against: string, exceptId?: string) {
  const m = new Map<string, number>();
  for (const x of recs(d, "pos-invoice"))
    if (x.isReturn && x.returnAgainst === against && x.docstatus === 1 && x.id !== exceptId)
      for (const row of x.rows ?? []) m.set(row.itemCode, (m.get(row.itemCode) ?? 0) + row.qty);
  return m;
}

function validatePOS(d: ErpData, r: Rec): string | null {
  const e = needRows(r);
  if (e) return e;
  if (!r.customer) return "Pick a customer";
  const prof = getRec(d, "pos-profile", r.posProfile);
  if (!prof) return "Pick a POS profile";
  const pe = checkPointsPayment(d, r);
  if (pe) return pe;
  if (r.paidAmount - r.changeAmount > r.roundedTotal + 0.001) {
    const cash = r.payments.filter(isCash).reduce((s: number, p: Row) => s + p.amount, 0);
    if (!cash) return "Only cash can be given back as change";
    return "More was paid than the bill";
  }
  if (r.isReturn) {
    const orig = getRec(d, "pos-invoice", r.returnAgainst);
    if (!orig || orig.docstatus !== 1 || orig.isReturn) return "Pick the original bill to return against";
    const back = returnedSoFar(d, orig.name, r.id);
    for (const row of r.rows!) {
      const sold = (orig.rows ?? [])
        .filter((x) => x.itemCode === row.itemCode)
        .reduce((s, x) => s + x.qty, 0);
      const left = sold - (back.get(row.itemCode) ?? 0);
      if (row.qty > left) return `${row.itemName ?? row.itemCode}: only ${left} can still be returned`;
    }
    if (r.outstandingAmount > 0.001) return `Refund the full $${r.roundedTotal.toLocaleString("en-CA")}`;
  } else if (r.outstandingAmount > 0.001) {
    if (r.customer === "Walk-in Customer" || !prof.allowCredit || !getRec(d, "customer", r.customer))
      return `Collect the full $${r.roundedTotal.toLocaleString("en-CA")} ($${r.outstandingAmount.toLocaleString("en-CA")} still due)`;
  }
  return null;
}

type GLLine = Parameters<typeof postGL>[1][number];

function posGL(d: ErpData, r: Rec): GLLine[] {
  const sign = r.isReturn ? -1 : 1;
  const base = { date: r.postingDate, voucherType: "POS Invoice", voucherNo: r.name };
  const out: GLLine[] = [];
  // positive = debit, negative = credit (before the return flip)
  const line = (account: string, amt: number, costCenter: string, extra: Partial<GLLine> = {}) => {
    const v = round2(amt * sign);
    if (!v) return;
    out.push({ ...base, account, debit: v > 0 ? v : 0, credit: v < 0 ? -v : 0, costCenter, ...extra });
  };
  for (const p of r.payments ?? []) line(p.account, p.amount - (isCash(p) ? r.changeAmount : 0), CC.general);
  if (r.outstandingAmount > 0)
    line("debtors", r.outstandingAmount, CC.general, {
      partyType: "Customer",
      party: r.customer,
      againstVoucher: r.name,
    });
  const bySec = new Map<Section, number>();
  for (const row of r.rows!) {
    const sec = sectionOfItem(d, row.itemCode);
    bySec.set(sec, (bySec.get(sec) ?? 0) + row.netAmount);
  }
  for (const [sec, amt] of bySec) line(SALES_ACC[sec], -amt, CC[sec]);
  for (const t of r.taxes ?? []) line(t.account, -t.amount, CC.general);
  line("round-off", -r.roundingAdjustment, CC.general);
  for (const e of cogsGL(d, r, "POS Invoice")) {
    const v = round2((e.debit - e.credit) * sign);
    if (v) out.push({ ...e, debit: v > 0 ? v : 0, credit: v < 0 ? -v : 0 });
  }
  return out;
}

const POS_INVOICE: DocType = {
  key: "pos-invoice",
  label: "POS Invoice",
  plural: "POS Invoices",
  module: "Selling",
  prefix: "POS",
  submittable: true,
  description: "A counter bill from the point of sale. Prices include GST; paid by cash, UPI or card.",
  title: (r) => (r.isReturn ? `Return · ${r.customer || ""}` : r.customer || "Counter sale"),
  rateSource: "selling",
  fields: [
    f("customer", "Customer", "link", { link: "customer", required: true }),
    f("posProfile", "POS profile", "link", { link: "pos-profile", required: true }),
    f("postingDate", "Date", "date", { required: true }),
    f("postingTime", "Time", "readonly"),
    f("cashier", "Cashier", "readonly"),
    f("openingEntry", "Shift", "readonly"),
    f("additionalDiscountPct", "Bill discount %", "number"),
    f("returnAgainst", "Return against", "readonly", { hidden: (r) => !r.isReturn }),
    f("loyaltyMemberName", "Loyalty member", "readonly", { hidden: (r) => !r.loyaltyMember }),
    f("pointsEarned", "Points earned", "readonly", { hidden: (r) => !r.loyaltyMember }),
    f("pointsRedeemed", "Points used", "readonly", { hidden: (r) => !r.loyaltyMember }),
    f("remarks", "Remarks", "textarea", { wide: true }),
  ],
  tables: [
    {
      key: "rows",
      label: "Items",
      fields: [
        f("itemCode", "Item", "link", { link: "item", width: 220 }),
        f("itemName", "Item name", "readonly", { width: 200 }),
        f("qty", "Qty", "number", { width: 80 }),
        f("rate", "MRP", "currency", { width: 100 }),
        f("discountPct", "Disc %", "number", { width: 80 }),
        f("amount", "Amount", "readonly", { width: 110 }),
        f("gstRate", "GST %", "readonly", { width: 70 }),
        f("warehouse", "Warehouse", "link", { link: "warehouse", width: 180 }),
        f("serialNos", "Serial nos", "text", { width: 180 }),
      ],
    },
    {
      key: "payments",
      label: "Payments",
      fields: [
        f("mode", "Mode", "select", { options: [...POS_MODES], width: 120 }),
        f("account", "Account", "link", { link: "bank-gl", width: 200 }),
        f("amount", "Amount", "currency", { width: 130 }),
        f("reference", "Reference", "text", { width: 160 }),
      ],
    },
  ],
  list: [
    { key: "customer", label: "Customer" },
    { key: "cashier", label: "Cashier" },
    { key: "postingDate", label: "Posting Date", date: true },
    { key: "roundedTotal", label: "Grand Total", money: true },
  ],
  defaults: (d, u) => {
    const prof = recs(d, "pos-profile").find((p) => !p.disabled);
    return {
      postingDate: today_(),
      postingTime: new Date().toTimeString().slice(0, 5),
      cashier: u.name,
      posProfile: prof?.name ?? "",
      customer: prof?.customer ?? "Walk-in Customer",
      priceList: prof?.priceList ?? "Standard Selling",
      additionalDiscountPct: 0,
      isReturn: false,
      payments: [],
    };
  },
  compute: (d, r) => {
    const prof = getRec(d, "pos-profile", r.posProfile);
    if (prof) {
      r.priceList = prof.priceList;
      for (const row of r.rows ?? []) row.warehouse ||= prof.warehouse;
    }
    computePOS(d, r);
  },
  validate: validatePOS,
  onSubmit: (d, r) => {
    if (r.openingEntry) {
      const oe = getRec(d, "pos-opening-entry", r.openingEntry);
      if (!oe || oe.status !== "Open") return "That shift is already closed";
    }
    if (!r.isReturn) {
      const c = stockOut(d, r, "POS Invoice", r.customer);
      if (typeof c === "string") return c;
    } else {
      const orig = getRec(d, "pos-invoice", r.returnAgainst)!;
      for (const row of r.rows!) {
        const o = orig.rows!.find((x) => x.itemCode === row.itemCode)!;
        row.costRate = o.costRate ?? item(d, row.itemCode)?.valuationRate ?? 0;
        let serials = serialList(row.serialNos);
        if (item(d, row.itemCode)?.hasSerial && !serials.length) {
          serials = serialList(o.serialNos)
            .filter((s) => recs(d, "serial-no").find((x) => x.name === s)?.status !== "Active")
            .slice(0, row.qty);
          row.serialNos = serials.join(", ");
        }
        const err = moveStock(d, {
          itemCode: row.itemCode,
          warehouse: row.warehouse,
          qty: row.qty,
          rate: row.costRate,
          date: r.postingDate,
          voucherType: "POS Return",
          voucherNo: r.name,
          party: r.customer,
          serialNos: serials.length ? serials : undefined,
        });
        if (err) return err;
      }
    }
    const err = postGL(d, posGL(d, r));
    if (err) return err;
    pushDocTxn(d, {
      date: r.postingDate,
      type: "selling",
      section: sectionOfItem(d, r.rows![0].itemCode),
      description: `${r.name}: ${r.isReturn ? "POS return" : "POS sale"}, ${r.rows!.length} item(s)`,
      party: r.customer,
      amount: (r.isReturn ? -1 : 1) * r.roundedTotal,
      paid: r.outstandingAmount <= 0,
      by: r.cashier,
      docRef: r.name,
    });
    pointsAfterBill(d, r, r.cashier);
    return null;
  },
  onCancel: (d, r) => {
    const oe = r.openingEntry ? getRec(d, "pos-opening-entry", r.openingEntry) : undefined;
    if (oe && oe.status !== "Open") return "The shift for this bill is closed. Make a return instead.";
    if (!r.isReturn && returnedSoFar(d, r.name).size) return "Cancel the returns against this bill first";
    const o = outstanding(d, "Customer").find((x) => x.voucherNo === r.name);
    if (o && o.paid > 0) return "Cancel the payment entries for this bill first";
    const e = reverseStock(d, r, r.isReturn ? "POS Return" : "POS Invoice", r.isReturn ? -1 : 1);
    if (e) return e;
    cancelGL(d, r.name);
    d.transactions = d.transactions.filter((t) => t.docRef !== r.name);
    if (d.loyalty) d.loyalty.txns = d.loyalty.txns.filter((t) => t.billNo !== r.name);
    return null;
  },
  status: (d, r) => {
    if (r.docstatus === 2) return { label: "Cancelled", tone: "muted" };
    if (r.docstatus !== 1) return { label: "On hold", tone: "warn" };
    if (r.isReturn) return { label: "Return", tone: "danger" };
    const back = returnedSoFar(d, r.name);
    if (back.size) {
      const all = (r.rows ?? []).every((x) => (back.get(x.itemCode) ?? 0) >= x.qty);
      return { label: all ? "Returned" : "Partly returned", tone: "warn" };
    }
    if (r.outstandingAmount > 0) {
      const left = outstanding(d, "Customer").find((x) => x.voucherNo === r.name)?.outstanding ?? 0;
      return left > 0.5 ? { label: "Credit", tone: "warn" } : { label: "Paid", tone: "good" };
    }
    return { label: "Paid", tone: "good" };
  },
  view: ["admin", "rep"],
  edit: ["admin"],
};

const POS_PROFILE: DocType = {
  key: "pos-profile",
  label: "POS Profile",
  plural: "POS Profiles",
  module: "Selling",
  submittable: false,
  description: "A counter setup: which shop it sells from, its price list and how customers can pay.",
  title: (r) => r.name,
  fields: [
    f("name", "Name", "text", { required: true }),
    f("section", "Shop", "select", { options: ["grocery", "bright-idea", "all"], required: true }),
    f("warehouse", "Sell from warehouse", "link", { link: "warehouse", required: true }),
    f("priceList", "Price list", "link", { link: "price-list-selling" }),
    f("customer", "Default customer", "link", { link: "customer" }),
    f("maxDiscount", "Max discount a rep can give (%)", "number"),
    f("allowCredit", "Allow credit sales (named customers)", "check"),
    f("disabled", "Disabled", "check"),
  ],
  tables: [
    {
      key: "payments",
      label: "Payment modes",
      fields: [
        f("mode", "Mode", "select", { options: [...POS_MODES], width: 140 }),
        f("account", "Goes to account", "link", { link: "bank-gl", width: 220 }),
        f("isDefault", "Default", "check", { width: 80 }),
      ],
    },
  ],
  list: [
    { key: "section", label: "Outlet" },
    { key: "warehouse", label: "Warehouse" },
    { key: "priceList", label: "Price List" },
    { key: "maxDiscount", label: "Max Discount %" },
  ],
  defaults: () => ({
    section: "grocery",
    warehouse: WH.groceryShelf,
    priceList: "Standard Selling",
    customer: "Walk-in Customer",
    maxDiscount: 5,
    allowCredit: false,
    disabled: false,
    payments: [
      { mode: "Cash", account: "cash", isDefault: true },
      { mode: "UPI", account: "hdfc", isDefault: false },
      { mode: "Card", account: "hdfc", isDefault: false },
    ],
  }),
  validate: (d, r) => {
    if (
      r.section === "all"
        ? !isOutsideWh(r.warehouse) || r.warehouse === WH.transit
        : !warehousesFor(r.section).includes(r.warehouse)
    )
      return "That warehouse isn't part of this shop";
    if (!r.payments?.length) return "Add at least one payment mode";
    if (r.payments.some((p: Row) => !p.mode || !p.account)) return "Every payment mode needs an account";
    return null;
  },
  view: ["admin", "rep"],
  edit: ["admin"],
};

/** what a shift took in, per payment mode */
export function shiftSummary(d: ErpData, openingName: string) {
  const oe = getRec(d, "pos-opening-entry", openingName);
  const prof = oe ? getRec(d, "pos-profile", oe.posProfile) : undefined;
  const bills = recs(d, "pos-invoice").filter((x) => x.openingEntry === openingName && x.docstatus === 1);
  const modes = new Map<string, { mode: string; account: string; opening: number; collected: number }>();
  for (const p of prof?.payments ?? [])
    modes.set(p.mode, { mode: p.mode, account: p.account, opening: 0, collected: 0 });
  for (const b of oe?.balances ?? []) {
    const m = modes.get(b.mode) ?? { mode: b.mode, account: "cash", opening: 0, collected: 0 };
    m.opening += Number(b.openingAmount) || 0;
    modes.set(b.mode, m);
  }
  let net = 0;
  let tax = 0;
  let total = 0;
  let returns = 0;
  let qty = 0;
  const items = new Map<string, { name: string; qty: number; amount: number }>();
  for (const b of bills) {
    const sign = b.isReturn ? -1 : 1;
    net += sign * b.netTotal;
    tax += sign * b.totalTaxes;
    total += sign * b.roundedTotal;
    if (b.isReturn) returns += b.roundedTotal;
    for (const p of b.payments ?? []) {
      const m = modes.get(p.mode) ?? { mode: p.mode, account: p.account, opening: 0, collected: 0 };
      m.collected += sign * (p.amount - (isCash(p) ? b.changeAmount : 0));
      modes.set(p.mode, m);
    }
    for (const row of b.rows ?? []) {
      qty += sign * row.qty;
      const it = items.get(row.itemCode) ?? { name: row.itemName, qty: 0, amount: 0 };
      it.qty += sign * row.qty;
      it.amount += sign * row.amount;
      items.set(row.itemCode, it);
    }
  }
  const credit = bills.filter((b) => !b.isReturn).reduce((s, b) => s + (b.outstandingAmount ?? 0), 0);
  return {
    opening: oe,
    profile: prof,
    bills: bills.filter((b) => !b.isReturn).length,
    returnBills: bills.filter((b) => b.isReturn).length,
    net: round2(net),
    tax: round2(tax),
    total: round2(total),
    returns: round2(returns),
    credit: round2(credit),
    qty,
    modes: [...modes.values()].map((m) => ({
      ...m,
      collected: round2(m.collected),
      expected: round2(m.opening + m.collected),
    })),
    topItems: [...items.values()].sort((a, b) => b.amount - a.amount).slice(0, 8),
  };
}

const POS_OPENING: DocType = {
  key: "pos-opening-entry",
  label: "POS Opening Entry",
  plural: "POS Opening Entries",
  module: "Selling",
  prefix: "POSO",
  submittable: true,
  description: "Starts a cashier's shift at a counter, with the cash in the drawer.",
  title: (r) => `${r.cashier} · ${r.posProfile}`,
  fields: [
    f("posProfile", "POS profile", "link", { link: "pos-profile", required: true }),
    f("cashier", "Cashier", "readonly"),
    f("postingDate", "Date", "date", { required: true }),
    f("periodStart", "Opened at", "readonly"),
    f("status", "Status", "readonly"),
    f("closingEntry", "Closed by", "readonly", { hidden: (r) => !r.closingEntry }),
  ],
  tables: [
    {
      key: "balances",
      label: "Opening balance",
      fields: [f("mode", "Mode", "readonly", { width: 140 }), f("openingAmount", "Amount", "currency")],
    },
  ],
  list: [
    { key: "cashier", label: "Cashier" },
    { key: "posProfile", label: "POS Counter" },
    { key: "postingDate", label: "Posting Date", date: true },
  ],
  defaults: (d, u) => ({
    cashier: u.name,
    postingDate: today_(),
    periodStart: new Date().toISOString(),
    status: "Draft",
    balances: [],
  }),
  compute: (d, r) => {
    const prof = getRec(d, "pos-profile", r.posProfile);
    if (prof && !r.balances?.length)
      r.balances = prof.payments.map((p: Row) => ({ mode: p.mode, openingAmount: 0 }));
    for (const b of r.balances ?? []) b.openingAmount = Number(b.openingAmount) || 0;
  },
  validate: (d, r) => (getRec(d, "pos-profile", r.posProfile) ? null : "Pick a POS profile"),
  onSubmit: (d, r) => {
    const other = recs(d, "pos-opening-entry").find(
      (x) => x.id !== r.id && x.cashier === r.cashier && x.status === "Open",
    );
    if (other) return `${r.cashier} already has an open shift (${other.name}). Close it first.`;
    r.status = "Open";
    r.periodStart = new Date().toISOString();
    return null;
  },
  onCancel: (d, r) => {
    if (recs(d, "pos-invoice").some((x) => x.openingEntry === r.name && x.docstatus === 1))
      return "This shift has bills. Close it with a closing entry instead.";
    r.status = "Cancelled";
    return null;
  },
  status: (d, r) =>
    r.docstatus === 2
      ? { label: "Cancelled", tone: "muted" }
      : r.docstatus === 0
        ? { label: "Draft", tone: "danger" }
        : r.status === "Open"
          ? { label: "Open", tone: "good" }
          : { label: "Closed", tone: "info" },
  makes: [
    {
      label: "Closing Entry",
      target: "pos-closing-entry",
      when: (d, r) => r.docstatus === 1 && r.status === "Open",
      map: (d, r) => ({ openingEntry: r.name }),
    },
  ],
  view: ["admin", "rep"],
  edit: ["admin"],
};

const POS_CLOSING: DocType = {
  key: "pos-closing-entry",
  label: "POS Closing Entry",
  plural: "POS Closing Entries",
  module: "Selling",
  prefix: "POSC",
  submittable: true,
  description: "Ends a shift: counts the drawer against what the bills say and books any difference.",
  title: (r) => `${r.cashier || ""} · ${r.posProfile || ""}`,
  fields: [
    f("openingEntry", "Shift", "link", { link: "pos-opening", required: true }),
    f("posProfile", "POS profile", "readonly"),
    f("cashier", "Cashier", "readonly"),
    f("postingDate", "Date", "date"),
    f("periodStart", "Opened at", "readonly"),
    f("periodEnd", "Closed at", "readonly"),
    f("invoiceCount", "Bills", "readonly"),
    f("returnCount", "Returns", "readonly"),
    f("grandTotal", "Net takings", "readonly"),
    f("remarks", "Remarks", "textarea", { wide: true }),
  ],
  tables: [
    {
      key: "payments",
      label: "Drawer count",
      fields: [
        f("mode", "Mode", "readonly", { width: 110 }),
        f("opening", "Opening", "readonly", { width: 110 }),
        f("expected", "Expected", "readonly", { width: 120 }),
        f("counted", "Counted", "currency", { width: 130 }),
        f("difference", "Difference", "readonly", { width: 120 }),
      ],
    },
  ],
  list: [
    { key: "cashier", label: "Cashier" },
    { key: "posProfile", label: "POS Counter" },
    { key: "postingDate", label: "Posting Date", date: true },
    { key: "grandTotal", label: "Gross Collections", money: true },
  ],
  defaults: () => ({ postingDate: today_(), payments: [] }),
  compute: (d, r) => {
    if (r.docstatus === 0 && r.openingEntry) {
      const s = shiftSummary(d, r.openingEntry);
      if (s.opening) {
        const prev = new Map((r.payments ?? []).map((p: Row) => [p.mode, p.counted]));
        r.posProfile = s.opening.posProfile;
        r.cashier = s.opening.cashier;
        r.periodStart = s.opening.periodStart;
        r.invoiceCount = s.bills;
        r.returnCount = s.returnBills;
        r.netTotal = s.net;
        r.totalTaxes = s.tax;
        r.grandTotal = s.total;
        r.payments = s.modes.map((m) => ({
          mode: m.mode,
          account: m.account,
          opening: m.opening,
          expected: m.expected,
          counted: prev.has(m.mode) && prev.get(m.mode) !== "" ? prev.get(m.mode) : m.expected,
        }));
      }
    }
    for (const p of r.payments ?? []) {
      p.counted = round2(Number(p.counted) || 0);
      p.difference = round2(p.counted - (p.expected ?? 0));
    }
  },
  validate: (d, r) => {
    const oe = getRec(d, "pos-opening-entry", r.openingEntry);
    if (!oe || oe.docstatus !== 1) return "Pick an open shift";
    if (r.docstatus === 0 && oe.status !== "Open") return "That shift is already closed";
    return null;
  },
  onSubmit: (d, r) => {
    const oe = getRec(d, "pos-opening-entry", r.openingEntry)!;
    if (oe.status !== "Open") return "That shift is already closed";
    const gl: GLLine[] = [];
    for (const p of r.payments ?? []) {
      if (!p.difference) continue;
      const v = Math.abs(p.difference);
      const over = p.difference > 0;
      const base = {
        date: r.postingDate,
        voucherType: "POS Closing Entry",
        voucherNo: r.name,
        costCenter: CC.general,
      };
      gl.push(
        {
          ...base,
          account: p.account,
          debit: over ? v : 0,
          credit: over ? 0 : v,
          remarks: `${p.mode} count`,
        },
        {
          ...base,
          account: "cash-short",
          debit: over ? 0 : v,
          credit: over ? v : 0,
          remarks: `${p.mode} count`,
        },
      );
    }
    if (gl.length) {
      const err = postGL(d, gl);
      if (err) return err;
    }
    r.periodEnd = new Date().toISOString();
    oe.status = "Closed";
    oe.closingEntry = r.name;
    return null;
  },
  onCancel: (d, r) => {
    const oe = getRec(d, "pos-opening-entry", r.openingEntry);
    if (
      oe &&
      recs(d, "pos-opening-entry").some(
        (x) => x.id !== oe.id && x.cashier === oe.cashier && x.status === "Open",
      )
    )
      return `${oe.cashier} has another shift open. Close that one first.`;
    cancelGL(d, r.name);
    if (oe) {
      oe.status = "Open";
      delete oe.closingEntry;
    }
    return null;
  },
  status: (d, r) => basicStatus(r, "Closed"),
  view: ["admin", "rep"],
  edit: ["admin"],
};

/* ---------- stores ---------- */

export const STAGES = ["Requested", "Approved", "Packed", "In transit", "Received"] as const;

const STORE: DocType = {
  key: "store",
  label: "Store",
  plural: "Stores",
  module: "Stock",
  submittable: false,
  description:
    "A shop the warehouse supplies. Each store has its own stock location, cost centre and POS counter.",
  title: (r) => r.storeName,
  fields: [
    f("name", "Store code", "text", { required: true }),
    f("storeName", "Store name", "text", { required: true }),
    f("city", "City / area", "text"),
    f("address", "Address", "text", { wide: true }),
    f("phone", "Phone", "text"),
    f("manager", "Store manager", "readonly"),
    f("warehouse", "Stock location", "readonly"),
    f("deliveryDays", "Usual delivery time (days)", "number"),
    f("disabled", "Closed / disabled", "check"),
  ],
  list: [
    { key: "storeName", label: "Store" },
    { key: "city", label: "Area" },
    { key: "manager", label: "Store Manager" },
    { key: "warehouse", label: "Location" },
  ],
  defaults: () => ({ deliveryDays: 1, disabled: false }),
  validate: (d, r) =>
    !/^[A-Za-z0-9-]{2,10}$/.test(String(r.name ?? ""))
      ? "Give the store a short code, e.g. S09"
      : recs(d, "store").some((x) => x.id !== r.id && x.name === r.name)
        ? `There's already a store with code ${r.name}`
        : null,
  // a new store gets everything it needs: its own stock location, a cash account and a POS counter
  onSave: (d, r) => {
    if (r.warehouse) return null;
    const code = String(r.name).toUpperCase();
    const wh = `WH-${code}`;
    if (!recs(d, "warehouse").some((w) => w.id === wh))
      recs(d, "warehouse").push({
        id: wh,
        name: wh,
        warehouseName: r.storeName,
        section: "store",
        address: r.address ?? "",
      });
    r.warehouse = wh;
    const cash = `cash-${code.toLowerCase()}`;
    if (!d.erp.accounts.some((a) => a.id === cash))
      d.erp.accounts.push({
        id: cash,
        name: `Cash - ${r.storeName}`,
        number: `1115${recs(d, "store").length}`,
        parent: d.erp.accounts.some((a) => a.id === "store-cash") ? "store-cash" : "current-assets",
        isGroup: false,
        rootType: "Asset",
        accountType: "Cash",
      });
    if (!recs(d, "pos-profile").some((p) => p.storeId === r.id))
      recs(d, "pos-profile").push({
        id: `pos-${code.toLowerCase()}`,
        name: `${String(r.storeName).replace(/ Store$/, "")} Counter`,
        section: "all",
        storeId: r.id,
        warehouse: wh,
        priceList: "Standard Selling",
        customer: "Walk-in Customer",
        maxDiscount: 5,
        allowCredit: false,
        disabled: false,
        payments: [
          { mode: "Cash", account: cash, isDefault: true },
          { mode: "UPI", account: "hdfc", isDefault: false },
          { mode: "Card", account: "hdfc", isDefault: false },
        ],
      });
    return null;
  },
  view: ["admin", "rep", "executive"],
  edit: ["admin"],
};

/** which warehouse a store's request is filled from */
export const sourceWarehouse = (d: ErpData, code: string) => {
  const sec = item(d, code)?.section;
  return sec === "grocery" ? WH.groceryStore : sec === "bright-idea" ? WH.bright : WH.raw;
};

function computeTransfer(d: ErpData, r: Rec) {
  r.rows ??= [];
  let qty = 0;
  let value = 0;
  for (const row of r.rows) {
    const it = item(d, row.itemCode);
    if (it) {
      row.itemName = it.itemName;
      row.uom = it.uom;
      row.section = it.section;
      row.fromWarehouse ||= sourceWarehouse(d, row.itemCode);
      if (!row.rate) row.rate = it.valuationRate ?? 0;
    }
    for (const k of ["requestedQty", "approvedQty", "pickedQty", "receivedQty", "damagedQty"])
      if (row[k] !== undefined && row[k] !== "") row[k] = Number(row[k]) || 0;
    const q = row.receivedQty ?? row.pickedQty ?? row.approvedQty ?? row.requestedQty ?? 0;
    row.value = round2(q * (row.rate ?? 0));
    qty += q;
    value += row.value;
  }
  r.totalQty = qty;
  r.totalValue = round2(value);
}

const STORE_TRANSFER: DocType = {
  key: "store-transfer",
  label: "Store Transfer",
  plural: "Store Transfers",
  module: "Stock",
  prefix: "STR",
  submittable: true,
  description:
    "Stock going from the warehouse to a store: requested, approved, packed, dispatched and received.",
  title: (r) => `${r.storeName ?? r.store} · ${r.rows?.length ?? 0} items`,
  fields: [
    f("store", "Store", "link", { link: "store", required: true }),
    f("postingDate", "Date", "date", { required: true }),
    f("requiredBy", "Needed by", "date"),
    f("priority", "Priority", "select", { options: ["Normal", "Urgent"] }),
    f("stage", "Stage", "readonly"),
    f("requestedBy", "Requested by", "readonly"),
    f("vehicleNo", "Vehicle", "readonly", { hidden: (r) => !r.vehicleNo }),
    f("driver", "Driver", "readonly", { hidden: (r) => !r.driver }),
    f("notes", "Notes", "textarea", { wide: true }),
  ],
  tables: [
    {
      key: "rows",
      label: "Items",
      fields: [
        f("itemCode", "Item", "link", { link: "item", width: 220 }),
        f("itemName", "Item name", "readonly", { width: 200 }),
        f("requestedQty", "Requested", "number", { width: 100 }),
        f("approvedQty", "Approved", "readonly", { width: 90 }),
        f("pickedQty", "Sent", "readonly", { width: 80 }),
        f("receivedQty", "Received", "readonly", { width: 90 }),
        f("damagedQty", "Damaged", "readonly", { width: 90 }),
        f("uom", "UOM", "readonly", { width: 70 }),
        f("fromWarehouse", "From", "readonly", { width: 110 }),
      ],
    },
  ],
  list: [
    { key: "storeName", label: "Store" },
    { key: "stage", label: "Pipeline Stage" },
    { key: "postingDate", label: "Posting Date", date: true },
    { key: "totalValue", label: "Value ($)", money: true },
  ],
  defaults: (d, u) => ({
    postingDate: today_(),
    priority: "Normal",
    stage: "Draft",
    requestedBy: u.name,
    store: u.storeId ? (getRec(d, "store", u.storeId)?.name ?? "") : "",
    log: [],
    rows: [],
  }),
  compute: (d, r) => {
    const st = getRec(d, "store", r.store);
    if (st) {
      r.storeName = st.storeName;
      r.storeId = st.id;
      r.toWarehouse = st.warehouse;
    }
    if (r.docstatus === 0) for (const row of r.rows ?? []) row.requestedQty = Number(row.requestedQty) || 0;
    computeTransfer(d, r);
  },
  validate: (d, r) => {
    const e = needRows(r);
    if (e) return e;
    if (!getRec(d, "store", r.store)) return "Pick a store";
    if (r.rows!.some((x) => !(x.requestedQty > 0))) return "Every item needs a quantity";
    const codes = r.rows!.map((x) => x.itemCode);
    if (new Set(codes).size !== codes.length) return "Each item can only be on the request once";
    return null;
  },
  onSubmit: (d, r, u) => {
    r.stage = "Requested";
    r.requestedAt = new Date().toISOString();
    r.log = [
      ...(r.log ?? []),
      { stage: "Requested", at: r.requestedAt, by: u?.name ?? r.requestedBy, note: r.notes || "" },
    ];
    return null;
  },
  onCancel: (d, r) => {
    if (!["Requested", "Approved", "Packed"].includes(r.stage))
      return "Stock has already left the warehouse. Receive it at the store instead.";
    r.stage = "Cancelled";
    return null;
  },
  status: (d, r) => {
    if (r.docstatus === 2) return { label: "Cancelled", tone: "muted" };
    if (r.docstatus === 0) return { label: "Draft", tone: "danger" };
    const tone: Record<string, Tone> = {
      Requested: "warn",
      Approved: "info",
      Packed: "info",
      "In transit": "info",
      Received: "good",
      "Received with issues": "danger",
      Rejected: "muted",
    };
    return { label: r.stage, tone: tone[r.stage] ?? "muted" };
  },
  view: ["admin", "rep", "executive"],
  edit: ["admin"],
};

/* ---------- store back office (created from the store screens, listed here) ---------- */

const listOnly = (
  key: string,
  label: string,
  plural: string,
  prefix: string,
  description: string,
  list: DocType["list"],
  fields: Field[],
  tables: DocType["tables"] = [],
): DocType => ({
  key,
  label,
  plural,
  module: "Stock",
  prefix,
  submittable: true,
  description,
  title: (r) => r.storeName ?? r.store,
  fields,
  tables,
  list,
  status: (d, r) =>
    r.stage
      ? { label: r.stage, tone: r.stage === "On the way back" ? "info" : "good" }
      : { label: r.kind ?? "Posted", tone: "good" },
  view: ["admin", "executive"],
  edit: [],
});

const STORE_COUNT = listOnly(
  "store-count",
  "Store Stock Count",
  "Store Stock Counts",
  "SCNT",
  "Shelf counts at the stores. Differences are adjusted in the store's stock and booked to Stock Adjustment.",
  [
    { key: "storeName", label: "Store" },
    { key: "countedBy", label: "Counted by" },
    { key: "postingDate", label: "Date", date: true },
    { key: "lossValue", label: "Loss", money: true },
  ],
  [
    f("storeName", "Store", "readonly"),
    f("postingDate", "Date", "readonly"),
    f("countedBy", "Counted by", "readonly"),
    f("mismatches", "Items different", "readonly"),
    f("gainValue", "Found (value)", "readonly"),
    f("lossValue", "Missing (value)", "readonly"),
    f("note", "Note", "readonly"),
  ],
  [
    {
      key: "rows",
      label: "Items",
      fields: [
        f("itemName", "Item", "readonly"),
        f("systemQty", "System", "readonly"),
        f("countedQty", "Counted", "readonly"),
        f("diff", "Difference", "readonly"),
        f("value", "Value", "readonly"),
      ],
    },
  ],
);
const STORE_WRITEOFF = listOnly(
  "store-writeoff",
  "Store Write-off",
  "Store Write-offs",
  "SWO",
  "Damaged, expired or missing goods taken off a store's stock.",
  [
    { key: "storeName", label: "Store" },
    { key: "reason", label: "Reason" },
    { key: "postingDate", label: "Date", date: true },
    { key: "totalValue", label: "Value", money: true },
  ],
  [
    f("storeName", "Store", "readonly"),
    f("postingDate", "Date", "readonly"),
    f("reason", "Reason", "readonly"),
    f("by", "By", "readonly"),
    f("totalValue", "Value", "readonly"),
    f("note", "Note", "readonly"),
  ],
  [
    {
      key: "rows",
      label: "Items",
      fields: [
        f("itemName", "Item", "readonly"),
        f("qty", "Qty", "readonly"),
        f("rate", "Cost", "readonly"),
        f("value", "Value", "readonly"),
      ],
    },
  ],
);
const STORE_RETURN = listOnly(
  "store-return",
  "Store Return",
  "Store Returns",
  "SRET",
  "Stock a store sends back to the warehouse.",
  [
    { key: "storeName", label: "Store" },
    { key: "reason", label: "Reason" },
    { key: "postingDate", label: "Date", date: true },
    { key: "totalValue", label: "Value", money: true },
  ],
  [
    f("storeName", "Store", "readonly"),
    f("postingDate", "Date", "readonly"),
    f("reason", "Reason", "readonly"),
    f("stage", "Stage", "readonly"),
    f("sentBy", "Sent by", "readonly"),
    f("receivedBy", "Received by", "readonly"),
    f("note", "Note", "readonly"),
  ],
  [
    {
      key: "rows",
      label: "Items",
      fields: [
        f("itemName", "Item", "readonly"),
        f("qty", "Qty", "readonly"),
        f("toWarehouse", "Back to", "readonly"),
        f("value", "Value", "readonly"),
      ],
    },
  ],
);
const STORE_CASH = listOnly(
  "store-cash",
  "Store Cash Entry",
  "Store Cash Entries",
  "SCE",
  "Expenses paid from a store's cash, and cash taken to the bank.",
  [
    { key: "storeName", label: "Store" },
    { key: "category", label: "What" },
    { key: "postingDate", label: "Date", date: true },
    { key: "amount", label: "Amount", money: true },
  ],
  [
    f("storeName", "Store", "readonly"),
    f("postingDate", "Date", "readonly"),
    f("kind", "Type", "readonly"),
    f("category", "What", "readonly"),
    f("amount", "Amount", "readonly"),
    f("reference", "Reference", "readonly"),
    f("by", "By", "readonly"),
    f("note", "Note", "readonly"),
  ],
);

const SCHEME: DocType = {
  key: "scheme",
  label: "Scheme",
  plural: "Schemes & offers",
  module: "Selling",
  submittable: false,
  description:
    "Offers applied by themselves at every POS counter: % off, $ off, buy X get Y free, bill slabs and happy hours.",
  title: (r) => r.name,
  fields: [
    f("name", "Scheme name", "text", { required: true, wide: true }),
    f("active", "Switched on", "check"),
    f("kind", "Type of offer", "select", {
      options: ["% off", "$ off per unit", "Buy X get Y free", "% off the bill above"],
    }),
    f("appliesTo", "Applies to", "select", {
      options: ["All items", "Section", "Item group", "Item"],
      hidden: (r) => r.kind === "% off the bill above",
    }),
    f("section", "Section", "select", {
      options: ["grocery", "bright-idea", "raw-material"],
      hidden: (r) => r.appliesTo !== "Section" || r.kind === "% off the bill above",
    }),
    f("itemGroup", "Item group", "link", {
      link: "item-group",
      hidden: (r) => r.appliesTo !== "Item group" || r.kind === "% off the bill above",
    }),
    f("item", "Item", "link", {
      link: "item",
      hidden: (r) => r.appliesTo !== "Item" || r.kind === "% off the bill above",
    }),
    f("value", "Discount (% or $)", "number", { hidden: (r) => r.kind === "Buy X get Y free" }),
    f("buyQty", "Buy (X)", "number", { hidden: (r) => r.kind !== "Buy X get Y free" }),
    f("freeQty", "Get free (Y)", "number", { hidden: (r) => r.kind !== "Buy X get Y free" }),
    f("minBill", "Bill above ($)", "currency", { hidden: (r) => r.kind !== "% off the bill above" }),
    f("validFrom", "From date", "date"),
    f("validTo", "To date", "date"),
    f("fromTime", "Happy hours from (HH:MM)", "text"),
    f("toTime", "Happy hours to (HH:MM)", "text"),
  ],
  list: [
    { key: "kind", label: "Promotion" },
    { key: "appliesTo", label: "On" },
    { key: "value", label: "Value ($)" },
    { key: "validTo", label: "Valid Until", date: true },
  ],
  defaults: () => ({ active: true, kind: "% off", appliesTo: "All items", value: 5 }),
  validate: (_d, r) =>
    !r.name
      ? "Give the scheme a name"
      : r.validFrom && r.validTo && r.validTo < r.validFrom
        ? "The end date is before the start date"
        : null,
  status: (_d, r) =>
    !r.active
      ? { label: "Off", tone: "muted" }
      : r.validTo && r.validTo < isoDate()
        ? { label: "Ended", tone: "muted" }
        : { label: "Live", tone: "good" },
  view: ["admin", "rep", "executive"],
  edit: ["admin"],
};

export const DOCTYPES: Record<string, DocType> = Object.fromEntries(
  [
    SCHEME,
    SALES_INVOICE,
    PAYMENT_ENTRY,
    JOURNAL_ENTRY,
    QUOTATION,
    DELIVERY_NOTE,
    STOCK_ENTRY,
    STOCK_RECO,
    PICK_LIST,
    PACKING_SLIP,
    LANDED_COST,
    MATERIAL_REQUEST,
    SUPPLIER_QUOTATION,
    PURCHASE_RECEIPT,
    ITEM,
    ITEM_GROUP,
    PRICE_LIST,
    CUSTOMER,
    WAREHOUSE,
    COST_CENTER,
    TAX_TEMPLATE,
    BANK_ACCOUNT,
    BUDGET,
    SERIAL_NO,
    BATCH,
    BANK_TRANSACTION,
    POS_INVOICE,
    POS_PROFILE,
    POS_OPENING,
    POS_CLOSING,
    STORE,
    STORE_TRANSFER,
    STORE_COUNT,
    STORE_WRITEOFF,
    STORE_RETURN,
    STORE_CASH,
  ].map((x) => [x.key, x]),
);

/* ---------- generic operations ---------- */

export function newRec(d: ErpData, dt: DocType, u: User, init: Partial<Rec> = {}): Rec {
  const base: Rec = { id: uid(), name: "", docstatus: 0, ...(dt.defaults?.(d, u) ?? {}), ...init };
  if (dt.tables) for (const t of dt.tables) base[t.key] ??= [];
  for (const row of base.rows ?? []) if (row.itemCode) fillItemRowKeep(d, dt, base, row);
  dt.compute?.(d, base);
  return base;
}

// fills names / units but keeps rates already set by the source document
function fillItemRowKeep(d: ErpData, dt: DocType, r: Rec, row: Row) {
  const keep = { rate: row.rate, warehouse: row.warehouse, basicRate: row.basicRate, qty: row.qty };
  fillItemRow(d, dt, r, row);
  for (const [k, v] of Object.entries(keep)) if (v !== undefined && v !== "") row[k] = v;
}

export function saveRec(d: ErpData, dt: DocType, rec: Rec): string | null {
  const list = recs(d, dt.key);
  const existing = list.find((x) => x.id === rec.id);
  if (existing && existing.docstatus !== 0 && dt.submittable) return "Submitted documents can't be edited";
  dt.compute?.(d, rec);
  const err = dt.validate?.(d, rec);
  if (err) return err;
  const isNew = !existing;
  if (!dt.submittable) {
    if (!rec.name) return "Enter a name";
    if (list.some((x) => x.name === rec.name && x.id !== rec.id)) return `${rec.name} already exists`;
  } else if (!rec.name) rec.name = nextName(d, dt.prefix!);
  const hook = dt.onSave?.(d, rec, isNew);
  if (hook) return hook;
  rec.modified = new Date().toISOString();
  if (existing) Object.assign(existing, rec);
  else list.unshift(rec);
  return null;
}

export function submitRec(d: ErpData, dt: DocType, id: string, u: User): string | null {
  const r = recs(d, dt.key).find((x) => x.id === id);
  if (!r) return "Not found";
  if (r.docstatus !== 0) return "Already submitted";
  dt.compute?.(d, r);
  const v = dt.validate?.(d, r);
  if (v) return v;
  const err = dt.onSubmit?.(d, r, u) ?? null;
  if (err) return err;
  r.docstatus = 1;
  r.submittedBy = u.name;
  r.submittedAt = new Date().toISOString();
  return null;
}

export function cancelRec(d: ErpData, dt: DocType, id: string, u: User): string | null {
  const r = recs(d, dt.key).find((x) => x.id === id);
  if (!r || r.docstatus !== 1) return "Only submitted documents can be cancelled";
  const err = dt.onCancel?.(d, r, u) ?? null;
  if (err) return err;
  r.docstatus = 2;
  r.cancelledBy = u.name;
  return null;
}

export function deleteRec(d: ErpData, dt: DocType, id: string): string | null {
  const list = recs(d, dt.key);
  const r = list.find((x) => x.id === id);
  if (!r) return "Not found";
  if (dt.submittable && r.docstatus === 1) return "Cancel it first";
  if (dt.key === "item" && d.erp.sle.some((e) => e.itemCode === r.name))
    return "This item has stock history and can't be deleted. Disable it instead.";
  d.erp.records[dt.key] = list.filter((x) => x.id !== id);
  return null;
}

/** make a purchase order (existing PO screen) from a request or supplier quotation */
export function makePurchaseOrders(
  d: ErpData,
  src: Rec,
  u: User,
  supplierName?: string,
): { made: string[]; skipped: string[] } {
  const bySupplier = new Map<
    string,
    { refId: string; name: string; qty: number; unitPrice: number; section: Section }[]
  >();
  const skipped: string[] = [];
  for (const row of src.rows ?? []) {
    const it = item(d, row.itemCode);
    if (!it) {
      skipped.push(row.itemName ?? row.itemCode);
      continue;
    }
    const legacySupplier =
      it.section === "grocery"
        ? d.grocery.find((g) => g.id === it.refId)?.supplier
        : d.bright.find((b) => b.id === it.refId)?.supplierName;
    const sup =
      supplierName || legacySupplier || d.suppliers.find((s) => s.sections.includes(it.section))?.name || "";
    const list = bySupplier.get(sup) ?? [];
    list.push({
      refId: it.refId,
      name: it.itemName,
      qty: Number(row.qty) || 0,
      unitPrice: Number(row.rate) || it.valuationRate,
      section: it.section,
    });
    bySupplier.set(sup, list);
  }
  const made: string[] = [];
  for (const [supName, lines] of bySupplier) {
    let sup = d.suppliers.find((s) => s.name === supName);
    if (!sup) {
      sup = {
        id: uid(),
        name: supName || "New supplier",
        contactPerson: "",
        phone: "",
        email: "",
        address: "",
        gstin: "",
        sections: [lines[0].section],
        paymentTermsDays: 30,
        notes: "",
      };
      d.suppliers.push(sup);
    }
    for (const section of ["grocery", "bright-idea", "raw-material"] as const) {
      const ls = lines.filter((l) => l.section === section);
      if (!ls.length) continue;
      const n = Math.max(3000, ...d.purchaseOrders.map((p) => Number(p.poNo.split("-")[1]) || 0)) + 1;
      d.purchaseOrders.unshift({
        id: uid(),
        poNo: `PO-${n}`,
        supplierId: sup.id,
        section,
        createdOn: today_(),
        createdBy: u.name,
        expectedOn: src.scheduleDate || isoAdd(today_(), 5),
        status: "draft",
        notes: `From ${src.name}`,
        lines: ls.map((l) => ({
          refId: l.refId,
          name: l.name,
          qty: l.qty,
          unitPrice: l.unitPrice,
          receivedQty: 0,
        })),
      });
      made.push(`PO-${n}`);
    }
  }
  if (made.length) src.status = "Ordered";
  return { made, skipped };
}

/** draft purchase receipt for what's still to come on a purchase order */
export function receiptFromPO(d: ErpData, poId: string, u: User): Rec | null {
  const po = d.purchaseOrders.find((p) => p.id === poId);
  if (!po) return null;
  const sup = d.suppliers.find((s) => s.id === po.supplierId);
  const rows = po.lines
    .filter((l) => l.receivedQty < l.qty)
    .map((l) => {
      const it = itemByRef(d, l.refId);
      return it
        ? {
            itemCode: it.name,
            itemName: it.itemName,
            uom: it.uom,
            qty: l.qty - l.receivedQty,
            rate: l.unitPrice,
            warehouse: it.defaultWarehouse,
          }
        : null;
    })
    .filter(Boolean) as Row[];
  return newRec(d, PURCHASE_RECEIPT, u, {
    supplier: sup?.name ?? "",
    purchaseOrder: po.id,
    rows,
    taxTemplate: po.section === "bright-idea" ? "Input GST 18%" : "Input GST 5%",
  });
}

export function listForLink(
  d: ErpData,
  link: LinkTarget,
  ctx?: Rec,
): { value: string; label: string; hint?: string }[] {
  switch (link) {
    case "item":
      return recs(d, "item")
        .filter((i) => !i.disabled)
        .map((i) => ({ value: i.name, label: i.itemName, hint: i.name }));
    case "customer":
      return recs(d, "customer").map((c) => ({ value: c.name, label: c.name, hint: c.customerGroup }));
    case "supplier":
      return d.suppliers.map((s) => ({ value: s.name, label: s.name, hint: s.sections.join(", ") }));
    case "account":
      return d.erp.accounts
        .filter((a) => !a.isGroup)
        .map((a) => ({ value: a.id, label: a.name, hint: a.number }));
    case "bank-gl":
      return d.erp.accounts
        .filter((a) => a.accountType === "Bank" || a.accountType === "Cash")
        .map((a) => ({ value: a.id, label: a.name }));
    case "warehouse": {
      const it = ctx?.itemCode ? item(d, ctx.itemCode) : undefined;
      return recs(d, "warehouse")
        .filter((w) => !it || w.section === it.section || w.section === "store")
        .map((w) => ({ value: w.name, label: w.warehouseName, hint: w.name }));
    }
    case "cost-center":
      return recs(d, "cost-center").map((c) => ({ value: c.id, label: c.costCenterName }));
    case "price-list-selling":
      return recs(d, "price-list")
        .filter((p) => p.priceListType === "Selling")
        .map((p) => ({ value: p.name, label: p.name }));
    case "price-list-buying":
      return recs(d, "price-list")
        .filter((p) => p.priceListType === "Buying")
        .map((p) => ({ value: p.name, label: p.name }));
    case "item-group":
      return recs(d, "item-group").map((g) => ({ value: g.name, label: g.name, hint: g.parent }));
    case "tax-sales":
      return recs(d, "tax-template")
        .filter((t) => t.templateType === "Sales")
        .map((t) => ({ value: t.name, label: t.name }));
    case "tax-purchase":
      return recs(d, "tax-template")
        .filter((t) => t.templateType === "Purchase")
        .map((t) => ({ value: t.name, label: t.name }));
    case "bank-account":
      return recs(d, "bank-account").map((b) => ({ value: b.name, label: b.name }));
    case "purchase-order":
      return d.purchaseOrders
        .filter((p) => p.status === "sent" || p.status === "partial")
        .map((p) => ({
          value: p.id,
          label: p.poNo,
          hint: d.suppliers.find((s) => s.id === p.supplierId)?.name,
        }));
    case "delivery-note-draft":
      return recs(d, "delivery-note")
        .filter((x) => x.docstatus === 0)
        .map((x) => ({ value: x.name, label: x.name, hint: x.customer }));
    case "purchase-receipt":
      return recs(d, "purchase-receipt")
        .filter((x) => x.docstatus === 1)
        .map((x) => ({ value: x.name, label: x.name, hint: x.supplier }));
    case "material-request":
      return recs(d, "material-request")
        .filter((x) => x.docstatus === 1)
        .map((x) => ({ value: x.name, label: x.name }));
    case "store":
      return recs(d, "store")
        .filter((x) => !x.disabled)
        .map((x) => ({ value: x.name, label: x.storeName, hint: x.city }));
    case "pos-profile":
      return recs(d, "pos-profile")
        .filter((p) => !p.disabled)
        .map((p) => ({ value: p.name, label: p.name, hint: p.section }));
    case "pos-opening":
      return recs(d, "pos-opening-entry")
        .filter((x) => x.docstatus === 1 && x.status === "Open")
        .map((x) => ({ value: x.name, label: x.name, hint: `${x.cashier} · ${x.posProfile}` }));
  }
}

export function linkLabel(d: ErpData, link: LinkTarget | undefined, value: string): string {
  if (!value) return "";
  if (link === "account" || link === "bank-gl")
    return d.erp.accounts.find((a) => a.id === value)?.name ?? value;
  if (link === "cost-center") return getRec(d, "cost-center", value)?.costCenterName ?? value;
  if (link === "warehouse") return getRec(d, "warehouse", value)?.warehouseName ?? value;
  if (link === "purchase-order") return d.purchaseOrders.find((p) => p.id === value)?.poNo ?? value;
  return value;
}

/** invoices still open for a party, for the payment entry */
export function openInvoices(d: ErpData, partyType: "Customer" | "Supplier", party: string) {
  return outstanding(d, partyType)
    .filter((o) => o.party === party && o.outstanding > 0.5)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((o) => ({
      voucherNo: o.voucherNo,
      voucherType: o.voucherType,
      date: o.date,
      outstanding: o.outstanding,
      allocated: 0,
    }));
}

export const isLedgerAccount = (d: ErpData, id: string) =>
  !descendants(d, id).size || !d.erp.accounts.find((a) => a.id === id)?.isGroup;

/** link to the document behind a voucher number, if it's one of ours */
export function docHref(d: ErpData, portal: string, voucherNo: string): string | null {
  const prefix = voucherNo.split("-")[0];
  const dt = Object.values(DOCTYPES).find((x) => x.prefix === prefix);
  if (!dt) return null;
  const r = recs(d, dt.key).find((x) => x.name === voucherNo);
  if (r && dt.key === "store-transfer") return `/${portal}/stores/transfer/${r.id}`;
  return r ? `/${portal}/app/${dt.key}/${r.id}` : null;
}
