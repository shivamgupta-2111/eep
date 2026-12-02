"use client";

import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { fmtMoney } from "@/lib/utils";
import type { Mover } from "@/lib/erp/trends";

/** ▲ 12% in green, ▼ 30% in red, "New" when there was nothing before */
export function ChangeChip({
  value,
  unit = "%",
  size = "sm",
}: {
  value: number | null;
  unit?: string;
  size?: "sm" | "md";
}) {
  const cls = size === "md" ? "px-2 py-0.5 text-sm" : "px-1.5 py-0.5 text-xs";
  if (value === null)
    return <span className={`rounded-full bg-blue-50 font-medium text-blue-700 ${cls}`}>New</span>;
  if (Math.abs(value) < 0.5)
    return (
      <span
        className={`inline-flex items-center gap-0.5 rounded-full bg-slate-100 font-medium text-slate-600 ${cls}`}
      >
        <Minus size={12} /> 0{unit}
      </span>
    );
  const up = value > 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full font-semibold tabular-nums ${cls} ${
        up ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"
      }`}
    >
      {up ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
      {Math.abs(value) >= 1000
        ? "999+"
        : Math.abs(value).toLocaleString("en-IN", { maximumFractionDigits: 1 })}
      {unit}
    </span>
  );
}

/** a list of things with "before → now" and the change, used for rising / falling / sections / stores */
export function MoverList({
  rows,
  empty,
  showSub = true,
}: {
  rows: Mover[];
  empty: string;
  showSub?: boolean;
}) {
  if (!rows.length) return <p className="py-6 text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="divide-y divide-slate-200/70">
      {rows.map((m) => (
        <li key={m.key} className="flex items-center gap-3 py-2.5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-slate-800">{m.label}</p>
            <p className="text-xs tabular-nums text-slate-500">
              {showSub && m.sub ? `${m.sub} · ` : ""}
              {fmtMoney(m.prev)} → <span className="font-medium text-slate-700">{fmtMoney(m.cur)}</span>
            </p>
          </div>
          <ChangeChip value={m.change} />
        </li>
      ))}
    </ul>
  );
}
