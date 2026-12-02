"use client";

import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, ClipboardCheck } from "lucide-react";
import type { Rec } from "@/lib/erp/types";
import { useStore } from "@/lib/store";
import { recs } from "@/lib/erp/ledger";
import { storeById, storeStock } from "@/lib/erp/stores";
import { canManage, postStoreCount } from "@/lib/erp/storeOps";
import { SECTION_META, fmtDateTime, fmtMoney } from "@/lib/utils";
import { Badge, TabButtons } from "@/components/ui";

type Scope = "all" | "grocery" | "bright-idea" | "raw-material" | "low";

export default function StoreCount() {
  const { id } = useParams<{ id: string }>();
  const { data, user, run } = useStore();
  const st = storeById(data, id)!;
  const mine = canManage(user!, st);
  const [scope, setScope] = useState<Scope>("all");
  const [blind, setBlind] = useState(false);
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [openRow, setOpenRow] = useState<string | null>(null);

  const stock = useMemo(() => storeStock(data, st), [data, st]);
  const list = stock
    .filter((x) => (scope === "all" ? true : scope === "low" ? x.qty <= x.low : x.section === scope))
    .sort((a, b) => a.section.localeCompare(b.section) || a.name.localeCompare(b.name));
  const entered = Object.entries(counted).filter(([, v]) => v !== "" && !isNaN(Number(v)));
  const byCode = new Map(stock.map((x) => [x.code, x]));
  const diffs = entered
    .map(([code, v]) => {
      const x = byCode.get(code);
      const diff = Number(v) - (x?.qty ?? 0);
      return { code, diff, value: diff * (x?.rate ?? 0) };
    })
    .filter((x) => x.diff);
  const lost = -diffs.filter((x) => x.value < 0).reduce((s, x) => s + x.value, 0);
  const found = diffs.filter((x) => x.value > 0).reduce((s, x) => s + x.value, 0);
  const history = recs(data, "store-count").filter((c) => c.storeId === st.id);

  const post = () => {
    let name = "";
    const e = run((d) => {
      const r = postStoreCount(
        d,
        user!,
        st.id,
        Object.fromEntries(entered.map(([k, v]) => [k, Number(v)])),
        note,
      );
      if ("error" in r) return r.error;
      name = r.name;
    });
    if (e) return setErr(e);
    setCounted({});
    setNote("");
    setErr(null);
    setFlash(`${name} posted. The store's stock now matches your count.`);
    setTimeout(() => setFlash(null), 4000);
  };

  return (
    <div className="space-y-5">
      {mine ? (
        <div className="card overflow-hidden">
          <div className="border-b border-slate-100 p-4">
            <h2 className="font-semibold">Count the shelves</h2>
            <p className="mt-1 text-sm text-slate-500">
              Type how many you actually have. Leave an item empty if you didn&apos;t count it. When you post,
              the store&apos;s stock is set to your numbers, and any difference is booked as found or missing.
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <TabButtons
                tabs={[
                  { id: "all" as Scope, label: "Everything" },
                  { id: "grocery" as Scope, label: "Grocery" },
                  { id: "bright-idea" as Scope, label: "Bright Idea" },
                  { id: "raw-material" as Scope, label: "Raw Material" },
                  { id: "low" as Scope, label: "Low or out" },
                ]}
                active={scope}
                onChange={setScope}
              />
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input type="checkbox" checked={blind} onChange={(e) => setBlind(e.target.checked)} />
                Blind count (hide the system numbers)
              </label>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="rtable stack min-w-full text-sm">
              <thead>
                <tr>
                  <th className="th">SKU / Item</th>
                  <th className="th">Business Unit</th>
                  {!blind && <th className="th text-right">Book Qty</th>}
                  <th className="th">Physical Count</th>
                  {!blind && <th className="th text-right">Variance</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {list.map((x) => {
                  const v = counted[x.code] ?? "";
                  const diff = v === "" ? null : Number(v) - x.qty;
                  return (
                    <tr key={x.code}>
                      <td className="td">
                        <p className="font-medium">{x.name}</p>
                        <p className="text-xs text-slate-500">
                          {x.code} · {x.uom}
                        </p>
                      </td>
                      <td className="td text-slate-600">{SECTION_META[x.section as "grocery"].label}</td>
                      {!blind && <td className="td text-right tabular-nums">{x.qty}</td>}
                      <td className="td">
                        <input
                          aria-label={`Counted ${x.name}`}
                          className="input w-24 text-right tabular-nums"
                          inputMode="decimal"
                          value={v}
                          onChange={(e) => setCounted((c) => ({ ...c, [x.code]: e.target.value }))}
                        />
                      </td>
                      {!blind && (
                        <td
                          className={`td text-right font-medium tabular-nums ${
                            diff === null
                              ? "text-slate-300"
                              : diff === 0
                                ? "text-emerald-700"
                                : diff < 0
                                  ? "text-red-700"
                                  : "text-amber-700"
                          }`}
                        >
                          {diff === null ? "—" : diff === 0 ? "OK" : (diff > 0 ? "+" : "") + diff}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-end gap-3 border-t border-slate-100 p-4">
            <div className="min-w-0 flex-1 text-sm">
              <p>
                <span className="font-medium">{entered.length}</span> counted ·{" "}
                <span className="font-medium">{diffs.length}</span> different
                {!blind && (lost > 0 || found > 0) && (
                  <>
                    {" "}
                    · <span className="text-red-700">{fmtMoney(lost)} missing</span> ·{" "}
                    <span className="text-amber-700">{fmtMoney(found)} extra</span>
                  </>
                )}
              </p>
              <input
                className="input mt-2"
                placeholder="Note (optional)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <button className="btn-primary py-2.5" disabled={!entered.length} onClick={post}>
              <ClipboardCheck size={16} /> Post count
            </button>
          </div>
          {err && <p className="mx-4 mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
        </div>
      ) : (
        <p className="text-sm text-slate-500">
          Only the store&apos;s manager can post a count. Past counts are below.
        </p>
      )}
      {flash && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{flash}</p>}

      <div className="card overflow-hidden">
        <h2 className="border-b border-slate-100 px-4 py-3 font-semibold">Past counts</h2>
        <ul className="divide-y divide-slate-100">
          {history.map((c) => {
            const open = openRow === c.id;
            return (
              <li key={c.id}>
                <button
                  className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left text-sm hover:bg-slate-50"
                  onClick={() => setOpenRow(open ? null : c.id)}
                >
                  {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  <span className="font-medium">{c.name}</span>
                  <span className="text-slate-500">
                    {fmtDateTime(c.countedAt)} · {c.countedBy}
                  </span>
                  <span className="ml-auto flex flex-wrap gap-2">
                    <Badge tone={c.mismatches ? "warn" : "good"}>
                      {c.mismatches ? `${c.mismatches} of ${c.items} different` : `${c.items} items, all OK`}
                    </Badge>
                    {c.lossValue > 0 && <Badge tone="danger">{fmtMoney(c.lossValue)} missing</Badge>}
                    {c.gainValue > 0 && <Badge tone="info">{fmtMoney(c.gainValue)} extra</Badge>}
                  </span>
                </button>
                {open && (
                  <div className="bg-slate-50 px-4 pb-3 pl-11">
                    {c.note && <p className="pb-2 text-sm text-slate-600">“{c.note}”</p>}
                    <table className="min-w-full text-sm">
                      <tbody>
                        {(c.rows ?? []).map((r) => (
                          <tr key={r.itemCode}>
                            <td className="py-1 pr-4">{r.itemName}</td>
                            <td className="py-1 pr-4 text-right tabular-nums text-slate-500">
                              system {r.systemQty}
                            </td>
                            <td className="py-1 pr-4 text-right tabular-nums">counted {r.countedQty}</td>
                            <td
                              className={`py-1 text-right tabular-nums ${r.diff < 0 ? "text-red-700" : r.diff > 0 ? "text-amber-700" : "text-emerald-700"}`}
                            >
                              {r.diff ? (r.diff > 0 ? "+" : "") + r.diff : "OK"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </li>
            );
          })}
          {!history.length && (
            <li className="px-4 py-6 text-center text-sm text-slate-500">No counts yet.</li>
          )}
        </ul>
      </div>
    </div>
  );
}
