"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Minus, Plus, Search, Send, Sparkles, Trash2 } from "lucide-react";
import { useStore } from "@/lib/store";
import { item, legacyQty, recs } from "@/lib/erp/ledger";
import { approve, requestStock, sourceOf, storeById, storeStock, stores } from "@/lib/erp/stores";
import { SECTION_META } from "@/lib/utils";
import { NoAccess, PageHeader } from "@/components/ui";

type Line = { itemCode: string; qty: number };

export default function RequestStock() {
  const { data, user, run } = useStore();
  const router = useRouter();
  const isStore = user!.role === "store";
  const shops = stores(data);
  const [storeId, setStoreId] = useState(isStore ? (user!.storeId ?? "") : "");
  const [lines, setLines] = useState<Line[]>([]);
  const [q, setQ] = useState("");
  const [priority, setPriority] = useState("Normal");
  const [requiredBy, setRequiredBy] = useState("");
  const [notes, setNotes] = useState("");
  const [autoApprove, setAutoApprove] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const st = storeById(data, storeId);
  const atStore = useMemo(() => new Map(st ? storeStock(data, st).map((x) => [x.code, x]) : []), [data, st]);
  const items = useMemo(() => recs(data, "item").filter((i) => !i.disabled), [data]);
  const found = q.trim()
    ? items
        .filter((i) =>
          `${i.itemName} ${i.name} ${i.barcode ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()),
        )
        .slice(0, 12)
    : [];

  if (user!.role !== "admin" && !isStore) return <NoAccess />;

  const inWh = (code: string) => legacyQty(data, item(data, code)!, sourceOf(data, code));
  const add = (code: string, n = 1) =>
    setLines((ls) =>
      ls.some((l) => l.itemCode === code)
        ? ls.map((l) => (l.itemCode === code ? { ...l, qty: l.qty + n } : l))
        : [...ls, { itemCode: code, qty: n }],
    );
  const setQty = (code: string, n: number) =>
    setLines((ls) =>
      n <= 0
        ? ls.filter((l) => l.itemCode !== code)
        : ls.map((l) => (l.itemCode === code ? { ...l, qty: n } : l)),
    );

  const low = st ? storeStock(data, st).filter((x) => x.qty <= x.low && x.incoming === 0) : [];
  const fillLow = () =>
    low.forEach((x) => {
      const want = Math.max(1, Math.ceil(x.low / 0.3) - x.qty);
      if (!lines.some((l) => l.itemCode === x.code))
        add(x.code, Math.min(want, Math.max(0, inWh(x.code))) || want);
    });

  const submit = () => {
    if (!st) return setErr("Pick a store");
    let id = "";
    const e = run((d) => {
      const r = requestStock(d, user!, st.name, lines, { priority, requiredBy, notes });
      if ("error" in r) return r.error;
      id = r.id;
      if (!isStore && autoApprove) return approve(d, user!, r.id, {}, "Sent by the warehouse");
    });
    if (e) return setErr(e);
    router.push(`/${user!.role}/stores/transfer/${id}`);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={isStore ? "Request stock" : "Send stock to a store"}
        subtitle={
          isStore
            ? "Ask the warehouse for what your store needs. You'll see it move through approval, packing and delivery."
            : "Push stock to a store. It goes straight to the warehouse for picking if you approve it now."
        }
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          {!isStore && (
            <div className="card p-4">
              <label className="label">Store</label>
              <select className="input" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
                <option value="">Pick a store…</option>
                {shops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.storeName} ({s.name})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Add items</h2>
              {st && low.length > 0 && (
                <button className="btn-ghost px-3 py-1.5 text-sm" onClick={fillLow}>
                  <Sparkles size={15} /> Add {low.length} items running low
                </button>
              )}
            </div>
            <div className="relative mt-3">
              <Search size={16} className="absolute left-3 top-3 text-slate-400" />
              <input
                className="input py-2.5 pl-9"
                placeholder="Search any item: grocery, Bright Idea or raw material"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            {found.length > 0 && (
              <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                {found.map((i) => {
                  const meta = SECTION_META[i.section as "grocery"];
                  const have = inWh(i.name);
                  return (
                    <li key={i.id} className="flex items-center gap-3 px-3 py-2">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: meta.color }} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{i.itemName}</p>
                        <p className="text-xs text-slate-500">
                          {meta.label} · warehouse has {have} {i.uom}
                          {st ? ` · store has ${atStore.get(i.name)?.qty ?? 0}` : ""}
                        </p>
                      </div>
                      <button
                        className="btn-ghost px-2.5 py-1 text-xs"
                        onClick={() => {
                          add(i.name, i.uom === "kg" ? 10 : 1);
                          setQ("");
                        }}
                      >
                        <Plus size={14} /> Add
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="card overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-3">
              <h2 className="font-semibold">On this request ({lines.length})</h2>
            </div>
            <ul className="divide-y divide-slate-100">
              {lines.map((l) => {
                const it = item(data, l.itemCode)!;
                const have = inWh(l.itemCode);
                return (
                  <li key={l.itemCode} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{it.itemName}</p>
                      <p className={`text-xs ${l.qty > have ? "text-red-700" : "text-slate-500"}`}>
                        {SECTION_META[it.section as "grocery"].label} · warehouse has {have} {it.uom}
                        {st ? ` · store has ${atStore.get(l.itemCode)?.qty ?? 0}` : ""}
                        {l.qty > have ? " · more than the warehouse has" : ""}
                      </p>
                    </div>
                    <div className="flex items-center rounded-lg border border-slate-200">
                      <button
                        className="grid h-9 w-9 place-items-center"
                        aria-label="Less"
                        onClick={() => setQty(l.itemCode, l.qty - 1)}
                      >
                        <Minus size={14} />
                      </button>
                      <input
                        aria-label={`Qty ${it.itemName}`}
                        className="h-9 w-16 border-x border-slate-200 text-center text-sm tabular-nums outline-none"
                        inputMode="decimal"
                        value={l.qty}
                        onChange={(e) => setQty(l.itemCode, Number(e.target.value) || 0)}
                      />
                      <button
                        className="grid h-9 w-9 place-items-center"
                        aria-label="More"
                        onClick={() => setQty(l.itemCode, l.qty + 1)}
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                    <span className="w-8 text-xs text-slate-500">{it.uom}</span>
                    <button
                      className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      aria-label={`Remove ${it.itemName}`}
                      onClick={() => setQty(l.itemCode, 0)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </li>
                );
              })}
              {!lines.length && (
                <li className="px-4 py-8 text-center text-sm text-slate-500">Search above to add items.</li>
              )}
            </ul>
          </div>
        </div>

        <div className="card h-fit space-y-3 p-4 lg:sticky lg:top-[72px]">
          {st && (
            <p className="text-sm">
              For <span className="font-semibold">{st.storeName}</span>
            </p>
          )}
          <label className="block">
            <span className="label">Priority</span>
            <select className="input" value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option>Normal</option>
              <option>Urgent</option>
            </select>
          </label>
          <label className="block">
            <span className="label">Needed by (optional)</span>
            <input
              className="input"
              type="date"
              value={requiredBy}
              onChange={(e) => setRequiredBy(e.target.value)}
            />
          </label>
          <label className="block">
            <span className="label">Note (optional)</span>
            <textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          {!isStore && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={autoApprove}
                onChange={(e) => setAutoApprove(e.target.checked)}
              />
              Approve it now (send straight to picking)
            </label>
          )}
          {err && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
          <button className="btn-primary w-full py-3" disabled={!lines.length || !st} onClick={submit}>
            <Send size={16} />{" "}
            {isStore ? "Send request" : autoApprove ? "Create & approve" : "Create request"}
          </button>
        </div>
      </div>
    </div>
  );
}
