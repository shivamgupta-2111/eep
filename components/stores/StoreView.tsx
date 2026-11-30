"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { MapPin, PackagePlus, Phone, Search, Store as StoreIcon, Truck, UserRound } from "lucide-react";
import type { Rec } from "@/lib/erp/types";
import { useStore } from "@/lib/store";
import { getRec, recs } from "@/lib/erp/ledger";
import { storeStock, storeSummary, transfers } from "@/lib/erp/stores";
import { SECTION_META, fmtDateTime, fmtMoney } from "@/lib/utils";
import { Badge, StatCard, TabButtons } from "@/components/ui";
import { BarChartBox } from "@/components/charts";
import { TransferCard } from "./bits";

type Tab = "all" | "low" | "grocery" | "bright-idea" | "raw-material";

export default function StoreView({ st, dashboard = false }: { st: Rec; dashboard?: boolean }) {
  const { data, user } = useStore();
  const base = `/${user!.role}`;
  const [tab, setTab] = useState<Tab>(dashboard ? "low" : "all");
  const [q, setQ] = useState("");
  const sum = storeSummary(data, st);
  const stock = useMemo(() => storeStock(data, st), [data, st]);
  const canRequest = user!.role === "admin" || (user!.role === "store" && user!.storeId === st.id);

  const shown = stock
    .filter((x) => (tab === "all" ? true : tab === "low" ? x.qty <= x.low : x.section === tab))
    .filter((x) => !q || `${x.name} ${x.code}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.qty / Math.max(1, a.low) - b.qty / Math.max(1, b.low));

  // 14 days of counter sales
  const sales = useMemo(() => {
    const days = Array.from({ length: 14 }, (_, i) => {
      const t = new Date();
      t.setDate(t.getDate() - 13 + i);
      return t.toISOString().slice(0, 10);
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

  const mine = transfers(data)
    .filter((t) => t.store === st.name && t.docstatus === 1)
    .sort((a, b) => (b.requestedAt ?? "").localeCompare(a.requestedAt ?? ""))
    .slice(0, 6);

  return (
    <div className="space-y-5">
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
        <div className="card flex flex-wrap items-center gap-3 border-2 border-violet-200 p-4">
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
        <div className="card p-4 lg:col-span-2">
          <h2 className="font-semibold">Counter sales, last 14 days</h2>
          <BarChartBox
            data={sales}
            xKey="day"
            money
            stacked
            height={230}
            series={[
              { key: "cash", label: "Cash", color: "#1baf7a" },
              { key: "digital", label: "UPI / card", color: "#2a78d6" },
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

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
          <h2 className="font-semibold">Stock in the store</h2>
          <div className="relative">
            <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
            <input
              className="input w-56 py-1.5 pl-8"
              placeholder="Search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        </div>
        <div className="border-b border-slate-100 px-4 py-2">
          <TabButtons
            tabs={[
              { id: "all" as Tab, label: "All", count: stock.length },
              { id: "low" as Tab, label: "Low or out", count: stock.filter((x) => x.qty <= x.low).length },
              { id: "grocery" as Tab, label: "Grocery" },
              { id: "bright-idea" as Tab, label: "Bright Idea" },
              { id: "raw-material" as Tab, label: "Raw Material" },
            ]}
            active={tab}
            onChange={setTab}
          />
        </div>
        <div className="overflow-x-auto">
          <table className="rtable min-w-full text-sm">
            <thead>
              <tr>
                <th className="th">Item</th>
                <th className="th">Section</th>
                <th className="th text-right">In store</th>
                <th className="th text-right">On the way</th>
                <th className="th text-right">Value</th>
                <th className="th">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((x) => (
                <tr key={x.code}>
                  <td className="td">
                    <p className="font-medium">{x.name}</p>
                    <p className="text-xs text-slate-500">{x.code}</p>
                  </td>
                  <td className="td">
                    <span className="flex items-center gap-1.5 text-slate-600">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ background: SECTION_META[x.section as "grocery"].color }}
                      />
                      {SECTION_META[x.section as "grocery"].label}
                    </span>
                  </td>
                  <td className="td text-right font-medium tabular-nums">
                    {x.qty.toLocaleString("en-IN")} {x.uom}
                  </td>
                  <td className="td text-right tabular-nums text-slate-500">{x.incoming || "—"}</td>
                  <td className="td text-right tabular-nums">{fmtMoney(x.value)}</td>
                  <td className="td">
                    {x.qty <= 0 ? (
                      <Badge tone="danger">Out</Badge>
                    ) : x.qty <= x.low ? (
                      <Badge tone="warn">Low</Badge>
                    ) : (
                      <Badge tone="good">OK</Badge>
                    )}
                  </td>
                </tr>
              ))}
              {!shown.length && (
                <tr>
                  <td className="td text-slate-500" colSpan={6}>
                    Nothing here.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      {sum.openShift && (
        <p className="text-xs text-slate-400">
          Till opened by {sum.openShift.cashier} at {fmtDateTime(sum.openShift.periodStart)}.
        </p>
      )}
    </div>
  );
}
