"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, Boxes, PackagePlus, Store as StoreIcon, Truck } from "lucide-react";
import { useStore } from "@/lib/store";
import { STAGES, isOpen, storeSummary, stores, transfers } from "@/lib/erp/stores";
import { binQty, recs } from "@/lib/erp/ledger";
import { receiveBack } from "@/lib/erp/storeOps";
import { fmtMoney } from "@/lib/utils";
import { NoAccess, PageHeader, StatCard } from "@/components/ui";
import { STAGE_HINT, TransferCard } from "@/components/stores/bits";

const COLS = [...STAGES.slice(0, 4), "Done"] as const;

export default function StoresBoard() {
  const { data, user, run } = useStore();
  const backs = recs(data, "store-return").filter((r) => r.stage === "On the way back");
  const [storeFilter, setStoreFilter] = useState("");
  const base = `/${user!.role}`;
  const all = useMemo(() => transfers(data).filter((t) => t.docstatus === 1), [data]);
  const list = all.filter((t) => !storeFilter || t.store === storeFilter);
  const shops = stores(data);
  if (user!.role === "store") return <NoAccess />;

  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString();
  const col = (c: (typeof COLS)[number]) =>
    list
      .filter((t) =>
        c === "Done"
          ? ["Received", "Received with issues", "Rejected"].includes(t.stage) &&
            (t.receivedAt ?? t.log?.at?.(-1)?.at ?? "") >= weekAgo
          : t.stage === c,
      )
      .sort((a, b) =>
        a.priority === b.priority
          ? (a.requestedAt ?? "").localeCompare(b.requestedAt ?? "")
          : a.priority === "Urgent"
            ? -1
            : 1,
      );

  const open = all.filter(isOpen);
  const transitValue = all
    .filter((t) => t.stage === "In transit")
    .reduce((s, t) => s + (t.totalValue ?? 0), 0);
  const monthAgo = new Date(Date.now() - 30 * 864e5).toISOString();
  const recent = all.filter((t) => (t.receivedAt ?? "") >= monthAgo);
  const issues = recent.filter((t) => t.stage === "Received with issues");
  const loss = issues.reduce((s, t) => s + (t.lossValue ?? 0), 0);
  const lead = recent
    .filter((t) => t.requestedAt && t.receivedAt)
    .map((t) => (new Date(t.receivedAt).getTime() - new Date(t.requestedAt).getTime()) / 36e5);
  const avgLead = lead.length ? lead.reduce((a, b) => a + b, 0) / lead.length : 0;
  const myWork =
    user!.role === "rep" ? open.filter((t) => t.stage === "Approved" || t.stage === "Packed").length : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title={user!.role === "rep" ? "Store dispatch" : "Stores & dispatch"}
        subtitle={
          user!.role === "rep"
            ? `Pick, pack and send stock to the stores. ${myWork} transfer${myWork === 1 ? "" : "s"} waiting on the warehouse.`
            : "Every movement of stock from the warehouse to the 8 stores, step by step."
        }
        actions={
          user!.role === "admin" && (
            <Link href={`${base}/stores/new`} className="btn-primary">
              <PackagePlus size={16} /> Send stock to a store
            </Link>
          )
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Open transfers"
          value={open.length}
          hint={`${open.filter((t) => t.stage === "Requested").length} waiting for approval`}
          icon={<Truck size={18} />}
        />
        <StatCard
          label="On the road"
          value={fmtMoney(transitValue)}
          hint={`${all.filter((t) => t.stage === "In transit").length} vehicles`}
          icon={<Truck size={18} />}
        />
        <StatCard
          label="Delivery time"
          value={
            avgLead
              ? `${avgLead < 48 ? Math.round(avgLead) + " h" : (avgLead / 24).toFixed(1) + " days"}`
              : "—"
          }
          hint="Request to received, last 30 days"
          icon={<Boxes size={18} />}
        />
        <StatCard
          label="Short / damaged"
          value={fmtMoney(loss)}
          hint={`${issues.length} of ${recent.length} deliveries had issues`}
          tone={issues.length ? "warn" : "default"}
          icon={<AlertTriangle size={18} />}
        />
      </div>

      {/* pipeline */}
      <div className="card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Pipeline</h2>
            <p className="text-xs text-slate-500">
              Urgent first, then oldest. Time on a card is how long it&apos;s been in that step.
            </p>
          </div>
          <select
            className="input w-auto py-1.5 text-sm"
            value={storeFilter}
            onChange={(e) => setStoreFilter(e.target.value)}
            aria-label="Filter by store"
          >
            <option value="">All stores</option>
            {shops.map((s) => (
              <option key={s.id} value={s.name}>
                {s.storeName}
              </option>
            ))}
          </select>
        </div>
        <div className="-mx-4 overflow-x-auto px-4 pb-1">
          <div className="grid min-w-[1000px] grid-cols-5 gap-3">
            {COLS.map((c) => {
              const cards = col(c);
              return (
                <div key={c} className="min-w-0 rounded-xl bg-slate-50 p-2.5">
                  <div className="mb-2 px-1">
                    <p className="flex items-center justify-between text-sm font-semibold">
                      {c === "Done" ? "Delivered (7 days)" : c}
                      <span className="rounded-full bg-white px-2 text-xs text-slate-500 ring-1 ring-slate-200">
                        {cards.length}
                      </span>
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {c === "Done" ? "Received at the store" : STAGE_HINT[c]}
                    </p>
                  </div>
                  <div className="space-y-2">
                    {cards.map((t) => (
                      <TransferCard key={t.id} t={t} href={`${base}/stores/transfer/${t.id}`} />
                    ))}
                    {!cards.length && (
                      <p className="px-1 py-4 text-center text-xs text-slate-400">Nothing here</p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* stock coming back */}
      {backs.length > 0 && (
        <div className="card p-4">
          <h2 className="font-semibold">Coming back from stores ({backs.length})</h2>
          <p className="mb-3 text-xs text-slate-500">
            Stock a store has sent back. Receive it when it reaches the warehouse.
          </p>
          <ul className="divide-y divide-slate-100">
            {backs.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {r.name} · {r.storeName}
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    {(r.rows ?? []).map((x) => `${x.itemName} ×${x.qty}`).join(", ")} · {r.reason}
                  </p>
                </div>
                <span className="tabular-nums">{fmtMoney(r.totalValue)}</span>
                {(user!.role === "admin" || user!.role === "rep") && (
                  <button
                    className="btn-primary px-3 py-1.5 text-xs"
                    onClick={() => run((d) => receiveBack(d, user!, r.id))}
                  >
                    Receive at warehouse
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* stores */}
      <div>
        <h2 className="mb-3 font-semibold">The stores</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {shops.map((s) => {
            const sum = storeSummary(data, s);
            return (
              <Link
                key={s.id}
                href={`${base}/stores/${s.id}`}
                className="card block p-4 transition hover:shadow-md"
              >
                <div className="flex items-start gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-amber-50 text-amber-700">
                    <StoreIcon size={18} />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{s.storeName}</p>
                    <p className="truncate text-xs text-slate-500">
                      {s.name} · {s.manager || "No manager"}
                    </p>
                  </div>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Stock</dt>
                    <dd className="font-semibold tabular-nums">{fmtMoney(sum.stockValue)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Sales (7 days)</dt>
                    <dd className="font-semibold tabular-nums">{fmtMoney(sum.salesWeek)}</dd>
                  </div>
                </dl>
                <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                  {sum.low > 0 && (
                    <span className="badge bg-amber-50 text-amber-800">{sum.low} low or out</span>
                  )}
                  {sum.open > 0 && (
                    <span className="badge bg-sky-50 text-sky-700">
                      {sum.open} open transfer{sum.open > 1 ? "s" : ""}
                    </span>
                  )}
                  {sum.inTransit.length > 0 && (
                    <span className="badge bg-violet-50 text-violet-700">arriving</span>
                  )}
                  {sum.openShift ? (
                    <span className="badge bg-emerald-50 text-emerald-700">till open</span>
                  ) : (
                    <span className="badge bg-slate-100 text-slate-500">till closed</span>
                  )}
                </div>
                <p className="mt-3 flex items-center gap-1 text-xs font-medium text-sky-700">
                  Open store <ArrowRight size={12} />
                </p>
              </Link>
            );
          })}
        </div>
      </div>
      <p className="text-xs text-slate-400">
        Goods in transit right now:{" "}
        {
          Object.keys(data.erp.bins ?? {}).filter(
            (k) => k.endsWith("|WH-GIT") && binQty(data, k.split("|")[0], "WH-GIT") > 0,
          ).length
        }{" "}
        item lines on the road (location WH-GIT).
      </p>
    </div>
  );
}
