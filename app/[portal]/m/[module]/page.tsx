"use client";
import { isoDate } from "@/lib/utils";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo } from "react";
import { ArrowRight, BarChart3, FileText, LayoutList } from "lucide-react";
import { useStore } from "@/lib/store";
import { MODULES, visibleGroups } from "@/lib/erp/modules";
import {
  accountingKpis,
  buyingKpis,
  monthlyPL,
  posKpis,
  salesKpis,
  stockKpis,
  topParties,
} from "@/lib/erp/kpis";
import { REPORTS, defaultFilters } from "@/lib/erp/reports";
import { BarChartBox, DonutChart, topSlices } from "@/components/charts";
import { Badge, Card, NoAccess, PageHeader, StatCard } from "@/components/ui";
import { fmtDate, fmtDateTime, fmtMoney } from "@/lib/utils";
import { item } from "@/lib/erp/ledger";

export default function Workspace() {
  const { module, portal } = useParams<{ module: string; portal: string }>();
  const { data, user } = useStore();
  const mod = MODULES.find((m) => m.key === module);
  const groups = mod ? visibleGroups(mod, user!.role) : [];

  const body = useMemo(() => {
    if (!mod) return null;
    if (mod.key === "accounting") {
      const k = accountingKpis(data);
      const pl = monthlyPL(data, 8);
      const ar = REPORTS["accounts-receivable"].run(data, { ...defaultFilters(), groupBy: "Invoice" });
      return (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label="Cash and bank" value={fmtMoney(k.cash)} />
            <StatCard label="Receivable" value={fmtMoney(k.receivable)} hint="Accounts receivable" />
            <StatCard label="Payable" value={fmtMoney(k.payable)} hint="Accounts payable" tone="warn" />
            <StatCard
              label="Net profit this year"
              value={fmtMoney(k.netProfit)}
              hint={`${k.margin.toFixed(1)}% of income`}
              tone={k.netProfit >= 0 ? "good" : "danger"}
            />
          </div>
          <div className="grid gap-5 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <Card title="Income vs expenses" subtitle="Last 8 months, expenses include cost of goods">
                <BarChartBox
                  data={pl}
                  xKey="month"
                  money
                  series={[
                    { key: "income", label: "Income", color: "#2a78d6" },
                    { key: "expenses", label: "Expenses", color: "#eb6834" },
                  ]}
                />
              </Card>
            </div>
            <Card title="Receivable ageing">
              <BarChartBox
                data={ar.chart!.data!}
                xKey="bucket"
                money
                height={280}
                series={ar.chart!.series}
              />
            </Card>
          </div>
        </>
      );
    }
    if (mod.key === "stock") {
      const k = stockKpis(data);
      return (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label="Stock value" value={fmtMoney(k.value)} hint="At valuation rate" />
            <StatCard label="At or below re-order" value={k.low} tone={k.low ? "warn" : "good"} />
            <StatCard label="Movements (30 days)" value={k.moves30} />
            <StatCard
              label="Batches expiring in 30 days"
              value={k.expiring}
              tone={k.expiring ? "danger" : "good"}
            />
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="Value by warehouse">
              <DonutChart
                money
                side
                centerLabel="Stock value"
                data={topSlices(k.byWarehouse.map((w) => ({ label: w.warehouse, value: w.value })))}
              />
            </Card>
            <Card title="Stock in vs out" subtitle="Value moved per month">
              <BarChartBox
                data={k.flow}
                xKey="month"
                money
                series={[
                  { key: "in", label: "In", color: "#2a78d6" },
                  { key: "out", label: "Out", color: "#eb6834" },
                ]}
              />
            </Card>
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="Top items by value">
              <BarChartBox
                data={k.topItems}
                xKey="name"
                horizontal
                money
                height={300}
                series={[{ key: "value", label: "Value", color: "#6250d6" }]}
              />
            </Card>
            <Card title="Batches expiring soon">
              <ul className="divide-y divide-slate-100">
                {k.expiringBatches.slice(0, 8).map((b) => (
                  <li key={b.id} className="flex items-center gap-3 py-2 text-sm">
                    <Link
                      href={`/${portal}/app/batch/${b.id}`}
                      className="font-medium text-sky-700 hover:underline"
                    >
                      {b.name}
                    </Link>
                    <span className="truncate text-slate-500">{item(data, b.itemCode)?.itemName}</span>
                    <Badge tone={b.expiryDate < isoDate() ? "danger" : "warn"}>
                      {fmtDate(b.expiryDate)}
                    </Badge>
                  </li>
                ))}
                {!k.expiringBatches.length && (
                  <li className="py-3 text-sm text-slate-500">Nothing expiring in the next 30 days.</li>
                )}
              </ul>
            </Card>
          </div>
        </>
      );
    }
    if (mod.key === "buying") {
      const k = buyingKpis(data);
      const an = REPORTS["purchase-analytics"].run(data, { ...defaultFilters(), groupBy: "Section" });
      return (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label="Received this month" value={fmtMoney(k.thisMonth)} />
            <StatCard label="Open purchase orders" value={k.openPO} hint={fmtMoney(k.openPOValue)} />
            <StatCard label="Pending requests" value={k.pendingMR} tone={k.pendingMR ? "warn" : "good"} />
            <StatCard
              label="Payable over 30 days"
              value={fmtMoney(k.payableOverdue)}
              hint={`Total payable ${fmtMoney(k.payable)}`}
              tone="warn"
            />
          </div>
          <div className="grid gap-5 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <Card title="Purchases by section" subtitle="Goods received per month">
                <BarChartBox data={an.chart!.data!} xKey="period" money stacked series={an.chart!.series} />
              </Card>
            </div>
            <Card title="Top suppliers this year">
              <BarChartBox
                data={topParties(data, "Supplier")}
                xKey="name"
                horizontal
                money
                height={280}
                series={[{ key: "value", label: "Purchases", color: "#eb6834" }]}
              />
            </Card>
          </div>
        </>
      );
    }
    const k = salesKpis(data);
    const pos = posKpis(data);
    const an = REPORTS["sales-analytics"].run(data, { ...defaultFilters(), groupBy: "Section" });
    return (
      <>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatCard
            label="Sales this month"
            value={fmtMoney(k.thisMonth)}
            hint={`Year to date ${fmtMoney(k.ytd)}`}
          />
          <StatCard label="Open quotations" value={k.openQuotes} hint={fmtMoney(k.openQuoteValue)} />
          <StatCard
            label="Delivered, not billed"
            value={k.toBill}
            hint={fmtMoney(k.toBillValue)}
            tone={k.toBill ? "warn" : "good"}
          />
          <StatCard
            label="Receivable over 30 days"
            value={fmtMoney(k.overdue)}
            hint={`Total ${fmtMoney(k.receivable)}`}
            tone="warn"
          />
        </div>
        <Card
          title="Shop counters today"
          subtitle={`${pos.bills} bills · ${pos.returns} returns · average bill ${fmtMoney(pos.avg)}`}
          action={
            <Link href={`/${portal}/pos`} className="btn-ghost px-3 py-1.5 text-xs">
              Open POS <ArrowRight size={14} />
            </Link>
          }
        >
          <div className="grid gap-5 md:grid-cols-[220px_minmax(0,1fr)]">
            <div>
              <p className="text-xs text-slate-500">Net takings</p>
              <p className="text-2xl font-semibold tabular-nums">{fmtMoney(pos.takings)}</p>
              <ul className="mt-3 space-y-1 text-sm">
                {Object.entries(pos.modes).map(([m, v]) => (
                  <li key={m} className="flex justify-between">
                    <span className="text-slate-500">{m}</span>
                    <span className="tabular-nums">{fmtMoney(v)}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Open tills</p>
              <ul className="divide-y divide-slate-100">
                {pos.open.map((o) => (
                  <li key={o.name} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">
                        {o.cashier} · {o.counter}
                      </span>
                      <span className="block text-xs text-slate-500">
                        since {o.since ? fmtDateTime(o.since) : ""} · {o.bills} bills
                      </span>
                    </span>
                    <span className="font-semibold tabular-nums">{fmtMoney(o.takings)}</span>
                  </li>
                ))}
                {!pos.open.length && (
                  <li className="py-2 text-sm text-slate-500">No till is open right now.</li>
                )}
              </ul>
            </div>
          </div>
        </Card>
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <Card title="Sales by section" subtitle="Net sales per month">
              <BarChartBox data={an.chart!.data!} xKey="period" money stacked series={an.chart!.series} />
            </Card>
          </div>
          <Card title="Top customers this year">
            <BarChartBox
              data={topParties(data, "Customer")}
              xKey="name"
              horizontal
              money
              height={280}
              series={[{ key: "value", label: "Sales", color: "#2a78d6" }]}
            />
          </Card>
        </div>
      </>
    );
  }, [mod, data, portal]);

  if (!mod) return <p className="text-sm text-slate-500">Unknown module.</p>;
  if (!groups.length) return <NoAccess />;
  const showStats = user!.role === "admin" || mod.key === "stock";

  return (
    <div className="space-y-6">
      <PageHeader title={mod.label} subtitle={mod.blurb} accent={mod.color} />
      {showStats && body}
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {groups.map((g) => (
          <section
            key={g.title}
            id={g.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}
            className="card scroll-mt-20 p-5 target:rounded-2xl target:bg-violet-400/[0.06]"
          >
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">{g.title}</h3>
            <ul className="space-y-0.5">
              {g.links.map((l) => {
                const Icon = l.kind === "report" ? BarChart3 : l.kind === "doc" ? LayoutList : FileText;
                if (l.tabs)
                  return (
                    <li key={l.href} className="py-1">
                      <Link
                        href={`/${portal}/${l.href}`}
                        className="flex items-center gap-2.5 rounded-lg px-2 py-1 text-sm font-medium text-slate-800 hover:bg-slate-50"
                      >
                        <LayoutList size={15} className="text-slate-400" />
                        {l.label}
                      </Link>
                      {/* everything inside, one click each */}
                      <div className="mt-1 flex flex-wrap gap-1 pl-8">
                        {l.tabs.map((t) => (
                          <Link
                            key={t.href}
                            href={`/${portal}/${t.href}`}
                            className="rounded-md bg-slate-900/[0.04] px-2 py-0.5 text-xs text-slate-600 hover:bg-violet-500 hover:text-white"
                          >
                            {t.label}
                          </Link>
                        ))}
                      </div>
                    </li>
                  );
                return (
                  <li key={l.href}>
                    <Link
                      href={`/${portal}/${l.href}`}
                      className="group flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50 hover:text-slate-900"
                    >
                      <Icon size={15} className="text-slate-400" />
                      {l.label}
                      <ArrowRight
                        size={14}
                        className="ml-auto opacity-0 transition group-hover:opacity-100"
                      />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
