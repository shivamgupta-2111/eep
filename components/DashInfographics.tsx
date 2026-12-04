"use client";

// The infographic card rows on the admin dashboard (follows the filter bar) and the executive dashboard.

import { useMemo } from "react";
import { Activity, HeartPulse, PieChart, Scale, Truck, Wallet, Percent, Hourglass } from "lucide-react";
import { useStore } from "@/lib/store";
import type { dashData } from "@/lib/erp/dashboard";
import { isOpen, transfers } from "@/lib/erp/stores";
import { ChangeChip } from "@/components/TrendBits";
import { moneyShort } from "@/components/charts";
import { InfoCard, Ring, Spark, SplitBar, StepChain, VsBars } from "@/components/InfographicCards";
import { SECTION_META, daysUntil, fmtDate, fmtMoney, isLow, isoDate, totalQty } from "@/lib/utils";

type Dash = ReturnType<typeof dashData>;

const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

/** admin dashboard: sales pulse, sales mix, stock health and the store pipeline */
export function AdminInfographics({ dd, periodLabel }: { dd: Dash; periodLabel: string }) {
  const { data, user } = useStore();
  const base = `/${user!.role}`;

  // best bucket in the chart (day or month)
  const best = dd.buckets.reduce((a, b) => (b.selling > a.selling ? b : a), dd.buckets[0]);

  // sales mix by section
  const mix = dd.sectionSales.map((x) => ({
    label: SECTION_META[x.key].label,
    value: x.value,
    color: SECTION_META[x.key].color,
  }));
  const mixTotal = mix.reduce((s, x) => s + x.value, 0);
  const lead = [...mix].sort((a, b) => b.value - a.value)[0];

  // stock health across grocery and bright idea items
  const health = useMemo(() => {
    const gOut = data.grocery.filter((g) => totalQty(g) <= 0).length;
    const gLow = data.grocery.filter((g) => totalQty(g) > 0 && isLow(g)).length;
    const bOut = data.bright.filter((b) => b.quantity <= 0).length;
    const bLow = data.bright.filter((b) => b.quantity > 0 && b.quantity < b.minQuantity).length;
    const expiring = data.grocery.filter((g) => {
      const d = daysUntil(g.expiryDate);
      return d >= 0 && d <= data.settings.expiryWarningDays;
    }).length;
    const total = data.grocery.length + data.bright.length;
    const out = gOut + bOut;
    const low = gLow + bLow;
    return { total, out, low, expiring, ok: total - out - low };
  }, [data]);

  // store transfers by open stage
  const open = useMemo(() => transfers(data).filter(isOpen), [data]);
  const steps = (["Requested", "Approved", "Packed", "In transit"] as const).map((s) => ({
    label: s === "In transit" ? "On road" : s,
    count: open.filter((t) => t.stage === s).length,
  }));
  const urgent = open.filter((t) => t.priority === "Urgent").length;
  const roadValue = open
    .filter((t) => t.stage === "In transit")
    .reduce((s, t) => s + Number(t.totalValue ?? 0), 0);

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <InfoCard
        tone="lavender"
        icon={<Activity />}
        eyebrow={`Sales · ${periodLabel}`}
        value={moneyShort(dd.sales.cur)}
        badge={<ChangeChip value={dd.sales.change} />}
        href={`${base}/trends`}
        insight={
          best && best.selling > 0 ? (
            <>
              Best {dd.daily ? "day" : "month"} was <b className="text-slate-700">{best.label}</b> at{" "}
              {fmtMoney(best.selling)}.
            </>
          ) : (
            "No sales recorded in this period yet."
          )
        }
      >
        <Spark values={dd.buckets.map((b) => b.selling)} label="Sales trend" />
      </InfoCard>

      <InfoCard
        tone="mint"
        icon={<PieChart />}
        eyebrow="Sales by section"
        value={lead && mixTotal ? `${pct(lead.value, mixTotal)}%` : "—"}
        href={`${base}/report/profitability?groupBy=Section&from=${dd.cur.from}&to=${dd.cur.to}`}
        insight={
          lead && mixTotal ? (
            <>
              <b className="text-slate-700">{lead.label}</b> brings in the most: {fmtMoney(lead.value)} of{" "}
              {fmtMoney(mixTotal)}.
            </>
          ) : undefined
        }
      >
        <SplitBar parts={mix} format={fmtMoney} />
      </InfoCard>

      <InfoCard
        tone="peach"
        icon={<HeartPulse />}
        eyebrow="Stock health"
        value={`${health.ok} of ${health.total}`}
        href={`${base}/reorder`}
        insight={
          health.out + health.low ? (
            <>
              <b className="text-slate-700">{health.out + health.low} items</b> need buying. Tap to open Buy
              stock.
            </>
          ) : (
            "Every item is above its re-order level."
          )
        }
      >
        <Ring
          pct={pct(health.ok, health.total)}
          center="healthy"
          legend={[
            { label: "Out of stock", value: health.out, color: "#ef6b6b" },
            { label: "Running low", value: health.low, color: "#f3b340" },
            { label: "Expiring soon", value: health.expiring, color: "#e46fa3" },
          ]}
        />
      </InfoCard>

      <InfoCard
        tone="sky"
        icon={<Truck />}
        eyebrow="Stock to stores"
        value={`${open.length} open`}
        href={`${base}/stores/transfers`}
        insight={
          open.length ? (
            <>
              {urgent ? (
                <>
                  <b className="text-rose-600">{urgent} urgent</b> ·{" "}
                </>
              ) : null}
              {fmtMoney(roadValue)} on the road right now.
            </>
          ) : (
            "No transfers waiting. Every store is caught up."
          )
        }
      >
        <StepChain steps={steps} />
      </InfoCard>
    </div>
  );
}

/** executive dashboard: revenue trend, margin, cash cover and how old the money owed to us is */
export function ExecutiveInfographics({
  pl,
  acc,
  arBuckets,
}: {
  pl: { month: string; income: number; profit?: number }[];
  acc: {
    income: number;
    netProfit: number;
    margin: number;
    cash: number;
    receivable: number;
    payable: number;
  };
  arBuckets: { label: string; value: number }[];
}) {
  const { user } = useStore();
  const base = `/${user!.role}`;
  // the current month is only part-way through, so the card compares the last two full months
  // "Nov 26" reads like a date, so show the year as "Nov '26"
  const full = pl.slice(0, -1).map((m) => ({ ...m, month: m.month.replace(/ (\d{2})$/, " '$1") }));
  const last = full[full.length - 1];
  const before = full[full.length - 2];
  const monthChange =
    last && before?.income ? ((last.income - before.income) / Math.abs(before.income)) * 100 : null;
  const soFar = pl[pl.length - 1] && {
    ...pl[pl.length - 1],
    month: pl[pl.length - 1].month.replace(/ \d{2}$/, ""),
  };
  const cover = acc.payable ? acc.cash / acc.payable : null;
  const arTotal = arBuckets.reduce((s, b) => s + b.value, 0);
  const fresh = arBuckets[0]?.value ?? 0;
  const ageColors = ["#2fb8a9", "#9cc9a3", "#f3cf6b", "#f9a26c", "#ef6b6b"];

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <InfoCard
        tone="lavender"
        icon={<Activity />}
        eyebrow={last ? `Revenue · ${last.month}` : "Revenue"}
        value={moneyShort(last?.income ?? 0)}
        badge={<ChangeChip value={monthChange === null ? null : Math.round(monthChange * 10) / 10} />}
        href={`${base}/report/profit-and-loss`}
        insight={
          <>
            Last full month{before ? ` against ${before.month}` : ""}. {soFar?.month} so far:{" "}
            <b className="text-slate-700">{fmtMoney(soFar?.income ?? 0)}</b>.
          </>
        }
      >
        <Spark values={full.map((m) => m.income)} label="Monthly revenue, full months" />
      </InfoCard>

      <InfoCard
        tone="mint"
        icon={<Percent />}
        eyebrow="Net profit · this year"
        value={fmtMoney(acc.netProfit)}
        href={`${base}/report/profit-and-loss`}
        insight={
          acc.income ? (
            <>
              We keep{" "}
              <b className="text-slate-700">
                {(acc.margin / 100).toLocaleString("en-CA", { style: "currency", currency: "CAD" })}
              </b>{" "}
              of every $1 of revenue.
            </>
          ) : undefined
        }
      >
        <Ring
          pct={Math.max(0, acc.margin)}
          center="net margin"
          legend={[
            { label: "Revenue", value: moneyShort(acc.income), color: "#8b7cf0" },
            { label: "Net profit", value: moneyShort(acc.netProfit), color: "#2fb8a9" },
          ]}
        />
      </InfoCard>

      <InfoCard
        tone="sky"
        icon={<Scale />}
        eyebrow="Cash cover"
        value={cover === null ? "No bills" : `${cover.toFixed(1)}×`}
        href={`${base}/cash-forecast`}
        insight={
          cover === null
            ? "No accounts payable outstanding."
            : cover >= 1
              ? "Cash on hand covers all accounts payable."
              : "Cash on hand is below accounts payable. Review the cash flow forecast."
        }
      >
        <VsBars
          format={moneyShort}
          rows={[
            { label: "Cash and bank", value: acc.cash, color: "#4ea8e6" },
            { label: "Accounts payable", value: acc.payable, color: "#f08f52" },
            { label: "Accounts receivable", value: acc.receivable, color: "#8b7cf0" },
          ]}
        />
      </InfoCard>

      <InfoCard
        tone="pink"
        icon={arTotal ? <Hourglass /> : <Wallet />}
        eyebrow="Receivables ageing"
        value={moneyShort(arTotal)}
        href={`${base}/report/accounts-receivable`}
        insight={
          arTotal ? (
            <>
              <b className="text-slate-700">{pct(fresh, arTotal)}%</b> is in the newest bucket (
              {arBuckets[0]?.label}); the rest is older.
            </>
          ) : (
            `Nothing outstanding as on ${fmtDate(isoDate())}.`
          )
        }
      >
        <SplitBar
          format={fmtMoney}
          columns={2}
          parts={arBuckets.map((b, i) => ({
            ...b,
            label: b.label.replace(/\s*days?$/i, "d"),
            color: ageColors[i] ?? ageColors[4],
          }))}
        />
      </InfoCard>
    </div>
  );
}
