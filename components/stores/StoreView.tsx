"use client";

import Link from "next/link";
import { useMemo } from "react";
import { MapPin, PackagePlus, Phone, Store as StoreIcon, Truck, UserRound } from "lucide-react";
import type { Rec } from "@/lib/erp/types";
import { useStore } from "@/lib/store";
import { getRec, recs } from "@/lib/erp/ledger";
import { storeStock, storeSummary, transfers } from "@/lib/erp/stores";
import { SECTION_META, fmtDateTime, fmtMoney, isoDate } from "@/lib/utils";
import { Card, StatCard } from "@/components/ui";
import { BarChartBox, DonutChart } from "@/components/charts";
import { TransferCard } from "./bits";
import StockTable from "./StockTable";

export default function StoreView({ st, dashboard = false }: { st: Rec; dashboard?: boolean }) {
  const { data, user } = useStore();
  const base = `/${user!.role}`;
  const sum = storeSummary(data, st);
  const canRequest = user!.role === "admin" || (user!.role === "store" && user!.storeId === st.id);

  // 14 days of counter sales
  const sales = useMemo(() => {
    const days = Array.from({ length: 14 }, (_, i) => {
      const t = new Date();
      t.setDate(t.getDate() - 13 + i);
      return isoDate(t);
    });
    const m = new Map(days.map((x) => [x, { day: x.slice(5), cash: 0, digital: 0 }]));
    for (const b of recs(data, "pos-invoice")) {
      if (b.docstatus !== 1 || !m.has(b.postingDate)) continue;
      if (getRec(data, "pos-profile", b.posProfile)?.storeId !== st.id) continue;
      const sign = b.isReturn ? -1 : 1;
      for (const p of b.payments ?? []) {
        const v = sign * (p.amount - (p.mode === "Cash" ? b.changeAmount : 0));
        if (p.mode === "Cash") m.get(b.postingDate)!.cash += v;
        else m.get(b.postingDate)!.digital += v;
      }
    }
    return [...m.values()];
  }, [data, st.id]);

  const stockRows = useMemo(() => storeStock(data, st), [data, st]);

  const mine = transfers(data)
    .filter((t) => t.store === st.name && t.docstatus === 1)
    .sort((a, b) => (b.requestedAt ?? "").localeCompare(a.requestedAt ?? ""))
    .slice(0, 6);

  return (
    <div className="space-y-5">
      {dashboard && <div aria-hidden className="dash-bg pointer-events-none fixed inset-0 -z-10" />}
      <div className="card flex flex-wrap items-start justify-between gap-4 p-5">
        <div className="flex items-start gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-700">
            <StoreIcon size={22} />
          </span>
          <div>
            <h1 className="text-xl font-semibold">{st.storeName}</h1>
            <p className="mt-0.5 flex flex-wrap gap-x-3 gap-y-1 text-sm text-slate-500">
              <span className="flex items-center gap-1">
                <MapPin size={13} /> {st.address}
              </span>
              <span className="flex items-center gap-1">
                <UserRound size={13} /> {st.manager || "No manager"}
              </span>
              <span className="flex items-center gap-1">
                <Phone size={13} /> {st.phone}
              </span>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {user!.role === "store" && (
            <Link href={`${base}/pos`} className="btn-ghost">
              {sum.openShift ? "Go to POS" : "Open the till"}
            </Link>
          )}
          {canRequest && (
            <Link href={`${base}/stores/new`} className="btn-primary">
              <PackagePlus size={16} /> {user!.role === "store" ? "Request stock" : "Send stock"}
            </Link>
          )}
        </div>
      </div>

      {sum.inTransit.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-gradient-to-r from-violet-500/10 to-rose-300/5 p-4">
          <Truck className="text-violet-600" size={22} />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">
              {sum.inTransit.length} deliver{sum.inTransit.length > 1 ? "ies" : "y"} on the way
            </p>
            <p className="text-sm text-slate-500">
              {sum.inTransit.map((t) => `${t.name} · ${t.vehicleNo} · ETA ${t.eta}`).join("  |  ")}
            </p>
          </div>
          <Link href={`${base}/stores/transfer/${sum.inTransit[0].id}`} className="btn-primary">
            {user!.role === "store" ? "Receive" : "Open"}
          </Link>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Sales today"
          value={fmtMoney(sum.salesToday)}
          hint={`${sum.billsToday} bills · till ${sum.openShift ? "open" : "closed"}`}
        />
        <StatCard label="Sales (7 days)" value={fmtMoney(sum.salesWeek)} />
        <StatCard
          label="Stock in store"
          value={fmtMoney(sum.stockValue)}
          hint={`${sum.items} items at cost`}
        />
        <StatCard
          label="Low or out"
          value={sum.low}
          hint={`${sum.out} out of stock`}
          tone={sum.low ? "warn" : "default"}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="card lg:col-span-2">
          <h2 className="font-semibold">Counter sales, last 14 days</h2>
          <BarChartBox
            data={sales}
            xKey="day"
            money
            stacked
            height={230}
            series={[
              { key: "cash", label: "Cash", color: "#1baf7a" },
              { key: "digital", label: "Debit / card", color: "#2a78d6" },
            ]}
          />
        </div>
        <div className="card p-4">
          <h2 className="mb-3 font-semibold">Latest transfers</h2>
          <div className="space-y-2">
            {mine.map((t) => (
              <div key={t.id}>
                <TransferCard t={t} href={`${base}/stores/transfer/${t.id}`} showStore={false} />
              </div>
            ))}
            {!mine.length && <p className="text-sm text-slate-500">None yet.</p>}
          </div>
          {user!.role === "store" && (
            <Link href={`${base}/stores/transfers`} className="mt-3 block text-sm font-medium text-sky-700">
              All deliveries →
            </Link>
          )}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="How customers paid" subtitle="Last 14 days">
          <DonutChart
            money
            side
            centerLabel="Takings"
            data={[
              { label: "Cash", value: sales.reduce((t, x) => t + x.cash, 0), color: "#1baf7a" },
              { label: "Debit / card", value: sales.reduce((t, x) => t + x.digital, 0), color: "#2a78d6" },
            ]}
          />
        </Card>
        <Card title="Stock in the store by section" subtitle="Value at cost">
          <DonutChart
            money
            side
            centerLabel="Store stock"
            data={(["grocery", "bright-idea", "raw-material"] as const).map((sec) => ({
              label: SECTION_META[sec].label,
              value: stockRows.filter((x) => x.section === sec).reduce((t, x) => t + Math.max(0, x.value), 0),
              color: SECTION_META[sec].color,
            }))}
          />
        </Card>
      </div>

      <StockTable st={st} initial={dashboard ? "low" : "all"} />
      {sum.openShift && (
        <p className="text-xs text-slate-400">
          Till opened by {sum.openShift.cashier} at {fmtDateTime(sum.openShift.periodStart)}.
        </p>
      )}
    </div>
  );
}
