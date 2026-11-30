import type { ErpData, Role } from "../types";
import type { Account, GLEntry } from "./types";
import { isoDate, today } from "../utils";
import {
  CC,
  WH,
  accountName,
  allGL,
  batchBalances,
  descendants,
  getRec,
  isDebitNormal,
  item,
  itemByRef,
  outstanding,
  recs,
  round2,
  stockBins,
  whName,
} from "./ledger";
import { FY_LABEL, FY_START } from "./seed";

export type Filter =
  | "from"
  | "to"
  | "asOf"
  | "costCenter"
  | "account"
  | "party"
  | "partyType"
  | "periodicity"
  | "item"
  | "itemGroup"
  | "warehouse"
  | "groupBy"
  | "voucherNo"
  | "valueOrQty";

export interface Col {
  key: string;
  label: string;
  type?: "money" | "number" | "date" | "text" | "percent";
  width?: number;
}

export interface ReportResult {
  columns: Col[];
  rows: Record<string, any>[];
  chart?: {
    kind: "bar" | "line" | "area";
    xKey: string;
    series: { key: string; label: string; color: string }[];
    money?: boolean;
    stacked?: boolean;
    data?: Record<string, any>[];
  };
  summary?: { label: string; value: string; tone?: "good" | "warn" | "danger" | "default" }[];
  note?: string;
}

export interface ReportDef {
  key: string;
  label: string;
  module: "Accounting" | "Stock" | "Buying" | "Selling";
  description: string;
  filters: Filter[];
  groupByOptions?: string[];
  roles: Role[];
  run: (d: ErpData, f: Record<string, string>) => ReportResult;
}

const C = {
  blue: "#2a78d6",
  orange: "#eb6834",
  aqua: "#1baf7a",
  yellow: "#eda100",
  magenta: "#e87ba4",
  green: "#008300",
  violet: "#6250d6",
  red: "#e34948",
};
const SERIES = Object.values(C);
const todayIso = () => isoDate(today());
export const defaultFilters = (): Record<string, string> => ({
  from: FY_START,
  to: todayIso(),
  asOf: todayIso(),
  costCenter: "all",
  periodicity: "Monthly",
  partyType: "Customer",
  groupBy: "",
  valueOrQty: "Value",
});

/* ---------- periods ---------- */

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function periods(from: string, to: string, kind: string) {
  const out: { key: string; label: string; start: string; end: string }[] = [];
  if (kind === "Yearly") return [{ key: "p0", label: FY_LABEL, start: from, end: to }];
  const step = kind === "Quarterly" ? 3 : 1;
  const s = new Date(from + "T00:00:00");
  let y = s.getFullYear();
  let m = s.getMonth();
  if (step === 3) m -= (m - 3 + 12) % 3; // quarters follow the Apr–Mar year
  if (m < 0) {
    m += 12;
    y -= 1;
  }
  let i = 0;
  while (true) {
    const start = new Date(y, m, 1);
    const end = new Date(y, m + step, 0);
    const a = isoDate(start) < from ? from : isoDate(start);
    const b = isoDate(end) > to ? to : isoDate(end);
    if (a > to) break;
    const label =
      step === 3
        ? `${MON[m]}–${MON[(m + 2) % 12]} ${String(end.getFullYear()).slice(2)}`
        : `${MON[m]} ${String(y).slice(2)}`;
    out.push({ key: `p${i++}`, label, start: a, end: b });
    m += step;
    if (m >= 12) {
      m -= 12;
      y += 1;
    }
    if (i > 40) break;
  }
  return out;
}

/* ---------- helpers ---------- */

function glIn(d: ErpData, f: Record<string, string>, opts: { from?: string; to?: string } = {}) {
  const from = opts.from ?? f.from;
  const to = opts.to ?? f.to;
  return allGL(d).filter(
    (e) =>
      (!from || e.date >= from) &&
      (!to || e.date <= to) &&
      (!f.costCenter || f.costCenter === "all" || e.costCenter === f.costCenter),
  );
}

function sumBy(entries: GLEntry[]) {
  const m = new Map<string, number>();
  for (const e of entries) m.set(e.account, (m.get(e.account) ?? 0) + e.debit - e.credit);
  return m;
}

/** depth-first account list with indentation */
function accountTree(d: ErpData, roots: string[]) {
  const out: { a: Account; depth: number }[] = [];
  const walk = (id: string, depth: number) => {
    const a = d.erp.accounts.find((x) => x.id === id);
    if (!a) return;
    out.push({ a, depth });
    for (const c of d.erp.accounts
      .filter((x) => x.parent === id)
      .sort((p, q) => p.number.localeCompare(q.number)))
      walk(c.id, depth + 1);
  };
  roots.forEach((r) => walk(r, 0));
  return out;
}

function rollup(d: ErpData, net: Map<string, number>, id: string) {
  let s = 0;
  for (const a of descendants(d, id)) s += net.get(a) ?? 0;
  return s;
}

const fm = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");

/** party of each voucher (from the debtors/creditors line, or the delivery note) */
function voucherParties(d: ErpData) {
  const m = new Map<string, string>();
  for (const e of allGL(d))
    if (e.party && (e.account === "debtors" || e.account === "creditors") && e.voucherNo === e.againstVoucher)
      m.set(e.voucherNo, e.party);
  for (const dn of recs(d, "delivery-note")) if (dn.docstatus === 1) m.set(dn.name, dn.customer);
  for (const b of recs(d, "pos-invoice")) if (b.docstatus === 1) m.set(b.name, b.customer);
  return m;
}

function profit(d: ErpData, f: Record<string, string>, from: string, to: string) {
  const net = sumBy(glIn(d, f, { from, to }));
  const inc = -rollup(d, net, "income");
  const exp = rollup(d, net, "expenses");
  return { inc, exp, profit: inc - exp, net };
}

/* ---------- accounting ---------- */

const generalLedger: ReportDef = {
  key: "general-ledger",
  label: "General Ledger",
  module: "Accounting",
  roles: ["admin"],
  description: "Every posting, with running balance. Filter by account, party or document.",
  filters: ["from", "to", "account", "party", "voucherNo", "costCenter"],
  run: (d, f) => {
    const ids = f.account ? descendants(d, f.account) : null;
    const match = (e: GLEntry) =>
      (!ids || ids.has(e.account)) &&
      (!f.party || (e.party ?? "").toLowerCase().includes(f.party.toLowerCase())) &&
      (!f.voucherNo || e.voucherNo.toLowerCase().includes(f.voucherNo.toLowerCase()));
    const before = allGL(d).filter(
      (e) => e.date < f.from && match(e) && (f.costCenter === "all" || e.costCenter === f.costCenter),
    );
    let bal = before.reduce((s, e) => s + e.debit - e.credit, 0);
    const rows: Record<string, any>[] = [
      {
        date: f.from,
        account: "Opening",
        debit: Math.max(0, bal),
        credit: Math.max(0, -bal),
        balance: bal,
        _bold: true,
      },
    ];
    let dr = 0;
    let cr = 0;
    for (const e of glIn(d, f).filter(match)) {
      bal += e.debit - e.credit;
      dr += e.debit;
      cr += e.credit;
      rows.push({
        date: e.date,
        account: accountName(d, e.account),
        voucherType: e.voucherType,
        voucherNo: e.voucherNo,
        party: e.party ?? "",
        debit: e.debit,
        credit: e.credit,
        balance: round2(bal),
        remarks: e.remarks ?? "",
      });
    }
    rows.push(
      { account: "Total", debit: dr, credit: cr, _bold: true },
      { account: "Closing", debit: Math.max(0, bal), credit: Math.max(0, -bal), balance: bal, _bold: true },
    );
    return {
      columns: [
        { key: "date", label: "Date", type: "date" },
        { key: "account", label: "Account" },
        { key: "voucherType", label: "Voucher type" },
        { key: "voucherNo", label: "Voucher no." },
        { key: "party", label: "Party" },
        { key: "debit", label: "Debit", type: "money" },
        { key: "credit", label: "Credit", type: "money" },
        { key: "balance", label: "Balance (Dr − Cr)", type: "money" },
      ],
      rows: rows.length > 1502 ? [...rows.slice(0, 1), ...rows.slice(-1500)] : rows,
      summary: [
        { label: "Debit", value: fm(dr) },
        { label: "Credit", value: fm(cr) },
        { label: "Closing balance", value: fm(bal) },
      ],
      note:
        rows.length > 1502
          ? "Showing the latest 1,500 entries. Narrow the filters or download CSV."
          : undefined,
    };
  },
};

const trialBalance: ReportDef = {
  key: "trial-balance",
  label: "Trial Balance",
  module: "Accounting",
  roles: ["admin"],
  description: "Opening, period movement and closing balance of every account. Debits always equal credits.",
  filters: ["from", "to", "costCenter"],
  run: (d, f) => {
    const opening = sumBy(
      allGL(d).filter((e) => e.date < f.from && (f.costCenter === "all" || e.costCenter === f.costCenter)),
    );
    const period = glIn(d, f);
    const pd = new Map<string, number>();
    const pc = new Map<string, number>();
    for (const e of period) {
      pd.set(e.account, (pd.get(e.account) ?? 0) + e.debit);
      pc.set(e.account, (pc.get(e.account) ?? 0) + e.credit);
    }
    const tot = { od: 0, oc: 0, d: 0, c: 0, cd: 0, cc: 0 };
    const rows = accountTree(d, ["assets", "liabilities", "equity", "income", "expenses"])
      .map(({ a, depth }) => {
        const ids = descendants(d, a.id);
        let o = 0,
          dr = 0,
          cr = 0;
        for (const id of ids) {
          o += opening.get(id) ?? 0;
          dr += pd.get(id) ?? 0;
          cr += pc.get(id) ?? 0;
        }
        const close = o + dr - cr;
        if (!a.isGroup) {
          tot.od += Math.max(0, o);
          tot.oc += Math.max(0, -o);
          tot.d += dr;
          tot.c += cr;
          tot.cd += Math.max(0, close);
          tot.cc += Math.max(0, -close);
        }
        return {
          account: `${a.number} · ${a.name}`,
          _indent: depth,
          _bold: a.isGroup,
          openingDr: Math.max(0, o),
          openingCr: Math.max(0, -o),
          debit: dr,
          credit: cr,
          closingDr: Math.max(0, close),
          closingCr: Math.max(0, -close),
          _hide: !o && !dr && !cr,
        };
      })
      .filter((r) => !r._hide);
    rows.push({
      account: "Total",
      _bold: true,
      _indent: 0,
      openingDr: tot.od,
      openingCr: tot.oc,
      debit: tot.d,
      credit: tot.c,
      closingDr: tot.cd,
      closingCr: tot.cc,
      _hide: false,
    });
    const balanced = Math.abs(tot.cd - tot.cc) < 1;
    return {
      columns: [
        { key: "account", label: "Account", width: 320 },
        { key: "openingDr", label: "Opening Dr", type: "money" },
        { key: "openingCr", label: "Opening Cr", type: "money" },
        { key: "debit", label: "Debit", type: "money" },
        { key: "credit", label: "Credit", type: "money" },
        { key: "closingDr", label: "Closing Dr", type: "money" },
        { key: "closingCr", label: "Closing Cr", type: "money" },
      ],
      rows,
      summary: [
        { label: "Total debit (closing)", value: fm(tot.cd) },
        { label: "Total credit (closing)", value: fm(tot.cc) },
        {
          label: "Check",
          value: balanced ? "Balanced ✓" : "Out of balance",
          tone: balanced ? "good" : "danger",
        },
      ],
    };
  },
};

const trialBalanceParty: ReportDef = {
  key: "trial-balance-party",
  label: "Trial Balance for Party",
  module: "Accounting",
  roles: ["admin"],
  description: "Opening, invoiced, paid and closing balance for each customer or supplier.",
  filters: ["partyType", "from", "to"],
  run: (d, f) => {
    const acc = f.partyType === "Supplier" ? "creditors" : "debtors";
    const map = new Map<string, { party: string; opening: number; debit: number; credit: number }>();
    for (const e of allGL(d)) {
      if (e.account !== acc || !e.party || e.date > f.to) continue;
      const r = map.get(e.party) ?? { party: e.party, opening: 0, debit: 0, credit: 0 };
      if (e.date < f.from) r.opening += e.debit - e.credit;
      else {
        r.debit += e.debit;
        r.credit += e.credit;
      }
      map.set(e.party, r);
    }
    const rows = [...map.values()]
      .map((r) => {
        const close = r.opening + r.debit - r.credit;
        return {
          party: r.party,
          openingDr: Math.max(0, r.opening),
          openingCr: Math.max(0, -r.opening),
          debit: r.debit,
          credit: r.credit,
          closingDr: Math.max(0, close),
          closingCr: Math.max(0, -close),
          _close: close,
        };
      })
      .sort((a, b) => Math.abs(b._close) - Math.abs(a._close));
    const t = rows.reduce(
      (s, r) => ({
        debit: s.debit + r.debit,
        credit: s.credit + r.credit,
        cd: s.cd + r.closingDr,
        cc: s.cc + r.closingCr,
      }),
      { debit: 0, credit: 0, cd: 0, cc: 0 },
    );
    rows.push({
      party: "Total",
      openingDr: 0,
      openingCr: 0,
      debit: t.debit,
      credit: t.credit,
      closingDr: t.cd,
      closingCr: t.cc,
      _close: 0,
      ...{ _bold: true },
    } as any);
    return {
      columns: [
        { key: "party", label: f.partyType === "Supplier" ? "Supplier" : "Customer", width: 240 },
        { key: "openingDr", label: "Opening Dr", type: "money" },
        { key: "openingCr", label: "Opening Cr", type: "money" },
        { key: "debit", label: "Debit", type: "money" },
        { key: "credit", label: "Credit", type: "money" },
        { key: "closingDr", label: "Closing Dr", type: "money" },
        { key: "closingCr", label: "Closing Cr", type: "money" },
      ],
      rows,
      summary: [
        {
          label: f.partyType === "Supplier" ? "We owe (net)" : "Owed to us (net)",
          value: fm(f.partyType === "Supplier" ? t.cc - t.cd : t.cd - t.cc),
        },
        { label: "Parties", value: String(rows.length - 1) },
      ],
    };
  },
};

const profitAndLoss: ReportDef = {
  key: "profit-and-loss",
  label: "Profit and Loss",
  module: "Accounting",
  roles: ["admin", "executive"],
  description: "Income minus expenses, by month or quarter.",
  filters: ["from", "to", "periodicity", "costCenter"],
  run: (d, f) => {
    const ps = periods(f.from, f.to, f.periodicity);
    const nets = ps.map((p) => sumBy(glIn(d, f, { from: p.start, to: p.end })));
    const total = sumBy(glIn(d, f));
    const line = (a: Account, depth: number) => {
      const sign = isDebitNormal(a.rootType) ? 1 : -1;
      const row: Record<string, any> = { account: a.name, _indent: depth, _bold: a.isGroup };
      ps.forEach((p, i) => (row[p.key] = sign * rollup(d, nets[i], a.id)));
      row.total = sign * rollup(d, total, a.id);
      return row;
    };
    const rows: Record<string, any>[] = [];
    for (const root of ["income", "expenses"])
      for (const { a, depth } of accountTree(d, [root])) {
        const r = line(a, depth);
        if (r.total || a.isGroup) rows.push(r);
      }
    const np: Record<string, any> = { account: "Net profit / (loss)", _bold: true, _indent: 0 };
    ps.forEach((p, i) => (np[p.key] = -rollup(d, nets[i], "income") - rollup(d, nets[i], "expenses")));
    np.total = -rollup(d, total, "income") - rollup(d, total, "expenses");
    rows.push(np);
    const inc = -rollup(d, total, "income");
    const cogs = rollup(d, total, "direct-expenses");
    return {
      columns: [
        { key: "account", label: "Account", width: 280 },
        ...ps.map((p) => ({ key: p.key, label: p.label, type: "money" as const })),
        { key: "total", label: "Total", type: "money" },
      ],
      rows,
      chart: {
        kind: "bar",
        xKey: "period",
        money: true,
        series: [
          { key: "income", label: "Income", color: C.blue },
          { key: "expense", label: "Expenses", color: C.orange },
          { key: "profit", label: "Net profit", color: C.aqua },
        ],
        data: ps.map((p, i) => ({
          period: p.label,
          income: -rollup(d, nets[i], "income"),
          expense: rollup(d, nets[i], "expenses"),
          profit: -rollup(d, nets[i], "income") - rollup(d, nets[i], "expenses"),
        })),
      },
      summary: [
        { label: "Income", value: fm(inc) },
        { label: "Gross profit", value: fm(inc - cogs), tone: inc - cogs >= 0 ? "good" : "danger" },
        { label: "Net profit", value: fm(np.total), tone: np.total >= 0 ? "good" : "danger" },
        { label: "Net margin", value: inc ? `${((np.total / inc) * 100).toFixed(1)}%` : "—" },
      ],
    };
  },
};

function bsRows(d: ErpData, asOf: string, cc: string, withOpeningOn?: string) {
  const opening = new Set(
    recs(d, "journal-entry")
      .filter((j) => j.entryType === "Opening Entry" && j.docstatus === 1)
      .map((j) => j.name),
  );
  const net = sumBy(
    allGL(d).filter(
      (e) =>
        (e.date <= asOf || (e.date === withOpeningOn && opening.has(e.voucherNo))) &&
        (cc === "all" || e.costCenter === cc),
    ),
  );
  const out: Record<string, number> = {};
  for (const a of d.erp.accounts) out[a.id] = rollup(d, net, a.id);
  return out;
}

const balanceSheet: ReportDef = {
  key: "balance-sheet",
  label: "Balance Sheet",
  module: "Accounting",
  roles: ["admin", "executive"],
  description: "What the business owns and owes on a date, compared with the start of the year.",
  filters: ["asOf"],
  run: (d, f) => {
    const now = bsRows(d, f.asOf, "all");
    const start = isoDate(new Date(new Date(FY_START + "T00:00:00").getTime() - 86400000));
    const then = bsRows(d, FY_START, "all");
    const rows: Record<string, any>[] = [];
    for (const root of ["assets", "liabilities", "equity"]) {
      for (const { a, depth } of accountTree(d, [root])) {
        const sign = a.rootType === "Asset" ? 1 : -1;
        const v1 = sign * now[a.id];
        const v0 = sign * then[a.id];
        if (!v1 && !v0 && !a.isGroup) continue;
        rows.push({ account: a.name, _indent: depth, _bold: a.isGroup, current: v1, opening: v0 });
      }
      if (root === "equity") {
        const p1 = -(now.income + now.expenses);
        const p0 = -(then.income + then.expenses);
        rows.push({ account: "Profit for the year (not yet closed)", _indent: 1, current: p1, opening: p0 });
        rows.push({
          account: "Total liabilities and equity",
          _bold: true,
          _indent: 0,
          current: -(now.liabilities + now.equity) + p1,
          opening: -(then.liabilities + then.equity) + p0,
        });
      }
    }
    const assets = now.assets;
    const le = -(now.liabilities + now.equity + now.income + now.expenses);
    const ok = Math.abs(assets - le) < 1;
    void start;
    return {
      columns: [
        { key: "account", label: "Account", width: 320 },
        { key: "current", label: `As of ${f.asOf}`, type: "money" },
        { key: "opening", label: `Opening ${FY_START}`, type: "money" },
      ],
      rows,
      summary: [
        { label: "Total assets", value: fm(assets) },
        { label: "Liabilities + equity", value: fm(le) },
        { label: "Check", value: ok ? "Balanced ✓" : "Out of balance", tone: ok ? "good" : "danger" },
      ],
    };
  },
};

const cashFlow: ReportDef = {
  key: "cash-flow",
  label: "Cash Flow",
  module: "Accounting",
  roles: ["admin", "executive"],
  description: "Where cash came from and went, using the indirect method.",
  filters: ["from", "to", "periodicity"],
  run: (d, f) => {
    const ps = periods(f.from, f.to, f.periodicity);
    const lines: [string, (a: Record<string, number>, b: Record<string, number>) => number, string][] = [
      ["Net profit", (a, b) => -(b.income + b.expenses) + (a.income + a.expenses), "Operating"],
      ["Add: depreciation", (a, b) => -(b["acc-dep"] - a["acc-dep"]), "Operating"],
      ["(Increase) / decrease in debtors", (a, b) => -(b.debtors - a.debtors), "Operating"],
      ["(Increase) / decrease in stock", (a, b) => -(b["stock-assets"] - a["stock-assets"]), "Operating"],
      ["(Increase) / decrease in tax credit", (a, b) => -(b["tax-assets"] - a["tax-assets"]), "Operating"],
      [
        "Increase / (decrease) in creditors and taxes",
        (a, b) => -(b["current-liabilities"] - a["current-liabilities"]),
        "Operating",
      ],
      [
        "Purchase of fixed assets",
        (a, b) => -(b.equipment + b.vehicles - (a.equipment + a.vehicles)),
        "Investing",
      ],
      ["Loans taken / (repaid)", (a, b) => -(b.loans - a.loans), "Financing"],
      ["Capital introduced / (withdrawn)", (a, b) => -(b.equity - a.equity), "Financing"],
    ];
    const dayBefore = (x: string) => isoDate(new Date(new Date(x + "T00:00:00").getTime() - 86400000));
    const snaps = ps.map((p) => ({
      a: bsRows(d, dayBefore(p.start), "all", p.start),
      b: bsRows(d, p.end, "all"),
    }));
    const tot = { a: bsRows(d, dayBefore(f.from), "all", f.from), b: bsRows(d, f.to, "all") };
    const rows: Record<string, any>[] = [];
    for (const sec of ["Operating", "Investing", "Financing"]) {
      rows.push({ line: `${sec} activities`, _bold: true, _indent: 0 });
      const secTotal: Record<string, any> = {
        line: `Net cash from ${sec.toLowerCase()} activities`,
        _bold: true,
        _indent: 1,
      };
      for (const [label, fn, s] of lines.filter((l) => l[2] === sec)) {
        const r: Record<string, any> = { line: label, _indent: 1 };
        ps.forEach((p, i) => {
          r[p.key] = fn(snaps[i].a, snaps[i].b);
          secTotal[p.key] = (secTotal[p.key] ?? 0) + r[p.key];
        });
        r.total = fn(tot.a, tot.b);
        secTotal.total = (secTotal.total ?? 0) + r.total;
        void s;
        rows.push(r);
      }
      rows.push(secTotal);
    }
    const cash = (x: Record<string, number>) => x.cash + x["bank-accounts"];
    const netRow: Record<string, any> = { line: "Net change in cash and bank", _bold: true, _indent: 0 };
    const openRow: Record<string, any> = { line: "Cash and bank at start", _indent: 0 };
    const closeRow: Record<string, any> = { line: "Cash and bank at end", _bold: true, _indent: 0 };
    ps.forEach((p, i) => {
      netRow[p.key] = cash(snaps[i].b) - cash(snaps[i].a);
      openRow[p.key] = cash(snaps[i].a);
      closeRow[p.key] = cash(snaps[i].b);
    });
    netRow.total = cash(tot.b) - cash(tot.a);
    openRow.total = cash(tot.a);
    closeRow.total = cash(tot.b);
    rows.push(netRow, openRow, closeRow);
    return {
      columns: [
        { key: "line", label: "", width: 320 },
        ...ps.map((p) => ({ key: p.key, label: p.label, type: "money" as const })),
        { key: "total", label: "Total", type: "money" },
      ],
      rows,
      chart: {
        kind: "line",
        xKey: "period",
        money: true,
        series: [{ key: "close", label: "Cash and bank", color: C.blue }],
        data: ps.map((p, i) => ({ period: p.label, close: cash(snaps[i].b) })),
      },
      summary: [
        { label: "Cash and bank now", value: fm(cash(tot.b)) },
        { label: "Change in period", value: fm(netRow.total), tone: netRow.total >= 0 ? "good" : "warn" },
      ],
    };
  },
};

const SECTIONS: [string, string][] = [
  [CC.grocery, "Grocery"],
  [CC["bright-idea"], "Bright Idea"],
  [CC["raw-material"], "Raw Material"],
  [CC.general, "Common"],
];

const consolidated: ReportDef = {
  key: "consolidated",
  label: "Consolidated Financial Statement",
  module: "Accounting",
  roles: ["admin", "executive"],
  description: "Profit and loss of all three sections side by side, with the company total.",
  filters: ["from", "to"],
  run: (d, f) => {
    const per = SECTIONS.map(([cc]) => sumBy(glIn(d, { ...f, costCenter: cc })));
    const all = sumBy(glIn(d, { ...f, costCenter: "all" }));
    const rows: Record<string, any>[] = [];
    for (const root of ["income", "expenses"])
      for (const { a, depth } of accountTree(d, [root])) {
        const sign = isDebitNormal(a.rootType) ? 1 : -1;
        const r: Record<string, any> = {
          account: a.name,
          _indent: depth,
          _bold: a.isGroup,
          total: sign * rollup(d, all, a.id),
        };
        SECTIONS.forEach(([cc], i) => (r[cc] = sign * rollup(d, per[i], a.id)));
        if (r.total || a.isGroup) rows.push(r);
      }
    const np: Record<string, any> = {
      account: "Net profit / (loss)",
      _bold: true,
      _indent: 0,
      total: -rollup(d, all, "income") - rollup(d, all, "expenses"),
    };
    SECTIONS.forEach(([cc], i) => (np[cc] = -rollup(d, per[i], "income") - rollup(d, per[i], "expenses")));
    rows.push(np);
    const bs = bsRows(d, f.to, "all");
    return {
      columns: [
        { key: "account", label: "Account", width: 260 },
        ...SECTIONS.map(([cc, l]) => ({ key: cc, label: l, type: "money" as const })),
        { key: "total", label: "Company", type: "money" },
      ],
      rows,
      chart: {
        kind: "bar",
        xKey: "section",
        money: true,
        series: [
          { key: "income", label: "Income", color: C.blue },
          { key: "profit", label: "Net profit", color: C.aqua },
        ],
        data: SECTIONS.map(([cc, l], i) => ({
          section: l,
          income: -rollup(d, per[i], "income"),
          profit: -rollup(d, per[i], "income") - rollup(d, per[i], "expenses"),
        })),
      },
      summary: [
        { label: "Company net profit", value: fm(np.total), tone: np.total >= 0 ? "good" : "danger" },
        { label: "Total assets", value: fm(bs.assets) },
        { label: "Total liabilities", value: fm(-bs.liabilities) },
        { label: "Equity incl. profit", value: fm(-(bs.equity + bs.income + bs.expenses)) },
      ],
      note: "Common = rent, salaries, interest and other costs not booked to one section.",
    };
  },
};

const profitability: ReportDef = {
  key: "profitability",
  label: "Profitability Analysis",
  module: "Accounting",
  roles: ["admin", "executive"],
  description: "Revenue, cost of goods and gross margin by section, store or customer.",
  filters: ["from", "to", "groupBy"],
  groupByOptions: ["Section", "Store", "Customer"],
  run: (d, f) => {
    const g = glIn(d, { ...f, costCenter: "all" });
    const rows: Record<string, any>[] = [];
    if (f.groupBy === "Store") {
      // counter bills belong to the store whose till took them; transfer losses to the store they were going to
      const storeOfProfile = new Map(
        recs(d, "pos-profile").map((p) => [p.name, p.storeId as string | undefined]),
      );
      const storeName = new Map(recs(d, "store").map((s) => [s.id, s.storeName as string]));
      const owner = new Map<string, string>();
      for (const b of recs(d, "pos-invoice")) {
        const sid = storeOfProfile.get(b.posProfile);
        if (sid) owner.set(b.name, storeName.get(sid) ?? sid);
      }
      for (const t of recs(d, "store-transfer")) owner.set(t.name, t.storeName);
      const m = new Map<string, { revenue: number; cogs: number; loss: number }>();
      for (const e of g) {
        const isSale = e.account.startsWith("sales-");
        if (!isSale && e.account !== "cogs" && e.account !== "stock-adj") continue;
        const who = owner.get(e.voucherNo) ?? "Warehouse & wholesale";
        const r = m.get(who) ?? { revenue: 0, cogs: 0, loss: 0 };
        if (isSale) r.revenue += e.credit - e.debit;
        else if (e.account === "cogs") r.cogs += e.debit - e.credit;
        else if (owner.has(e.voucherNo)) r.loss += e.debit - e.credit;
        else r.cogs += e.debit - e.credit;
        m.set(who, r);
      }
      for (const [name, r] of m)
        rows.push({
          name,
          revenue: r.revenue,
          cogs: r.cogs,
          gross: r.revenue - r.cogs,
          margin: r.revenue ? ((r.revenue - r.cogs) / r.revenue) * 100 : 0,
          indirect: r.loss,
          net: r.revenue - r.cogs - r.loss,
        });
      rows.sort((a, b) =>
        a.name === "Warehouse & wholesale"
          ? 1
          : b.name === "Warehouse & wholesale"
            ? -1
            : b.revenue - a.revenue,
      );
    } else if (f.groupBy === "Customer") {
      const vp = voucherParties(d);
      const m = new Map<string, { revenue: number; cogs: number }>();
      for (const e of g) {
        const p = vp.get(e.voucherNo);
        if (!p) continue;
        const isSale = e.account.startsWith("sales-");
        if (!isSale && e.account !== "cogs") continue;
        const r = m.get(p) ?? { revenue: 0, cogs: 0 };
        if (isSale) r.revenue += e.credit - e.debit;
        else r.cogs += e.debit - e.credit;
        m.set(p, r);
      }
      for (const [p, r] of m)
        rows.push({
          name: p,
          revenue: r.revenue,
          cogs: r.cogs,
          gross: r.revenue - r.cogs,
          margin: r.revenue ? ((r.revenue - r.cogs) / r.revenue) * 100 : 0,
        });
      rows.sort((a, b) => b.gross - a.gross);
    } else {
      for (const [cc, l] of SECTIONS) {
        const x = sumBy(g.filter((e) => e.costCenter === cc));
        const revenue = -rollup(d, x, "income");
        const cogs = rollup(d, x, "direct-expenses");
        const indirect = rollup(d, x, "indirect-expenses");
        rows.push({
          name: l,
          revenue,
          cogs,
          gross: revenue - cogs,
          margin: revenue ? ((revenue - cogs) / revenue) * 100 : 0,
          indirect,
          net: revenue - cogs - indirect,
        });
      }
    }
    const t = rows.reduce(
      (s, r) => ({
        revenue: s.revenue + r.revenue,
        cogs: s.cogs + r.cogs,
        indirect: s.indirect + (r.indirect ?? 0),
      }),
      { revenue: 0, cogs: 0, indirect: 0 },
    );
    rows.push({
      name: "Total",
      _bold: true,
      revenue: t.revenue,
      cogs: t.cogs,
      gross: t.revenue - t.cogs,
      margin: t.revenue ? ((t.revenue - t.cogs) / t.revenue) * 100 : 0,
      indirect: t.indirect,
      net: t.revenue - t.cogs - t.indirect,
    });
    const isCust = f.groupBy === "Customer";
    return {
      columns: [
        { key: "name", label: isCust ? "Customer" : f.groupBy === "Store" ? "Store" : "Section", width: 220 },
        { key: "revenue", label: "Revenue", type: "money" },
        { key: "cogs", label: "Cost of goods", type: "money" },
        { key: "gross", label: "Gross profit", type: "money" },
        { key: "margin", label: "Gross margin", type: "percent" },
        ...(isCust
          ? []
          : [
              {
                key: "indirect",
                label: f.groupBy === "Store" ? "Lost in transit" : "Other expenses",
                type: "money" as const,
              },
              { key: "net", label: "Net profit", type: "money" as const },
            ]),
      ],
      rows,
      chart: {
        kind: "bar",
        xKey: "name",
        money: true,
        series: [
          { key: "revenue", label: "Revenue", color: C.blue },
          { key: "gross", label: "Gross profit", color: C.aqua },
        ],
        data: rows.filter((r) => !r._bold).slice(0, 10),
      },
      summary: [
        { label: "Revenue", value: fm(t.revenue) },
        { label: "Gross profit", value: fm(t.revenue - t.cogs) },
        {
          label: "Gross margin",
          value: t.revenue ? `${(((t.revenue - t.cogs) / t.revenue) * 100).toFixed(1)}%` : "—",
        },
      ],
    };
  },
};

function ageing(d: ErpData, pt: "Customer" | "Supplier", f: Record<string, string>): ReportResult {
  const asOf = f.asOf || todayIso();
  const list = outstanding(d, pt, asOf).filter(
    (o) => o.outstanding > 0.5 && (!f.party || o.party.toLowerCase().includes(f.party.toLowerCase())),
  );
  const age = (date: string) =>
    Math.max(0, Math.round((new Date(asOf).getTime() - new Date(date).getTime()) / 86400000));
  const bucket = (a: number) => (a <= 30 ? "b0" : a <= 60 ? "b1" : a <= 90 ? "b2" : "b3");
  const totals = { b0: 0, b1: 0, b2: 0, b3: 0 };
  let rows: Record<string, any>[];
  if (f.groupBy === "Party") {
    const m = new Map<string, Record<string, any>>();
    for (const o of list) {
      const r = m.get(o.party) ?? { party: o.party, invoices: 0, outstanding: 0, b0: 0, b1: 0, b2: 0, b3: 0 };
      r.invoices++;
      r.outstanding += o.outstanding;
      r[bucket(age(o.date))] += o.outstanding;
      m.set(o.party, r);
    }
    rows = [...m.values()].sort((a, b) => b.outstanding - a.outstanding);
  } else {
    rows = list
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((o) => {
        const a = age(o.date);
        return {
          date: o.date,
          party: o.party,
          voucherNo: o.voucherNo,
          voucherType: o.voucherType,
          invoiced: o.amount,
          paid: o.paid,
          outstanding: o.outstanding,
          age: a,
          b0: 0,
          b1: 0,
          b2: 0,
          b3: 0,
          [bucket(a)]: o.outstanding,
        };
      });
  }
  for (const r of rows) for (const k of ["b0", "b1", "b2", "b3"] as const) totals[k] += r[k];
  const total = totals.b0 + totals.b1 + totals.b2 + totals.b3;
  const grouped = f.groupBy === "Party";
  rows.push({ party: "Total", _bold: true, outstanding: total, ...totals });
  return {
    columns: grouped
      ? [
          { key: "party", label: pt, width: 240 },
          { key: "invoices", label: "Invoices", type: "number" },
          { key: "outstanding", label: "Outstanding", type: "money" },
          { key: "b0", label: "0–30 days", type: "money" },
          { key: "b1", label: "31–60", type: "money" },
          { key: "b2", label: "61–90", type: "money" },
          { key: "b3", label: "90+", type: "money" },
        ]
      : [
          { key: "date", label: "Date", type: "date" },
          { key: "party", label: pt },
          { key: "voucherNo", label: "Invoice" },
          { key: "invoiced", label: "Invoiced", type: "money" },
          { key: "paid", label: "Paid", type: "money" },
          { key: "outstanding", label: "Outstanding", type: "money" },
          { key: "age", label: "Age (days)", type: "number" },
          { key: "b0", label: "0–30", type: "money" },
          { key: "b1", label: "31–60", type: "money" },
          { key: "b2", label: "61–90", type: "money" },
          { key: "b3", label: "90+", type: "money" },
        ],
    rows,
    chart: {
      kind: "bar",
      xKey: "bucket",
      money: true,
      series: [{ key: "amount", label: "Outstanding", color: pt === "Customer" ? C.blue : C.orange }],
      data: [
        ["0–30 days", totals.b0],
        ["31–60 days", totals.b1],
        ["61–90 days", totals.b2],
        ["90+ days", totals.b3],
      ].map(([bucket, amount]) => ({ bucket, amount })),
    },
    summary: [
      { label: "Total outstanding", value: fm(total) },
      {
        label: "Over 60 days",
        value: fm(totals.b2 + totals.b3),
        tone: totals.b2 + totals.b3 > 0 ? "warn" : "good",
      },
      { label: grouped ? "Parties" : "Open invoices", value: String(rows.length - 1) },
    ],
  };
}

const accountsReceivable: ReportDef = {
  key: "accounts-receivable",
  label: "Accounts Receivable",
  module: "Accounting",
  roles: ["admin", "executive"],
  description: "Who owes you money, and how old each invoice is.",
  filters: ["asOf", "party", "groupBy"],
  groupByOptions: ["Invoice", "Party"],
  run: (d, f) => ageing(d, "Customer", f),
};

const accountsPayable: ReportDef = {
  key: "accounts-payable",
  label: "Accounts Payable",
  module: "Accounting",
  roles: ["admin", "executive"],
  description: "What you owe suppliers, and how long it has been due.",
  filters: ["asOf", "party", "groupBy"],
  groupByOptions: ["Invoice", "Party"],
  run: (d, f) => ageing(d, "Supplier", f),
};

const gstSummary: ReportDef = {
  key: "gst-summary",
  label: "GST Summary",
  module: "Accounting",
  roles: ["admin", "executive"],
  description:
    "Output tax collected on sales, input tax paid on purchases, and the net GST payable each month.",
  filters: ["from", "to"],
  run: (d, f) => {
    const ps = periods(f.from, f.to, "Monthly");
    const rows = ps.map((p) => {
      const g = glIn(d, { ...f, costCenter: "all" }, { from: p.start, to: p.end });
      const s = (acc: string) =>
        g.filter((e) => e.account === acc).reduce((x, e) => x + e.credit - e.debit, 0);
      const outC = s("out-cgst"),
        outS = s("out-sgst"),
        inC = -s("in-cgst"),
        inS = -s("in-sgst");
      return {
        period: p.label,
        outCgst: outC,
        outSgst: outS,
        inCgst: inC,
        inSgst: inS,
        net: outC + outS - inC - inS,
      };
    });
    const t = rows.reduce(
      (a, r) => ({
        outCgst: a.outCgst + r.outCgst,
        outSgst: a.outSgst + r.outSgst,
        inCgst: a.inCgst + r.inCgst,
        inSgst: a.inSgst + r.inSgst,
        net: a.net + r.net,
      }),
      { outCgst: 0, outSgst: 0, inCgst: 0, inSgst: 0, net: 0 },
    );
    return {
      columns: [
        { key: "period", label: "Month" },
        { key: "outCgst", label: "Output CGST", type: "money" },
        { key: "outSgst", label: "Output SGST", type: "money" },
        { key: "inCgst", label: "Input CGST", type: "money" },
        { key: "inSgst", label: "Input SGST", type: "money" },
        { key: "net", label: "Net payable", type: "money" },
      ],
      rows: [...rows, { period: "Total", _bold: true, ...t }],
      chart: {
        kind: "bar",
        xKey: "period",
        money: true,
        series: [
          { key: "out", label: "Output tax", color: C.blue },
          { key: "in", label: "Input tax credit", color: C.orange },
        ],
        data: rows.map((r) => ({ period: r.period, out: r.outCgst + r.outSgst, in: r.inCgst + r.inSgst })),
      },
      summary: [
        { label: "Output tax", value: fm(t.outCgst + t.outSgst) },
        { label: "Input tax credit", value: fm(t.inCgst + t.inSgst) },
        {
          label: t.net >= 0 ? "Net GST payable" : "Net GST credit",
          value: fm(Math.abs(t.net)),
          tone: t.net > 0 ? "warn" : "good",
        },
      ],
      note: "Older sales recorded before GST invoicing was added carry no tax lines.",
    };
  },
};

const budgetVariance: ReportDef = {
  key: "budget-variance",
  label: "Budget vs Actual",
  module: "Accounting",
  roles: ["admin", "executive"],
  description: "Spending so far this year against each budget line.",
  filters: ["costCenter"],
  run: (d, f) => {
    const elapsed = Math.min(
      1,
      (today().getTime() - new Date(FY_START + "T00:00:00").getTime()) / (365 * 86400000),
    );
    const rows: Record<string, any>[] = [];
    for (const b of recs(d, "budget")) {
      if (f.costCenter !== "all" && b.costCenter !== f.costCenter) continue;
      for (const l of b.rows ?? []) {
        const net = sumBy(
          glIn(
            d,
            { costCenter: b.costCenter === CC.general ? "all" : b.costCenter },
            { from: FY_START, to: todayIso() },
          ),
        );
        const actual = rollup(d, net, l.account);
        const toDate = l.amount * elapsed;
        rows.push({
          budget: b.name,
          account: accountName(d, l.account),
          action: b.action,
          annual: l.amount,
          toDate,
          actual,
          variance: toDate - actual,
          used: l.amount ? (actual / l.amount) * 100 : 0,
        });
      }
    }
    const over = rows.filter((r) => r.actual > r.toDate).length;
    return {
      columns: [
        { key: "budget", label: "Budget", width: 220 },
        { key: "account", label: "Account" },
        { key: "annual", label: "Annual budget", type: "money" },
        { key: "toDate", label: "Budget to date", type: "money" },
        { key: "actual", label: "Actual", type: "money" },
        { key: "variance", label: "Under / (over)", type: "money" },
        { key: "used", label: "% of annual used", type: "percent" },
        { key: "action", label: "If exceeded" },
      ],
      rows,
      chart: {
        kind: "bar",
        xKey: "account",
        money: true,
        series: [
          { key: "toDate", label: "Budget to date", color: C.blue },
          { key: "actual", label: "Actual", color: C.orange },
        ],
        data: rows.slice(0, 10),
      },
      summary: [
        { label: "Year elapsed", value: `${Math.round(elapsed * 100)}%` },
        { label: "Lines over budget", value: String(over), tone: over ? "danger" : "good" },
      ],
    };
  },
};

/* ---------- stock ---------- */

const groupOk = (d: ErpData, code: string, group?: string) => {
  if (!group) return true;
  const it = item(d, code);
  if (!it) return false;
  let g: string | undefined = it.itemGroup;
  while (g) {
    if (g === group) return true;
    g = getRec(d, "item-group", g)?.parent;
  }
  return false;
};

const stockBalance: ReportDef = {
  key: "stock-balance",
  label: "Stock Balance",
  module: "Stock",
  roles: ["admin", "rep", "executive"],
  description: "Opening, in, out and closing quantity and value for every item and warehouse.",
  filters: ["from", "to", "warehouse", "itemGroup"],
  run: (d, f) => {
    const m = new Map<string, Record<string, any>>();
    for (const e of d.erp.sle) {
      if (e.date > f.to) continue;
      if (f.warehouse && e.warehouse !== f.warehouse) continue;
      if (!groupOk(d, e.itemCode, f.itemGroup)) continue;
      const k = e.itemCode + "|" + e.warehouse;
      const r = m.get(k) ?? { itemCode: e.itemCode, warehouse: e.warehouse, opening: 0, inQty: 0, outQty: 0 };
      if (e.date < f.from) r.opening += e.qty;
      else if (e.qty > 0) r.inQty += e.qty;
      else r.outQty -= e.qty;
      m.set(k, r);
    }
    const rows = [...m.values()]
      .map((r) => {
        const it = item(d, r.itemCode)!;
        const bal = r.opening + r.inQty - r.outQty;
        return {
          ...r,
          itemName: it.itemName,
          itemGroup: it.itemGroup,
          warehouse: whName(d, r.warehouse),
          uom: it.uom,
          balance: bal,
          rate: it.valuationRate,
          value: bal * it.valuationRate,
          _low: bal <= (it.reorderLevel ?? 0),
        } as Record<string, any>;
      })
      .filter((r) => r.opening || r.inQty || r.outQty || r.balance)
      .sort((a, b) => b.value - a.value);
    const t = rows.reduce((s, r) => s + r.value, 0);
    const byWh = new Map<string, number>();
    for (const r of rows) byWh.set(r.warehouse, (byWh.get(r.warehouse) ?? 0) + r.value);
    rows.push({ itemCode: "Total", _bold: true, value: t } as any);
    return {
      columns: [
        { key: "itemCode", label: "Item" },
        { key: "itemName", label: "Item name", width: 200 },
        { key: "warehouse", label: "Warehouse" },
        { key: "opening", label: "Opening", type: "number" },
        { key: "inQty", label: "In", type: "number" },
        { key: "outQty", label: "Out", type: "number" },
        { key: "balance", label: "Balance", type: "number" },
        { key: "uom", label: "Unit" },
        { key: "rate", label: "Valuation rate", type: "money" },
        { key: "value", label: "Value", type: "money" },
      ],
      rows,
      chart: {
        kind: "bar",
        xKey: "warehouse",
        money: true,
        series: [{ key: "value", label: "Stock value", color: C.blue }],
        data: [...byWh.entries()].map(([warehouse, value]) => ({ warehouse, value })),
      },
      summary: [
        { label: "Stock value", value: fm(t) },
        { label: "Item-warehouse lines", value: String(rows.length - 1) },
        { label: "At or below re-order", value: String(rows.filter((r) => r._low).length), tone: "warn" },
      ],
    };
  },
};

const stockLedger: ReportDef = {
  key: "stock-ledger",
  label: "Stock Ledger",
  module: "Stock",
  roles: ["admin", "rep"],
  description: "Every stock movement in date order, with the running balance.",
  filters: ["from", "to", "item", "warehouse", "voucherNo"],
  run: (d, f) => {
    const run = new Map<string, number>();
    const rows: Record<string, any>[] = [];
    const sorted = [...d.erp.sle].sort((a, b) => a.date.localeCompare(b.date));
    for (const e of sorted) {
      const k = e.itemCode + "|" + e.warehouse;
      const bal = (run.get(k) ?? 0) + e.qty;
      run.set(k, bal);
      if (e.date < f.from || e.date > f.to) continue;
      if (f.item && e.itemCode !== f.item) continue;
      if (f.warehouse && e.warehouse !== f.warehouse) continue;
      if (f.voucherNo && !e.voucherNo.toLowerCase().includes(f.voucherNo.toLowerCase())) continue;
      const it = item(d, e.itemCode);
      rows.push({
        date: e.date,
        itemCode: e.itemCode,
        itemName: it?.itemName,
        warehouse: whName(d, e.warehouse),
        voucherType: e.voucherType,
        voucherNo: e.voucherNo,
        inQty: e.qty > 0 ? e.qty : 0,
        outQty: e.qty < 0 ? -e.qty : 0,
        balance: bal,
        rate: e.rate,
        valueChange: e.qty * e.rate,
        batchNo: e.batchNo ?? "",
      });
    }
    rows.reverse();
    return {
      columns: [
        { key: "date", label: "Date", type: "date" },
        { key: "itemCode", label: "Item" },
        { key: "itemName", label: "Item name", width: 180 },
        { key: "warehouse", label: "Warehouse" },
        { key: "voucherType", label: "Voucher type" },
        { key: "voucherNo", label: "Voucher" },
        { key: "inQty", label: "In", type: "number" },
        { key: "outQty", label: "Out", type: "number" },
        { key: "balance", label: "Balance qty", type: "number" },
        { key: "rate", label: "Rate", type: "money" },
        { key: "valueChange", label: "Value change", type: "money" },
        { key: "batchNo", label: "Batch" },
      ],
      rows: rows.slice(0, 1500),
      summary: [
        { label: "Movements", value: String(rows.length) },
        { label: "Qty in", value: rows.reduce((s, r) => s + r.inQty, 0).toLocaleString("en-IN") },
        { label: "Qty out", value: rows.reduce((s, r) => s + r.outQty, 0).toLocaleString("en-IN") },
      ],
      note: rows.length > 1500 ? "Showing the latest 1,500 movements." : undefined,
    };
  },
};

const projectedQty: ReportDef = {
  key: "stock-projected-qty",
  label: "Stock Projected Qty",
  module: "Stock",
  roles: ["admin", "rep"],
  description:
    "What you'll have once open orders arrive and pending deliveries leave, against re-order levels.",
  filters: ["warehouse", "itemGroup"],
  run: (d, f) => {
    const bins = stockBins(d);
    const ordered = new Map<string, number>();
    for (const po of d.purchaseOrders) {
      if (!["draft", "sent", "partial"].includes(po.status)) continue;
      for (const l of po.lines) {
        const it = itemByRef(d, l.refId);
        if (it) ordered.set(it.name, (ordered.get(it.name) ?? 0) + Math.max(0, l.qty - l.receivedQty));
      }
    }
    const requested = new Map<string, number>();
    for (const mr of recs(d, "material-request"))
      if (mr.docstatus === 1 && mr.status === "Pending" && mr.requestType === "Purchase")
        for (const r of mr.rows ?? []) requested.set(r.itemCode, (requested.get(r.itemCode) ?? 0) + r.qty);
    const reserved = new Map<string, number>();
    for (const dt of ["delivery-note", "sales-invoice"])
      for (const x of recs(d, dt))
        if (x.docstatus === 0 && (dt === "delivery-note" || x.updateStock))
          for (const r of x.rows ?? [])
            reserved.set(r.itemCode, (reserved.get(r.itemCode) ?? 0) + (Number(r.qty) || 0));
    const rows = recs(d, "item")
      .filter((it) => !it.disabled && groupOk(d, it.name, f.itemGroup))
      .map((it) => {
        const actual = bins
          .filter((b) => b.itemCode === it.name && (!f.warehouse || b.warehouse === f.warehouse))
          .reduce((s, b) => s + b.qty, 0);
        const o = ordered.get(it.name) ?? 0;
        const rq = requested.get(it.name) ?? 0;
        const rs = reserved.get(it.name) ?? 0;
        const projected = actual + o + rq - rs;
        return {
          itemCode: it.name,
          itemName: it.itemName,
          uom: it.uom,
          actual,
          ordered: o,
          requested: rq,
          reserved: rs,
          projected,
          reorder: it.reorderLevel ?? 0,
          shortage: Math.max(0, (it.reorderLevel ?? 0) - projected),
        };
      })
      .sort((a, b) => b.shortage - a.shortage || a.projected - b.projected);
    return {
      columns: [
        { key: "itemCode", label: "Item" },
        { key: "itemName", label: "Item name", width: 200 },
        { key: "actual", label: "Actual", type: "number" },
        { key: "ordered", label: "On order", type: "number" },
        { key: "requested", label: "Requested", type: "number" },
        { key: "reserved", label: "Reserved", type: "number" },
        { key: "projected", label: "Projected", type: "number" },
        { key: "reorder", label: "Re-order level", type: "number" },
        { key: "shortage", label: "Shortage", type: "number" },
        { key: "uom", label: "Unit" },
      ],
      rows,
      summary: [
        { label: "Items short", value: String(rows.filter((r) => r.shortage > 0).length), tone: "warn" },
        { label: "Items on order", value: String(rows.filter((r) => r.ordered > 0).length) },
      ],
      note: "On order = open purchase orders. Requested = pending purchase requests. Reserved = draft delivery notes and invoices.",
    };
  },
};

const stockAgeing: ReportDef = {
  key: "stock-ageing",
  label: "Stock Ageing",
  module: "Stock",
  roles: ["admin", "rep", "executive"],
  description: "How long stock has been sitting, oldest first in, oldest first out.",
  filters: ["asOf", "warehouse", "itemGroup"],
  run: (d, f) => {
    const asOf = f.asOf || todayIso();
    const q = new Map<string, { date: string; qty: number }[]>();
    for (const e of [...d.erp.sle]
      .filter((x) => x.date <= asOf && (!f.warehouse || x.warehouse === f.warehouse))
      .sort((a, b) => a.date.localeCompare(b.date) || b.qty - a.qty)) {
      const k = e.itemCode;
      const list = q.get(k) ?? [];
      q.set(k, list);
      if (e.qty > 0) list.push({ date: e.date, qty: e.qty });
      else {
        let need = -e.qty;
        while (need > 0 && list.length) {
          const t = Math.min(need, list[0].qty);
          list[0].qty -= t;
          need -= t;
          if (!list[0].qty) list.shift();
        }
      }
    }
    const age = (date: string) =>
      Math.round((new Date(asOf).getTime() - new Date(date).getTime()) / 86400000);
    const rows: Record<string, any>[] = [];
    for (const [code, list] of q) {
      if (!groupOk(d, code, f.itemGroup)) continue;
      const qty = list.reduce((s, x) => s + x.qty, 0);
      if (!qty) continue;
      const it = item(d, code)!;
      const b = [0, 0, 0, 0];
      let ageSum = 0;
      for (const x of list) {
        const a = age(x.date);
        ageSum += a * x.qty;
        b[a <= 30 ? 0 : a <= 60 ? 1 : a <= 90 ? 2 : 3] += x.qty;
      }
      rows.push({
        itemCode: code,
        itemName: it.itemName,
        itemGroup: it.itemGroup,
        qty,
        value: qty * it.valuationRate,
        avgAge: Math.round(ageSum / qty),
        oldest: age(list[0].date),
        b0: b[0],
        b1: b[1],
        b2: b[2],
        b3: b[3],
      });
    }
    rows.sort((a, b) => b.avgAge - a.avgAge);
    const val = (k: "b0" | "b1" | "b2" | "b3") =>
      rows.reduce((s, r) => s + r[k] * item(d, r.itemCode)!.valuationRate, 0);
    return {
      columns: [
        { key: "itemCode", label: "Item" },
        { key: "itemName", label: "Item name", width: 200 },
        { key: "itemGroup", label: "Group" },
        { key: "qty", label: "Qty", type: "number" },
        { key: "value", label: "Value", type: "money" },
        { key: "avgAge", label: "Average age (days)", type: "number" },
        { key: "oldest", label: "Oldest (days)", type: "number" },
        { key: "b0", label: "0–30", type: "number" },
        { key: "b1", label: "31–60", type: "number" },
        { key: "b2", label: "61–90", type: "number" },
        { key: "b3", label: "90+", type: "number" },
      ],
      rows,
      chart: {
        kind: "bar",
        xKey: "bucket",
        money: true,
        series: [{ key: "value", label: "Stock value", color: C.violet }],
        data: [
          ["0–30 days", val("b0")],
          ["31–60 days", val("b1")],
          ["61–90 days", val("b2")],
          ["90+ days", val("b3")],
        ].map(([bucket, value]) => ({ bucket, value })),
      },
      summary: [
        { label: "Value older than 90 days", value: fm(val("b3")), tone: val("b3") > 0 ? "warn" : "good" },
        { label: "Items", value: String(rows.length) },
      ],
    };
  },
};

const stockAnalytics: ReportDef = {
  key: "stock-analytics",
  label: "Stock Analytics",
  module: "Stock",
  roles: ["admin", "executive"],
  description: "Stock value (or quantity) at the end of each period, by section.",
  filters: ["from", "to", "periodicity", "valueOrQty"],
  run: (d, f) => {
    const ps = periods(f.from, f.to, f.periodicity);
    const secs: [string, string, string][] = [
      ["grocery", "Grocery", C.aqua],
      ["bright-idea", "Bright Idea", C.orange],
      ["raw-material", "Raw Material", C.blue],
    ];
    const data = ps.map((p) => {
      const row: Record<string, any> = { period: p.label };
      for (const [s] of secs) row[s] = 0;
      for (const b of stockBins(d, p.end)) {
        const it = item(d, b.itemCode);
        if (!it) continue;
        row[it.section] += f.valueOrQty === "Qty" ? b.qty : b.qty * it.valuationRate;
      }
      row.inQty = 0;
      row.outQty = 0;
      for (const e of d.erp.sle)
        if (e.date >= p.start && e.date <= p.end)
          e.qty > 0
            ? (row.inQty += e.qty * (f.valueOrQty === "Qty" ? 1 : e.rate))
            : (row.outQty -= e.qty * (f.valueOrQty === "Qty" ? 1 : e.rate));
      row.total = secs.reduce((s, [k]) => s + row[k], 0);
      return row;
    });
    const money = f.valueOrQty !== "Qty";
    return {
      columns: [
        { key: "period", label: "Period" },
        ...secs.map(([k, l]) => ({
          key: k,
          label: l,
          type: money ? ("money" as const) : ("number" as const),
        })),
        { key: "total", label: "Total", type: money ? "money" : "number" },
        { key: "inQty", label: money ? "Value in" : "Qty in", type: money ? "money" : "number" },
        { key: "outQty", label: money ? "Value out" : "Qty out", type: money ? "money" : "number" },
      ],
      rows: data,
      chart: {
        kind: "area",
        xKey: "period",
        money,
        stacked: true,
        series: secs.map(([k, l, c]) => ({ key: k, label: l, color: c })),
        data,
      },
      summary: [
        {
          label: money ? "Stock value now" : "Units now",
          value: money
            ? fm(data[data.length - 1]?.total ?? 0)
            : String(Math.round(data[data.length - 1]?.total ?? 0)),
        },
      ],
    };
  },
};

/* ---------- buying / selling ---------- */

function partyAnalytics(d: ErpData, f: Record<string, string>, kind: "sales" | "purchase"): ReportResult {
  const ps = periods(f.from, f.to, f.periodicity);
  const vp = voucherParties(d);
  const cust = new Map(recs(d, "customer").map((c) => [c.name, c]));
  const keyOf = (e: GLEntry) => {
    if (f.groupBy === "Section") return SECTIONS.find(([cc]) => cc === e.costCenter)?.[1] ?? "Common";
    const p = vp.get(e.voucherNo) ?? e.party ?? "Other";
    if (f.groupBy === "Territory") return cust.get(p)?.territory ?? "Other";
    if (f.groupBy === "Customer group") return cust.get(p)?.customerGroup ?? "Other";
    return p;
  };
  const m = new Map<string, Record<string, any>>();
  for (const e of glIn(d, { ...f, costCenter: "all" })) {
    const isIt =
      kind === "sales"
        ? e.account.startsWith("sales-")
        : e.account === "stock" && e.voucherType === "Purchase Receipt";
    if (!isIt) continue;
    const amt = kind === "sales" ? e.credit - e.debit : e.debit - e.credit;
    const p = ps.find((x) => e.date >= x.start && e.date <= x.end);
    if (!p) continue;
    const k = keyOf(e);
    const r = m.get(k) ?? { name: k, total: 0 };
    r[p.key] = (r[p.key] ?? 0) + amt;
    r.total += amt;
    m.set(k, r);
  }
  const rows = [...m.values()].sort((a, b) => b.total - a.total);
  for (const r of rows) for (const p of ps) r[p.key] ??= 0;
  const top = rows.slice(0, 5);
  const chartData = ps.map((p) => {
    const o: Record<string, any> = { period: p.label };
    top.forEach((r, i) => (o[`s${i}`] = r[p.key]));
    o.other = rows.slice(5).reduce((s, r) => s + r[p.key], 0);
    return o;
  });
  const total = rows.reduce((s, r) => s + r.total, 0);
  const totRow: Record<string, any> = { name: "Total", _bold: true, total };
  for (const p of ps) totRow[p.key] = rows.reduce((s, r) => s + r[p.key], 0);
  return {
    columns: [
      { key: "name", label: f.groupBy || (kind === "sales" ? "Customer" : "Supplier"), width: 220 },
      ...ps.map((p) => ({ key: p.key, label: p.label, type: "money" as const })),
      { key: "total", label: "Total", type: "money" },
    ],
    rows: [...rows, totRow],
    chart: {
      kind: "bar",
      xKey: "period",
      money: true,
      stacked: true,
      series: [
        ...top.map((r, i) => ({ key: `s${i}`, label: r.name, color: SERIES[i] })),
        ...(rows.length > 5 ? [{ key: "other", label: "Others", color: "#94a3b8" }] : []),
      ],
      data: chartData,
    },
    summary: [
      { label: kind === "sales" ? "Net sales" : "Purchases", value: fm(total) },
      { label: f.groupBy || (kind === "sales" ? "Customers" : "Suppliers"), value: String(rows.length) },
      {
        label: "Largest",
        value: rows[0] ? `${rows[0].name} (${total ? Math.round((rows[0].total / total) * 100) : 0}%)` : "—",
      },
    ],
    note:
      kind === "sales"
        ? "Net of tax. Based on sales posted to the ledger."
        : "Goods value received, net of tax.",
  };
}

const salesAnalytics: ReportDef = {
  key: "sales-analytics",
  label: "Sales Analytics",
  module: "Selling",
  roles: ["admin", "executive"],
  description: "Sales by customer, territory, customer group or section, per month or quarter.",
  filters: ["from", "to", "periodicity", "groupBy"],
  groupByOptions: ["Customer", "Section", "Territory", "Customer group"],
  run: (d, f) => partyAnalytics(d, f, "sales"),
};

const purchaseAnalytics: ReportDef = {
  key: "purchase-analytics",
  label: "Purchase Analytics",
  module: "Buying",
  roles: ["admin", "executive"],
  description: "Purchases by supplier or section, per month or quarter.",
  filters: ["from", "to", "periodicity", "groupBy"],
  groupByOptions: ["Supplier", "Section"],
  run: (d, f) => partyAnalytics(d, f, "purchase"),
};

function register(d: ErpData, f: Record<string, string>, kind: "sales" | "purchase"): ReportResult {
  const pt = kind === "sales" ? "Customer" : "Supplier";
  const os = new Map(outstanding(d, pt).map((o) => [o.voucherNo, o]));
  const rows: Record<string, any>[] = [];
  const dt = kind === "sales" ? "sales-invoice" : "purchase-receipt";
  for (const r of recs(d, dt)) {
    if (r.docstatus !== 1 || r.postingDate < f.from || r.postingDate > f.to) continue;
    const party = kind === "sales" ? r.customer : r.supplier;
    if (f.party && !party.toLowerCase().includes(f.party.toLowerCase())) continue;
    rows.push({
      date: r.postingDate,
      voucherNo: r.name,
      party,
      net: r.netTotal,
      tax: r.totalTaxes,
      grand: r.grandTotal,
      outstanding: os.get(r.name)?.outstanding ?? 0,
      source: "Invoice",
    });
  }
  if (kind === "sales")
    for (const r of recs(d, "pos-invoice")) {
      if (r.docstatus !== 1 || r.postingDate < f.from || r.postingDate > f.to) continue;
      if (f.party && !r.customer.toLowerCase().includes(f.party.toLowerCase())) continue;
      const sign = r.isReturn ? -1 : 1;
      rows.push({
        date: r.postingDate,
        voucherNo: r.name,
        party: r.customer,
        net: sign * r.netTotal,
        tax: sign * r.totalTaxes,
        grand: sign * r.roundedTotal,
        outstanding: os.get(r.name)?.outstanding ?? 0,
        source: `${r.isReturn ? "POS return" : "POS"} · ${r.posProfile}`,
      });
    }
  for (const t of d.transactions) {
    if (t.fromDoc || t.type !== (kind === "sales" ? "selling" : "buying") || t.date < f.from || t.date > f.to)
      continue;
    if (f.party && !t.party.toLowerCase().includes(f.party.toLowerCase())) continue;
    const v = `LEG-${t.id}`;
    rows.push({
      date: t.date,
      voucherNo: v,
      party: t.party,
      net: t.amount,
      tax: 0,
      grand: t.amount,
      outstanding: os.get(v)?.outstanding ?? 0,
      source: t.description,
    });
  }
  rows.sort((a, b) => b.date.localeCompare(a.date));
  const t = rows.reduce(
    (s, r) => ({
      net: s.net + r.net,
      tax: s.tax + r.tax,
      grand: s.grand + r.grand,
      outstanding: s.outstanding + r.outstanding,
    }),
    { net: 0, tax: 0, grand: 0, outstanding: 0 },
  );
  return {
    columns: [
      { key: "date", label: "Date", type: "date" },
      { key: "voucherNo", label: kind === "sales" ? "Invoice" : "Receipt" },
      { key: "party", label: pt, width: 200 },
      { key: "source", label: "Details", width: 220 },
      { key: "net", label: "Net", type: "money" },
      { key: "tax", label: "Tax", type: "money" },
      { key: "grand", label: "Grand total", type: "money" },
      { key: "outstanding", label: "Outstanding", type: "money" },
    ],
    rows: [...rows, { date: "", voucherNo: "Total", _bold: true, ...t }],
    summary: [
      { label: "Documents", value: String(rows.length) },
      { label: "Net", value: fm(t.net) },
      { label: "Tax", value: fm(t.tax) },
      { label: "Still outstanding", value: fm(t.outstanding), tone: t.outstanding > 0 ? "warn" : "good" },
    ],
  };
}

const salesRegister: ReportDef = {
  key: "sales-register",
  label: "Sales Register",
  module: "Selling",
  roles: ["admin", "executive"],
  description: "Every sales invoice with net, tax, total and what's still unpaid.",
  filters: ["from", "to", "party"],
  run: (d, f) => register(d, f, "sales"),
};

const purchaseRegister: ReportDef = {
  key: "purchase-register",
  label: "Purchase Register",
  module: "Buying",
  roles: ["admin", "executive"],
  description: "Every purchase receipt / bill with net, tax, total and what's still unpaid.",
  filters: ["from", "to", "party"],
  run: (d, f) => register(d, f, "purchase"),
};

const sqComparison: ReportDef = {
  key: "supplier-quotation-comparison",
  label: "Supplier Quotation Comparison",
  module: "Buying",
  roles: ["admin"],
  description: "The same items quoted by different suppliers, side by side, cheapest first.",
  filters: ["item"],
  run: (d, f) => {
    const rows: Record<string, any>[] = [];
    for (const q of recs(d, "supplier-quotation")) {
      if (q.docstatus !== 1) continue;
      for (const r of q.rows ?? []) {
        if (f.item && r.itemCode !== f.item) continue;
        rows.push({
          itemCode: r.itemCode,
          itemName: item(d, r.itemCode)?.itemName ?? r.itemCode,
          supplier: q.supplier,
          quotation: q.name,
          date: q.postingDate,
          validTill: q.validTill,
          qty: r.qty,
          rate: r.rate,
          amount: r.amount,
        });
      }
    }
    const best = new Map<string, number>();
    for (const r of rows) best.set(r.itemCode, Math.min(best.get(r.itemCode) ?? Infinity, r.rate));
    for (const r of rows) {
      r.vsBest = best.get(r.itemCode)! ? ((r.rate - best.get(r.itemCode)!) / best.get(r.itemCode)!) * 100 : 0;
      r.cheapest = r.rate === best.get(r.itemCode) ? "Cheapest" : "";
    }
    rows.sort((a, b) => a.itemName.localeCompare(b.itemName) || a.rate - b.rate);
    const items = [...new Set(rows.map((r) => r.itemName))];
    const sups = [...new Set(rows.map((r) => r.supplier))];
    const chartData = items.map((it) => {
      const o: Record<string, any> = { item: it };
      sups.forEach(
        (s, i) => (o[`s${i}`] = rows.find((r) => r.itemName === it && r.supplier === s)?.rate ?? 0),
      );
      return o;
    });
    return {
      columns: [
        { key: "itemName", label: "Item", width: 200 },
        { key: "supplier", label: "Supplier", width: 180 },
        { key: "quotation", label: "Quotation" },
        { key: "validTill", label: "Valid till", type: "date" },
        { key: "qty", label: "Qty", type: "number" },
        { key: "rate", label: "Rate", type: "money" },
        { key: "vsBest", label: "Above cheapest", type: "percent" },
        { key: "cheapest", label: "" },
      ],
      rows,
      chart: {
        kind: "bar",
        xKey: "item",
        money: true,
        series: sups.slice(0, 6).map((s, i) => ({ key: `s${i}`, label: s, color: SERIES[i] })),
        data: chartData,
      },
      summary: [
        { label: "Quotes compared", value: String(rows.length) },
        { label: "Suppliers", value: String(sups.length) },
      ],
    };
  },
};

/* ---------- point of sale ---------- */

const posRegister: ReportDef = {
  key: "pos-register",
  label: "POS Register",
  module: "Selling",
  roles: ["admin", "executive"],
  description: "Counter bills and returns: by bill, day, cashier, counter, payment mode or item.",
  filters: ["from", "to", "groupBy"],
  groupByOptions: ["Bill", "Day", "Cashier", "Counter", "Payment mode", "Item"],
  run: (d, f) => {
    const bills = recs(d, "pos-invoice")
      .filter((b) => b.docstatus === 1 && b.postingDate >= f.from && b.postingDate <= f.to)
      .sort((a, b) => b.postingDate.localeCompare(a.postingDate) || b.name.localeCompare(a.name));
    const sign = (b: any) => (b.isReturn ? -1 : 1);
    const byMode = (b: any) => {
      const o: Record<string, number> = { cash: 0, upi: 0, card: 0 };
      for (const p of b.payments ?? []) {
        const k = String(p.mode).toLowerCase();
        const v = p.amount - (p.mode === "Cash" ? b.changeAmount : 0);
        o[k in o ? k : "card"] += sign(b) * v;
      }
      return o;
    };
    const sale = bills.filter((b) => !b.isReturn);
    const rets = bills.filter((b) => b.isReturn);
    const takings = bills.reduce((s, b) => s + sign(b) * b.roundedTotal, 0);
    const modeTot = bills.reduce(
      (s, b) => {
        const m = byMode(b);
        return { cash: s.cash + m.cash, upi: s.upi + m.upi, card: s.card + m.card };
      },
      { cash: 0, upi: 0, card: 0 },
    );

    // chart: takings per day split by mode
    const days = new Map<string, Record<string, any>>();
    for (const b of [...bills].reverse()) {
      const r = days.get(b.postingDate) ?? { day: b.postingDate.slice(5), cash: 0, upi: 0, card: 0 };
      const m = byMode(b);
      r.cash += m.cash;
      r.upi += m.upi;
      r.card += m.card;
      days.set(b.postingDate, r);
    }
    const chart = {
      kind: "bar" as const,
      xKey: "day",
      money: true,
      stacked: true,
      data: [...days.values()],
      series: [
        { key: "cash", label: "Cash", color: C.aqua },
        { key: "upi", label: "UPI", color: C.blue },
        { key: "card", label: "Card", color: C.orange },
      ],
    };
    const summary = [
      { label: "Bills", value: String(sale.length) },
      {
        label: "Returns",
        value: rets.length ? `${rets.length} · ${fm(rets.reduce((s, b) => s + b.roundedTotal, 0))}` : "0",
      },
      { label: "Net takings", value: fm(takings), tone: "good" as const },
      {
        label: "Average bill",
        value: fm(sale.length ? sale.reduce((s, b) => s + b.roundedTotal, 0) / sale.length : 0),
      },
      { label: "Paid in cash", value: takings ? `${Math.round((modeTot.cash / takings) * 100)}%` : "0%" },
    ];
    const money = (k: string, label: string) => ({ key: k, label, type: "money" as const });

    const grouped = (keyOf: (b: any) => string, label: string) => {
      const m = new Map<string, Record<string, any>>();
      for (const b of bills) {
        const k = keyOf(b);
        const r = m.get(k) ?? {
          name: k,
          bills: 0,
          returns: 0,
          qty: 0,
          net: 0,
          tax: 0,
          total: 0,
          cash: 0,
          upi: 0,
          card: 0,
        };
        if (b.isReturn) r.returns++;
        else r.bills++;
        r.qty += sign(b) * (b.totalQty ?? 0);
        r.net += sign(b) * b.netTotal;
        r.tax += sign(b) * b.totalTaxes;
        r.total += sign(b) * b.roundedTotal;
        const md = byMode(b);
        r.cash += md.cash;
        r.upi += md.upi;
        r.card += md.card;
        m.set(k, r);
      }
      const rows = [...m.values()];
      if (f.groupBy === "Day") rows.sort((a, b) => b.name.localeCompare(a.name));
      else rows.sort((a, b) => b.total - a.total);
      for (const r of rows) r.avg = r.bills ? r.total / r.bills : 0;
      const tot: Record<string, any> = { name: "Total", _bold: true };
      for (const k of ["bills", "returns", "qty", "net", "tax", "total", "cash", "upi", "card"])
        tot[k] = rows.reduce((s, r) => s + r[k], 0);
      tot.avg = tot.bills ? tot.total / tot.bills : 0;
      return {
        columns: [
          { key: "name", label, type: (f.groupBy === "Day" ? "date" : "text") as Col["type"], width: 170 },
          { key: "bills", label: "Bills", type: "number" as const },
          { key: "returns", label: "Returns", type: "number" as const },
          { key: "qty", label: "Items", type: "number" as const },
          money("net", "Taxable"),
          money("tax", "GST"),
          money("total", "Takings"),
          money("avg", "Avg bill"),
          money("cash", "Cash"),
          money("upi", "UPI"),
          money("card", "Card"),
        ],
        rows: [...rows, tot],
        chart,
        summary,
      };
    };

    if (f.groupBy === "Day") return grouped((b) => b.postingDate, "Day");
    if (f.groupBy === "Cashier") return grouped((b) => b.cashier, "Cashier");
    if (f.groupBy === "Counter") return grouped((b) => b.posProfile, "Counter");
    if (f.groupBy === "Payment mode") {
      const rows = (["cash", "upi", "card"] as const).map((k) => ({
        name: k === "upi" ? "UPI" : k[0].toUpperCase() + k.slice(1),
        bills: bills.filter((b) => (b.payments ?? []).some((p: any) => p.mode.toLowerCase() === k)).length,
        amount: modeTot[k],
        share: takings ? (modeTot[k] / takings) * 100 : 0,
      }));
      return {
        columns: [
          { key: "name", label: "Payment mode", width: 160 },
          { key: "bills", label: "Bills using it", type: "number" },
          money("amount", "Amount"),
          { key: "share", label: "Share", type: "percent" },
        ],
        rows: [...rows, { name: "Total", _bold: true, bills: bills.length, amount: takings, share: 100 }],
        chart,
        summary,
      };
    }
    if (f.groupBy === "Item") {
      const m = new Map<string, Record<string, any>>();
      for (const b of bills)
        for (const r of b.rows ?? []) {
          const x = m.get(r.itemCode) ?? {
            itemCode: r.itemCode,
            name: r.itemName,
            qty: 0,
            returned: 0,
            net: 0,
            tax: 0,
            total: 0,
          };
          if (b.isReturn) x.returned += r.qty;
          else x.qty += r.qty;
          x.net += sign(b) * r.netAmount;
          x.tax += sign(b) * r.taxAmount;
          x.total += sign(b) * (r.netAmount + r.taxAmount);
          m.set(r.itemCode, x);
        }
      const rows = [...m.values()].sort((a, b) => b.total - a.total);
      return {
        columns: [
          { key: "name", label: "Item", width: 220 },
          { key: "itemCode", label: "Code" },
          { key: "qty", label: "Sold", type: "number" },
          { key: "returned", label: "Returned", type: "number" },
          money("net", "Taxable"),
          money("tax", "GST"),
          money("total", "Takings"),
        ],
        rows: [
          ...rows,
          {
            name: "Total",
            _bold: true,
            qty: rows.reduce((s, r) => s + r.qty, 0),
            returned: rows.reduce((s, r) => s + r.returned, 0),
            net: rows.reduce((s, r) => s + r.net, 0),
            tax: rows.reduce((s, r) => s + r.tax, 0),
            total: rows.reduce((s, r) => s + r.total, 0),
          },
        ],
        chart,
        summary,
      };
    }
    // by bill
    const rows = bills.map((b) => ({
      date: b.postingDate,
      time: b.postingTime,
      voucherNo: b.name,
      counter: b.posProfile,
      cashier: b.cashier,
      customer: b.isReturn ? `${b.customer} (return of ${b.returnAgainst})` : b.customer,
      net: sign(b) * b.netTotal,
      tax: sign(b) * b.totalTaxes,
      total: sign(b) * b.roundedTotal,
      ...byMode(b),
      credit: b.isReturn ? 0 : (b.outstandingAmount ?? 0),
    }));
    const tot: Record<string, any> = { date: "", voucherNo: "Total", _bold: true };
    for (const k of ["net", "tax", "total", "cash", "upi", "card", "credit"])
      tot[k] = rows.reduce((s, r: any) => s + r[k], 0);
    return {
      columns: [
        { key: "date", label: "Date", type: "date" },
        { key: "time", label: "Time" },
        { key: "voucherNo", label: "Bill" },
        { key: "counter", label: "Counter", width: 160 },
        { key: "cashier", label: "Cashier" },
        { key: "customer", label: "Customer", width: 180 },
        money("net", "Taxable"),
        money("tax", "GST"),
        money("total", "Total"),
        money("cash", "Cash"),
        money("upi", "UPI"),
        money("card", "Card"),
        money("credit", "On account"),
      ],
      rows: [...rows, tot],
      chart,
      summary,
    };
  },
};

/* ---------- stores ---------- */

const storeTransfers: ReportDef = {
  key: "store-transfers",
  label: "Store Transfers",
  module: "Stock",
  roles: ["admin", "executive"],
  description:
    "Warehouse-to-store deliveries: how much was asked, sent and received, how long it took, and what was lost.",
  filters: ["from", "to", "groupBy"],
  groupByOptions: ["Transfer", "Store", "Item"],
  run: (d, f) => {
    const list = recs(d, "store-transfer").filter(
      (t) => t.docstatus === 1 && t.postingDate >= f.from && t.postingDate <= f.to,
    );
    const sum = (t: any, k: string) =>
      (t.rows ?? []).reduce((s: number, r: any) => s + (Number(r[k]) || 0), 0);
    const val = (t: any, k: string) =>
      (t.rows ?? []).reduce((s: number, r: any) => s + (Number(r[k]) || 0) * (r.rate ?? 0), 0);
    const leadH = (t: any) =>
      t.requestedAt && t.receivedAt
        ? (new Date(t.receivedAt).getTime() - new Date(t.requestedAt).getTime()) / 36e5
        : null;
    const done = list.filter((t) => t.receivedAt);
    const asked = done.reduce((s, t) => s + sum(t, "requestedQty"), 0);
    const got = done.reduce((s, t) => s + sum(t, "receivedQty"), 0);
    const leads = done.map(leadH).filter((x): x is number => x !== null);
    const loss = done.reduce((s, t) => s + (t.lossValue ?? 0), 0);
    const summary = [
      { label: "Transfers", value: String(list.length) },
      { label: "Delivered", value: String(done.length) },
      { label: "Fill rate", value: asked ? `${Math.round((got / asked) * 100)}%` : "—" },
      {
        label: "Avg delivery time",
        value: leads.length ? `${Math.round(leads.reduce((a, b) => a + b, 0) / leads.length)} h` : "—",
      },
      { label: "Short / damaged", value: fm(loss), tone: loss ? ("warn" as const) : ("default" as const) },
    ];
    const byStore = new Map<string, any>();
    for (const t of list) {
      const r = byStore.get(t.store) ?? {
        store: t.storeName,
        name: t.storeName,
        transfers: 0,
        open: 0,
        requested: 0,
        sent: 0,
        received: 0,
        value: 0,
        loss: 0,
        leads: [] as number[],
      };
      r.transfers++;
      if (!t.receivedAt && !["Rejected", "Cancelled"].includes(t.stage)) r.open++;
      r.requested += sum(t, "requestedQty");
      r.sent += sum(t, "pickedQty");
      r.received += sum(t, "receivedQty");
      r.value += val(t, "receivedQty");
      r.loss += t.lossValue ?? 0;
      const l = leadH(t);
      if (l !== null) r.leads.push(l);
      byStore.set(t.store, r);
    }
    const chart = {
      kind: "bar" as const,
      xKey: "store",
      money: true,
      stacked: true,
      data: [...byStore.values()].map((r) => ({
        store: r.store.replace(" Store", ""),
        received: Math.round(r.value),
        loss: Math.round(r.loss),
      })),
      series: [
        { key: "received", label: "Received at cost", color: C.aqua },
        { key: "loss", label: "Short / damaged", color: C.red },
      ],
    };
    const money = (k: string, label: string) => ({ key: k, label, type: "money" as const });
    if (f.groupBy === "Store") {
      const rows = [...byStore.values()].map((r) => ({
        ...r,
        fill: r.requested ? (r.received / r.requested) * 100 : 0,
        lead: r.leads.length ? r.leads.reduce((a: number, b: number) => a + b, 0) / r.leads.length : 0,
      }));
      return {
        columns: [
          { key: "name", label: "Store", width: 190 },
          { key: "transfers", label: "Transfers", type: "number" },
          { key: "open", label: "Open", type: "number" },
          { key: "requested", label: "Asked", type: "number" },
          { key: "sent", label: "Sent", type: "number" },
          { key: "received", label: "Received", type: "number" },
          { key: "fill", label: "Fill rate", type: "percent" },
          { key: "lead", label: "Avg hours", type: "number" },
          money("value", "Received value"),
          money("loss", "Short / damaged"),
        ],
        rows,
        chart,
        summary,
      };
    }
    if (f.groupBy === "Item") {
      const m = new Map<string, any>();
      for (const t of list)
        for (const r of t.rows ?? []) {
          const x = m.get(r.itemCode) ?? {
            name: r.itemName,
            itemCode: r.itemCode,
            requested: 0,
            approved: 0,
            sent: 0,
            received: 0,
            damaged: 0,
            short: 0,
          };
          x.requested += Number(r.requestedQty) || 0;
          x.approved += Number(r.approvedQty) || 0;
          x.sent += Number(r.pickedQty) || 0;
          x.received += Number(r.receivedQty) || 0;
          x.damaged += Number(r.damagedQty) || 0;
          x.short += Number(r.shortQty) || 0;
          m.set(r.itemCode, x);
        }
      return {
        columns: [
          { key: "name", label: "Item", width: 200 },
          { key: "itemCode", label: "Code" },
          { key: "requested", label: "Asked", type: "number" },
          { key: "approved", label: "Approved", type: "number" },
          { key: "sent", label: "Sent", type: "number" },
          { key: "received", label: "Received", type: "number" },
          { key: "damaged", label: "Damaged", type: "number" },
          { key: "short", label: "Short", type: "number" },
        ],
        rows: [...m.values()].sort((a, b) => b.requested - a.requested),
        chart,
        summary,
      };
    }
    const rows = list
      .sort((a, b) => b.name.localeCompare(a.name))
      .map((t) => ({
        date: t.postingDate,
        voucherNo: t.name,
        store: t.storeName,
        stage: t.stage,
        priority: t.priority,
        items: t.rows?.length ?? 0,
        requested: sum(t, "requestedQty"),
        sent: sum(t, "pickedQty"),
        received: sum(t, "receivedQty"),
        lead: leadH(t) ?? "",
        loss: t.lossValue ?? 0,
      }));
    return {
      columns: [
        { key: "date", label: "Date", type: "date" },
        { key: "voucherNo", label: "Transfer" },
        { key: "store", label: "Store", width: 180 },
        { key: "stage", label: "Stage", width: 150 },
        { key: "priority", label: "Priority" },
        { key: "items", label: "Items", type: "number" },
        { key: "requested", label: "Asked", type: "number" },
        { key: "sent", label: "Sent", type: "number" },
        { key: "received", label: "Received", type: "number" },
        { key: "lead", label: "Hours", type: "number" },
        money("loss", "Short / damaged"),
      ],
      rows,
      chart,
      summary,
    };
  },
};

export const REPORTS: Record<string, ReportDef> = Object.fromEntries(
  [
    generalLedger,
    trialBalance,
    trialBalanceParty,
    profitAndLoss,
    balanceSheet,
    cashFlow,
    consolidated,
    profitability,
    accountsReceivable,
    accountsPayable,
    gstSummary,
    budgetVariance,
    stockBalance,
    stockLedger,
    projectedQty,
    stockAgeing,
    stockAnalytics,
    purchaseAnalytics,
    purchaseRegister,
    sqComparison,
    salesAnalytics,
    salesRegister,
    posRegister,
    storeTransfers,
  ].map((r) => [r.key, r]),
);

/** batch-wise balance, used on the Batch page */
export function batchStock(d: ErpData) {
  const bal = batchBalances(d);
  return recs(d, "batch").map((b) => ({ ...b, qty: bal.get(b.name) ?? 0 }));
}

export { WH };
