"use client";
import { isoDate } from "@/lib/utils";

import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Landmark, Receipt as ReceiptIcon } from "lucide-react";
import { useStore } from "@/lib/store";
import { storeById } from "@/lib/erp/stores";
import { EXPENSE_TYPES, canManage, cashBook, cashInHand, storeCashEntry, storePL } from "@/lib/erp/storeOps";
import { fmtMoney } from "@/lib/utils";
import { Modal, StatCard, TabButtons } from "@/components/ui";

type Period = "month" | "last" | "30";
const iso = (t: Date) => isoDate(t);

function periodOf(p: Period) {
  const t = new Date();
  if (p === "month") return { from: iso(t).slice(0, 8) + "01", to: iso(t), label: "this month" };
  if (p === "last") {
    const first = new Date(t.getFullYear(), t.getMonth() - 1, 1);
    const last = new Date(t.getFullYear(), t.getMonth(), 0);
    const f = (x: Date) =>
      `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
    return { from: f(first), to: f(last), label: "last month" };
  }
  const from = new Date();
  from.setDate(from.getDate() - 29);
  return { from: iso(from), to: iso(t), label: "the last 30 days" };
}

export default function StoreAccounts() {
  const { id } = useParams<{ id: string }>();
  const { data, user, run } = useStore();
  const st = storeById(data, id)!;
  const mine = canManage(user!, st);
  const [period, setPeriod] = useState<Period>("month");
  const [modal, setModal] = useState<null | "Expense" | "Deposit">(null);
  const [f, setF] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const p = periodOf(period);
  const pl = useMemo(() => storePL(data, st, p.from, p.to), [data, st, p.from, p.to]);
  const book = useMemo(() => cashBook(data, st, p.from, p.to), [data, st, p.from, p.to]);
  const cash = cashInHand(data, st);

  const open = (m: "Expense" | "Deposit") => {
    setModal(m);
    setF(
      m === "Deposit"
        ? { bank: "hdfc", amount: String(Math.floor(cash / 100) * 100 || "") }
        : { category: EXPENSE_TYPES[0].label },
    );
    setErr(null);
  };
  const save = () => {
    let name = "";
    const e = run((d) => {
      const r = storeCashEntry(d, user!, st.id, {
        kind: modal!,
        amount: Number(f.amount) || 0,
        category: f.category,
        bank: f.bank,
        reference: f.reference,
        note: f.note,
      });
      if ("error" in r) return r.error;
      name = r.name;
    });
    if (e) return setErr(e);
    setModal(null);
    setFlash(`${name} saved.`);
    setTimeout(() => setFlash(null), 3000);
  };

  const line = (
    label: string,
    v: number,
    o: { bold?: boolean; minus?: boolean; tone?: string; indent?: boolean } = {},
  ) => (
    <div
      className={`flex justify-between py-1.5 text-sm ${o.bold ? "border-t border-slate-200 font-semibold" : ""} ${o.indent ? "pl-4 text-slate-600" : ""}`}
    >
      <span>{label}</span>
      <span className={`tabular-nums ${o.tone ?? ""}`}>
        {o.minus && v ? "− " : ""}
        {fmtMoney(Math.abs(v))}
      </span>
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabButtons
          tabs={[
            { id: "month" as Period, label: "This month" },
            { id: "last" as Period, label: "Last month" },
            { id: "30" as Period, label: "Last 30 days" },
          ]}
          active={period}
          onChange={setPeriod}
        />
        {mine && (
          <div className="flex flex-wrap gap-2">
            <button className="btn-ghost" onClick={() => open("Expense")}>
              <ReceiptIcon size={16} /> Add expense
            </button>
            <button className="btn-primary" onClick={() => open("Deposit")}>
              <Landmark size={16} /> Deposit cash in bank
            </button>
          </div>
        )}
      </div>
      {flash && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{flash}</p>}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Cash in the store" value={fmtMoney(cash)} hint="Cash takings not yet banked" />
        <StatCard label="Sales" value={fmtMoney(pl.sales)} hint={`Excluding tax, ${p.label}`} />
        <StatCard label="Expenses" value={fmtMoney(pl.totalExpenses)} hint={p.label} />
        <StatCard
          label="Net profit"
          value={fmtMoney(pl.net)}
          hint={p.label}
          tone={pl.net >= 0 ? "good" : "danger"}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="card p-5">
          <h2 className="font-semibold">Profit &amp; loss</h2>
          <p className="mb-3 text-xs text-slate-500">
            {st.storeName}, {p.label}
          </p>
          {line("Net sales (excluding tax)", pl.sales)}
          {line("Cost of the goods sold", pl.cogs, { minus: true })}
          {line("Gross profit", pl.gross, { bold: true })}
          <p className="pt-1 text-right text-xs text-slate-500">
            margin {pl.sales ? ((pl.gross / pl.sales) * 100).toFixed(1) : "0"}%
          </p>
          {pl.losses >= 0
            ? line("Stock lost: short, damaged, counts, write-offs", pl.losses, { minus: true })
            : line("Stock found in counts (more than lost)", -pl.losses, { tone: "text-emerald-700" })}
          {pl.expenses.map((e) => line(e.name, e.value, { minus: true, indent: true }))}
          {!pl.expenses.length && <p className="py-1 text-sm text-slate-400">No expenses.</p>}
          {line("Net profit", pl.net, {
            bold: true,
            tone: pl.net >= 0 ? "text-emerald-700" : "text-red-700",
          })}
          <p className="mt-3 text-xs text-slate-400">
            Rent and staff paid by head office are not included unless they were paid from the store&apos;s
            cash.
          </p>
        </div>

        <div className="card overflow-hidden">
          <div className="border-b border-slate-100 px-4 py-3">
            <h2 className="font-semibold">Cash book</h2>
            <p className="text-xs text-slate-500">
              Every dollar in and out of the store&apos;s cash, newest first.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="rtable min-w-full text-sm">
              <thead>
                <tr>
                  <th className="th">Posting Date</th>
                  <th className="th">Particulars</th>
                  <th className="th text-right">Inward</th>
                  <th className="th text-right">Outward</th>
                  <th className="th text-right">Closing Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {book.rows.map((r, i) => (
                  <tr key={i}>
                    <td className="td text-slate-600">{r.date.slice(5)}</td>
                    <td className="td">
                      {r.what} <span className="text-xs text-slate-400">{r.voucherNo}</span>
                    </td>
                    <td className="td text-right tabular-nums text-emerald-700">
                      {r.cashIn ? fmtMoney(r.cashIn) : ""}
                    </td>
                    <td className="td text-right tabular-nums text-red-700">
                      {r.cashOut ? fmtMoney(r.cashOut) : ""}
                    </td>
                    <td className="td text-right tabular-nums">{fmtMoney(r.balance)}</td>
                  </tr>
                ))}
                <tr className="bg-slate-50">
                  <td className="td text-slate-600">{p.from.slice(5)}</td>
                  <td className="td font-medium">Opening balance</td>
                  <td className="td" />
                  <td className="td" />
                  <td className="td text-right font-medium tabular-nums">{fmtMoney(book.opening)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <Modal
        open={!!modal}
        onClose={() => setModal(null)}
        title={modal === "Deposit" ? "Deposit cash in the bank" : "Add an expense"}
      >
        <p className="text-sm text-slate-500">
          {modal === "Deposit"
            ? `There is ${fmtMoney(cash)} of cash recorded in the store.`
            : "Money paid out of the store's cash drawer."}
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {modal === "Expense" ? (
            <label className="block">
              <span className="label">Spent on</span>
              <select
                className="input"
                value={f.category ?? ""}
                onChange={(e) => setF({ ...f, category: e.target.value })}
              >
                {EXPENSE_TYPES.map((t) => (
                  <option key={t.label}>{t.label}</option>
                ))}
              </select>
            </label>
          ) : (
            <label className="block">
              <span className="label">Bank</span>
              <select
                className="input"
                value={f.bank ?? "hdfc"}
                onChange={(e) => setF({ ...f, bank: e.target.value })}
              >
                <option value="hdfc">RBC Business Chequing</option>
                <option value="sbi">TD Business Chequing</option>
              </select>
            </label>
          )}
          <label className="block">
            <span className="label">Amount ($)</span>
            <input
              className="input tabular-nums"
              inputMode="decimal"
              value={f.amount ?? ""}
              onChange={(e) => setF({ ...f, amount: e.target.value })}
            />
          </label>
          <label className="block">
            <span className="label">
              {modal === "Deposit" ? "Deposit slip no. (optional)" : "Bill no. (optional)"}
            </span>
            <input
              className="input"
              value={f.reference ?? ""}
              onChange={(e) => setF({ ...f, reference: e.target.value })}
            />
          </label>
          <label className="block">
            <span className="label">Note (optional)</span>
            <input
              className="input"
              value={f.note ?? ""}
              onChange={(e) => setF({ ...f, note: e.target.value })}
            />
          </label>
        </div>
        {err && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
        <button className="btn-primary mt-4 w-full" onClick={save}>
          Save
        </button>
      </Modal>
    </div>
  );
}
