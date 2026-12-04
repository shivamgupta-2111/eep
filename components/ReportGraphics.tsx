"use client";

// Infographics that stand in for tables on the analysis pages (rep performance, stock ageing,
// credit control, cash forecast). The full table is one click away: "Full report" opens it in a new tab.

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, CalendarClock, MessageCircle, Target } from "lucide-react";
import { Ring, type InfoTone, INFO_TONES } from "./InfographicCards";
import { moneyShort } from "./charts";
import { Badge } from "./ui";
import { AGE_BUCKETS, type AgeRow } from "@/lib/erp/ageing";
import type { CreditRow } from "@/lib/erp/credit";
import type { FlowLine } from "@/lib/erp/cashflow";
import { SECTION_META, fmtDate, fmtMoney } from "@/lib/utils";

const toneStyle = (t: InfoTone) =>
  ({ "--ic": INFO_TONES[t].c, "--ic-soft": INFO_TONES[t].soft }) as React.CSSProperties;

function useMounted() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setOn(true), 60);
    return () => clearTimeout(t);
  }, []);
  return on;
}

/** a thin bar that grows in from empty */
function Meter({ pct, color, marker }: { pct: number; color: string; marker?: number }) {
  const on = useMounted();
  return (
    <div className="info-track-bg relative h-2 rounded-full">
      <span
        className="block h-full rounded-full"
        style={{
          width: on ? `${Math.max(0, Math.min(100, pct))}%` : "0%",
          background: color,
          transition: "width 1s cubic-bezier(0.22,1,0.36,1)",
        }}
      />
      {marker !== undefined && (
        <span
          className="absolute -top-1 h-4 w-0.5 rounded-full bg-slate-400"
          style={{ left: `${Math.min(100, marker)}%` }}
          title="Limit"
        />
      )}
    </div>
  );
}

const initials = (n: string) =>
  n
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

/* ---------------- rep performance ---------------- */

export interface RepCardData {
  id: string;
  name: string;
  active: boolean;
  salesMonth: number;
  salesTarget: number;
  tasksWeek: number;
  taskTarget: number;
  activityWeek: number;
  accuracy: number | null;
  flags: number;
}

/** one scorecard per rep: sales ring against target, tasks bar, and three small numbers */
export function RepScorecards({
  reps,
  selected,
  onSelect,
  onTargets,
}: {
  reps: RepCardData[];
  selected: string | null;
  onSelect: (name: string) => void;
  onTargets: (r: RepCardData) => void;
}) {
  if (!reps.length) return <p className="py-6 text-center text-sm text-slate-500">No reps yet.</p>;
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {reps.map((r) => {
        const pct = r.salesTarget ? (r.salesMonth / r.salesTarget) * 100 : 0;
        const tone: InfoTone = pct >= 100 ? "mint" : pct >= 70 ? "sky" : "peach";
        const taskPct = r.taskTarget ? (r.tasksWeek / r.taskTarget) * 100 : 0;
        return (
          <div
            key={r.id}
            role="button"
            tabIndex={0}
            onClick={() => onSelect(r.name)}
            onKeyDown={(e) => e.key === "Enter" && onSelect(r.name)}
            className={`info-card cursor-pointer text-left ${selected === r.name ? "ring-2 ring-violet-300" : ""}`}
            style={toneStyle(tone)}
          >
            <span aria-hidden className="info-card-glow" />
            <div className="flex items-center gap-3">
              <span className="info-card-icon h-9 w-9 items-center justify-center text-xs font-bold">
                {initials(r.name)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-slate-900">{r.name}</p>
                <p className="text-xs text-slate-500">
                  {pct >= 100 ? "Target reached" : pct >= 70 ? "On the way" : "Behind target"}
                  {!r.active && " · disabled"}
                </p>
              </div>
              <button
                type="button"
                className="btn-ghost px-2 py-1 text-xs"
                onClick={(e) => {
                  e.stopPropagation();
                  onTargets(r);
                }}
                title="Set targets"
              >
                <Target size={13} /> Targets
              </button>
            </div>

            <div className="mt-4">
              <Ring
                pct={pct}
                size={72}
                center="of target"
                legend={[
                  { label: "Sales this month", value: moneyShort(r.salesMonth), color: "var(--ic)" },
                  { label: "Target", value: moneyShort(r.salesTarget), color: "#b4bdd0" },
                ]}
              />
            </div>

            <div className="mt-4 text-xs">
              <div className="mb-1 flex justify-between">
                <span className="text-slate-500">Tasks this week</span>
                <span className="font-semibold tabular-nums text-slate-800">
                  {r.tasksWeek} / {r.taskTarget}
                </span>
              </div>
              <Meter pct={taskPct} color={INFO_TONES.lavender.c} />
            </div>

            <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
              {[
                { k: "Stock moves", v: String(r.activityWeek) },
                { k: "Count accuracy", v: r.accuracy === null ? "—" : `${r.accuracy}%` },
                { k: "Exceptions", v: String(r.flags), bad: r.flags > 0 },
              ].map((x) => (
                <div key={x.k} className="rounded-xl bg-white/60 px-1 py-2">
                  <dd
                    className={`text-base font-bold tabular-nums ${x.bad ? "text-rose-600" : "text-slate-900"}`}
                  >
                    {x.v}
                  </dd>
                  <dt className="text-[10px] leading-tight text-slate-500">{x.k}</dt>
                </div>
              ))}
            </dl>
          </div>
        );
      })}
    </div>
  );
}

/* ---------------- stock ageing ---------------- */

/** the items holding the most money, each bar split by how old that stock is */
export function AgeingBars({ rows, limit = 8 }: { rows: AgeRow[]; limit?: number }) {
  const on = useMounted();
  const top = [...rows].sort((a, b) => b.value - a.value).slice(0, limit);
  const max = Math.max(...top.map((r) => r.value), 1);
  if (!top.length) return <p className="py-8 text-center text-sm text-slate-500">Nothing to show here.</p>;
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
        {AGE_BUCKETS.map((b) => (
          <span key={b.key} className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: b.color }} />
            {b.label}
          </span>
        ))}
      </div>
      <ul className="space-y-3">
        {top.map((r, i) => (
          <li key={r.code} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1">
            <div className="min-w-0">
              <p
                className="flex items-center gap-1.5 truncate text-sm font-medium text-slate-900"
                title={r.name}
              >
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ background: SECTION_META[r.section]?.color }}
                />
                <span className="truncate">{r.name}</span>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold tabular-nums text-slate-900">{fmtMoney(r.value)}</span>
              <Badge tone={r.status === "Dead" ? "danger" : r.status === "Slow" ? "warn" : "good"}>
                {r.status}
              </Badge>
            </div>
            <div className="col-span-2">
              <div
                className="flex h-3 overflow-hidden rounded-full"
                style={{
                  width: on ? `${Math.max(4, (r.value / max) * 100)}%` : "0%",
                  transition: `width 0.9s cubic-bezier(0.22,1,0.36,1) ${i * 0.05}s`,
                }}
              >
                {AGE_BUCKETS.map((b) =>
                  r.buckets[b.key] > 0 ? (
                    <span
                      key={b.key}
                      title={`${b.label}: ${fmtMoney(r.buckets[b.key])}`}
                      style={{ width: `${(r.buckets[b.key] / r.value) * 100}%`, background: b.color }}
                    />
                  ) : null,
                )}
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Oldest {r.oldestDays} days ·{" "}
                {r.lastSold ? `last sold ${r.daysSinceSale} days ago` : "never sold"}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------------- credit control ---------------- */

const CREDIT_TONE: Record<CreditRow["status"], InfoTone> = {
  "Over limit": "pink",
  "Near limit": "peach",
  Overdue: "peach",
  OK: "mint",
  "No limit": "lavender",
};
const BADGE_TONE = {
  "Over limit": "danger",
  "Near limit": "warn",
  Overdue: "warn",
  OK: "good",
  "No limit": "muted",
} as const;

/** a card per customer: what they owe, how much of their limit it uses, and what's late */
export function CreditCards({
  rows,
  base,
  firm,
  reminder,
  limit = 6,
}: {
  rows: CreditRow[];
  base: string;
  firm: string;
  reminder: (r: CreditRow, firm: string) => string;
  limit?: number;
}) {
  const top = rows.slice(0, limit);
  if (!top.length) return <p className="py-8 text-center text-sm text-slate-500">Nothing to show here.</p>;
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {top.map((r) => {
        const used = r.limit > 0 ? (r.due / r.limit) * 100 : 0;
        // the bar runs to whichever is bigger, so going over the limit is visible
        const scale = Math.max(r.limit, r.due, 1);
        const barColor = used >= 100 ? "#ef6b6b" : used >= 80 ? "#f3b340" : "#2fb8a9";
        return (
          <div key={r.name} className="info-card" style={toneStyle(CREDIT_TONE[r.status])}>
            <span aria-hidden className="info-card-glow" />
            <div className="flex items-start justify-between gap-2">
              <Link
                href={`${base}/app/customer/${r.customer.id}`}
                className="min-w-0 hover:underline"
                title="Open customer (limit and terms)"
              >
                <p className="truncate font-semibold text-slate-900">{r.name}</p>
                <p className="text-xs text-slate-500">
                  {r.customer.customerGroup} · {r.customer.paymentTermsDays ?? 30} days terms
                </p>
              </Link>
              <Badge tone={BADGE_TONE[r.status]}>{r.status}</Badge>
            </div>

            <div className="mt-3 flex items-end justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Receivable</p>
                <p className="text-2xl font-bold tabular-nums tracking-tight text-slate-900">
                  {fmtMoney(r.due)}
                </p>
              </div>
              {r.due > 0 && (
                <a
                  href={reminder(r, firm)}
                  target="_blank"
                  rel="noreferrer"
                  className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-500 text-white shadow-sm hover:bg-emerald-600"
                  title="Send a payment reminder on WhatsApp"
                  aria-label={`WhatsApp reminder to ${r.name}`}
                >
                  <MessageCircle size={16} />
                </a>
              )}
            </div>

            <div className="mt-3 text-xs">
              <div className="mb-1 flex justify-between text-slate-500">
                <span>{r.limit > 0 ? `${Math.round(used)}% of limit used` : "No credit limit"}</span>
                {r.limit > 0 && <span className="tabular-nums">limit {fmtMoney(r.limit)}</span>}
              </div>
              <Meter
                pct={(r.due / scale) * 100}
                color={r.limit > 0 ? barColor : "#b4bdd0"}
                marker={r.limit > 0 && r.due > r.limit ? (r.limit / scale) * 100 : undefined}
              />
            </div>

            <p className="mt-3 flex items-center gap-1.5 text-xs">
              {r.overdue > 0 ? (
                <>
                  <AlertTriangle size={13} className="text-rose-500" />
                  <span className="font-semibold text-rose-600">{fmtMoney(r.overdue)} overdue</span>
                  <span className="text-slate-500">· {r.oldestDays} days late</span>
                </>
              ) : (
                <span className="text-slate-500">
                  {r.bills.length} open bill{r.bills.length === 1 ? "" : "s"}, none late
                </span>
              )}
            </p>
          </div>
        );
      })}
    </div>
  );
}

/* ---------------- cash forecast lists ---------------- */

/** money coming in or going out, as columns by when it's due, then the biggest names */
export function FlowPicture({ lines, today, dir }: { lines: FlowLine[]; today: string; dir: "in" | "out" }) {
  const on = useMounted();
  const days = (iso: string) =>
    Math.round((new Date(iso + "T00:00:00").getTime() - new Date(today + "T00:00:00").getTime()) / 864e5);
  const buckets = [
    { label: "Overdue", test: (l: FlowLine) => l.overdue, color: "#ef6b6b" },
    { label: "Today", test: (l: FlowLine) => !l.overdue && days(l.due) <= 0, color: "#f3b340" },
    {
      label: "1–7 days",
      test: (l: FlowLine) => !l.overdue && days(l.due) >= 1 && days(l.due) <= 7,
      color: "",
    },
    {
      label: "8–30 days",
      test: (l: FlowLine) => !l.overdue && days(l.due) >= 8 && days(l.due) <= 30,
      color: "",
    },
    { label: "31+ days", test: (l: FlowLine) => !l.overdue && days(l.due) > 30, color: "" },
  ].map((b) => {
    const ls = lines.filter(b.test);
    return { ...b, n: ls.length, amount: ls.reduce((s, l) => s + l.amount, 0) };
  });
  const accent = dir === "in" ? "#2fb8a9" : "#e46fa3";
  const maxB = Math.max(...buckets.map((b) => b.amount), 1);
  const total = lines.reduce((s, l) => s + l.amount, 0);

  const byParty = new Map<string, number>();
  for (const l of lines) byParty.set(l.party, (byParty.get(l.party) ?? 0) + l.amount);
  const parties = [...byParty.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const maxP = Math.max(...parties.map((p) => p[1]), 1);

  if (!lines.length)
    return <p className="py-8 text-center text-sm text-slate-500">Nothing due in this period.</p>;
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <p className="text-2xl font-bold tabular-nums tracking-tight text-slate-900">{fmtMoney(total)}</p>
        <p className="text-xs text-slate-500">
          {lines.length} {dir === "in" ? "invoices" : "bills and orders"}
        </p>
      </div>

      {/* when it falls due */}
      <div className="mt-4 grid grid-cols-5 items-end gap-2">
        {buckets.map((b, i) => (
          <div key={b.label} className="flex flex-col items-center gap-1 text-center">
            <span className="text-[11px] font-semibold tabular-nums text-slate-700">
              {b.amount ? moneyShort(b.amount) : "—"}
            </span>
            <div className="info-track-bg flex h-20 w-full items-end overflow-hidden rounded-lg">
              <span
                className="block w-full rounded-lg"
                style={{
                  height: on ? `${b.amount ? Math.max(6, (b.amount / maxB) * 100) : 0}%` : "0%",
                  background: b.color || accent,
                  transition: `height 0.9s cubic-bezier(0.22,1,0.36,1) ${i * 0.06}s`,
                }}
              />
            </div>
            <span className="text-[10px] leading-tight text-slate-500">
              {b.label}
              {b.n ? <span className="block text-slate-400">{b.n}</span> : null}
            </span>
          </div>
        ))}
      </div>

      {/* who */}
      <p className="mt-5 mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
        <CalendarClock size={12} /> Biggest {dir === "in" ? "payers" : "payees"}
      </p>
      <ul className="space-y-2">
        {parties.map(([name, amt]) => (
          <li key={name} className="text-xs">
            <div className="mb-1 flex justify-between gap-2">
              <span className="truncate text-slate-600">{name}</span>
              <span className="font-semibold tabular-nums text-slate-800">{fmtMoney(amt)}</span>
            </div>
            <Meter pct={(amt / maxP) * 100} color={accent} />
          </li>
        ))}
      </ul>
      {buckets[0].amount > 0 && (
        <p className="mt-3 text-xs text-rose-600">
          {fmtMoney(buckets[0].amount)} is already overdue, the oldest since{" "}
          {fmtDate(lines.filter((l) => l.overdue).reduce((a, l) => (l.due < a ? l.due : a), today))}.
        </p>
      )}
    </div>
  );
}
