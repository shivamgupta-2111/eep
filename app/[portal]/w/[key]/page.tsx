"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { useStore } from "@/lib/store";
import { WORKSPACES, workspaceGroups } from "@/lib/erp/workspaces";
import { dashData } from "@/lib/erp/dashboard";
import { creditRows } from "@/lib/erp/credit";
import { reorderRows } from "@/lib/erp/reorder";
import { isOpen, transfers } from "@/lib/erp/stores";
import { accountingKpis } from "@/lib/erp/kpis";
import { stockValues } from "@/lib/analytics";
import { poOverdue, poValue } from "@/lib/perf";
import { todoItems } from "@/lib/erp/todo";
import { recs } from "@/lib/erp/ledger";
import { NoAccess, PageHeader, StatCard } from "@/components/ui";
import LinkGroups from "@/components/LinkGroups";
import { fmtMoney, isoDate } from "@/lib/utils";

/** a workspace: its key numbers, the 2–3 things people do most, and every screen in it */
export default function WorkspacePage() {
  const { key, portal } = useParams<{ key: string; portal: string }>();
  const { data, user } = useStore();
  const w = WORKSPACES.find((x) => x.key === key);
  const tiles = useMemo(() => (w ? kpis(w.key) : []), [w, data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!w || user!.role !== "admin") return <NoAccess />;

  function kpis(
    k: string,
  ): {
    label: string;
    value: string | number;
    hint?: string;
    tone?: "default" | "warn" | "danger" | "good";
  }[] {
    if (k === "sell") {
      const m = dashData(data, { period: "mtd", from: "", to: "", section: "all", store: "all" });
      const c = creditRows(data);
      const today = isoDate();
      const bills = recs(data, "pos-invoice").filter(
        (b) => b.docstatus === 1 && b.postingDate === today && !b.isReturn,
      );
      return [
        { label: "Sales this month", value: fmtMoney(m.sales.cur), tone: "good" },
        {
          label: "Counter bills today",
          value: bills.length,
          hint: fmtMoney(bills.reduce((s, b) => s + b.roundedTotal, 0)),
        },
        { label: "Accounts receivable", value: fmtMoney(c.reduce((s, r) => s + r.due, 0)) },
        { label: "Overdue", value: fmtMoney(c.reduce((s, r) => s + r.overdue, 0)), tone: "danger" },
      ];
    }
    if (k === "buy") {
      const rr = reorderRows(data);
      const open = data.purchaseOrders.filter((p) => p.status === "sent" || p.status === "partial");
      return [
        {
          label: "Out or short",
          value: rr.filter((r) => r.status === "Out" || r.status === "Short for stores").length,
          tone: "danger",
        },
        { label: "Running low", value: rr.filter((r) => r.status === "Low").length, tone: "warn" },
        {
          label: "On order",
          value: fmtMoney(open.reduce((s, p) => s + poValue(p), 0)),
          hint: `${open.length} purchase orders`,
        },
        { label: "Late deliveries", value: open.filter((p) => poOverdue(p)).length, tone: "warn" },
      ];
    }
    if (k === "stock") {
      const v = stockValues(data);
      const t = transfers(data).filter(isOpen);
      return [
        { label: "Stock value", value: fmtMoney(v.total), hint: "Warehouse, at cost" },
        { label: "Grocery", value: fmtMoney(v.grocery) },
        { label: "Bright Idea", value: fmtMoney(v.bright) },
        {
          label: "Going to stores",
          value: t.length,
          hint: `${t.filter((x) => x.stage === "In transit").length} on the road`,
          tone: "good",
        },
      ];
    }
    if (k === "money") {
      const a = accountingKpis(data);
      return [
        { label: "Cash and bank", value: fmtMoney(a.cash) },
        { label: "Receivable", value: fmtMoney(a.receivable), hint: "Accounts receivable" },
        { label: "Payable", value: fmtMoney(a.payable), hint: "Accounts payable", tone: "warn" },
        {
          label: "Net profit this year",
          value: fmtMoney(a.netProfit),
          hint: `${a.margin.toFixed(1)}% of income`,
          tone: "good",
        },
      ];
    }
    const today = isoDate();
    return [
      {
        label: "Approvals waiting",
        value: data.approvals.filter((a) => a.status === "pending").length,
        tone: "warn",
      },
      {
        label: "Tasks open",
        value: data.tasks.filter((t) => !t.done).length,
        hint: `${data.tasks.filter((t) => t.done && (t.doneAt ?? "").slice(0, 10) === today).length} done today`,
      },
      {
        label: "Urgent handover notes",
        value: data.handover.filter((n) => n.priority === "urgent" && !n.acknowledgedBy.includes(user!.name))
          .length,
      },
      { label: "Active logins", value: data.users.filter((u) => u.active).length },
    ];
  }

  const waiting = todoItems(data).length;
  return (
    <div className="space-y-8">
      <PageHeader
        title={w.label}
        subtitle={w.blurb}
        accent={w.color}
        actions={
          <>
            {w.shortcuts.map((s) => (
              <Link
                key={s.href}
                href={`/${portal}/${s.href}`}
                className={s.primary ? "btn-primary" : "btn-ghost"}
              >
                {s.label}
              </Link>
            ))}
          </>
        }
      />
      <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
        {tiles.map((t) => (
          <StatCard key={t.label} label={t.label} value={t.value} hint={t.hint} tone={t.tone} />
        ))}
      </div>
      {waiting > 0 && (
        <Link
          href={`/${portal}/todo`}
          className="flex items-center gap-3 rounded-2xl bg-gradient-to-r from-violet-600/10 to-rose-300/5 px-4 py-3 text-sm text-slate-700 hover:from-violet-600/15"
        >
          <span className="grid h-7 w-7 place-items-center rounded-full bg-violet-500 text-xs font-bold text-white">
            {waiting}
          </span>
          jobs are waiting across the business: approvals, deliveries, POs to send and more.
          <span className="ml-auto flex items-center gap-1 font-medium text-violet-700">
            Open Action Centre <ArrowRight size={14} />
          </span>
        </Link>
      )}
      <LinkGroups groups={workspaceGroups(w, user!.role)} portal={portal} />
    </div>
  );
}
