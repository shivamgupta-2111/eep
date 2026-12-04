"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Landmark, Scale, TriangleAlert, Wallet } from "lucide-react";
import { useStore } from "@/lib/store";
import { HORIZONS, KIND_LABEL, cashForecast, type FlowKind, type Horizon } from "@/lib/erp/cashflow";
import { docHref } from "@/lib/erp/doctypes";
import { AreaChartBox, BarChartBox } from "@/components/charts";
import { InfoReport, ShortList, readFullViewState } from "@/components/FullView";
import { FlowPicture } from "@/components/ReportGraphics";
import { Badge, Card, NoAccess, PageHeader, StatCard, TabButtons, Table } from "@/components/ui";
import { fmtDate, fmtMoney } from "@/lib/utils";

const IN_KINDS: FlowKind[] = ["receivable", "counter"];
const OUT_KINDS: FlowKind[] = ["payable", "po", "restock", "running"];

export default function CashForecastPage() {
  const { portal } = useParams<{ portal: string }>();
  const { data, user } = useStore();
  const [h, setH] = useState<Horizon>(() => readFullViewState<{ h: Horizon }>().h ?? "week");
  const f = useMemo(() => cashForecast(data), [data]);
  if (user!.role !== "admin" && user!.role !== "executive") return <NoAccess />;

  const t = f.horizons[h];
  const closing = f.cashNow + t.net;
  const label = HORIZONS.find((x) => x.id === h)!.label.toLowerCase();
  const range = `${fmtDate(t.from)} – ${fmtDate(t.to)}`;
  const inList = f.lines.filter((l) => l.dir === "in" && l.date <= t.to);
  const outList = f.lines.filter((l) => l.dir === "out" && l.date <= t.to);
  const days = (iso: string) =>
    Math.round((new Date(iso + "T00:00:00").getTime() - new Date(f.today + "T00:00:00").getTime()) / 864e5);
  const when = (l: (typeof f.lines)[number]) =>
    l.overdue ? (
      <Badge tone="danger">{-days(l.due)} days overdue</Badge>
    ) : days(l.due) === 0 ? (
      <Badge tone="warn">Due today</Badge>
    ) : (
      <Badge tone="info">In {days(l.due)} days</Badge>
    );
  const voucher = (no?: string) => {
    const href = no ? docHref(data, portal, no) : null;
    return href ? (
      <Link href={href} className="text-violet-700 hover:underline" onClick={(e) => e.stopPropagation()}>
        {no}
      </Link>
    ) : (
      (no ?? "—")
    );
  };

  return (
    <div className="space-y-8">
      <PageHeader
        title="Cash flow forecast"
        subtitle="How much cash will come in and go out, from today. Invoices and bills by due date, plus estimates for counter sales and running costs."
      />

      <TabButtons tabs={HORIZONS} active={h} onChange={setH} />

      <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
        <StatCard
          label="Cash today"
          value={fmtMoney(f.cashNow)}
          icon={<Landmark size={16} />}
          hint={`Bank and tills, ${fmtDate(f.today)}`}
        />
        <StatCard
          label={`Cash inflows · ${label}`}
          value={fmtMoney(t.cashIn)}
          tone="good"
          icon={<ArrowDownLeft size={16} />}
          hint={range}
        />
        <StatCard
          label={`Cash outflows · ${label}`}
          value={fmtMoney(t.cashOut)}
          tone="warn"
          icon={<ArrowUpRight size={16} />}
          hint={range}
        />
        <StatCard
          label="Projected closing balance"
          value={fmtMoney(closing)}
          tone={closing < 0 ? "danger" : t.net >= 0 ? "good" : "default"}
          icon={<Scale size={16} />}
          hint={`${t.net >= 0 ? "+" : "−"}${fmtMoney(Math.abs(t.net))} net ${label}`}
        />
      </div>

      {(f.lowest.balance < 0 || f.overdueIn > 0) && (
        <div className="flex items-start gap-3 rounded-2xl bg-gradient-to-r from-rose-500/10 via-violet-500/5 to-teal-500/5 p-4 text-slate-800">
          <TriangleAlert className="mt-0.5 shrink-0 text-rose-500" size={20} />
          <div className="text-sm">
            {f.lowest.balance < 0 ? (
              <p>
                <span className="font-semibold">
                  Cash runs short{" "}
                  {f.lowest.week === "This week" ? "this week" : `in the week of ${f.lowest.week}`}
                </span>{" "}
                ({fmtMoney(f.lowest.balance)}). Chase overdue customers or move a supplier payment.
              </p>
            ) : (
              <p>
                <span className="font-semibold">Lowest point:</span> {fmtMoney(f.lowest.balance)}{" "}
                {f.lowest.week === "This week" ? "this week" : `in the week of ${f.lowest.week}`}.
              </p>
            )}
            {f.overdueIn > 0 && (
              <p className="mt-1 text-slate-600">
                {fmtMoney(f.overdueIn)} in overdue receivables is included in this week's expected inflows.
                {f.overdueOut > 0 && ` ${fmtMoney(f.overdueOut)} of supplier bills is overdue too.`}
              </p>
            )}
          </div>
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-2">
        <Card title="Where it comes from and goes" subtitle={`${range} · ${t.days} days`}>
          <div className="space-y-5">
            {[
              {
                title: "Cash inflows",
                kinds: IN_KINDS,
                total: t.cashIn,
                tone: "text-teal-700",
                bar: "from-teal-300 to-teal-500",
              },
              {
                title: "Cash outflows",
                kinds: OUT_KINDS,
                total: t.cashOut,
                tone: "text-rose-700",
                bar: "from-rose-300 to-violet-400",
              },
            ].map((g) => (
              <div key={g.title}>
                <div className="mb-2 flex items-baseline justify-between">
                  <p className="text-sm font-semibold text-slate-800">{g.title}</p>
                  <p className={`text-sm font-semibold tabular-nums ${g.tone}`}>{fmtMoney(g.total)}</p>
                </div>
                <ul className="space-y-2">
                  {g.kinds.map((k) => (
                    <li key={k}>
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="text-slate-600">{KIND_LABEL[k]}</span>
                        <span className="tabular-nums text-slate-900">{fmtMoney(t.parts[k])}</span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-900/[0.05]">
                        <div
                          className={`share-seg h-full rounded-full bg-gradient-to-r ${g.bar}`}
                          style={{ width: `${g.total ? (t.parts[k] / g.total) * 100 : 0}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <p className="text-xs text-slate-500">
              Estimates use the recent run rate: counter and cash sales average {fmtMoney(f.counterPerDay)} a
              day (last 4 weeks), running costs {fmtMoney(f.runningPerDay)} a day (last 90 days, without
              depreciation), and new stock purchases {fmtMoney(f.buyPerDay)} a day (last 90 days), paid from
              day 31 on supplier credit.
            </p>
          </div>
        </Card>

        <Card title="Cash today, by account" subtitle="Bank accounts and store tills">
          <ShortList items={[...f.accounts].sort((a, b) => b.balance - a.balance)} limit={5} noun="accounts">
            {(shown) => (
              <ul className="divide-y divide-slate-200/70">
                {shown.map((a) => (
                  <li key={a.id} className="flex items-center gap-3 py-2.5">
                    <span
                      className={`grid h-8 w-8 place-items-center rounded-lg ${a.type === "Bank" ? "bg-violet-50 text-violet-600" : "bg-teal-50 text-teal-600"}`}
                    >
                      {a.type === "Bank" ? <Landmark size={15} /> : <Wallet size={15} />}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm text-slate-700">{a.name}</span>
                    <span className="text-sm font-semibold tabular-nums text-slate-900">
                      {fmtMoney(a.balance)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </ShortList>
        </Card>
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        <Card title="Week by week" subtitle="Cash in and out for the next 13 weeks">
          <BarChartBox
            data={f.weeks}
            xKey="week"
            money
            height={260}
            series={[
              { key: "cashIn", label: "Cash inflows", color: "#14b8a6" },
              { key: "cashOut", label: "Cash outflows", color: "#f472b6" },
            ]}
          />
        </Card>
        <Card title="Expected cash balance" subtitle="Cash today plus each week's net, carried forward">
          <AreaChartBox
            data={f.weeks}
            xKey="week"
            money
            height={260}
            series={[{ key: "balance", label: "Closing balance (week)", color: "#8b5cf6" }]}
          />
        </Card>
      </div>

      <div className="grid gap-8 xl:grid-cols-2">
        <Card title="Expected receipts" subtitle={`Customer invoices due by ${fmtDate(t.to)}, overdue first`}>
          <InfoReport
            state={{ h }}
            note={`${inList.length} invoices · every line in the full report`}
            visual={<FlowPicture lines={inList} today={f.today} dir="in" />}
            table={
              <Table
                empty={!inList.length}
                head={
                  <tr>
                    <th className="th">Customer</th>
                    <th className="th">Invoice No.</th>
                    <th className="th">Due Date</th>
                    <th className="th text-right">Outstanding</th>
                  </tr>
                }
              >
                {inList.map((l, i) => (
                  <tr key={i}>
                    <td className="td font-medium text-slate-900">{l.party}</td>
                    <td className="td">{voucher(l.voucherNo)}</td>
                    <td className="td">
                      <div className="flex flex-col items-start gap-1">
                        <span>{fmtDate(l.due)}</span>
                        {when(l)}
                      </div>
                    </td>
                    <td className="td text-right tabular-nums">{fmtMoney(l.amount)}</td>
                  </tr>
                ))}
              </Table>
            }
          />
        </Card>
        <Card title="Scheduled payments" subtitle={`Supplier bills and orders due by ${fmtDate(t.to)}`}>
          <InfoReport
            state={{ h }}
            note={`${outList.length} bills and orders · every line in the full report`}
            visual={<FlowPicture lines={outList} today={f.today} dir="out" />}
            table={
              <Table
                empty={!outList.length}
                head={
                  <tr>
                    <th className="th">Vendor</th>
                    <th className="th">Document No.</th>
                    <th className="th">Due Date</th>
                    <th className="th text-right">Amount</th>
                  </tr>
                }
              >
                {outList.map((l, i) => (
                  <tr key={i}>
                    <td className="td font-medium text-slate-900">
                      {l.party}
                      {l.kind === "po" && (
                        <span className="ml-2 text-xs text-slate-400">order, not billed yet</span>
                      )}
                    </td>
                    <td className="td">{voucher(l.voucherNo)}</td>
                    <td className="td">
                      <div className="flex flex-col items-start gap-1">
                        <span>{fmtDate(l.due)}</span>
                        {when(l)}
                      </div>
                    </td>
                    <td className="td text-right tabular-nums">{fmtMoney(l.amount)}</td>
                  </tr>
                ))}
              </Table>
            }
          />
        </Card>
      </div>
    </div>
  );
}
