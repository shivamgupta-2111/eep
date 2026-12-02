"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { Rec } from "@/lib/erp/types";
import { useStore } from "@/lib/store";
import { storeStock } from "@/lib/erp/stores";
import { SECTION_META, fmtMoney } from "@/lib/utils";
import { Badge, TabButtons } from "@/components/ui";

type Tab = "all" | "low" | "grocery" | "bright-idea" | "raw-material";

/** what's on a store's shelves, worst first */
export default function StockTable({ st, initial = "all" }: { st: Rec; initial?: Tab }) {
  const { data } = useStore();
  const [tab, setTab] = useState<Tab>(initial);
  const [q, setQ] = useState("");
  const stock = useMemo(() => storeStock(data, st), [data, st]);
  const shown = stock
    .filter((x) => (tab === "all" ? true : tab === "low" ? x.qty <= x.low : x.section === tab))
    .filter((x) => !q || `${x.name} ${x.code}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.qty / Math.max(1, a.low) - b.qty / Math.max(1, b.low));
  return (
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
              <th className="th">SKU / Item</th>
              <th className="th">Business Unit</th>
              <th className="th text-right">Store Stock</th>
              <th className="th text-right">In Transit</th>
              <th className="th text-right">Value ($)</th>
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
                  {x.qty.toLocaleString("en-CA")} {x.uom}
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
  );
}
