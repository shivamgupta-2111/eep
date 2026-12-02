"use client";

import { BarChartBox } from "@/components/charts";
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
    return <span className={`rounded-full bg-violet-50 font-medium text-violet-700 ${cls}`}>New</span>;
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
        : Math.abs(value).toLocaleString("en-CA", { maximumFractionDigits: 1 })}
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

type MoverRow = { key: string; label: string; cur: number; prev: number };
const r2 = (n: number) => Math.round(n * 100) / 100;

/** this period against the one before, as bars */
export function CompareBars({ rows, empty }: { rows: MoverRow[]; empty: string }) {
  const list = rows.filter((r) => r.cur || r.prev).slice(0, 8);
  if (!list.length) return <p className="py-6 text-sm text-slate-500">{empty}</p>;
  return (
    <BarChartBox
      data={list.map((r) => ({ label: r.label, current: r2(r.cur), previous: r2(r.prev) }))}
      xKey="label"
      horizontal
      money
      height={70 + list.length * 46}
      series={[
        { key: "current", label: "This period", color: "#9b8cf5" },
        { key: "previous", label: "Before", color: "#b4bdd0" },
      ]}
    />
  );
}

/** how much an item gained or lost, as bars */
export function ChangeBars({ rows, kind, empty }: { rows: MoverRow[]; kind: "up" | "down"; empty: string }) {
  const list = rows.slice(0, 6);
  if (!list.length) return <p className="py-6 text-sm text-slate-500">{empty}</p>;
  return (
    <BarChartBox
      data={list.map((r) => ({ label: r.label, change: r2(Math.abs(r.cur - r.prev)) }))}
      xKey="label"
      horizontal
      money
      height={50 + list.length * 40}
      series={[
        kind === "up"
          ? { key: "change", label: "Gain", color: "#4fd1c5" }
          : { key: "change", label: "Drop", color: "#f49ac1" },
      ]}
    />
  );
}
