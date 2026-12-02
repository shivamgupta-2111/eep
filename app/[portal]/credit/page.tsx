"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { useStore } from "@/lib/store";
import { creditRows, reminderLink, type CreditRow } from "@/lib/erp/credit";
import { DonutChart } from "@/components/charts";
import { Badge, Card, NoAccess, PageHeader, StatCard, TabButtons, Table } from "@/components/ui";
import { fmtDate, fmtMoney } from "@/lib/utils";

type Tab = "due" | "over" | "overdue" | "all";
const TONE = {
  "Over limit": "danger",
  "Near limit": "warn",
  Overdue: "warn",
  OK: "good",
  "No limit": "muted",
} as const;

export default function CreditPage() {
  const { data, user } = useStore();
  const [tab, setTab] = useState<Tab>("due");
  const [open, setOpen] = useState<string | null>(null);
  const rows = useMemo(() => creditRows(data).sort((a, b) => b.due - a.due), [data]);
  if (user!.role !== "admin" && user!.role !== "executive") return <NoAccess />;
  const base = `/${user!.role}`;

  const due = rows.filter((r) => r.due > 0);
  const list =
    tab === "over"
      ? rows.filter((r) => r.status === "Over limit")
      : tab === "overdue"
        ? rows.filter((r) => r.overdue > 0)
        : tab === "due"
          ? due
          : rows;
  const total = due.reduce((s, r) => s + r.due, 0);
  const overdue = due.reduce((s, r) => s + r.overdue, 0);
  const age = (lo: number, hi: number) =>
    due
      .flatMap((r) => r.bills)
      .filter((b) => b.daysLate >= lo && b.daysLate <= hi)
      .reduce((s, b) => s + b.outstanding, 0);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Credit control"
        subtitle="Who owes us, against their credit limit. A sales invoice that would take a customer past their limit is stopped until they pay or the limit is raised."
      />

      <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
        <StatCard
          label="Customers owe us"
          value={fmtMoney(total)}
          hint={`${due.length} customers with dues`}
        />
        <StatCard
          label="Overdue"
          value={fmtMoney(overdue)}
          tone={overdue ? "danger" : "good"}
          hint="Past their payment terms"
        />
        <StatCard
          label="Over limit"
          value={rows.filter((r) => r.status === "Over limit").length}
          tone="danger"
          hint="New credit bills are blocked"
        />
        <StatCard
          label="Near limit"
          value={rows.filter((r) => r.status === "Near limit").length}
          tone="warn"
          hint="80% or more of the limit used"
        />
      </div>

      <div className="grid gap-8 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <TabButtons
            tabs={[
              { id: "due", label: "With dues", count: due.length },
              { id: "overdue", label: "Overdue", count: rows.filter((r) => r.overdue > 0).length },
              {
                id: "over",
                label: "Over limit",
                count: rows.filter((r) => r.status === "Over limit").length,
              },
              { id: "all", label: "All customers", count: rows.length },
            ]}
            active={tab}
            onChange={setTab}
          />
          <div className="mt-4">
            <Table
              empty={!list.length}
              head={
                <tr>
                  <th className="th">Customer</th>
                  <th className="th text-right">Due</th>
                  <th className="th">Limit used</th>
                  <th className="th text-right">Overdue</th>
                  <th className="th">Status</th>
                  <th className="th" />
                </tr>
              }
            >
              {list.map((r) => (
                <Rows
                  key={r.name}
                  r={r}
                  base={base}
                  open={open === r.name}
                  toggle={() => setOpen(open === r.name ? null : r.name)}
                  firm={data.settings.firmName}
                />
              ))}
            </Table>
          </div>
        </div>
        <Card title="How old the dues are" subtitle="Days past the payment terms">
          <DonutChart
            money
            centerLabel="Owed"
            data={[
              { label: "Not yet due", value: age(0, 0), color: "#10b981" },
              { label: "1–30 days late", value: age(1, 30), color: "#e8a317" },
              { label: "31–60 days late", value: age(31, 60), color: "#eb6834" },
              { label: "60+ days late", value: age(61, 1e6), color: "#e0457b" },
            ]}
          />
        </Card>
      </div>
    </div>
  );
}

function Rows({
  r,
  base,
  open,
  toggle,
  firm,
}: {
  r: CreditRow;
  base: string;
  open: boolean;
  toggle: () => void;
  firm: string;
}) {
  const pct = r.limit > 0 ? Math.min(100, (r.due / r.limit) * 100) : 0;
  return (
    <>
      <tr className="cursor-pointer hover:bg-slate-900/[0.02]" onClick={toggle}>
        <td className="td">
          <p className="font-medium text-slate-900">{r.name}</p>
          <p className="text-xs text-slate-500">
            {r.customer.customerGroup} · {r.customer.paymentTermsDays ?? 30} days terms
          </p>
        </td>
        <td className="td text-right font-semibold tabular-nums">{fmtMoney(r.due)}</td>
        <td className="td min-w-[160px]">
          {r.limit > 0 ? (
            <div className="flex items-center gap-2">
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-900/10">
                <span
                  className={`block h-full rounded-full ${pct >= 100 ? "bg-red-500" : pct >= 80 ? "bg-amber-500" : "bg-emerald-500"}`}
                  style={{ width: `${pct}%` }}
                />
              </span>
              <span className="w-16 text-right text-xs tabular-nums text-slate-500">{fmtMoney(r.limit)}</span>
            </div>
          ) : (
            <span className="text-xs text-slate-400">No limit</span>
          )}
        </td>
        <td className="td text-right tabular-nums">
          {r.overdue > 0 ? (
            <span className="text-red-700">
              {fmtMoney(r.overdue)}
              <span className="block text-xs text-slate-500">{r.oldestDays} days late</span>
            </span>
          ) : (
            "—"
          )}
        </td>
        <td className="td">
          <Badge tone={TONE[r.status]}>{r.status}</Badge>
        </td>
        <td className="td text-right" onClick={(e) => e.stopPropagation()}>
          {r.due > 0 && (
            <a
              href={reminderLink(r, firm)}
              target="_blank"
              rel="noreferrer"
              className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
              title="Send a payment reminder on WhatsApp"
              aria-label={`WhatsApp reminder to ${r.name}`}
            >
              <MessageCircle size={15} />
            </a>
          )}
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={6} className="bg-slate-900/[0.02] px-4 py-3">
            {r.bills.length ? (
              <ul className="space-y-1 text-sm">
                {r.bills.map((b) => (
                  <li key={b.voucherNo} className="flex flex-wrap items-center gap-3">
                    <span className="font-medium text-slate-800">{b.voucherNo}</span>
                    <span className="text-slate-500">{fmtDate(b.date)}</span>
                    <span className="ml-auto tabular-nums">{fmtMoney(b.outstanding)}</span>
                    {b.daysLate > 0 ? (
                      <Badge tone="danger">{b.daysLate} days late</Badge>
                    ) : (
                      <Badge tone="good">not yet due</Badge>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">Nothing due.</p>
            )}
            <Link
              href={`${base}/app/customer/${r.customer.id}`}
              className="mt-2 inline-block text-sm font-medium text-blue-700 hover:underline"
            >
              Open customer (limit and terms) →
            </Link>
          </td>
        </tr>
      )}
    </>
  );
}
