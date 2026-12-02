"use client";

import { useMemo, useState } from "react";
import { TrendingDown, TrendingUp } from "lucide-react";
import { useStore } from "@/lib/store";
import { LONG, PERIODS, monthlySales, salesTrends, yearOverYear, type Period } from "@/lib/erp/trends";
import { AreaChartBox, BarChartBox, LineChartBox } from "@/components/charts";
import { Card, NoAccess, PageHeader, StatCard, TabButtons } from "@/components/ui";
import { ChangeBars, ChangeChip, CompareBars } from "@/components/TrendBits";
import { ShortList } from "@/components/FullView";
import { fmtDate, fmtMoney, fmtNum } from "@/lib/utils";

export default function TrendsPage() {
  const { data, user } = useStore();
  const [period, setPeriod] = useState<Period>("30d");
  const t = useMemo(() => salesTrends(data, period), [data, period]);
  const span = LONG[period] ?? 12;
  const months = useMemo(() => monthlySales(data, span), [data, span]);
  const yoy = useMemo(() => yearOverYear(data, 3), [data]);
  if (user!.role !== "admin" && user!.role !== "executive") return <NoAccess />;

  // the running month is never complete, so it is left out of the drops
  const dips = months.slice(0, -1).filter((m) => m.change !== null && m.change <= -20);
  const best = t.top[0]?.cur || 1;
  const vs = `vs ${t.range.vs}`;
  const down = (t.sales.change ?? 0) <= -20;
  const up = (t.sales.change ?? 0) >= 10;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Sales trends"
        subtitle="What's selling, what's growing and what's slipping. Every number is compared with the period just before it."
      />

      <TabButtons tabs={PERIODS} active={period} onChange={setPeriod} />

      {(down || up) && (
        <div
          className={`flex items-start gap-3 rounded-2xl p-4 ${
            down
              ? "bg-gradient-to-r from-red-500/15 to-orange-500/5 text-red-900"
              : "bg-gradient-to-r from-emerald-500/15 to-teal-500/5 text-emerald-900"
          }`}
        >
          {down ? (
            <TrendingDown className="mt-0.5 shrink-0" size={20} />
          ) : (
            <TrendingUp className="mt-0.5 shrink-0" size={20} />
          )}
          <div>
            <p className="font-semibold">
              Sales are {down ? "down" : "up"} {Math.abs(t.sales.change ?? 0)}%
            </p>
            <p className="text-sm opacity-80">
              {fmtMoney(t.sales.cur)} in {PERIODS.find((p) => p.id === period)!.label.toLowerCase()}, against{" "}
              {fmtMoney(t.sales.prev)} in {t.range.vs}.
              {down &&
                t.falling[0] &&
                ` The biggest drop is ${t.falling[0].label} (${fmtMoney(t.falling[0].prev)} → ${fmtMoney(t.falling[0].cur)}).`}
              {up && t.rising[0] && ` Leading the rise: ${t.rising[0].label}.`}
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
        <StatCard
          label="Sales"
          value={fmtMoney(t.sales.cur)}
          tone={down ? "danger" : "default"}
          hint={<Hint change={t.sales.change} text={`${fmtMoney(t.sales.prev)} ${vs}`} />}
        />
        <StatCard
          label="Orders & bills"
          value={fmtNum(t.orders.cur)}
          hint={<Hint change={t.orders.change} text={`${fmtNum(t.orders.prev)} ${vs}`} />}
        />
        <StatCard
          label="Average order"
          value={fmtMoney(t.avg.cur)}
          hint={<Hint change={t.avg.change} text={`${fmtMoney(t.avg.prev)} ${vs}`} />}
        />
        <StatCard
          label="Gross margin"
          value={`${t.margin.cur.toFixed(1)}%`}
          tone="good"
          hint={<Hint change={t.margin.change} unit=" pts" text={`${t.margin.prev.toFixed(1)}% ${vs}`} />}
        />
      </div>

      {t.long && (
        <p className="-mt-4 text-xs text-slate-500">
          Months before {t.liveFrom ? fmtDate(t.liveFrom) : "the live data"} come from the monthly sales
          history. Items, stores and customers below are from the bills kept in the system since then.
        </p>
      )}

      <Card title={t.long ? "Month by month" : "Day by day"} subtitle={`This period against ${t.range.vs}`}>
        <AreaChartBox
          data={t.daily}
          xKey="day"
          money
          height={260}
          series={[
            { key: "current", label: "This period", color: "#2a78d6" },
            { key: "previous", label: "Period before", color: "#a3aebf" },
          ]}
        />
      </Card>

      <div className="grid gap-8 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <Card title="Top selling items" subtitle="By sales value · from invoices and POS bills">
            {t.top.length ? (
              <ShortList items={t.top} limit={5} noun="items">
                {(shown) => (
                  <ol className="space-y-3">
                    {shown.map((m, i) => (
                      <li key={m.key} className="flex items-center gap-3">
                        <span
                          className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold ${
                            i < 3
                              ? "bg-gradient-to-br from-amber-300 to-orange-400 text-white"
                              : "bg-slate-900/[0.05] text-slate-500"
                          }`}
                        >
                          {i + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-3">
                            <p className="truncate text-sm font-medium text-slate-800">
                              {m.label}
                              {m.sub && (
                                <span className="ml-2 text-xs font-normal text-slate-400">{m.sub}</span>
                              )}
                            </p>
                            <p className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">
                              {fmtMoney(m.cur)}
                            </p>
                          </div>
                          <div className="mt-1 flex items-center gap-3">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-900/[0.05]">
                              <div
                                className="share-seg h-full rounded-full bg-gradient-to-r from-violet-300 to-rose-300"
                                style={{ width: `${(m.cur / best) * 100}%` }}
                              />
                            </div>
                            <span className="w-16 shrink-0 text-right text-xs tabular-nums text-slate-500">
                              {fmtNum(m.qty)} sold
                            </span>
                            <span className="w-16 shrink-0 text-right">
                              <ChangeChip value={m.change} />
                            </span>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </ShortList>
            ) : (
              <p className="py-6 text-sm text-slate-500">No item sales in this period.</p>
            )}
          </Card>
        </div>
        <div className="space-y-8 lg:col-span-2">
          <Card title="Rising fast" subtitle="Biggest gains in sales value">
            <ChangeBars rows={t.rising} kind="up" empty="Nothing is growing against the period before." />
          </Card>
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-3">
        <Card title="By section" subtitle={`This period against ${t.range.vs}`}>
          <CompareBars rows={t.sections} empty="No sales." />
        </Card>
        <Card title="By store" subtitle="Counter sales, this period against before">
          <CompareBars rows={t.stores} empty="No store sales." />
        </Card>
        <Card title="Top customers" subtitle="This period against before">
          <CompareBars rows={t.customers} empty="No customers." />
        </Card>
      </div>

      <div className="grid gap-8 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card title="Sales by month" subtitle={`Last ${span} months`}>
            <BarChartBox
              data={months}
              xKey="month"
              money
              height={260}
              series={[{ key: "sales", label: "Sales", color: "#2a78d6" }]}
            />
          </Card>
        </div>
        <Card title="Months that dropped" subtitle="Down 20% or more on the month before">
          {dips.length ? (
            <ShortList items={dips} limit={5} noun="months">
              {(shown) => (
                <ul className="divide-y divide-slate-200/70">
                  {shown.map((m) => {
                    const i = months.findIndex((x) => x.key === m.key);
                    return (
                      <li key={m.key} className="flex items-center gap-3 py-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-slate-800">{m.month}</p>
                          <p className="text-xs tabular-nums text-slate-500">
                            {fmtMoney(months[i - 1].sales)} → {fmtMoney(m.sales)}
                          </p>
                        </div>
                        <ChangeChip value={m.change} />
                      </li>
                    );
                  })}
                </ul>
              )}
            </ShortList>
          ) : (
            <p className="py-6 text-sm text-slate-500">No big monthly drops in this period.</p>
          )}
        </Card>
      </div>

      <div className="grid gap-8 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card
            title="Year over year"
            subtitle={`Sales by month, ${yoy.years[0]}–${yoy.years[yoy.years.length - 1]}`}
          >
            <LineChartBox
              data={yoy.rows}
              xKey="month"
              money
              height={280}
              series={yoy.years.map((y, i) => ({
                key: String(y),
                label: String(y),
                color: ["#f9a8d4", "#a78bfa", "#2dd4bf"][i] ?? "#94a3b8",
              }))}
            />
          </Card>
        </div>
        <Card title="Yearly totals" subtitle="Calendar years">
          <ul className="divide-y divide-slate-200/70">
            {yoy.totals.map((y, i) => {
              const ch = y.change;
              return (
                <li key={y.year} className="flex items-center gap-3 py-3">
                  <span
                    className="h-3 w-3 shrink-0 rounded-full"
                    style={{ background: ["#f9a8d4", "#a78bfa", "#2dd4bf"][i] }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-800">
                      {y.year}
                      {y.toDate && <span className="ml-2 text-xs font-normal text-slate-400">so far</span>}
                    </p>
                    <p className="text-lg font-semibold tabular-nums text-slate-900">{fmtMoney(y.sales)}</p>
                  </div>
                  <ChangeChip value={ch} />
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-xs text-slate-500">
            Each year against the year before. The year in progress is compared with the same days of last
            year.
          </p>
        </Card>
      </div>
    </div>
  );
}

function Hint({ change, text, unit }: { change: number | null; text: string; unit?: string }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <ChangeChip value={change} unit={unit} />
      <span>{text}</span>
    </span>
  );
}
