"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  CalendarClock,
  CheckSquare,
  ClipboardCheck,
  ClipboardList,
  IndianRupee,
  MessageSquareText,
  PenLine,
  ScanLine,
  ShieldCheck,
  TrendingUp,
  Truck,
  MessageCircle,
} from "lucide-react";
import MyRequests from "@/components/MyRequests";
import ExecutiveDashboard from "@/components/erp/ExecutiveDashboard";
import StoreView from "@/components/stores/StoreView";
import { isOpen, storeOfUser, storeSummary, stores, transfers } from "@/lib/erp/stores";
import { daySummary } from "@/lib/erp/trends";
import { DASH_PERIODS, dashData, type DashFilter } from "@/lib/erp/dashboard";
import { useRouter } from "next/navigation";
import { waLink } from "@/lib/erp/credit";
import { ChangeChip, MoverList } from "@/components/TrendBits";
import TargetGauges from "@/components/TargetGauges";

function StoreHome() {
  const { data, user } = useStore();
  const st = storeOfUser(data, user!);
  if (!st) return <p className="text-sm text-slate-500">You're not linked to a store yet. Ask an admin.</p>;
  return <StoreView st={st} dashboard />;
}
import { Progress } from "@/components/PerformanceView";
import { poOverdue, poValue, repStats } from "@/lib/perf";
import { useStore } from "@/lib/store";
import { Badge, Card, PageHeader, StatCard } from "@/components/ui";
import { AreaChartBox, BarChartBox, DonutChart, topSlices } from "@/components/charts";
import { groceryByCategory, rawByCategory, stockValues } from "@/lib/analytics";
import {
  SECTION_META,
  daysUntil,
  fmtDate,
  fmtDateTime,
  fmtMoney,
  fmtNum,
  isLow,
  isoDate,
  totalQty,
} from "@/lib/utils";

export default function DashboardPage() {
  const { user } = useStore();
  if (user!.role === "store") return <StoreHome />;
  return user!.role === "executive" ? <ExecutiveDashboard /> : <Dashboard />;
}

function Dashboard() {
  const { data, user } = useStore();
  const storeMoves = transfers(data).filter(isOpen);
  const router = useRouter();
  // (11) one filter bar drives every chart and number below it
  const [filter, setFilter] = useState<DashFilter>({
    period: "mtd",
    from: "",
    to: "",
    section: "all",
    store: "all",
  });
  const dd = useMemo(() => dashData(data, filter), [data, filter]);
  const periodLabel =
    filter.period === "custom"
      ? `${fmtDate(dd.cur.from)} – ${fmtDate(dd.cur.to)}`
      : DASH_PERIODS.find((p) => p.id === filter.period)!.label;
  // the exact dates behind the period, shown on every card
  const dates =
    dd.cur.from === dd.cur.to ? fmtDate(dd.cur.from) : `${fmtDate(dd.cur.from)} – ${fmtDate(dd.cur.to)}`;
  const storeStats = useMemo(
    () =>
      stores(data).map((st) => {
        const sum = storeSummary(data, st);
        return {
          name: String(st.storeName ?? st.name).replace(/ Store$/, ""),
          sales: sum.salesWeek,
          stock: sum.stockValue,
        };
      }),
    [data],
  );
  const transitValue = storeMoves
    .filter((t) => t.stage === "In transit")
    .reduce((s, t) => s + Number(t.totalValue ?? 0), 0);
  const isAdmin = user!.role === "admin";
  const base = `/${user!.role}`;
  const can = (s: string) => user!.sections.includes(s as never);

  const values = useMemo(() => stockValues(data), [data]);
  const groceryCats = useMemo(() => groceryByCategory(data), [data]);
  const rawCats = useMemo(() => rawByCategory(data), [data]);

  const low = data.grocery.filter(isLow);
  const expSoon = data.grocery.filter((g) => {
    const d = daysUntil(g.expiryDate);
    return d >= 0 && d <= data.settings.expiryWarningDays;
  });
  const expired = data.grocery.filter((g) => daysUntil(g.expiryDate) < 0);
  const openBacklog = data.backlog.filter((b) => b.status !== "done");
  const brightLow = data.bright.filter((b) => b.quantity < b.minQuantity);

  return (
    <div className="space-y-6">
      {/* colourful wash behind the whole dashboard */}
      <div aria-hidden className="dash-bg pointer-events-none fixed inset-0 -z-10" />
      <PageHeader
        title={`Welcome back, ${user!.name.split(" ")[0]}`}
        subtitle={
          isAdmin
            ? "Here's how the whole business is doing."
            : "Here's what needs your attention in your sections."
        }
        actions={
          isAdmin && (
            <a
              href={waLink("", daySummary(data))}
              target="_blank"
              rel="noreferrer"
              className="btn bg-emerald-600 text-white hover:bg-emerald-700"
              title="Today's sales by store, cash and UPI, as a WhatsApp message"
            >
              <MessageCircle size={16} /> Day summary
            </a>
          )
        }
      />

      {isAdmin && <DashFilterBar f={filter} set={setFilter} />}

      {isAdmin ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatCard
            label={`Sales · ${periodLabel}`}
            value={fmtMoney(dd.sales.cur)}
            icon={<TrendingUp size={16} />}
            tone={(dd.sales.change ?? 0) >= 0 ? "good" : "danger"}
            hint={
              <span className="flex flex-wrap items-center gap-1.5">
                <ChangeChip value={dd.sales.change} />
                vs {fmtMoney(dd.sales.prev)} before
              </span>
            }
          />
          <StatCard
            label={`Purchases · ${periodLabel}`}
            value={fmtMoney(dd.buys.cur)}
            icon={<IndianRupee size={16} />}
            hint={`Expenses ${fmtMoney(dd.expense)}`}
          />
          <StatCard
            label="Total stock value"
            value={fmtMoney(values.total)}
            icon={<Boxes size={16} />}
            hint="At cost, all three sections"
          />
          <StatCard
            label="Stock going to stores"
            value={storeMoves.length}
            icon={<Truck size={16} />}
            tone="good"
            hint={`${storeMoves.filter((t) => t.stage === "In transit").length} on the road · 8 stores`}
          />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatCard
            label="Items to re-order"
            value={low.length + brightLow.length}
            icon={<ClipboardList size={16} />}
            tone="warn"
            hint="Grocery + Bright Idea"
          />
          <StatCard
            label="Expiring soon"
            value={expSoon.length}
            icon={<CalendarClock size={16} />}
            tone="warn"
            hint={`${expired.length} already expired`}
          />
          <StatCard
            label="Open backlog"
            value={openBacklog.length}
            icon={<ClipboardList size={16} />}
            hint={`${openBacklog.filter((b) => b.status === "delayed").length} delayed`}
          />
          <StatCard
            label="Raw stock arrivals (30d)"
            value={data.imports.filter((i) => daysUntil(i.arrivalDate) >= -30).length}
            icon={<ArrowDownToLine size={16} />}
            hint="Import entries in the last 30 days"
          />
        </div>
      )}

      {isAdmin ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[
            {
              href: "approvals",
              icon: ShieldCheck,
              label: "Approvals waiting",
              value: data.approvals.filter((a) => a.status === "pending").length,
              hint: "Adjustments, write-offs, exports",
            },
            {
              href: "purchase-orders",
              icon: Truck,
              label: "Open purchase orders",
              value: data.purchaseOrders.filter((p) => p.status === "sent" || p.status === "partial").length,
              hint: `${data.purchaseOrders.filter(poOverdue).length} overdue · ${fmtMoney(data.purchaseOrders.filter((p) => p.status === "sent" || p.status === "partial").reduce((a, p) => a + poValue(p), 0))}`,
            },
            {
              href: "tasks",
              icon: CheckSquare,
              label: "Tasks done today",
              value: data.tasks.filter((t) => t.done && (t.doneAt ?? "").slice(0, 10) === isoDate()).length,
              hint: `${data.tasks.filter((t) => !t.done).length} still open`,
            },
            {
              href: "handover",
              icon: MessageSquareText,
              label: "Handover notes (24h)",
              value: data.handover.filter((n) => Date.now() - new Date(n.at).getTime() < 86_400_000).length,
              hint: `${data.handover.filter((n) => n.priority === "urgent" && !n.acknowledgedBy.includes(user!.name)).length} urgent unread`,
            },
          ].map((c) => (
            <Link
              key={c.href}
              href={`${base}/${c.href}`}
              className="card flex items-start gap-3 p-4 transition hover:shadow-md"
            >
              <span className="rounded-lg bg-slate-100 p-2 text-slate-600">
                <c.icon size={18} />
              </span>
              <span>
                <span className="block text-sm text-slate-500">{c.label}</span>
                <span className="block text-xl font-semibold tabular-nums">{c.value}</span>
                <span className="block text-xs text-slate-500">{c.hint}</span>
              </span>
            </Link>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { href: "scan", icon: ScanLine, label: "Scan" },
            { href: "quick", icon: PenLine, label: "Quick entry" },
            { href: "count", icon: ClipboardCheck, label: "Stock count" },
            { href: "handover", icon: MessageSquareText, label: "Handover note" },
          ].map((c) => (
            <Link
              key={c.href}
              href={`${base}/${c.href}`}
              className="card flex flex-col items-center gap-2 py-5 text-sm font-medium transition hover:shadow-md active:scale-[0.98]"
            >
              <c.icon size={26} className="text-slate-700" />
              {c.label}
            </Link>
          ))}
        </div>
      )}

      {!isAdmin && <RepToday />}

      {isAdmin && <TargetGauges settingsHref={`${base}/settings`} />}

      {isAdmin && (
        <Card
          title="Buying vs selling"
          subtitle={`${dates}, ${dd.daily ? "by day" : "by month"} · click a point for the sales register`}
          action={
            <div className="text-right">
              <p className="text-xs text-slate-500">Net ({periodLabel.toLowerCase()})</p>
              <p className="text-lg font-semibold tabular-nums">{fmtMoney(dd.net)}</p>
            </div>
          }
        >
          <AreaChartBox
            data={dd.buckets}
            xKey="label"
            money
            height={300}
            onSelect={(b) => router.push(`${base}/report/sales-register?from=${b.from}&to=${b.to}`)}
            selectHint="Click for the sales register"
            series={[
              { key: "selling", label: "Selling", color: "#2a78d6" },
              { key: "buying", label: "Buying", color: "#eb6834" },
            ]}
          />
        </Card>
      )}

      {isAdmin && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card title="Sales by section" subtitle={`${dates} · click a slice for profitability`}>
            <DonutChart
              money
              centerLabel="Sales"
              onSelect={() =>
                router.push(
                  `${base}/report/profitability?groupBy=Section&from=${dd.cur.from}&to=${dd.cur.to}`,
                )
              }
              data={dd.sectionSales.map((x) => ({
                label: SECTION_META[x.key].label,
                value: x.value,
                color: SECTION_META[x.key].color,
              }))}
            />
          </Card>
          <Card title="Sales by store" subtitle={`Counter sales, ${dates} · click a store`}>
            <DonutChart
              money
              centerLabel="8 stores"
              onSelect={(sl) => {
                const st = dd.storeSales.find((x) => x.label === sl.label);
                if (st) router.push(`${base}/stores/${st.id}/sales`);
              }}
              data={topSlices(
                dd.storeSales.map((x) => ({ label: x.label, value: x.value })),
                8,
              )}
            />
          </Card>
          <Card title="Where the stock is" subtitle={`Value at cost, as on ${fmtDate(isoDate())}`}>
            <DonutChart
              money
              centerLabel="All stock"
              onSelect={(sl) =>
                router.push(sl.label === "Warehouse" ? `${base}/report/stock-balance` : `${base}/stores`)
              }
              data={[
                { label: "Warehouse", value: values.total, color: "#2a78d6" },
                {
                  label: "In the 8 stores",
                  value: storeStats.reduce((t, x) => t + x.stock, 0),
                  color: "#8b5cf6",
                },
                { label: "On the road", value: transitValue, color: "#e8a317" },
              ]}
            />
          </Card>
        </div>
      )}

      {isAdmin && (
        <div className="grid gap-8 lg:grid-cols-2">
          <Card
            title="Top sellers"
            subtitle={`${dates}, against ${fmtDate(dd.prev.from)} – ${fmtDate(dd.prev.to)}`}
            action={
              <Link href={`${base}/trends`} className="text-sm font-medium text-blue-700 hover:underline">
                All trends →
              </Link>
            }
          >
            <MoverList rows={dd.top} empty="No item sales in this period." />
          </Card>
          <Card title="Slipping" subtitle="Items selling less than the period before">
            <MoverList rows={dd.falling} empty="Nothing is slipping. 👍" />
          </Card>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {!isAdmin && can("grocery") && (
          <Card title="Grocery stock by category" subtitle="Units in store room vs on shelf">
            <BarChartBox
              data={groceryCats}
              xKey="category"
              stacked
              series={[
                { key: "store", label: "Store room", color: "#2a78d6" },
                { key: "shelf", label: "On shelf", color: "#1baf7a" },
              ]}
            />
          </Card>
        )}
        {!isAdmin && can("raw-material") && (
          <Card title="Raw material: imported vs exported" subtitle="Total kg by category">
            <BarChartBox
              data={rawCats}
              xKey="category"
              series={[
                { key: "imported", label: "Imported (kg)", color: "#2a78d6" },
                { key: "exported", label: "Exported (kg)", color: "#eb6834" },
              ]}
            />
          </Card>
        )}
        {!isAdmin && can("bright-idea") && (
          <Card title="Bright Idea – low quantity" subtitle="Below the minimum level">
            <ul className="divide-y divide-slate-100">
              {brightLow.slice(0, 8).map((b) => (
                <li key={b.id} className="flex items-center justify-between py-2 text-sm">
                  <span>
                    {b.productName} <span className="text-slate-400">· {b.region}</span>
                  </span>
                  <Badge tone="danger">
                    {b.quantity} / {b.minQuantity}
                  </Badge>
                </li>
              ))}
              {!brightLow.length && (
                <li className="py-4 text-sm text-slate-500">No low quantity products.</li>
              )}
            </ul>
          </Card>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {can("grocery") && (
          <Card
            title="Running low"
            subtitle="Grocery items at or below re-order level"
            action={
              <Link
                href={`${base}/warehouse/grocery/to-order`}
                className="text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                To order →
              </Link>
            }
          >
            <ul className="divide-y divide-slate-100">
              {low.slice(0, 7).map((g) => (
                <li key={g.id} className="flex items-center justify-between py-2 text-sm">
                  <span>{g.name}</span>
                  <span className="tabular-nums text-slate-500">
                    {totalQty(g)} left · reorder at {g.reorderLevel}
                  </span>
                </li>
              ))}
              {!low.length && <li className="py-4 text-sm text-slate-500">Everything is well stocked.</li>}
            </ul>
          </Card>
        )}
        <Card title="Recent activity" subtitle="Latest stock movements">
          <ul className="divide-y divide-slate-100">
            {data.activity.slice(0, 7).map((a) => (
              <li key={a.id} className="flex items-center gap-3 py-2 text-sm">
                {a.delta >= 0 ? (
                  <ArrowDownToLine size={14} className="text-emerald-600" />
                ) : (
                  <ArrowUpFromLine size={14} className="text-slate-400" />
                )}
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium">{a.action}</span> · {a.itemName}
                  <span className="text-slate-400"> · {a.userName}</span>
                </span>
                {a.suspicious && <Badge tone="danger">Flagged</Badge>}
                <span
                  className={`w-12 text-right tabular-nums ${a.delta >= 0 ? "text-emerald-700" : "text-slate-600"}`}
                >
                  {a.delta > 0 ? "+" : ""}
                  {fmtNum(a.delta)}
                </span>
                <span className="hidden w-28 text-right text-xs text-slate-400 sm:block">
                  {fmtDateTime(a.at)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

function RepToday() {
  const { data, user } = useStore();
  const st = repStats(data, user!.name);
  const base = `/${user!.role}`;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card
        title="My week"
        action={
          <Link
            href={`${base}/performance`}
            className="text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            Details →
          </Link>
        }
      >
        <div className="space-y-4">
          <Progress label="Sales this month" value={st.salesMonth} target={user!.monthlySalesTarget} money />
          <Progress label="Tasks done this week" value={st.tasksWeek} target={user!.weeklyTaskTarget} />
          <Link href={`${base}/tasks`} className="btn-primary w-full">
            <CheckSquare size={16} /> {st.openTasks} assigned task{st.openTasks === 1 ? "" : "s"} open — go to
            my tasks
          </Link>
        </div>
      </Card>
      <MyRequests limit={4} />
    </div>
  );
}

/** (11) the dashboard's filter bar: period, section and store */
function DashFilterBar({ f, set }: { f: DashFilter; set: (f: DashFilter) => void }) {
  const { data } = useStore();
  const sel =
    "h-9 rounded-lg bg-slate-900/[0.05] px-3 text-sm font-medium text-slate-700 outline-none hover:bg-slate-900/[0.08] focus:ring-2 focus:ring-blue-200";
  return (
    <div className="no-print z-20 -mx-4 flex flex-wrap sm:sticky sm:top-14 items-center gap-2 border-b border-slate-200/60 bg-white/70 px-4 py-2.5 backdrop-blur lg:-mx-8 lg:px-8">
      <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-slate-400">Showing</span>
      <div className="flex rounded-lg bg-slate-900/[0.05] p-0.5">
        {DASH_PERIODS.map((p) => (
          <button
            key={p.id}
            onClick={() => set({ ...f, period: p.id })}
            className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${
              f.period === p.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>
      {f.period === "custom" && (
        <>
          <input
            type="date"
            className={sel}
            value={f.from}
            onChange={(e) => set({ ...f, from: e.target.value })}
          />
          <span className="text-slate-400">to</span>
          <input
            type="date"
            className={sel}
            value={f.to}
            onChange={(e) => set({ ...f, to: e.target.value })}
          />
        </>
      )}
      <select
        className={sel}
        value={f.section}
        onChange={(e) => set({ ...f, section: e.target.value as DashFilter["section"] })}
      >
        <option value="all">All sections</option>
        <option value="grocery">Grocery</option>
        <option value="bright-idea">Bright Idea</option>
        <option value="raw-material">Raw Material</option>
      </select>
      <select className={sel} value={f.store} onChange={(e) => set({ ...f, store: e.target.value })}>
        <option value="all">All stores & warehouse</option>
        {stores(data).map((s) => (
          <option key={s.id} value={s.id}>
            {String(s.storeName)}
          </option>
        ))}
      </select>
      {(f.section !== "all" || f.store !== "all" || f.period !== "mtd") && (
        <button
          className="text-xs font-medium text-blue-700 hover:underline"
          onClick={() => set({ period: "mtd", from: "", to: "", section: "all", store: "all" })}
        >
          Reset
        </button>
      )}
    </div>
  );
}
