"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { openFullView, readFullViewState, useFullView } from "@/components/FullView";
import {
  AlertTriangle,
  CheckCircle2,
  Maximize2,
  PackageCheck,
  PackageX,
  Search,
  Send,
  ShoppingCart,
  Truck,
} from "lucide-react";
import { useStore } from "@/lib/store";
import {
  createPurchaseOrders,
  lastPrice,
  needsBuying,
  reorderRows,
  type ReorderRow,
} from "@/lib/erp/reorder";
import { SECTION_META, addDays, fmtDate, fmtMoney, isoDate, today } from "@/lib/utils";
import { POStatusBadge, ReceivePOModal } from "@/components/PurchaseOrderParts";
import { poValue } from "@/lib/perf";
import type { PurchaseOrder } from "@/lib/types";
import { Badge, NoAccess, PageHeader, StatCard, TabButtons } from "@/components/ui";

type Tab = "buy" | "Out" | "Short for stores" | "Low" | "On order" | "all";
type Pick = { on: boolean; qty: string; supplierId: string; price: string };

const TONE: Record<string, "danger" | "warn" | "info" | "good" | "muted"> = {
  Out: "danger",
  "Short for stores": "danger",
  Low: "warn",
  "On order": "info",
  OK: "good",
};

export default function ReorderPage() {
  return (
    <Suspense>
      <Reorder />
    </Suspense>
  );
}

function Reorder() {
  const { data, user, run } = useStore();
  const params = useSearchParams();
  // items=CODE:qty,CODE:qty (qty optional) from a short store request
  const focusPairs = (params.get("items") ?? "")
    .split(",")
    .filter(Boolean)
    .map((x) => x.split(":"));
  const focus = focusPairs.map(([c]) => c);
  const focusQty = new Map(focusPairs.filter(([, q]) => q).map(([c, q]) => [c, Number(q)]));
  const from = params.get("from") ?? "";
  const rows = useMemo(() => reorderRows(data), [data]);
  // the latest delivery of each item in the last week, so you can see the order arrived
  const lastDelivered = useMemo(() => {
    const m = new Map<string, string>();
    const since = isoDate(addDays(today(), -7));
    for (const p of data.purchaseOrders)
      if (p.receivedOn && p.receivedOn >= since)
        for (const l of p.lines)
          if (l.receivedQty > 0 && (m.get(l.refId) ?? "") < p.receivedOn) m.set(l.refId, p.receivedOn);
    return m;
  }, [data]);
  // the full report (new tab) opens with the same filters and ticks
  const full = useFullView();
  const carried = useMemo(
    () => readFullViewState<{ tab: Tab; section: string; q: string; picks: Record<string, Pick> }>(),
    [],
  );
  const [tab, setTab] = useState<Tab>(carried.tab ?? (focus.length ? "all" : "buy"));
  const [section, setSection] = useState(carried.section ?? "");
  const [q, setQ] = useState(carried.q ?? "");
  const [picks, setPicks] = useState<Record<string, Pick>>(() => {
    if (carried.picks) return carried.picks;
    const out: Record<string, Pick> = {};
    for (const r of rows) {
      const on = focus.length
        ? focus.includes(r.code)
        : r.status === "Out" || r.status === "Short for stores";
      out[r.code] = {
        on,
        qty: String(Math.max(focusQty.get(r.code) ?? 0, r.suggest) || ""),
        supplierId: r.supplierId,
        price: String(r.price || ""),
      };
    }
    return out;
  });
  const [done, setDone] = useState<string[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [expected, setExpected] = useState("");

  if (user!.role !== "admin") return <NoAccess />;

  const pick = (code: string) => picks[code] ?? { on: false, qty: "", supplierId: "", price: "" };
  const set = (code: string, patch: Partial<Pick>) =>
    setPicks((p) => ({ ...p, [code]: { ...pick(code), ...patch } }));

  const shown = rows
    .filter((r) => (focus.length && tab === "all" ? focus.includes(r.code) || pick(r.code).on : true))
    .filter((r) =>
      tab === "buy" ? needsBuying(r) || pick(r.code).on : tab === "all" ? true : r.status === tab,
    )
    .filter((r) => !section || r.section === section)
    .filter((r) => !q || `${r.name} ${r.code}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name));

  const chosen = rows.filter((r) => pick(r.code).on && Number(pick(r.code).qty) > 0);
  const total = chosen.reduce((s, r) => s + Number(pick(r.code).qty) * (Number(pick(r.code).price) || 0), 0);
  const suppliersUsed = new Set(chosen.map((r) => `${pick(r.code).supplierId}|${r.section}`)).size;
  const count = (s: string) => rows.filter((r) => r.status === s).length;

  const create = (send: boolean) => {
    let made: string[] = [];
    const e = run((d) => {
      const r = createPurchaseOrders(
        d,
        user!,
        chosen.map((x) => ({
          itemCode: x.code,
          qty: Number(pick(x.code).qty),
          supplierId: pick(x.code).supplierId,
          unitPrice: Number(pick(x.code).price),
        })),
        { send, expectedOn: expected || undefined, note: from ? `For store request ${from}` : undefined },
      );
      if ("error" in r) return r.error;
      made = r.made;
    });
    if (e) return setErr(e);
    setErr(null);
    setDone(made);
    setPicks((p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, { ...v, on: false }])));
  };

  return (
    <div className="space-y-5 pb-24">
      <PageHeader
        title="Buy stock"
        subtitle="What the warehouse is running out of, and how much to order. Tick the items, check the supplier and price, and create the purchase orders in one go."
        actions={
          <Link href={`/admin/purchase-orders`} className="btn-ghost">
            <Truck size={16} /> Purchase orders
          </Link>
        }
      />

      {from && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Buying for store request <span className="font-semibold">{from}</span>. Once the goods arrive and
          you receive the purchase order, go back and approve the request.
        </p>
      )}
      <Deliveries />

      {done && !done.every((n) => data.purchaseOrders.find((p) => p.poNo === n)?.status === "received") && (
        <div className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <p className="font-semibold">
            {done.length} purchase order{done.length > 1 ? "s" : ""} created: {done.join(", ")}
          </p>
          <p className="mt-0.5">
            When the goods arrive, open{" "}
            <Link href="/admin/purchase-orders" className="font-medium underline">
              Purchase orders
            </Link>{" "}
            and press Receive (or use the Receive button under "Orders from suppliers" here). The stock goes
            into the warehouse straight away and the order shows as Delivered.
          </p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Out of stock"
          value={count("Out")}
          tone={count("Out") ? "danger" : "default"}
          icon={<PackageX size={18} />}
          hint="Nothing left in the store room or warehouse"
        />
        <StatCard
          label="Short for stores"
          value={count("Short for stores")}
          tone={count("Short for stores") ? "danger" : "default"}
          icon={<AlertTriangle size={18} />}
          hint="Stores asked for more than we have"
        />
        <StatCard
          label="Running low"
          value={count("Low")}
          tone={count("Low") ? "warn" : "default"}
          hint="At or under the reorder level"
        />
        <StatCard
          label="Already on order"
          value={count("On order")}
          hint="Covered by open purchase orders"
          icon={<Truck size={18} />}
        />
      </div>

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
          <TabButtons
            tabs={[
              { id: "buy" as Tab, label: "Needs buying", count: rows.filter(needsBuying).length },
              { id: "Out" as Tab, label: "Out", count: count("Out") },
              { id: "Short for stores" as Tab, label: "Short for stores", count: count("Short for stores") },
              { id: "Low" as Tab, label: "Low", count: count("Low") },
              { id: "On order" as Tab, label: "On order", count: count("On order") },
              { id: "all" as Tab, label: "All items" },
            ]}
            active={tab}
            onChange={setTab}
          />
          <div className="flex flex-wrap gap-2">
            <select
              className="input w-auto py-1.5"
              value={section}
              onChange={(e) => setSection(e.target.value)}
              aria-label="Section"
            >
              <option value="">All sections</option>
              <option value="grocery">Grocery</option>
              <option value="bright-idea">Bright Idea</option>
              <option value="raw-material">Raw Material</option>
            </select>
            <div className="relative">
              <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
              <input
                className="input w-48 py-1.5 pl-8"
                placeholder="Search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="rtable stack min-w-full text-sm">
            <thead>
              <tr>
                <th className="th w-8">Order Qty</th>
                <th className="th">SKU / Item</th>
                <th className="th text-right">Warehouse Stock</th>
                <th className="th text-right">Stores / On Order</th>
                <th className="th">Quantity</th>
                <th className="th">Vendor</th>
                <th className="th">Unit Price</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(full ? shown : shown.slice(0, 7)).map((r) => {
                const p = pick(r.code);
                const sups = data.suppliers.filter((s) => s.sections.includes(r.section));
                return (
                  <tr key={r.code} className={p.on ? "bg-emerald-50/40" : ""}>
                    <td className="td">
                      <input
                        type="checkbox"
                        aria-label={`Buy ${r.name}`}
                        className="h-4 w-4"
                        checked={p.on}
                        onChange={(e) =>
                          set(r.code, { on: e.target.checked, qty: p.qty || String(r.suggest || "") })
                        }
                      />
                    </td>
                    <td className="td">
                      <p className="flex flex-wrap items-center gap-2 font-medium">
                        {r.name} <Badge tone={TONE[r.status]}>{r.status}</Badge>
                      </p>
                      <p className="flex items-center gap-1.5 text-xs text-slate-500">
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ background: SECTION_META[r.section].color }}
                        />
                        {SECTION_META[r.section].label} · {r.code} · reorder at {r.reorderLevel}
                      </p>
                    </td>
                    <td
                      className={`td text-right tabular-nums ${r.inWarehouse <= 0 ? "font-semibold text-red-700" : ""}`}
                    >
                      {r.inWarehouse} {r.uom}
                      {r.storeRoom <= 0 && r.inWarehouse > 0 && (
                        <p className="text-xs font-normal text-red-700">store room empty, rest on shelf</p>
                      )}
                    </td>
                    <td className="td text-right text-xs tabular-nums text-slate-600">
                      <p title="Approved for stores but not yet sent, and asked for by stores">
                        {r.reserved || r.asked
                          ? `${r.reserved} promised · ${r.asked} asked`
                          : "no store demand"}
                      </p>
                      <p title={r.pos.join(", ")}>
                        {r.onOrder ? `${r.onOrder} on order` : "nothing on order"}
                      </p>
                      {lastDelivered.get(r.refId) && (
                        <p className="font-medium text-emerald-700">
                          delivered {fmtDate(lastDelivered.get(r.refId)!)}
                        </p>
                      )}
                    </td>
                    <td className="td">
                      <input
                        aria-label={`Quantity ${r.name}`}
                        className="input w-24 text-right tabular-nums"
                        inputMode="decimal"
                        placeholder={String(r.suggest || 0)}
                        value={p.qty}
                        onChange={(e) => set(r.code, { qty: e.target.value, on: Number(e.target.value) > 0 })}
                      />
                    </td>
                    <td className="td">
                      <select
                        aria-label={`Supplier ${r.name}`}
                        className="input w-40 py-1.5"
                        value={p.supplierId}
                        onChange={(e) =>
                          set(r.code, {
                            supplierId: e.target.value,
                            price: String(lastPrice(data, r.code, e.target.value) || p.price),
                          })
                        }
                      >
                        <option value="">Pick…</option>
                        {sups.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="td">
                      <input
                        aria-label={`Price ${r.name}`}
                        className="input w-20 text-right tabular-nums"
                        inputMode="decimal"
                        value={p.price}
                        onChange={(e) => set(r.code, { price: e.target.value })}
                      />
                    </td>
                  </tr>
                );
              })}
              {!shown.length && (
                <tr>
                  <td className="td text-slate-500" colSpan={7}>
                    Nothing here. The warehouse has enough of everything.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {!full && shown.length > 7 && (
          <div className="table-foot no-print mx-3">
            <span>Showing 7 of {shown.length} items · ticked items further down are still included</span>
            <button
              type="button"
              className="table-foot-btn"
              onClick={() => openFullView({ tab, section, q, picks })}
            >
              <Maximize2 size={14} /> Open full report
            </button>
          </div>
        )}
        <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">
          Suggested quantity = enough to get back to twice the reorder level, plus what stores have asked for,
          minus what&apos;s already on order. Price = what you paid this supplier last time.
        </p>
      </div>

      {/* sticky footer */}
      <div className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur lg:left-64">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3">
          <ShoppingCart size={18} className="text-slate-500" />
          <p className="min-w-0 flex-1 text-sm">
            <span className="font-semibold">{chosen.length}</span> item{chosen.length === 1 ? "" : "s"} ·{" "}
            <span className="font-semibold">{fmtMoney(total)}</span> · {suppliersUsed} purchase order
            {suppliersUsed === 1 ? "" : "s"}
            {err && <span className="ml-2 text-red-700">{err}</span>}
          </p>
          <label className="flex items-center gap-2 text-sm text-slate-600">
            Expected
            <input
              type="date"
              className="input w-auto py-1.5"
              value={expected}
              onChange={(e) => setExpected(e.target.value)}
            />
          </label>
          <button className="btn-ghost" disabled={!chosen.length} onClick={() => create(false)}>
            Save as draft
          </button>
          <button className="btn-primary" disabled={!chosen.length} onClick={() => create(true)}>
            <Send size={16} /> Create &amp; send to suppliers
          </button>
        </div>
      </div>
    </div>
  );
}

const order = (r: ReorderRow) =>
  ({ Out: 0, "Short for stores": 1, Low: 2, "On order": 3, OK: 4 })[r.status] ?? 5;

/** what has been ordered and what has arrived, with Receive right here */
function Deliveries() {
  const { data } = useStore();
  const [receiving, setReceiving] = useState<PurchaseOrder | null>(null);
  const [msg, setMsg] = useState("");
  const since = isoDate(addDays(today(), -7));
  const waiting = data.purchaseOrders
    .filter((p) => p.status === "sent" || p.status === "partial")
    .sort((a, b) => a.expectedOn.localeCompare(b.expectedOn));
  const arrived = data.purchaseOrders
    .filter((p) => p.status === "received" && (p.receivedOn ?? "") >= since)
    .sort((a, b) => (b.receivedOn ?? "").localeCompare(a.receivedOn ?? ""));
  const sup = (id: string) => data.suppliers.find((x) => x.id === id)?.name ?? "—";
  const items = (p: PurchaseOrder) =>
    p.lines.map((l) => `${l.name} ×${p.status === "received" ? l.receivedQty : l.qty}`).join(", ");
  if (!waiting.length && !arrived.length && !msg) return null;

  const row = (p: PurchaseOrder) => (
    <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
      <Link href={`/admin/purchase-orders?po=${p.id}`} className="font-medium text-slate-900 hover:underline">
        {p.poNo}
      </Link>
      <span className="text-slate-600">{sup(p.supplierId)}</span>
      <span className="min-w-0 flex-1 truncate text-xs text-slate-500" title={items(p)}>
        {items(p)}
      </span>
      <span className="tabular-nums text-slate-600">{fmtMoney(poValue(p))}</span>
      {p.status !== "received" && (
        <span className="text-xs text-slate-500">expected {fmtDate(p.expectedOn)}</span>
      )}
      <POStatusBadge po={p} />
      {p.status !== "received" && (
        <button className="btn-primary px-2.5 py-1 text-xs" onClick={() => setReceiving(p)}>
          <PackageCheck size={14} /> Receive
        </button>
      )}
    </li>
  );

  return (
    <section className="card overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <h2 className="font-semibold">Orders from suppliers</h2>
        <Link href="/admin/purchase-orders?tab=received" className="text-sm text-slate-600 hover:underline">
          All delivered orders
        </Link>
      </div>
      {msg && (
        <p className="flex items-center gap-2 border-b border-emerald-100 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800">
          <CheckCircle2 size={16} className="shrink-0" /> {msg}
        </p>
      )}
      {!!waiting.length && (
        <>
          <p className="bg-slate-50 px-4 py-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">
            Waiting for delivery ({waiting.length})
          </p>
          <ul className="divide-y divide-slate-100">{waiting.map(row)}</ul>
        </>
      )}
      {!!arrived.length && (
        <>
          <p className="bg-emerald-50/60 px-4 py-1.5 text-xs font-medium uppercase tracking-wide text-emerald-700">
            Delivered in the last 7 days ({arrived.length})
          </p>
          <ul className="divide-y divide-slate-100">{arrived.map(row)}</ul>
        </>
      )}
      {receiving && <ReceivePOModal po={receiving} onClose={() => setReceiving(null)} onDone={setMsg} />}
    </section>
  );
}
