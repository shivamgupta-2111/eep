"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useStore } from "@/lib/store";
import { targets } from "@/lib/erp/targets";
import { Gauge } from "./Gauge";
import { Card } from "./ui";
import { fmtDate, fmtMoney, isoDate } from "@/lib/utils";

/** (17) target vs actual: monthly sales, gross margin and stock turns, as gauges */
export default function TargetGauges({ settingsHref }: { settingsHref?: string }) {
  const { data } = useStore();
  const t = useMemo(() => targets(data), [data]);
  const now = new Date();
  const monthDates =
    now.getDate() === 1
      ? fmtDate(isoDate(now))
      : `${fmtDate(isoDate(new Date(now.getFullYear(), now.getMonth(), 1)))} – ${fmtDate(isoDate(now))}`;
  return (
    <Card
      title="Targets vs actual"
      subtitle={`Sales ${monthDates} · margin and stock turns over the last 90 days, against the board's targets`}
      action={
        settingsHref && (
          <Link href={settingsHref} className="text-sm font-medium text-violet-700 hover:underline">
            Set targets →
          </Link>
        )
      }
    >
      <div className="grid gap-8 sm:grid-cols-3">
        <Gauge
          label="Sales this month"
          value={t.sales.actual}
          target={t.sales.target}
          marker={{ value: t.sales.expected, label: "due by today" }}
          format={(n) => fmtMoney(n)}
          sub={`On course for ${fmtMoney(t.sales.projected)} this month`}
        />
        <Gauge
          label="Gross margin"
          value={t.margin.actual}
          target={t.margin.target}
          max={Math.max(40, t.margin.target * 1.5)}
          format={(n) => `${n.toFixed(1)}%`}
          sub="Last 90 days, invoices and POS bills"
        />
        <Gauge
          label="Stock turns a year"
          value={t.turns.actual}
          target={t.turns.target}
          format={(n) => `${n.toFixed(1)}×`}
          sub="Cost of goods sold ÷ stock value"
        />
      </div>
    </Card>
  );
}
