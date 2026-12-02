"use client";

import { useEffect, useId, useState } from "react";
import { useCountUp } from "./CountUp";

/**
 * A half-circle gauge: the gradient arc sweeps up to the actual, a needle swings to it,
 * and a small tick marks the target (or where we should be by today).
 */
export function Gauge({
  label,
  value,
  target,
  max,
  marker,
  format,
  sub,
}: {
  label: string;
  value: number;
  target: number;
  /** the right end of the dial; defaults to 1.25 × the target */
  max?: number;
  /** an extra tick, e.g. "expected by today" */
  marker?: { value: number; label: string };
  format: (n: number) => string;
  sub?: string;
}) {
  const gid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const top = max ?? Math.max(target * 1.25, value * 1.05, 1);
  const frac = Math.max(0, Math.min(1, value / top));
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setShown(frac), 60);
    return () => clearTimeout(t);
  }, [frac]);
  const counted = useCountUp(value, 1100);

  const R = 80,
    cx = 100,
    cy = 96;
  const arcLen = Math.PI * R;
  const pt = (f: number, r = R) => {
    const a = Math.PI * (1 - f);
    return [cx + r * Math.cos(a), cy - r * Math.sin(a)] as const;
  };
  const tick = (f: number, color: string, w = 3) => {
    const [x1, y1] = pt(f, R - 14);
    const [x2, y2] = pt(f, R + 12);
    return <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={w} strokeLinecap="round" />;
  };
  const ratio = target ? value / target : 0;
  const status =
    marker && marker.value
      ? value >= marker.value
        ? { t: "On track", c: "bg-emerald-50 text-emerald-700" }
        : value >= marker.value * 0.85
          ? { t: "Slightly behind", c: "bg-amber-50 text-amber-700" }
          : { t: "Behind", c: "bg-red-50 text-red-700" }
      : ratio >= 1
        ? { t: "Target met", c: "bg-emerald-50 text-emerald-700" }
        : ratio >= 0.85
          ? { t: "Close", c: "bg-amber-50 text-amber-700" }
          : { t: "Below target", c: "bg-red-50 text-red-700" };

  return (
    <div className="gauge group flex flex-col items-center text-center">
      <svg viewBox="0 0 200 118" className="w-full max-w-[260px] overflow-visible">
        <defs>
          <linearGradient id={`${gid}-g`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#b4a5fa" />
            <stop offset="55%" stopColor="#9b8cf5" />
            <stop offset="100%" stopColor="#f49ac1" />
          </linearGradient>
          <filter id={`${gid}-s`} x="-20%" y="-20%" width="140%" height="160%">
            <feDropShadow dx="0" dy="3" stdDeviation="3" floodColor="#8b7cf0" floodOpacity="0.3" />
          </filter>
        </defs>
        {/* track */}
        <path
          d={`M${cx - R},${cy} A${R},${R} 0 0 1 ${cx + R},${cy}`}
          fill="none"
          className="gauge-track"
          strokeWidth={16}
          strokeLinecap="round"
        />
        {/* the actual, sweeping in */}
        <path
          d={`M${cx - R},${cy} A${R},${R} 0 0 1 ${cx + R},${cy}`}
          fill="none"
          stroke={`url(#${gid}-g)`}
          strokeWidth={16}
          strokeLinecap="round"
          strokeDasharray={arcLen}
          strokeDashoffset={arcLen * (1 - shown)}
          filter={`url(#${gid}-s)`}
          style={{ transition: "stroke-dashoffset 1.2s cubic-bezier(.22,1,.36,1)" }}
        />
        {tick(Math.min(1, target / top), "#4b427a")}
        {marker && marker.value > 0 && tick(Math.min(1, marker.value / top), "#f59e0b", 2.5)}
        {/* needle */}
        <g
          style={{
            transform: `rotate(${-90 + shown * 180}deg)`,
            transformOrigin: `${cx}px ${cy}px`,
            transition: "transform 1.3s cubic-bezier(.34,1.4,.64,1)",
          }}
        >
          <path d={`M${cx - 3},${cy} L${cx},${cy - R + 22} L${cx + 3},${cy} Z`} className="gauge-needle" />
        </g>
        <circle cx={cx} cy={cy} r={7} className="gauge-hub" />
      </svg>
      <p className="-mt-1 text-2xl font-bold tabular-nums tracking-tight text-slate-900">{format(counted)}</p>
      <p className="text-sm font-medium text-slate-600">{label}</p>
      <p className="mt-0.5 text-xs text-slate-500">
        Target <b className="text-slate-700">{format(target)}</b>
        {marker && marker.value > 0 && (
          <>
            {" "}
            · <span className="text-amber-600">▮</span> {marker.label} {format(marker.value)}
          </>
        )}
      </p>
      {sub && <p className="text-xs text-slate-400">{sub}</p>}
      <span className={`chip-in mt-2 rounded-full px-2.5 py-0.5 text-xs font-semibold ${status.c}`}>
        {status.t}
      </span>
    </div>
  );
}
