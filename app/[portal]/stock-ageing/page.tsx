"use client";

import { useMemo, useState } from "react";
import { useStore } from "@/lib/store";
import { AGE_BUCKETS, stockAgeing } from "@/lib/erp/ageing";
import { DonutChart } from "@/components/charts";
import { Badge, Card, NoAccess, PageHeader, StatCard, TabButtons, Table } from "@/components/ui";
import { SECTION_META, fmtDate, fmtMoney, fmtNum } from "@/lib/utils";
import { InfoReport, readFullViewState } from "@/components/FullView";
import { AgeingBars } from "@/components/ReportGraphics";

type Tab = "all" | "dead" | "old" | "slow";

export default function StockAgeingPage() {
  const { data, user } = useStore();
  const carried = useMemo(() => readFullViewState<{ tab: Tab; q: string }>(), []);
  const [tab, setTab] = useState<Tab>(carried.tab ?? "dead");
  const [q, setQ] = useState(carried.q ?? "");
  const rows = useMemo(
    () => stockAgeing(data).sort((a, b) => b.buckets.a90p - a.buckets.a90p || b.value - a.value),
    [data],
  );
  if (user!.role !== "admin" && user!.role !== "executive") return <NoAccess />;

  const total = rows.reduce((s, r) => s + r.value, 0);
  const sumB = (k: (typeof AGE_BUCKETS)[number]["key"]) => rows.reduce((s, r) => s + r.buckets[k], 0);
  const dead = rows.filter((r) => r.status === "Dead");
  const old = rows.filter((r) => r.buckets.a90p > 0);
  const list = (
    tab === "dead"
      ? dead
      : tab === "old"
        ? old
        : tab === "slow"
          ? rows.filter((r) => r.status === "Slow")
          : rows
  ).filter((r) => (r.name + r.code).toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="space-y-8">
      <PageHeader
        title="Stock ageing"
        subtitle="How long our stock has been sitting (oldest receipts used up first), and what hasn't sold. Old and dead stock is cash stuck on the shelf: discount it, run a scheme, or send it to the store that sells it."
      />

      <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
        <StatCard label="Stock value" value={fmtMoney(total)} hint={`${rows.length} items in stock`} />
        <StatCard
          label="Older than 90 days"
          value={fmtMoney(sumB("a90p"))}
          tone="danger"
          hint={`${total ? Math.round((sumB("a90p") / total) * 100) : 0}% of all stock`}
        />
        <StatCard
          label="Dead stock"
          value={fmtMoney(dead.reduce((s, r) => s + r.value, 0))}
          tone="warn"
          hint={`${dead.length} items not sold in 60+ days`}
        />
        <StatCard
          label="Slow movers"
          value={rows.filter((r) => r.status === "Slow").length}
          hint="Last sold 31–60 days ago"
        />
      </div>

      <div className="max-w-3xl">
        <Card title="Stock value by age" subtitle="Value at cost, split by how long it has been with us">
          <DonutChart
            money
            side
            centerLabel="All stock"
            data={AGE_BUCKETS.map((b) => ({ label: b.label, value: sumB(b.key), color: b.color }))}
          />
        </Card>
      </div>
      <div>
        <div>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <TabButtons
              tabs={[
                { id: "dead", label: "Dead stock", count: dead.length },
                { id: "old", label: "90+ days", count: old.length },
                { id: "slow", label: "Slow", count: rows.filter((r) => r.status === "Slow").length },
                { id: "all", label: "All", count: rows.length },
              ]}
              active={tab}
              onChange={setTab}
            />
            <input
              className="input max-w-[220px]"
              placeholder="Search item…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <div className="mt-5 overflow-x-auto">
            <InfoReport
              state={{ tab, q }}
              note={
                list.length
                  ? `${list.length > 8 ? `Top 8 of ${list.length}` : `All ${list.length}`} items, biggest value first · bar length is value, colour is age`
                  : undefined
              }
              visual={<AgeingBars rows={list} />}
              table={
                <Table
                  empty={!list.length}
                  head={
                    <tr>
                      <th className="th">SKU / Item</th>
                      <th className="th text-right">On-hand Qty</th>
                      <th className="th text-right">Value ($)</th>
                      <th className="th">Ageing</th>
                      <th className="th">Last Sale Date</th>
                      <th className="th">Status</th>
                    </tr>
                  }
                >
                  {list.map((r) => (
                    <tr key={r.code}>
                      <td className="td">
                        <p className="font-medium text-slate-900">{r.name}</p>
                        <p className="flex items-center gap-1.5 text-xs text-slate-500">
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ background: SECTION_META[r.section]?.color }}
                          />
                          {SECTION_META[r.section]?.label} · {r.code}
                        </p>
                      </td>
                      <td className="td text-right tabular-nums">
                        {fmtNum(r.qty)} {r.uom}
                      </td>
                      <td className="td text-right font-medium tabular-nums">{fmtMoney(r.value)}</td>
                      <td className="td min-w-[150px]">
                        {/* how the value splits across the age buckets */}
                        <div
                          className="flex h-2 overflow-hidden rounded-full bg-slate-900/[0.05]"
                          title={`Oldest: ${r.oldestDays} days`}
                        >
                          {AGE_BUCKETS.map((b) =>
                            r.buckets[b.key] > 0 ? (
                              <span
                                key={b.key}
                                style={{
                                  width: `${(r.buckets[b.key] / r.value) * 100}%`,
                                  background: b.color,
                                }}
                              />
                            ) : null,
                          )}
                        </div>
                        <p className="mt-1 text-xs text-slate-500">oldest {r.oldestDays} days</p>
                      </td>
                      <td className="td text-sm">
                        {r.lastSold ? (
                          <>
                            {fmtDate(r.lastSold)}
                            <span className="block text-xs text-slate-500">{r.daysSinceSale} days ago</span>
                          </>
                        ) : (
                          <span className="text-slate-400">Never</span>
                        )}
                      </td>
                      <td className="td">
                        <Badge tone={r.status === "Dead" ? "danger" : r.status === "Slow" ? "warn" : "good"}>
                          {r.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </Table>
              }
            />
          </div>
        </div>
      </div>
    </div>
  );
}
