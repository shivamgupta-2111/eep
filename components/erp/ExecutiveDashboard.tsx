"use client";

import Link from "next/link";
import { useMemo } from "react";
import { ArrowRight, Eye } from "lucide-react";
import { useStore } from "@/lib/store";
import { accountingKpis, monthlyPL, salesKpis, stockKpis, topParties } from "@/lib/erp/kpis";
import { REPORTS, defaultFilters } from "@/lib/erp/reports";
import { EXECUTIVE_LINKS } from "@/lib/erp/modules";
import { FY_LABEL } from "@/lib/erp/seed";
import { BarChartBox, LineChartBox } from "@/components/charts";
import { Card, StatCard } from "@/components/ui";
import { fmtMoney } from "@/lib/utils";

export default function ExecutiveDashboard() {
  const { data, user } = useStore();
  const v = useMemo(() => {
    const acc = accountingKpis(data);
    const sales = salesKpis(data);
    const stock = stockKpis(data);
    const pl = monthlyPL(data, 8);
    const prev = pl[pl.length - 2]?.income ?? 0;
    const cur = pl[pl.length - 1]?.income ?? 0;
    const cons = REPORTS.consolidated.run(data, defaultFilters());
    const cf = REPORTS["cash-flow"].run(data, { ...defaultFilters(), periodicity: "Monthly" });
    const ar = REPORTS["accounts-receivable"].run(data, { ...defaultFilters(), groupBy: "Invoice" });
    return {
      acc,
      sales,
      stock,
      pl,
      change: prev ? ((cur - prev) / prev) * 100 : 0,
      cons,
      cf,
      ar,
      top: topParties(data, "Customer", 6),
    };
  }, [data]);
  const hour = new Date().getHours();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Good {hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening"}, {user!.name.split(" ")[0]}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {data.settings.firmName} · financial year {FY_LABEL}
          </p>
        </div>
        <span className="badge bg-slate-100 text-slate-600 ring-1 ring-slate-200">
          <Eye size={12} /> View-only access
        </span>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Revenue this year"
          value={fmtMoney(v.acc.income)}
          hint={`This month ${fmtMoney(v.sales.thisMonth)} (${v.change >= 0 ? "▲" : "▼"} ${Math.abs(v.change).toFixed(0)}% vs last month, so far)`}
        />
        <StatCard
          label="Net profit this year"
          value={fmtMoney(v.acc.netProfit)}
          hint={`${v.acc.margin.toFixed(1)}% net margin`}
          tone={v.acc.netProfit >= 0 ? "good" : "danger"}
        />
        <StatCard label="Cash and bank" value={fmtMoney(v.acc.cash)} />
        <StatCard
          label="Stock value"
          value={fmtMoney(v.stock.value)}
          hint={`${v.stock.low} items at re-order level`}
        />
        <StatCard
          label="Customers owe us"
          value={fmtMoney(v.acc.receivable)}
          hint={`${fmtMoney(v.sales.overdue)} older than 30 days`}
          tone={v.sales.overdue > 0 ? "warn" : "default"}
        />
        <StatCard label="We owe suppliers" value={fmtMoney(v.acc.payable)} />
        <StatCard
          label={v.acc.gstPayable >= 0 ? "GST payable" : "GST credit"}
          value={fmtMoney(Math.abs(v.acc.gstPayable))}
        />
        <StatCard
          label="Delivered, not billed"
          value={fmtMoney(v.sales.toBillValue)}
          hint={`${v.sales.toBill} delivery notes`}
          tone={v.sales.toBill ? "warn" : "good"}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card title="Income, expenses and profit" subtitle="Last 8 months">
            <BarChartBox
              data={v.pl}
              xKey="month"
              money
              series={[
                { key: "income", label: "Income", color: "#2a78d6" },
                { key: "expenses", label: "Expenses", color: "#eb6834" },
                { key: "profit", label: "Profit", color: "#1baf7a" },
              ]}
            />
          </Card>
        </div>
        <Card title="Profit by section" subtitle="This financial year">
          <BarChartBox
            data={v.cons.chart!.data!}
            xKey="section"
            money
            height={280}
            series={v.cons.chart!.series}
          />
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Cash and bank" subtitle="Month-end balance">
          <LineChartBox
            data={v.cf.chart!.data!}
            xKey="period"
            money
            height={240}
            series={v.cf.chart!.series}
          />
        </Card>
        <Card title="Top customers" subtitle="Sales this year">
          <BarChartBox
            data={v.top}
            xKey="name"
            horizontal
            money
            height={240}
            series={[{ key: "value", label: "Sales", color: "#2a78d6" }]}
          />
        </Card>
        <Card title="Money owed to us, by age">
          <BarChartBox
            data={v.ar.chart!.data!}
            xKey="bucket"
            money
            height={240}
            series={v.ar.chart!.series}
          />
        </Card>
      </div>

      <div className="grid gap-5 md:grid-cols-3">
        {EXECUTIVE_LINKS.map((g) => (
          <section key={g.title} className="card p-5">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">{g.title}</h3>
            <ul className="space-y-0.5">
              {g.links.map((l) => (
                <li key={l.href}>
                  <Link
                    href={`/executive/${l.href}`}
                    className="group flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
                  >
                    {l.label}
                    <ArrowRight size={14} className="ml-auto opacity-0 transition group-hover:opacity-100" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
