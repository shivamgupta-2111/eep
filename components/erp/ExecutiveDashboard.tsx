"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { ArrowRight, Eye } from "lucide-react";
import { useStore } from "@/lib/store";
import { accountingKpis, monthlyPL, salesKpis, stockKpis, topParties } from "@/lib/erp/kpis";
import { REPORTS, defaultFilters } from "@/lib/erp/reports";
import { EXECUTIVE_LINKS } from "@/lib/erp/modules";
import { FY_LABEL } from "@/lib/erp/seed";
import { BarChartBox, DonutChart, LineChartBox, topSlices } from "@/components/charts";
import { Card, StatCard } from "@/components/ui";
import TargetGauges from "@/components/TargetGauges";
import { ExecutiveInfographics } from "@/components/DashInfographics";
import { cashForecast } from "@/lib/erp/cashflow";
import { fmtMoney } from "@/lib/utils";

export default function ExecutiveDashboard() {
  const { data, user } = useStore();
  const router = useRouter();
  const base = `/${user!.role}`;
  const isExec = user!.role === "executive";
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
      <div aria-hidden className="dash-bg pointer-events-none fixed inset-0 -z-10" />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Good {hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening"}, {user!.name.split(" ")[0]}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {data.settings.firmName} · financial year {FY_LABEL}
          </p>
        </div>
        {isExec ? (
          <span className="badge bg-slate-100 text-slate-600 ring-1 ring-slate-200">
            <Eye size={12} /> View-only access
          </span>
        ) : (
          <span className="badge bg-violet-50 text-violet-700 ring-1 ring-violet-200">
            <Eye size={12} /> Executive view · what the board sees
          </span>
        )}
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
          label={v.acc.gstPayable >= 0 ? "GST/HST payable" : "GST/HST refund"}
          value={fmtMoney(Math.abs(v.acc.gstPayable))}
        />
        <StatCard
          label="Delivered, not billed"
          value={fmtMoney(v.sales.toBillValue)}
          hint={`${v.sales.toBill} delivery notes`}
          tone={v.sales.toBill ? "warn" : "good"}
        />
      </div>

      <ExecutiveInfographics
        pl={v.pl}
        acc={v.acc}
        arBuckets={(v.ar.chart!.data! as Record<string, unknown>[]).map((r) => ({
          label: String(r.bucket),
          value: Number(r[v.ar.chart!.series[0].key] ?? 0),
        }))}
      />

      <CashOutlook />

      <TargetGauges />

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card title="Income, expenses and profit" subtitle="Last 8 months">
            <BarChartBox
              data={v.pl}
              xKey="month"
              money
              onSelect={() => router.push(`${base}/report/profit-and-loss`)}
              selectHint="Click for the Profit and Loss"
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
            onSelect={() => router.push(`${base}/report/profitability?groupBy=Section`)}
            selectHint="Click for profitability"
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
            onSelect={() => router.push(`${base}/report/cash-flow`)}
            selectHint="Click for the cash flow"
            series={v.cf.chart!.series}
          />
        </Card>
        <Card title="Top customers" subtitle="Sales this year">
          <DonutChart
            money
            centerLabel="Sales"
            onSelect={(sl) =>
              sl.label !== "Other" &&
              router.push(`${base}/report/sales-register?party=${encodeURIComponent(sl.label)}`)
            }
            data={topSlices(v.top.map((t) => ({ label: String(t.name), value: Number(t.value) })))}
          />
        </Card>
        <Card title="Money owed to us, by age">
          <DonutChart
            money
            centerLabel="Owed to us"
            onSelect={() => router.push(`${base}/report/accounts-receivable`)}
            data={(v.ar.chart!.data! as Record<string, unknown>[]).map((r, i) => ({
              label: String(r.bucket),
              value: Number(r[v.ar.chart!.series[0].key] ?? 0),
              // fresher money green, older money turning red
              color: ["#10b981", "#84cc16", "#f59e0b", "#f97316", "#ef4444"][i] ?? "#ef4444",
            }))}
          />
        </Card>
      </div>

      <div className="grid gap-5 md:grid-cols-3">
        {EXECUTIVE_LINKS.map((g) => (
          <section
            key={g.title}
            id={g.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}
            className="card scroll-mt-20 p-5 target:rounded-2xl target:bg-violet-400/[0.06]"
          >
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">{g.title}</h3>
            <ul className="space-y-0.5">
              {g.links.map((l) =>
                l.tabs ? (
                  <li key={l.href} className="py-1">
                    <Link
                      href={`${base}/${l.href}`}
                      className="block rounded-lg px-2 py-1 text-sm font-medium text-slate-800 hover:bg-slate-50"
                    >
                      {l.label}
                    </Link>
                    <div className="mt-1 flex flex-wrap gap-1 pl-2">
                      {l.tabs.map((t) => (
                        <Link
                          key={t.href}
                          href={`${base}/${t.href}`}
                          className="rounded-md bg-slate-900/[0.04] px-2 py-0.5 text-xs text-slate-600 hover:bg-violet-500 hover:text-white"
                        >
                          {t.label}
                        </Link>
                      ))}
                    </div>
                  </li>
                ) : (
                  <li key={l.href}>
                    <Link
                      href={`${base}/${l.href}`}
                      className="group flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
                    >
                      {l.label}
                      <ArrowRight
                        size={14}
                        className="ml-auto opacity-0 transition group-hover:opacity-100"
                      />
                    </Link>
                  </li>
                ),
              )}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

/** cash coming in and going out this week and this month, from the forecast */
function CashOutlook() {
  const { data, user } = useStore();
  const base = `/${user!.role}`;
  const f = useMemo(() => cashForecast(data), [data]);
  const cols = [
    { label: "This week", t: f.horizons.week },
    { label: "This month", t: f.horizons.month },
  ];
  return (
    <Link
      href={`${base}/cash-forecast`}
      className="card group block transition hover:-translate-y-0.5 hover:shadow-lg"
      aria-label="Open the cash flow forecast"
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 font-semibold text-slate-900">
            <span className="h-4 w-1 rounded-full bg-gradient-to-b from-rose-400 via-violet-400 to-teal-400" />
            Cash flow forecast
          </h3>
          <p className="pl-3 text-xs text-slate-500">
            Invoices and bills by due date, plus counter sales and running costs at the recent rate
          </p>
        </div>
        <span className="flex items-center gap-1 text-sm font-medium text-violet-700">
          Open <ArrowRight size={14} className="transition group-hover:translate-x-0.5" />
        </span>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {cols.map(({ label, t }) => (
          <div
            key={label}
            className="rounded-2xl bg-gradient-to-br from-violet-50/80 via-white to-teal-50/60 p-4 ring-1 ring-violet-100"
          >
            <p className="text-xs font-semibold uppercase tracking-wider text-violet-500">{label}</p>
            <div className="mt-2 grid grid-cols-3 gap-3">
              <div>
                <p className="text-xs text-slate-500">Coming in</p>
                <p className="text-lg font-semibold tabular-nums text-teal-700">{fmtMoney(t.cashIn)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Going out</p>
                <p className="text-lg font-semibold tabular-nums text-rose-600">{fmtMoney(t.cashOut)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Cash at the end</p>
                <p className="text-lg font-semibold tabular-nums text-slate-900">
                  {fmtMoney(f.cashNow + t.net)}
                </p>
              </div>
            </div>
          </div>
        ))}
      </div>
    </Link>
  );
}
