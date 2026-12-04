"use client";
import { isoDate } from "@/lib/utils";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Printer, Search, Store as StoreIcon } from "lucide-react";
import type { Rec } from "@/lib/erp/types";
import { useStore } from "@/lib/store";
import { recs } from "@/lib/erp/ledger";
import { storeById } from "@/lib/erp/stores";
import { DOCTYPES } from "@/lib/erp/doctypes";
import { fmtDateTime, fmtMoney } from "@/lib/utils";
import { Badge, Modal, StatCard, TabButtons } from "@/components/ui";
import { BarChartBox } from "@/components/charts";
import Receipt, { printReceipt, rs } from "@/components/pos/Receipt";
import { ZReportModal } from "@/components/pos/CloseShiftModal";

type Range = "today" | "7" | "30" | "month";
const iso = (t: Date) => isoDate(t);

export default function StoreSales() {
  const { id } = useParams<{ id: string }>();
  const { data, user } = useStore();
  const st = storeById(data, id)!;
  const [range, setRange] = useState<Range>("7");
  const [q, setQ] = useState("");
  const [bill, setBill] = useState<Rec | null>(null);
  const [z, setZ] = useState<Rec | null>(null);

  const today = iso(new Date());
  const from = useMemo(() => {
    const t = new Date();
    if (range === "today") return today;
    if (range === "month") return today.slice(0, 8) + "01";
    t.setDate(t.getDate() - (Number(range) - 1));
    return iso(t);
  }, [range, today]);

  const profiles = useMemo(
    () =>
      new Set(
        recs(data, "pos-profile")
          .filter((p) => p.storeId === st.id)
          .map((p) => p.name),
      ),
    [data, st.id],
  );
  const bills = useMemo(
    () =>
      recs(data, "pos-invoice")
        .filter(
          (b) =>
            b.docstatus === 1 &&
            profiles.has(b.posProfile) &&
            b.postingDate >= from &&
            b.postingDate <= today,
        )
        .sort((a, b) => `${b.postingDate}${b.postingTime}`.localeCompare(`${a.postingDate}${a.postingTime}`)),
    [data, profiles, from, today],
  );
  const sign = (b: Rec) => (b.isReturn ? -1 : 1);
  const sales = bills.filter((b) => !b.isReturn);
  const rets = bills.filter((b) => b.isReturn);
  const total = bills.reduce((s, b) => s + sign(b) * b.roundedTotal, 0);
  const gst = bills.reduce((s, b) => s + sign(b) * b.totalTaxes, 0);
  const profit = bills.reduce(
    (s, b) =>
      s +
      sign(b) *
        (b.rows ?? []).reduce(
          (t: number, r) => t + Number(r.netAmount) - Number(r.costRate ?? 0) * Number(r.qty),
          0,
        ),
    0,
  );

  // per day, per item, per mode, per cashier
  const days = new Map<string, { day: string; cash: number; digital: number }>();
  const items = new Map<string, { name: string; qty: number; amount: number }>();
  const modes = new Map<string, number>();
  const cashiers = new Map<string, { bills: number; amount: number }>();
  for (const b of [...bills].reverse()) {
    const d = days.get(b.postingDate) ?? { day: b.postingDate.slice(5), cash: 0, digital: 0 };
    for (const p of b.payments ?? []) {
      const v = sign(b) * (p.amount - (p.mode === "Cash" ? b.changeAmount : 0));
      if (p.mode === "Cash") d.cash += v;
      else d.digital += v;
      modes.set(p.mode, (modes.get(p.mode) ?? 0) + v);
    }
    days.set(b.postingDate, d);
    for (const r of b.rows ?? []) {
      const x = items.get(r.itemCode) ?? { name: r.itemName, qty: 0, amount: 0 };
      x.qty += sign(b) * r.qty;
      x.amount += sign(b) * (r.netAmount + r.taxAmount);
      items.set(r.itemCode, x);
    }
    const c = cashiers.get(b.cashier) ?? { bills: 0, amount: 0 };
    if (!b.isReturn) c.bills++;
    c.amount += sign(b) * b.roundedTotal;
    cashiers.set(b.cashier, c);
  }
  const top = [...items.values()].sort((a, b) => b.amount - a.amount).slice(0, 8);

  const shown = bills
    .filter((b) => !q || `${b.name} ${b.customer} ${b.cashier}`.toLowerCase().includes(q.toLowerCase()))
    .slice(0, 60);
  const shifts = recs(data, "pos-opening-entry")
    .filter((x) => x.docstatus === 1 && profiles.has(x.posProfile) && x.postingDate >= from)
    .sort((a, b) => (b.periodStart ?? "").localeCompare(a.periodStart ?? ""));
  const closingOf = (name: string) =>
    recs(data, "pos-closing-entry").find((c) => c.openingEntry === name && c.docstatus === 1);
  const dt = DOCTYPES["pos-invoice"];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabButtons
          tabs={[
            { id: "today" as Range, label: "Today" },
            { id: "7" as Range, label: "7 days" },
            { id: "30" as Range, label: "30 days" },
            { id: "month" as Range, label: "This month" },
          ]}
          active={range}
          onChange={setRange}
        />
        {user!.role === "store" && (
          <Link href={`/store/pos`} className="btn-primary">
            <StoreIcon size={16} /> Open POS
          </Link>
        )}
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Net sales" value={fmtMoney(total)} hint={`incl. ${fmtMoney(gst)} tax`} />
        <StatCard
          label="Bills"
          value={sales.length}
          hint={`${rets.length} return${rets.length === 1 ? "" : "s"}`}
        />
        <StatCard
          label="Average bill"
          value={fmtMoney(sales.length ? sales.reduce((s, b) => s + b.roundedTotal, 0) / sales.length : 0)}
        />
        <StatCard
          label="Gross profit"
          value={fmtMoney(profit)}
          hint="Net sales excluding tax, less cost of goods"
          tone="good"
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="card p-4 lg:col-span-2">
          <h2 className="font-semibold">Sales by day</h2>
          <BarChartBox
            data={[...days.values()]}
            xKey="day"
            money
            stacked
            height={230}
            series={[
              { key: "cash", label: "Cash", color: "#1baf7a" },
              { key: "digital", label: "Debit / card", color: "#2a78d6" },
            ]}
          />
        </div>
        <div className="card space-y-4 p-4">
          <div>
            <h2 className="mb-2 font-semibold">How customers paid</h2>
            {[...modes].map(([m, v]) => (
              <div key={m} className="flex justify-between py-0.5 text-sm">
                <span className="text-slate-600">{m}</span>
                <span className="tabular-nums">{fmtMoney(v)}</span>
              </div>
            ))}
          </div>
          <div>
            <h2 className="mb-2 font-semibold">By cashier</h2>
            {[...cashiers].map(([c, v]) => (
              <div key={c} className="flex justify-between py-0.5 text-sm">
                <span className="text-slate-600">
                  {c} <span className="text-xs">({v.bills} bills)</span>
                </span>
                <span className="tabular-nums">{fmtMoney(v.amount)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="card overflow-hidden">
        <h2 className="border-b border-slate-100 px-4 py-3 font-semibold">Best sellers</h2>
        <div className="overflow-x-auto">
          <table className="rtable min-w-full text-sm">
            <thead>
              <tr>
                <th className="th">SKU / Item</th>
                <th className="th text-right">Units Sold</th>
                <th className="th text-right">Gross Collections</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {top.map((t) => (
                <tr key={t.name}>
                  <td className="td font-medium">{t.name}</td>
                  <td className="td text-right tabular-nums">{t.qty}</td>
                  <td className="td text-right tabular-nums">{fmtMoney(t.amount)}</td>
                </tr>
              ))}
              {!top.length && (
                <tr>
                  <td className="td text-slate-500" colSpan={3}>
                    No sales in this period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
          <h2 className="font-semibold">Bills ({bills.length})</h2>
          <div className="relative">
            <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
            <input
              className="input w-56 py-1.5 pl-8"
              placeholder="Bill no, customer, cashier"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="rtable min-w-full text-sm">
            <thead>
              <tr>
                <th className="th">Invoice No.</th>
                <th className="th">Timestamp</th>
                <th className="th">Cashier</th>
                <th className="th">Customer</th>
                <th className="th">Payment Method</th>
                <th className="th text-right">Grand Total</th>
                <th className="th">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((b) => {
                const s = dt.status!(data, b);
                return (
                  <tr key={b.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setBill(b)}>
                    <td className="td font-medium text-sky-700">{b.name}</td>
                    <td className="td text-slate-600">
                      {b.postingDate.slice(5)} {b.postingTime}
                    </td>
                    <td className="td">{b.cashier}</td>
                    <td className="td">{b.customer}</td>
                    <td className="td text-slate-600">
                      {(b.payments ?? []).map((p: Rec) => p.mode).join(" + ")}
                    </td>
                    <td className={`td text-right tabular-nums ${b.isReturn ? "text-red-700" : ""}`}>
                      {b.isReturn ? "-" : ""}
                      {fmtMoney(b.roundedTotal)}
                    </td>
                    <td className="td">
                      <Badge tone={s.tone}>{s.label}</Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card overflow-hidden">
        <h2 className="border-b border-slate-100 px-4 py-3 font-semibold">Till shifts</h2>
        <div className="overflow-x-auto">
          <table className="rtable min-w-full text-sm">
            <thead>
              <tr>
                <th className="th">Shift</th>
                <th className="th">Cashier</th>
                <th className="th">Opened At</th>
                <th className="th">Closed At</th>
                <th className="th text-right">Gross Collections</th>
                <th className="th text-right">Cash Variance</th>
                <th className="th" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shifts.map((s) => {
                const c = closingOf(s.name);
                const diff = (c?.payments ?? []).reduce((t: number, p: Rec) => t + (p.difference ?? 0), 0);
                const take = recs(data, "pos-invoice")
                  .filter((b) => b.openingEntry === s.name && b.docstatus === 1)
                  .reduce((t, b) => t + sign(b) * b.roundedTotal, 0);
                return (
                  <tr key={s.id}>
                    <td className="td font-medium">{s.name}</td>
                    <td className="td">{s.cashier}</td>
                    <td className="td text-slate-600">{s.periodStart ? fmtDateTime(s.periodStart) : ""}</td>
                    <td className="td text-slate-600">
                      {c?.periodEnd ? fmtDateTime(c.periodEnd) : <Badge tone="good">Open now</Badge>}
                    </td>
                    <td className="td text-right tabular-nums">{fmtMoney(take)}</td>
                    <td
                      className={`td text-right tabular-nums ${diff < 0 ? "text-red-700" : diff > 0 ? "text-amber-700" : "text-slate-400"}`}
                    >
                      {c ? (diff ? rs(diff) : "None") : "—"}
                    </td>
                    <td className="td text-right">
                      {c && (
                        <button className="btn-ghost px-2.5 py-1 text-xs" onClick={() => setZ(c)}>
                          <Printer size={14} /> Z report
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={!!bill} onClose={() => setBill(null)} title={bill?.name ?? ""}>
        {bill && (
          <>
            <div className="max-h-[60vh] overflow-y-auto rounded-lg bg-slate-900/[0.035] p-3">
              <Receipt d={data} bill={bill} />
            </div>
            <button className="btn-ghost mt-3 w-full" onClick={printReceipt}>
              <Printer size={16} /> Print
            </button>
            {user!.role === "store" && !bill.isReturn && (
              <p className="mt-2 text-center text-xs text-slate-500">
                To take a return, use Return on the POS screen.
              </p>
            )}
          </>
        )}
      </Modal>
      {z && <ZReportModal d={data} closing={z} onDone={() => setZ(null)} />}
    </div>
  );
}
