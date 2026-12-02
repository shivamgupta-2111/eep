"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import { useStore } from "@/lib/store";
import { balance, isDebitNormal } from "@/lib/erp/ledger";
import type { Account, AccountType } from "@/lib/erp/types";
import { Field, Modal, NoAccess, PageHeader } from "@/components/ui";
import { fmtMoney } from "@/lib/utils";

const TYPES: AccountType[] = [
  "",
  "Bank",
  "Cash",
  "Receivable",
  "Payable",
  "Stock",
  "Tax",
  "Fixed Asset",
  "Cost of Goods Sold",
  "Stock Adjustment",
  "Expenses Included In Valuation",
  "Income Account",
  "Expense Account",
  "Round Off",
  "Equity",
  "Loan",
];

export default function ChartOfAccounts() {
  const { portal } = useParams<{ portal: string }>();
  const { data, user, update } = useStore();
  const [open, setOpen] = useState<Set<string>>(
    () =>
      new Set([
        "assets",
        "liabilities",
        "equity",
        "income",
        "expenses",
        "current-assets",
        "current-liabilities",
        "direct-income",
        "indirect-expenses",
      ]),
  );
  const [adding, setAdding] = useState<{
    name: string;
    number: string;
    parent: string;
    isGroup: boolean;
    accountType: AccountType;
  } | null>(null);
  const [err, setErr] = useState("");

  const balances = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of data.erp.accounts)
      m.set(a.id, (isDebitNormal(a.rootType) ? 1 : -1) * balance(data, a.id));
    return m;
  }, [data]);

  if (user!.role !== "admin") return <NoAccess />;

  const children = (id: string | null) =>
    data.erp.accounts.filter((a) => a.parent === id).sort((a, b) => a.number.localeCompare(b.number));
  const rows: { a: Account; depth: number }[] = [];
  const walk = (id: string | null, depth: number) => {
    for (const a of children(id)) {
      rows.push({ a, depth });
      if (a.isGroup && open.has(a.id)) walk(a.id, depth + 1);
    }
  };
  walk(null, 0);
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Chart of Accounts"
        subtitle="Every ledger account, grouped. Balances are as of today, shown on each account's normal side."
        actions={
          <>
            <button
              className="btn-ghost"
              onClick={() => setOpen(new Set(data.erp.accounts.filter((a) => a.isGroup).map((a) => a.id)))}
            >
              Expand all
            </button>
            <button
              className="btn-primary"
              onClick={() =>
                setAdding({
                  name: "",
                  number: "",
                  parent: "indirect-expenses",
                  isGroup: false,
                  accountType: "Expense Account",
                })
              }
            >
              <Plus size={16} /> New account
            </button>
          </>
        }
      />
      <div className="card overflow-x-auto">
        <table className="pin-first min-w-full">
          <thead className="bg-slate-50">
            <tr>
              <th className="th">Ledger Account</th>
              <th className="th">Document No.</th>
              <th className="th">Transaction Type</th>
              <th className="th text-right">Closing Balance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map(({ a, depth }) => (
              <tr key={a.id} className="hover:bg-slate-50">
                <td
                  className="td"
                  style={{ paddingLeft: `calc(16px + ${depth} * var(--indent-step, 22px))` }}
                >
                  {a.isGroup ? (
                    <button
                      className="flex items-center gap-1.5 font-semibold text-slate-900"
                      onClick={() => toggle(a.id)}
                    >
                      {open.has(a.id) ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      {a.name}
                    </button>
                  ) : (
                    <Link
                      href={`/${portal}/report/general-ledger?account=${a.id}`}
                      className="pl-5 text-slate-700 hover:text-sky-700 hover:underline"
                    >
                      {a.name}
                    </Link>
                  )}
                </td>
                <td className="td tabular-nums text-slate-500">{a.number}</td>
                <td className="td text-slate-500">{a.accountType || (a.isGroup ? "Group" : "")}</td>
                <td
                  className={`td text-right tabular-nums ${a.isGroup ? "font-semibold" : ""} ${(balances.get(a.id) ?? 0) < 0 ? "text-red-700" : ""}`}
                >
                  {fmtMoney(balances.get(a.id) ?? 0)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal open={!!adding} onClose={() => setAdding(null)} title="New account">
        {adding && (
          <form
            className="grid gap-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              const parent = data.erp.accounts.find((a) => a.id === adding.parent);
              if (!adding.name.trim() || !parent) return setErr("Enter a name and pick a parent group");
              if (data.erp.accounts.some((a) => a.name.toLowerCase() === adding.name.trim().toLowerCase()))
                return setErr("An account with this name already exists");
              update((d) => {
                d.erp.accounts.push({
                  id: `acc-${Date.now().toString(36)}`,
                  name: adding.name.trim(),
                  number: adding.number || String(Number(parent.number) + 50),
                  parent: parent.id,
                  isGroup: adding.isGroup,
                  rootType: parent.rootType,
                  accountType: adding.accountType,
                });
              });
              setAdding(null);
              setErr("");
            }}
          >
            <div className="sm:col-span-2">
              <Field label="Account name">
                <input
                  className="input"
                  autoFocus
                  value={adding.name}
                  onChange={(e) => setAdding({ ...adding, name: e.target.value })}
                />
              </Field>
            </div>
            <Field label="Account number">
              <input
                className="input"
                value={adding.number}
                onChange={(e) => setAdding({ ...adding, number: e.target.value })}
                placeholder="e.g. 5295"
              />
            </Field>
            <Field label="Parent group">
              <select
                className="input"
                value={adding.parent}
                onChange={(e) => setAdding({ ...adding, parent: e.target.value })}
              >
                {data.erp.accounts
                  .filter((a) => a.isGroup)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.number} · {a.name}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Account type">
              <select
                className="input"
                value={adding.accountType}
                onChange={(e) => setAdding({ ...adding, accountType: e.target.value as AccountType })}
              >
                {TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t || "None"}
                  </option>
                ))}
              </select>
            </Field>
            <label className="mt-6 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={adding.isGroup}
                onChange={(e) => setAdding({ ...adding, isGroup: e.target.checked })}
              />
              Group (has sub-accounts)
            </label>
            {err && <p className="sm:col-span-2 text-sm text-red-600">{err}</p>}
            <div className="sm:col-span-2 flex justify-end">
              <button className="btn-primary">Add account</button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
