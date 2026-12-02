"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Plus, Wand2 } from "lucide-react";
import { useStore } from "@/lib/store";
import { allGL, balance, recs } from "@/lib/erp/ledger";
import { DOCTYPES, docHref, newRec, saveRec, submitRec } from "@/lib/erp/doctypes";
import { CC } from "@/lib/erp/ledger";
import { Badge, Card, NoAccess, PageHeader, StatCard } from "@/components/ui";
import { fmtDate, fmtMoney, isoDate, today } from "@/lib/utils";
import type { ErpData } from "@/lib/types";

function bookVouchers(d: ErpData, glAccount: string, from: string) {
  const m = new Map<
    string,
    { voucherNo: string; voucherType: string; date: string; amount: number; party: string }
  >();
  const gl = allGL(d);
  for (const e of gl) {
    if (e.account !== glAccount || e.date < from) continue;
    const v = m.get(e.voucherNo) ?? {
      voucherNo: e.voucherNo,
      voucherType: e.voucherType,
      date: e.date,
      amount: 0,
      party: "",
    };
    v.amount += e.debit - e.credit;
    m.set(e.voucherNo, v);
  }
  for (const e of gl) if (e.party && m.has(e.voucherNo)) m.get(e.voucherNo)!.party = e.party;
  return [...m.values()].filter((v) => Math.abs(v.amount) > 0.5).sort((a, b) => b.date.localeCompare(a.date));
}

export default function Banking() {
  const { portal } = useParams<{ portal: string }>();
  const { data, user, run } = useStore();
  const accounts = recs(data, "bank-account");
  const [acct, setAcct] = useState(accounts.find((a) => a.isDefault)?.name ?? accounts[0]?.name ?? "");
  const [msg, setMsg] = useState("");
  const ba = accounts.find((a) => a.name === acct);
  const gl = ba?.account ?? "hdfc";

  const view = useMemo(() => {
    const lines = recs(data, "bank-transaction").filter((l) => l.bankAccount === acct);
    const from = lines.reduce((m, l) => (l.date < m ? l.date : m), isoDate(today()));
    const fromBuffer = isoDate(new Date(new Date(from + "T00:00:00").getTime() - 5 * 86400000));
    const vouchers = bookVouchers(data, gl, fromBuffer);
    const uncleared = vouchers.filter((v) => !data.erp.clearance[v.voucherNo]);
    const cleared = vouchers.filter((v) => data.erp.clearance[v.voucherNo]);
    const unmatched = lines.filter((l) => !l.matchedVoucher).sort((a, b) => b.date.localeCompare(a.date));
    const books = balance(data, gl);
    const unDep = uncleared.filter((v) => v.amount > 0).reduce((s, v) => s + v.amount, 0);
    const unWd = uncleared.filter((v) => v.amount < 0).reduce((s, v) => s - v.amount, 0);
    return { lines, from, uncleared, cleared, unmatched, books, unDep, unWd, expected: books - unDep + unWd };
  }, [data, acct, gl]);

  if (user!.role !== "admin") return <NoAccess />;

  const match = (lineId: string, voucherNo: string, date: string) =>
    run((d) => {
      const l = recs(d, "bank-transaction").find((x) => x.id === lineId);
      if (l) l.matchedVoucher = voucherNo;
      d.erp.clearance[voucherNo] = date;
    });

  const autoMatch = () => {
    let n = 0;
    run((d) => {
      const vs = bookVouchers(d, gl, "0000").filter((v) => !d.erp.clearance[v.voucherNo]);
      for (const l of recs(d, "bank-transaction").filter(
        (x) => x.bankAccount === acct && !x.matchedVoucher,
      )) {
        const amt = (l.deposit || 0) - (l.withdrawal || 0);
        const v = vs.find(
          (x) =>
            !d.erp.clearance[x.voucherNo] &&
            Math.abs(x.amount - amt) < 0.5 &&
            Math.abs(new Date(x.date).getTime() - new Date(l.date).getTime()) <= 7 * 86400000,
        );
        if (v) {
          l.matchedVoucher = v.voucherNo;
          d.erp.clearance[v.voucherNo] = l.date;
          n++;
        }
      }
    });
    setMsg(
      n
        ? `Matched ${n} statement line${n > 1 ? "s" : ""} to payments in the books.`
        : "Nothing new to match automatically.",
    );
  };

  const bookLine = (lineId: string) => {
    const err = run((d) => {
      const l = recs(d, "bank-transaction").find((x) => x.id === lineId)!;
      const T = DOCTYPES["journal-entry"];
      const dep = (l.deposit || 0) > 0;
      const amt = dep ? l.deposit : l.withdrawal;
      const je = newRec(d, T, user!, {
        entryType: "Bank Entry",
        postingDate: l.date,
        remark: l.description,
        rows: dep
          ? [
              { account: gl, debit: amt, credit: 0, costCenter: CC.general },
              { account: "other-income", debit: 0, credit: amt, costCenter: CC.general },
            ]
          : [
              { account: "bank-charges", debit: amt, credit: 0, costCenter: CC.general },
              { account: gl, debit: 0, credit: amt, costCenter: CC.general },
            ],
      });
      const e = saveRec(d, T, je) ?? submitRec(d, T, je.id, user!);
      if (e) return e;
      l.matchedVoucher = je.name;
      d.erp.clearance[je.name] = l.date;
    });
    setMsg(err ?? "Booked and matched.");
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bank Reconciliation"
        subtitle="Match your bank statement against payments in the books, so you know exactly which cheques and transfers have cleared."
        actions={
          <>
            <select className="input w-auto" value={acct} onChange={(e) => setAcct(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id}>{a.name}</option>
              ))}
            </select>
            <Link href={`/${portal}/app/bank-transaction/new`} className="btn-ghost">
              <Plus size={16} /> Statement line
            </Link>
            <button className="btn-primary" onClick={autoMatch}>
              <Wand2 size={16} /> Auto-match
            </button>
          </>
        }
      />
      {msg && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">{msg}</div>
      )}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Balance as per books" value={fmtMoney(view.books)} />
        <StatCard
          label="Deposits not yet cleared"
          value={fmtMoney(view.unDep)}
          hint={`${view.uncleared.filter((v) => v.amount > 0).length} entries`}
        />
        <StatCard
          label="Payments not yet cleared"
          value={fmtMoney(view.unWd)}
          hint={`${view.uncleared.filter((v) => v.amount < 0).length} entries`}
        />
        <StatCard
          label="Expected bank balance"
          value={fmtMoney(view.expected)}
          hint="Books − uncleared deposits + uncleared payments"
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card
          title="In the books, not cleared by the bank"
          subtitle={`Since ${fmtDate(view.from)}, when statement lines start`}
        >
          <div className="overflow-x-auto">
            <table className="rtable min-w-full text-sm">
              <thead className="sticky top-0 bg-white">
                <tr>
                  <th className="th pl-0">Posting Date</th>
                  <th className="th">Voucher No.</th>
                  <th className="th text-right">Net Amount</th>
                  <th className="th">Clearance Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {view.uncleared.map((v) => {
                  const href = docHref(data, portal, v.voucherNo);
                  return (
                    <tr key={v.voucherNo}>
                      <td className="td pl-0">{fmtDate(v.date)}</td>
                      <td className="td">
                        {href ? (
                          <Link href={href} className="text-sky-700 hover:underline">
                            {v.voucherNo}
                          </Link>
                        ) : (
                          v.voucherNo
                        )}
                        <span className="block text-xs text-slate-500">{v.party || v.voucherType}</span>
                      </td>
                      <td
                        className={`td text-right tabular-nums ${v.amount < 0 ? "text-red-700" : "text-emerald-700"}`}
                      >
                        {fmtMoney(v.amount)}
                      </td>
                      <td className="td">
                        <input
                          type="date"
                          className="input w-40 py-1"
                          onChange={(e) =>
                            e.target.value &&
                            run((d) => {
                              d.erp.clearance[v.voucherNo] = e.target.value;
                            })
                          }
                        />
                      </td>
                    </tr>
                  );
                })}
                {!view.uncleared.length && (
                  <tr>
                    <td colSpan={4} className="td pl-0 text-slate-500">
                      Everything in the books has cleared.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card
          title="On the statement, not matched"
          subtitle="Bank charges, interest, or payments not yet entered"
        >
          <ul className="divide-y divide-slate-100">
            {view.unmatched.map((l) => {
              const amt = (l.deposit || 0) - (l.withdrawal || 0);
              const candidates = view.uncleared.filter((v) => Math.abs(v.amount - amt) < 0.5);
              return (
                <li key={l.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                  <span className="w-24 text-slate-500">{fmtDate(l.date)}</span>
                  <span className="min-w-0 flex-1">{l.description}</span>
                  <span
                    className={`w-28 text-right tabular-nums ${amt < 0 ? "text-red-700" : "text-emerald-700"}`}
                  >
                    {fmtMoney(amt)}
                  </span>
                  <span className="flex w-full justify-end gap-2 sm:w-auto">
                    {candidates.length > 0 ? (
                      <select
                        className="input w-44 py-1"
                        defaultValue=""
                        onChange={(e) => e.target.value && match(l.id, e.target.value, l.date)}
                      >
                        <option value="">Match with…</option>
                        {candidates.map((c) => (
                          <option key={c.voucherNo} value={c.voucherNo}>
                            {c.voucherNo} ({fmtDate(c.date)})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <button className="btn-ghost px-2.5 py-1 text-xs" onClick={() => bookLine(l.id)}>
                        Book as {amt < 0 ? "bank charges" : "other income"}
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
            {!view.unmatched.length && (
              <li className="py-3 text-sm text-slate-500">Every statement line is matched.</li>
            )}
          </ul>
        </Card>
      </div>

      <Card title="Recently cleared">
        <ul className="divide-y divide-slate-100">
          {view.cleared.slice(0, 10).map((v) => (
            <li key={v.voucherNo} className="flex items-center gap-3 py-2 text-sm">
              <span className="w-28 text-slate-500">{fmtDate(v.date)}</span>
              <span className="flex-1">{v.voucherNo}</span>
              <Badge tone="good">Cleared {fmtDate(data.erp.clearance[v.voucherNo])}</Badge>
              <span className="w-32 text-right tabular-nums">{fmtMoney(v.amount)}</span>
              <button
                className="text-xs text-slate-500 hover:text-red-600"
                onClick={() =>
                  run((d) => {
                    delete d.erp.clearance[v.voucherNo];
                    for (const l of recs(d, "bank-transaction"))
                      if (l.matchedVoucher === v.voucherNo) l.matchedVoucher = "";
                  })
                }
              >
                Undo
              </button>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
