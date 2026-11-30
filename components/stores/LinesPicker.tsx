"use client";

import { useState } from "react";
import { Minus, Plus, Search, Trash2 } from "lucide-react";

export type PickItem = { code: string; name: string; uom: string; qty: number };
export type Line = { itemCode: string; qty: number };

/** pick items from a list (e.g. a store's stock) and set a quantity for each */
export default function LinesPicker({
  items,
  lines,
  setLines,
  maxLabel = "in store",
}: {
  items: PickItem[];
  lines: Line[];
  setLines: (l: Line[]) => void;
  maxLabel?: string;
}) {
  const [q, setQ] = useState("");
  const found = q.trim()
    ? items.filter((i) => `${i.name} ${i.code}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8)
    : [];
  const byCode = new Map(items.map((i) => [i.code, i]));
  const set = (code: string, qty: number) =>
    setLines(
      qty <= 0
        ? lines.filter((l) => l.itemCode !== code)
        : lines.map((l) => (l.itemCode === code ? { ...l, qty } : l)),
    );

  return (
    <div>
      <div className="relative">
        <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
        <input
          className="input py-2 pl-8"
          placeholder="Search an item in the store"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      {found.length > 0 && (
        <ul className="mt-1 max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
          {found.map((i) => (
            <li key={i.code}>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-slate-50"
                onClick={() => {
                  if (!lines.some((l) => l.itemCode === i.code))
                    setLines([...lines, { itemCode: i.code, qty: 1 }]);
                  setQ("");
                }}
              >
                <span className="truncate">{i.name}</span>
                <span className="shrink-0 text-xs text-slate-500">
                  {i.qty} {i.uom} {maxLabel}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200">
        {lines.map((l) => {
          const it = byCode.get(l.itemCode);
          const over = it ? l.qty > it.qty : false;
          return (
            <li key={l.itemCode} className="flex items-center gap-2 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{it?.name ?? l.itemCode}</p>
                <p className={`text-xs ${over ? "text-red-700" : "text-slate-500"}`}>
                  {it?.qty ?? 0} {it?.uom} {maxLabel}
                  {over ? " · more than there is" : ""}
                </p>
              </div>
              <div className="flex items-center rounded-lg border border-slate-200">
                <button
                  type="button"
                  className="grid h-8 w-8 place-items-center"
                  aria-label="Less"
                  onClick={() => set(l.itemCode, l.qty - 1)}
                >
                  <Minus size={13} />
                </button>
                <input
                  aria-label={`Qty ${it?.name ?? l.itemCode}`}
                  className="h-8 w-14 border-x border-slate-200 text-center text-sm tabular-nums outline-none"
                  inputMode="decimal"
                  value={l.qty}
                  onChange={(e) => set(l.itemCode, Number(e.target.value) || 0)}
                />
                <button
                  type="button"
                  className="grid h-8 w-8 place-items-center"
                  aria-label="More"
                  onClick={() => set(l.itemCode, l.qty + 1)}
                >
                  <Plus size={13} />
                </button>
              </div>
              <button
                type="button"
                className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                aria-label="Remove"
                onClick={() => set(l.itemCode, 0)}
              >
                <Trash2 size={15} />
              </button>
            </li>
          );
        })}
        {!lines.length && (
          <li className="px-3 py-4 text-center text-sm text-slate-500">Search above to add items.</li>
        )}
      </ul>
    </div>
  );
}
