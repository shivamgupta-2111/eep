"use client";

// All charts in the app go through these few components, so the look and the motion are the same everywhere:
// gradient fills, a crosshair that follows the mouse, bars that lift, slices that pull out,
// numbers that count up, and lines that draw themselves in.

import { useId, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Sector,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useCountUp } from "./CountUp";

export interface SeriesDef {
  key: string;
  label: string;
  color: string;
}

/**
 * Axis label on one line: long names are cut to their first part ("Extra Virgin Olive Oil, Cold Pressed – 1 L"
 * → "Extra Virgin Olive Oil") and shortened with "…"; the full name shows on hover.
 */
function ShortTick(props: {
  x?: number;
  y?: number;
  payload?: { value: string | number };
  anchor?: "start" | "middle" | "end";
  dy?: number;
  max?: number;
}) {
  const { x = 0, y = 0, payload, anchor = "end", dy = 4, max = 20 } = props;
  const full = String(payload?.value ?? "");
  let short = full;
  if (short.length > max) short = short.split(/, | – /)[0];
  if (short.length > max) short = short.slice(0, max - 1).trimEnd() + "…";
  return (
    <g transform={`translate(${x},${y})`}>
      <text textAnchor={anchor} dy={dy} dx={anchor === "end" ? -4 : 0} fill="currentColor" fontSize={12}>
        <title>{full}</title>
        {short}
      </text>
    </g>
  );
}

/** the soft palette: every older colour used across the app is mapped onto a pastel */
export const SOFT = {
  lavender: "#9b8cf5",
  pink: "#f49ac1",
  mint: "#4fd1c5",
  peach: "#f9b384",
  sky: "#7cc4f4",
  lilac: "#c4a7f0",
  butter: "#f3cf6b",
  sage: "#9cc9a3",
  slate: "#b4bdd0",
};
const BRAND: Record<string, string> = {
  "#2a78d6": SOFT.lavender,
  "#2563eb": SOFT.lavender,
  "#3b82f6": SOFT.lavender,
  "#1e40af": SOFT.lilac,
  "#1e3a8a": SOFT.lavender,
  "#eb6834": SOFT.peach,
  "#f97316": SOFT.peach,
  "#e34948": SOFT.pink,
  "#ef4444": SOFT.pink,
  "#e0457b": SOFT.pink,
  "#f472b6": SOFT.pink,
  "#e87ba4": SOFT.pink,
  "#1baf7a": SOFT.mint,
  "#10b981": SOFT.mint,
  "#14b8a6": SOFT.mint,
  "#0d9488": SOFT.mint,
  "#2dd4bf": SOFT.mint,
  "#4f46e5": SOFT.lilac,
  "#6250d6": SOFT.lilac,
  "#818cf8": SOFT.lilac,
  "#8b5cf6": SOFT.lilac,
  "#a78bfa": SOFT.lilac,
  "#0891b2": SOFT.sky,
  "#06b6d4": SOFT.sky,
  "#14b8c4": SOFT.sky,
  "#0ea5e9": SOFT.sky,
  "#0284c7": SOFT.sky,
  "#f59e0b": SOFT.butter,
  "#e8a317": SOFT.butter,
  "#eda100": SOFT.butter,
  "#d97706": SOFT.butter,
  "#84cc16": SOFT.sage,
  "#008300": SOFT.sage,
  "#a3aebf": SOFT.slate,
  "#94a3b8": SOFT.slate,
  "#64748b": SOFT.slate,
};
export const brand = (c: string) => BRAND[c.toLowerCase()] ?? c;

const axis = { stroke: "currentColor", fontSize: 12, tickLine: false, axisLine: false } as const;
const grid = <CartesianGrid className="chart-grid" strokeDasharray="4 4" vertical={false} />;

export function compact(n: number) {
  const a = Math.abs(n);
  if (a >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
  if (a >= 1e4) return Math.round(n / 1e3) + "K";
  if (a >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
  return String(Math.round(n * 100) / 100);
}
/** money on charts: cents under $1,000, then K / M */
export const moneyShort = (n: number) =>
  Math.abs(n) >= 1000 ? "$" + compact(n) : "$" + (Number.isInteger(n) ? String(n) : n.toFixed(2));
const money = (n: number) =>
  "$" + Number(n).toLocaleString("en-CA", { maximumFractionDigits: Math.abs(n) < 1000 ? 2 : 0 });

/** mix a hex colour with white (amt 0..1), for the light end of a gradient */
function tint(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(v + (255 - v) * amt);
  return `#${((1 << 24) | (ch(n >> 16) << 16) | (ch((n >> 8) & 255) << 8) | ch(n & 255)).toString(16).slice(1)}`;
}

/** ids must be unique per chart, or two charts on one page share (and fight over) gradients */
function useGid() {
  return useId().replace(/[^a-zA-Z0-9]/g, "");
}

function Tip({
  active,
  payload,
  label,
  isMoney,
  hint,
  showTotal,
}: {
  active?: boolean;
  payload?: { name: string; value: number; color: string; payload?: Record<string, unknown> }[];
  label?: string;
  isMoney?: boolean;
  hint?: string;
  showTotal?: boolean;
}) {
  if (!active || !payload?.length) return null;
  const total =
    showTotal && payload.length > 1 ? payload.reduce((s, p) => s + Number(p.value || 0), 0) : null;
  return (
    <div className="chart-tip min-w-[160px] rounded-xl border border-white/60 bg-white/90 px-3 py-2 text-xs shadow-xl shadow-slate-900/10 ring-1 ring-slate-900/5 backdrop-blur">
      <p className="mb-1.5 font-semibold text-slate-900">{label}</p>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2 py-0.5 text-slate-600">
          <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
          <span>{p.name}</span>
          <span className="ml-auto pl-4 font-semibold tabular-nums text-slate-900">
            {isMoney ? money(p.value) : Number(p.value).toLocaleString("en-CA", { maximumFractionDigits: 2 })}
          </span>
        </div>
      ))}
      {total !== null && (
        <div className="mt-1 flex justify-between border-t border-slate-100 pt-1 text-slate-500">
          <span>Total</span>
          <span className="font-semibold tabular-nums text-slate-900">
            {isMoney ? money(total) : total.toLocaleString("en-CA")}
          </span>
        </div>
      )}
      {hint && (
        <p className="mt-1.5 text-[10px] font-medium uppercase tracking-wider text-violet-600">{hint}</p>
      )}
    </div>
  );
}

const legend = (
  <Legend
    iconType="circle"
    iconSize={8}
    wrapperStyle={{ fontSize: 12, paddingTop: 10 }}
    formatter={(v) => <span className="ml-0.5 mr-2 text-slate-600">{v}</span>}
  />
);

function Gradients({
  id,
  series,
  dir = "v",
  soft,
  light = 0.35,
}: {
  id: string;
  series: SeriesDef[];
  dir?: "v" | "h";
  soft?: boolean;
  light?: number;
}) {
  const [x2, y2] = dir === "v" ? ["0", "1"] : ["1", "0"];
  return (
    <defs>
      {series.map((s) => (
        <g key={s.key}>
          <linearGradient id={`${id}-${s.key}`} x1="0" y1="0" x2={x2} y2={y2}>
            {soft ? (
              <>
                <stop offset="0%" stopColor={s.color} stopOpacity={0.42} />
                <stop offset="65%" stopColor={s.color} stopOpacity={0.08} />
                <stop offset="100%" stopColor={s.color} stopOpacity={0} />
              </>
            ) : (
              <>
                <stop offset="0%" stopColor={tint(s.color, dir === "v" ? light : 0)} />
                <stop offset="100%" stopColor={tint(s.color, dir === "v" ? 0 : light)} />
              </>
            )}
          </linearGradient>
          <linearGradient id={`${id}-${s.key}-line`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor={tint(s.color, 0.45)} />
            <stop offset="100%" stopColor={s.color} />
          </linearGradient>
        </g>
      ))}
      <filter id={`${id}-glow`} x="-30%" y="-40%" width="160%" height="190%">
        <feDropShadow dx="0" dy="6" stdDeviation="6" floodColor="#8b7cf0" floodOpacity="0.35" />
      </filter>
      <filter id={`${id}-soft`} x="-20%" y="-40%" width="140%" height="180%">
        <feDropShadow dx="0" dy="4" stdDeviation="4" floodOpacity="0.15" />
      </filter>
      <linearGradient id={`${id}-cursor`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#9b8cf5" stopOpacity={0.03} />
        <stop offset="100%" stopColor="#9b8cf5" stopOpacity={0.14} />
      </linearGradient>
      <linearGradient id={`${id}-xhair`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#9b8cf5" stopOpacity={0.9} />
        <stop offset="100%" stopColor="#9b8cf5" stopOpacity={0.05} />
      </linearGradient>
    </defs>
  );
}

/** (1) the crosshair on line and area charts: a gradient line that follows the mouse, with the date on a pill */
function Crosshair(props: {
  points?: { x: number; y: number }[];
  top?: number;
  height?: number;
  payload?: { payload?: Record<string, unknown> }[];
  xKey: string;
  gid: string;
}) {
  const p = props.points?.[0];
  if (!p) return null;
  const top = props.top ?? 0;
  const label = String(props.payload?.[0]?.payload?.[props.xKey] ?? "");
  const w = Math.max(44, label.length * 7 + 16);
  return (
    <g className="chart-xhair" style={{ transform: `translateX(${p.x}px)` }}>
      <line
        x1={0}
        x2={0}
        y1={top}
        y2={top + (props.height ?? 0)}
        stroke="#9b8cf5"
        strokeOpacity={0.55}
        strokeWidth={1.5}
        strokeDasharray="4 3"
      />
      <rect x={-w / 2} y={top - 22} width={w} height={20} rx={10} fill="#5b4bb8" />
      <text x={0} y={top - 8} textAnchor="middle" fontSize={11} fontWeight={600} fill="#fff">
        {label}
      </text>
    </g>
  );
}

/** a dot with a pulsing halo, for the point under the crosshair */
const pulseDot = (color: string) =>
  function PulseDot(p: { cx?: number; cy?: number }) {
    if (p.cx == null || p.cy == null) return <g />;
    return (
      <g>
        <circle cx={p.cx} cy={p.cy} r={14} fill={color} opacity={0.18} className="chart-halo" />
        <circle cx={p.cx} cy={p.cy} r={6} fill={color} stroke="#fff" strokeWidth={3} className="chart-dot" />
      </g>
    );
  };

/** rounded-top bar path (or rounded-right for horizontal bars) */
function barPath(x: number, y: number, w: number, h: number, r: number, horizontal: boolean) {
  if (w <= 0 || h <= 0) return "";
  if (horizontal) {
    r = Math.min(r, h / 2, w);
    return `M${x},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h - r} Q${x + w},${y + h} ${x + w - r},${y + h} H${x} Z`;
  }
  r = Math.min(r, w / 2, h);
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}

export function BarChartBox<T extends object>({
  data,
  xKey,
  series: rawSeries,
  height = 280,
  money: isMoney,
  stacked,
  horizontal,
  onSelect,
  selectHint = "Click to open",
}: {
  data: T[];
  xKey: string;
  series: SeriesDef[];
  height?: number;
  money?: boolean;
  stacked?: boolean;
  horizontal?: boolean;
  /** (12) drill-down: called with the row that was clicked */
  onSelect?: (row: T) => void;
  selectHint?: string;
}) {
  const id = useGid();
  const series = rawSeries.map((s) => ({ ...s, color: brand(s.color) }));
  const [hover, setHover] = useState<number | null>(null);
  const rows = data as Record<string, unknown>[];
  const fmt = (v: number) => (isMoney ? moneyShort(v) : compact(v));

  // (2) each bar: grows in on load (one after another), lifts and glows on hover, shows its value above
  const shape = (si: number) =>
    function BarShape(p: {
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      fill?: string;
      index?: number;
      value?: unknown;
    }) {
      const { x = 0, y = 0, width = 0, height: h = 0, fill, index = 0 } = p;
      const top = !stacked || si === series.length - 1;
      // one value bubble per column: on a single series, or the total on top of a stack
      const bubble = stacked ? top : series.length === 1;
      const on = hover === index;
      const value = stacked
        ? series.reduce((s, ser) => s + Number(rows[index]?.[ser.key] ?? 0), 0)
        : Number(rows[index]?.[series[si].key] ?? 0);
      const d = barPath(x, y, width, h, top ? 6 : 0, !!horizontal);
      if (!d) return <g />;
      const lift = on ? (horizontal ? "translate(4px,0)" : "translate(0,-6px)") : "none";
      const label = fmt(value);
      const lw = label.length * 6.6 + 14;
      return (
        <g className="chart-col" style={{ transform: lift }} opacity={hover == null || on ? 1 : 0.42}>
          <path
            d={d}
            fill={fill}
            className={horizontal ? "chart-grow-x" : "chart-grow"}
            style={{ animationDelay: `${index * 70 + si * 40}ms` }}
            filter={on ? `url(#${id}-glow)` : undefined}
            stroke={stacked && !top ? "rgba(255,255,255,.7)" : undefined}
          />
          {on && bubble && value !== 0 && (
            <g className="chart-bubble">
              {horizontal ? (
                <>
                  <rect x={x + width + 8} y={y + h / 2 - 10} width={lw} height={20} rx={10} fill="#5b4bb8" />
                  <text
                    x={x + width + 8 + lw / 2}
                    y={y + h / 2 + 4}
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={700}
                    fill="#fff"
                  >
                    {label}
                  </text>
                </>
              ) : (
                <>
                  <rect x={x + width / 2 - lw / 2} y={y - 28} width={lw} height={20} rx={10} fill="#5b4bb8" />
                  <path
                    d={`M${x + width / 2 - 4},${y - 8} L${x + width / 2},${y - 4} L${x + width / 2 + 4},${y - 8} Z`}
                    fill="#5b4bb8"
                  />
                  <text
                    x={x + width / 2}
                    y={y - 14}
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={700}
                    fill="#fff"
                  >
                    {label}
                  </text>
                </>
              )}
            </g>
          )}
        </g>
      );
    };

  return (
    <div className={`chart ${onSelect ? "chart-clickable" : ""}`}>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart
          data={data}
          layout={horizontal ? "vertical" : "horizontal"}
          margin={{ top: 30, right: horizontal ? 70 : 12, left: horizontal ? 8 : -8, bottom: 0 }}
          barGap={3}
          barCategoryGap="24%"
          onMouseMove={(st) => {
            const i = st?.activeTooltipIndex;
            setHover(i == null ? null : Number(i));
          }}
          onMouseLeave={() => setHover(null)}
          onClick={(st) => {
            const i = st?.activeTooltipIndex;
            if (onSelect && i != null && data[Number(i)]) onSelect(data[Number(i)]);
          }}
        >
          <Gradients id={id} series={series} dir={horizontal ? "h" : "v"} light={stacked ? 0.12 : 0.38} />
          {horizontal ? (
            <CartesianGrid className="chart-grid" strokeDasharray="4 4" horizontal={false} />
          ) : (
            grid
          )}
          {horizontal ? (
            <>
              <XAxis type="number" {...axis} tickFormatter={compact} className="chart-axis" />
              <YAxis
                type="category"
                dataKey={xKey}
                {...axis}
                width={150}
                interval={0}
                tick={<ShortTick max={22} />}
                className="chart-axis"
              />
            </>
          ) : (
            <>
              <XAxis
                dataKey={xKey}
                {...axis}
                tick={<ShortTick anchor="middle" dy={14} max={14} />}
                className="chart-axis"
              />
              <YAxis {...axis} tickFormatter={compact} className="chart-axis" />
            </>
          )}
          <Tooltip
            cursor={{ fill: `url(#${id}-cursor)`, stroke: "none" }}
            content={<Tip isMoney={isMoney} hint={onSelect ? selectHint : undefined} showTotal={stacked} />}
            animationDuration={120}
          />
          {series.length > 1 && legend}
          {series.map((s, si) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.label}
              fill={`url(#${id}-${s.key})`}
              stackId={stacked ? "a" : undefined}
              maxBarSize={38}
              isAnimationActive={false}
              shape={shape(si) as never}
            >
              {data.map((_, i) => (
                <Cell key={i} />
              ))}
            </Bar>
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function XYChart<T extends object>({
  kind,
  data,
  xKey,
  series: rawSeries,
  height = 280,
  money: isMoney,
  onSelect,
  selectHint = "Click to open",
}: {
  kind: "line" | "area";
  data: T[];
  xKey: string;
  series: SeriesDef[];
  height?: number;
  money?: boolean;
  onSelect?: (row: T) => void;
  selectHint?: string;
}) {
  const id = useGid();
  const series = rawSeries.map((s) => ({ ...s, color: brand(s.color) }));
  const Chart = kind === "line" ? LineChart : AreaChart;
  const common = {
    data,
    margin: { top: 30, right: 12, left: -8, bottom: 0 },
    onClick: (st: { activeTooltipIndex?: number | string | null }) => {
      const i = st?.activeTooltipIndex;
      if (onSelect && i != null && data[Number(i)]) onSelect(data[Number(i)]);
    },
  };
  return (
    <div className={`chart ${onSelect ? "chart-clickable" : ""}`}>
      <ResponsiveContainer width="100%" height={height}>
        <Chart {...(common as object)}>
          <Gradients id={id} series={series} soft={kind === "area"} />
          {grid}
          <XAxis dataKey={xKey} {...axis} className="chart-axis" />
          <YAxis {...axis} tickFormatter={compact} className="chart-axis" />
          <Tooltip
            cursor={<Crosshair xKey={xKey} gid={id} />}
            content={<Tip isMoney={isMoney} hint={onSelect ? selectHint : undefined} />}
            animationDuration={120}
          />
          {series.length > 1 && legend}
          {series.map((s) =>
            kind === "line" ? (
              <Line
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.label}
                stroke={`url(#${id}-${s.key}-line)`}
                strokeWidth={3}
                strokeLinecap="round"
                dot={false}
                filter={`url(#${id}-soft)`}
                activeDot={pulseDot(s.color)}
                animationDuration={1400}
                animationEasing="ease-in-out"
              />
            ) : (
              <Area
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.label}
                stroke={`url(#${id}-${s.key}-line)`}
                strokeWidth={3}
                strokeLinecap="round"
                fill={`url(#${id}-${s.key})`}
                activeDot={pulseDot(s.color)}
                animationDuration={1400}
                animationEasing="ease-in-out"
              />
            ),
          )}
        </Chart>
      </ResponsiveContainer>
    </div>
  );
}

export function LineChartBox<T extends object>(p: Omit<Parameters<typeof XYChart<T>>[0], "kind">) {
  return <XYChart kind="line" {...p} />;
}
export function AreaChartBox<T extends object>(p: Omit<Parameters<typeof XYChart<T>>[0], "kind">) {
  return <XYChart kind="area" {...p} />;
}

export interface Slice {
  label: string;
  value: number;
  color: string;
}

/** (3) a pie with a hole: point at a slice and it slides out, its share counts up in the middle */
export function DonutChart({
  data,
  money: isMoney,
  unit,
  height = 240,
  centerLabel = "Total",
  onSelect,
}: {
  data: Slice[];
  money?: boolean;
  unit?: string;
  height?: number;
  centerLabel?: string;
  side?: boolean;
  onSelect?: (s: Slice) => void;
}) {
  const id = useGid();
  const [active, setActive] = useState<number | null>(null);
  const parts = data.filter((d) => d.value > 0).map((d) => ({ ...d, color: brand(d.color) }));
  const total = parts.reduce((s, d) => s + d.value, 0);
  const fmt = (n: number) => (isMoney ? moneyShort(n) : `${compact(Math.round(n))}${unit ? " " + unit : ""}`);
  const pct = (n: number) => (total ? (n / total) * 100 : 0);
  const focus = active != null ? parts[active] : null;
  const shownValue = useCountUp(focus ? focus.value : total, 600);
  const shownPct = useCountUp(focus ? pct(focus.value) : 100, 600);
  if (!total) return <p className="py-10 text-center text-sm text-slate-500">Nothing to show yet.</p>;
  return (
    <div
      // only the ring: point at a slice to see its name, value and share in the middle
      className={`chart ${onSelect ? "chart-clickable" : ""}`}
    >
      <div className="relative" style={{ height }} onMouseLeave={() => setActive(null)}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <defs>
              {parts.map((p, i) => (
                <linearGradient key={i} id={`${id}-s${i}`} x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor={tint(p.color, 0.35)} />
                  <stop offset="100%" stopColor={p.color} />
                </linearGradient>
              ))}
              <filter id={`${id}-glow`} x="-40%" y="-40%" width="180%" height="180%">
                <feDropShadow dx="0" dy="6" stdDeviation="6" floodColor="#8b7cf0" floodOpacity="0.35" />
              </filter>
            </defs>
            <Pie
              data={parts}
              dataKey="value"
              nameKey="label"
              innerRadius="62%"
              outerRadius="86%"
              paddingAngle={parts.length > 1 ? 2.5 : 0}
              cornerRadius={6}
              stroke="none"
              startAngle={90}
              endAngle={-270}
              animationDuration={1000}
              animationEasing="ease-out"
              // only switch when the pointer reaches another slice; leaving the chart clears it (below).
              // Clearing on every slice-leave made the chart shake: the hovered slice slides out from
              // under the pointer, which "leaves" it, it slides back, and so on.
              onMouseEnter={(_, i) => setActive((a) => (a === i ? a : i))}
              onClick={(_, i) => onSelect?.(parts[i])}
              activeShape={(props: unknown) => {
                // slide the slice out along its middle angle
                const p = props as React.ComponentProps<typeof Sector> & {
                  cx: number;
                  cy: number;
                  midAngle: number;
                  outerRadius: number;
                };
                const rad = (-p.midAngle * Math.PI) / 180;
                const dx = Math.cos(rad) * 6,
                  dy = Math.sin(rad) * 6;
                return (
                  <g
                    className="chart-slice-out"
                    style={{ "--dx": `${dx}px`, "--dy": `${dy}px` } as React.CSSProperties}
                  >
                    <Sector {...p} outerRadius={p.outerRadius + 4} filter={`url(#${id}-glow)`} />
                  </g>
                );
              }}
              {...({ activeIndex: active ?? undefined } as object)}
            >
              {parts.map((_, i) => (
                <Cell
                  key={i}
                  fill={`url(#${id}-s${i})`}
                  className="chart-bar"
                  opacity={active == null || active === i ? 1 : 0.4}
                />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div key={focus?.label ?? "total"} className="chart-tip">
            <p className="max-w-[130px] truncate text-xs text-slate-500">
              {focus ? focus.label : centerLabel}
            </p>
            <p className="text-lg font-bold tabular-nums tracking-tight text-slate-900">{fmt(shownValue)}</p>
            {focus && (
              <p className="text-xs font-semibold tabular-nums text-violet-600">{shownPct.toFixed(0)}%</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** a fixed set of colours for slices that aren't sections (categories, suppliers, stores) */
export const SLICE_COLORS = [
  SOFT.lavender,
  SOFT.pink,
  SOFT.mint,
  SOFT.peach,
  SOFT.sky,
  SOFT.lilac,
  SOFT.butter,
  SOFT.sage,
];

/** keep the biggest few slices and fold the rest into "Other", so a donut never turns into confetti */
export function topSlices(rows: { label: string; value: number }[], max = 6): Slice[] {
  const sorted = [...rows].filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  const head = sorted.slice(0, max - 1);
  const rest = sorted.slice(max - 1);
  const list =
    rest.length > 1 ? [...head, { label: "Other", value: rest.reduce((s, r) => s + r.value, 0) }] : sorted;
  return list.map((r, i) => ({
    ...r,
    color: r.label === "Other" ? SOFT.slate : SLICE_COLORS[i % SLICE_COLORS.length],
  }));
}
