"use client";

// Admin dashboard: cash flow and sales trends side by side, each with a "Full report" button
// (hover for a preview, click to open the full report in a new tab).

import { useMemo } from "react";
import { useStore } from "@/lib/store";
import { cashForecast } from "@/lib/erp/cashflow";
import { salesTrends } from "@/lib/erp/trends";
import { AreaChartBox, BarChartBox } from "@/components/charts";
import { Card } from "@/components/ui";
import { ChangeChip } from "@/components/TrendBits";
import { FullReportButton } from "@/components/FullView";
import { fmtMoney, fmtNum } from "@/lib/utils";

const Figure = ({ label, value, tone }: { label: string; value: string; tone?: string }) => (
  <div className="min-w-0">
    <p className="text-[11px] text-slate-500">{label}</p>
    <p className={`truncate text-base font-semibold tabular-nums ${tone ?? "text-slate-900"}`}>{value}</p>
  </div>
);

export default function AdminCashTrends({ base }: { base: string }) {
  const { data } = useStore();
  const f = useMemo(() => cashForecast(data), [data]);
  const t = useMemo(() => salesTrends(data, "30d"), [data]);

  const horizons = [
    { label: "This week", h: f.horizons.week },
    { label: "This month", h: f.horizons.month },
  ];
  const lowWeek = f.lowest;

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Cash flow" subtitle="Cash inflows and outflows, by due date">
        <div className="grid gap-3 sm:grid-cols-2">
          {horizons.map(({ label, h }) => (
            <div
              key={label}
              className="rounded-2xl bg-gradient-to-br from-violet-50/80 via-white to-teal-50/60 p-3 ring-1 ring-violet-100"
            >
              <p className="text-[11px] font-semibold uppercase tracking-wider text-violet-500">{label}</p>
              <div className="mt-1.5 grid grid-cols-3 gap-2">
                <Figure label="Inflows" value={fmtMoney(h.cashIn)} tone="text-teal-700" />
                <Figure label="Outflows" value={fmtMoney(h.cashOut)} tone="text-rose-600" />
                <Figure label="Closing" value={fmtMoney(f.cashNow + h.net)} />
              </div>
            </div>
          ))}
        </div>
        <p className="mt-4 text-xs text-slate-500">
          Cash and bank now <span className="font-semibold text-slate-800">{fmtMoney(f.cashNow)}</span> ·
          lowest in the next 13 weeks{" "}
          <span className={`font-semibold ${lowWeek.balance < 0 ? "text-rose-600" : "text-slate-800"}`}>
            {fmtMoney(lowWeek.balance)}
          </span>{" "}
          ({lowWeek.week.toLowerCase() === "this week" ? "this week" : `week of ${lowWeek.week}`})
        </p>
        <div className="mt-2">
          <BarChartBox
            data={f.weeks}
            xKey="week"
            money
            height={200}
            series={[
              { key: "cashIn", label: "Cash inflows", color: "#1baf7a" },
              { key: "cashOut", label: "Cash outflows", color: "#eb6834" },
            ]}
          />
        </div>
        <div className="table-foot no-print mt-3">
          <span>
            {f.lines.length} invoices, bills and orders
            {f.overdueIn > 0 && <> · {fmtMoney(f.overdueIn)} overdue receivables</>}
          </span>
          <FullReportButton href={`${base}/cash-forecast?full=1`} label="Full report" />
        </div>
      </Card>

      <Card title="Sales trends" subtitle={`Last 30 days vs ${t.range.vs}`}>
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "Sales", value: fmtMoney(t.sales.cur), ch: t.sales.change },
            { label: "Bills", value: fmtNum(t.orders.cur), ch: t.orders.change },
            { label: "Average bill", value: fmtMoney(t.avg.cur), ch: t.avg.change },
          ].map((k) => (
            <div key={k.label} className="rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-100">
              <p className="text-[11px] text-slate-500">{k.label}</p>
              <p className="truncate text-base font-semibold tabular-nums text-slate-900">{k.value}</p>
              <div className="mt-1">
                <ChangeChip value={k.ch} />
              </div>
            </div>
          ))}
        </div>
        <div className="mt-4">
          <AreaChartBox
            data={t.daily}
            xKey="day"
            money
            height={228}
            series={[
              { key: "current", label: "Last 30 days", color: "#2a78d6" },
              { key: "previous", label: "30 days before", color: "#a3aebf" },
            ]}
          />
        </div>
        <div className="table-foot no-print mt-3">
          <span>
            {t.top[0] ? (
              <>
                Best seller: <span className="font-medium text-slate-700">{t.top[0].label}</span> (
                {fmtMoney(t.top[0].cur)})
              </>
            ) : (
              "Items, sections, stores and customers"
            )}
          </span>
          <FullReportButton href={`${base}/trends?full=1`} label="Full report" />
        </div>
      </Card>
    </div>
  );
}
