"use client";

// Infographic cards: one big number, one small picture that explains it, and one plain sentence.
// The pictures are tiny hand-drawn SVGs (sparkline, ring, split bar, pipeline, vs bars) so they load
// instantly and match the soft pastel look. Used on the admin and executive dashboards.

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { ArrowRight } from "lucide-react";
import { CountUpText, useCountUp } from "./CountUp";

/** soft accents, one per card; dark mode reads the same variables */
export const INFO_TONES = {
  lavender: { c: "#8b7cf0", soft: "rgba(155,140,245,0.16)" },
  mint: { c: "#2fb8a9", soft: "rgba(79,209,197,0.16)" },
  peach: { c: "#f08f52", soft: "rgba(249,179,132,0.2)" },
  pink: { c: "#e46fa3", soft: "rgba(244,154,193,0.18)" },
  sky: { c: "#4ea8e6", soft: "rgba(124,196,244,0.18)" },
} as const;
export type InfoTone = keyof typeof INFO_TONES;

/** runs once after mount, so bars and rings animate from empty */
function useMounted(delay = 60) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setOn(true), delay);
    return () => clearTimeout(t);
  }, [delay]);
  return on;
}

export function InfoCard({
  tone = "lavender",
  icon,
  eyebrow,
  value,
  badge,
  insight,
  href,
  children,
}: {
  tone?: InfoTone;
  icon?: React.ReactNode;
  /** small heading above the number */
  eyebrow: string;
  value: React.ReactNode;
  /** a chip next to the number, e.g. ▲ 12% */
  badge?: React.ReactNode;
  /** one plain-English sentence under the picture */
  insight?: React.ReactNode;
  href?: string;
  /** the picture */
  children?: React.ReactNode;
}) {
  const t = INFO_TONES[tone];
  const body = (
    <>
      <span aria-hidden className="info-card-glow" />
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {icon && <span className="info-card-icon">{icon}</span>}
          <p className="truncate text-xs font-semibold uppercase tracking-wider text-slate-500">{eyebrow}</p>
        </div>
        {href && (
          <ArrowRight
            size={15}
            className="shrink-0 text-slate-400 opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100"
          />
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-baseline gap-2">
        <p className="text-2xl font-bold tabular-nums tracking-tight text-slate-900 sm:text-[26px]">
          {typeof value === "string" || typeof value === "number" ? (
            <CountUpText text={String(value)} />
          ) : (
            value
          )}
        </p>
        {badge && <span className="chip-in">{badge}</span>}
      </div>
      {children && <div className="mt-3">{children}</div>}
      {insight && <p className="mt-3 text-xs leading-relaxed text-slate-500">{insight}</p>}
    </>
  );
  const style = { "--ic": t.c, "--ic-soft": t.soft } as React.CSSProperties;
  return href ? (
    <Link href={href} className="info-card group" style={style}>
      {body}
    </Link>
  ) : (
    <div className="info-card" style={style}>
      {body}
    </div>
  );
}

/** a small area sparkline that draws itself in; the last point is marked */
export function Spark({ values, height = 44, label }: { values: number[]; height?: number; label?: string }) {
  const gid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const W = 200;
  const H = height;
  const pts = values.length > 1 ? values : [values[0] ?? 0, values[0] ?? 0];
  const max = Math.max(...pts, 1);
  const min = Math.min(...pts, 0);
  const span = max - min || 1;
  const xy = pts.map((v, i) => [(i / (pts.length - 1)) * W, H - 4 - ((v - min) / span) * (H - 10)] as const);
  const line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `${line} L${W},${H} L0,${H} Z`;
  const [lx, ly] = xy[xy.length - 1];
  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="block w-full overflow-visible"
        style={{ height: H }}
        role="img"
        aria-label={label ?? "Trend"}
      >
        <defs>
          <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--ic)" stopOpacity={0.35} />
            <stop offset="100%" stopColor="var(--ic)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <path d={area} fill={`url(#${gid})`} className="info-fade" />
        <path
          d={line}
          fill="none"
          stroke="var(--ic)"
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          pathLength={1}
          className="info-draw"
        />
      </svg>
      {/* the end point is HTML so the stretched SVG doesn't squash it into an oval */}
      <span
        aria-hidden
        className="info-dot absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{ left: `${(lx / W) * 100}%`, top: ly }}
      />
    </div>
  );
}

/** a progress ring with the % counting up in the middle, plus an optional legend beside it */
export function Ring({
  pct,
  size = 76,
  center,
  legend,
}: {
  pct: number;
  size?: number;
  /** text under the % inside the ring */
  center?: string;
  legend?: { label: string; value: React.ReactNode; color: string }[];
}) {
  const on = useMounted();
  const p = Math.max(0, Math.min(100, pct));
  const shown = useCountUp(p, 1000);
  const r = 32;
  const C = 2 * Math.PI * r;
  return (
    <div className="flex items-center gap-4">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg viewBox="0 0 80 80" className="h-full w-full -rotate-90">
          <circle cx={40} cy={40} r={r} fill="none" strokeWidth={8} className="info-track" />
          <circle
            cx={40}
            cy={40}
            r={r}
            fill="none"
            stroke="var(--ic)"
            strokeWidth={8}
            strokeLinecap="round"
            strokeDasharray={C}
            strokeDashoffset={on ? C * (1 - p / 100) : C}
            style={{ transition: "stroke-dashoffset 1s cubic-bezier(0.22,1,0.36,1)" }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
          <span className="text-base font-bold tabular-nums text-slate-900">{Math.round(shown)}%</span>
          {center && <span className="mt-0.5 text-[10px] text-slate-500">{center}</span>}
        </div>
      </div>
      {legend && (
        <ul className="min-w-0 flex-1 space-y-1.5 text-xs">
          {legend.map((l) => (
            <li key={l.label} className="flex items-center gap-2">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: l.color }} />
              <span className="truncate text-slate-500">{l.label}</span>
              <span className="ml-auto font-semibold tabular-nums text-slate-800">{l.value}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** one bar split into coloured parts, with a legend of shares underneath */
export function SplitBar({
  parts,
  format,
  columns = 1,
}: {
  parts: { label: string; value: number; color: string }[];
  format?: (n: number) => string;
  /** legend columns: 1 for long names, 2 for short ones */
  columns?: 1 | 2;
}) {
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0);
  if (!total) return <p className="text-xs text-slate-400">Nothing in this period.</p>;
  return (
    <div>
      <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full">
        {parts
          .filter((p) => p.value > 0)
          .map((p, i) => (
            <span
              key={p.label}
              title={`${p.label}: ${format ? format(p.value) : p.value} (${Math.round((p.value / total) * 100)}%)`}
              className="share-seg h-full first:rounded-l-full last:rounded-r-full"
              style={{
                width: `${(p.value / total) * 100}%`,
                background: p.color,
                animationDelay: `${i * 0.08}s`,
              }}
            />
          ))}
      </div>
      <ul className={`mt-2.5 grid gap-x-4 gap-y-1 text-xs ${columns === 2 ? "grid-cols-2" : "grid-cols-1"}`}>
        {parts.map((p) => (
          <li key={p.label} className="flex min-w-0 items-center gap-1.5">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: p.color }} />
            <span className="truncate text-slate-500">{p.label}</span>
            <span className="ml-auto font-semibold tabular-nums text-slate-800">
              {Math.round((Math.max(0, p.value) / total) * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** the steps of a process as bubbles joined by a line; the busiest step is filled */
export function StepChain({ steps }: { steps: { label: string; count: number }[] }) {
  const busiest = Math.max(...steps.map((s) => s.count), 0);
  return (
    <ol className="relative flex items-start justify-between">
      <span aria-hidden className="info-track-bg absolute left-4 right-4 top-[15px] h-0.5 rounded-full" />
      {steps.map((s, i) => {
        const hot = s.count > 0 && s.count === busiest;
        return (
          <li
            key={s.label}
            className="relative z-[1] flex w-0 flex-1 flex-col items-center gap-1 text-center"
          >
            <span
              className={`info-step flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold tabular-nums ${hot ? "info-step-hot" : ""}`}
              style={{ animationDelay: `${i * 0.07}s` }}
            >
              {s.count}
            </span>
            <span className="text-[10px] leading-tight text-slate-500">{s.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** two or three amounts as bars against the biggest one */
export function VsBars({
  rows,
  format,
}: {
  rows: { label: string; value: number; color: string }[];
  format: (n: number) => string;
}) {
  const on = useMounted();
  const max = Math.max(...rows.map((r) => Math.abs(r.value)), 1);
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.label} className="text-xs">
          <div className="mb-1 flex justify-between gap-2">
            <span className="text-slate-500">{r.label}</span>
            <span className="font-semibold tabular-nums text-slate-800">{format(r.value)}</span>
          </div>
          <div className="info-track-bg h-2 overflow-hidden rounded-full">
            <span
              className="block h-full rounded-full"
              style={{
                width: on ? `${(Math.abs(r.value) / max) * 100}%` : "0%",
                background: r.color,
                transition: "width 1s cubic-bezier(0.22,1,0.36,1)",
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
