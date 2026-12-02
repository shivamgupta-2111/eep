"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Download, Printer } from "lucide-react";
import { useStore } from "@/lib/store";
import { REPORTS, defaultFilters, type Col, type Filter } from "@/lib/erp/reports";
import { docHref, listForLink } from "@/lib/erp/doctypes";
import { recs } from "@/lib/erp/ledger";
import LinkInput from "@/components/erp/LinkInput";
import { AreaChartBox, BarChartBox, LineChartBox } from "@/components/charts";
import { Card, NoAccess, PageHeader } from "@/components/ui";
import { FullViewButton, openFullView, readFullViewState, useFullView } from "@/components/FullView";
import { heading } from "@/lib/headings";
import { Maximize2 } from "lucide-react";
import { downloadCsv, fmtDate } from "@/lib/utils";

const MONEY = (n: number) => {
  if (n === undefined || n === null || Number.isNaN(n)) return "";
  const v = Math.round(n * 100) / 100;
  if (Math.abs(v) < 0.005) return "–";
  const s = Math.abs(v).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return v < 0 ? `(${s})` : s;
};

function cellText(c: Col, v: unknown): string {
  if (v === undefined || v === null || v === "") return "";
  if (c.type === "money") return MONEY(Number(v));
  if (c.type === "number") return Number(v).toLocaleString("en-CA", { maximumFractionDigits: 2 });
  if (c.type === "percent") return `${Number(v).toFixed(1)}%`;
  if (c.type === "date") return fmtDate(String(v));
  return String(v);
}

export default function ReportPage() {
  const { key, portal } = useParams<{ key: string; portal: string }>();
  const { data, user } = useStore();
  const def = REPORTS[key];
  const [f, setF] = useState<Record<string, string>>(() => {
    const base: Record<string, string> = { ...defaultFilters(), groupBy: def?.groupByOptions?.[0] ?? "" };
    if (typeof window !== "undefined")
      new URLSearchParams(window.location.search).forEach((v, k) => (base[k] = v));
    delete base.full;
    return { ...base, ...(readFullViewState() as Record<string, string>) };
  });
  const full = useFullView();
  const [limit, setLimit] = useState(300);

  const res = useMemo(() => (def ? def.run(data, f) : null), [def, data, f]);

  if (!def) return <p className="text-sm text-slate-500">Unknown report.</p>;
  if (!def.roles.includes(user!.role)) return <NoAccess />;
  const r = res!;
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));

  const control = (k: Filter) => {
    const wrap = (label: string, el: React.ReactNode, w = "w-44") => (
      <label key={k} className={`block ${w}`}>
        <span className="label">{label}</span>
        {el}
      </label>
    );
    switch (k) {
      case "from":
        return wrap(
          "From",
          <input
            type="date"
            className="input"
            value={f.from}
            onChange={(e) => set("from", e.target.value)}
          />,
        );
      case "to":
        return wrap(
          "To",
          <input type="date" className="input" value={f.to} onChange={(e) => set("to", e.target.value)} />,
        );
      case "asOf":
        return wrap(
          "As of",
          <input
            type="date"
            className="input"
            value={f.asOf}
            onChange={(e) => set("asOf", e.target.value)}
          />,
        );
      case "costCenter":
        return wrap(
          "Cost center",
          <select className="input" value={f.costCenter} onChange={(e) => set("costCenter", e.target.value)}>
            <option value="all">All sections</option>
            {recs(data, "cost-center").map((c) => (
              <option key={c.id} value={c.id}>
                {c.costCenterName}
              </option>
            ))}
          </select>,
        );
      case "periodicity":
        return wrap(
          "Period",
          <select
            className="input"
            value={f.periodicity}
            onChange={(e) => set("periodicity", e.target.value)}
          >
            {["Monthly", "Quarterly", "Yearly"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>,
          "w-36",
        );
      case "partyType":
        return wrap(
          "Party type",
          <select className="input" value={f.partyType} onChange={(e) => set("partyType", e.target.value)}>
            <option>Customer</option>
            <option>Supplier</option>
          </select>,
          "w-36",
        );
      case "groupBy":
        return wrap(
          "Group by",
          <select className="input" value={f.groupBy} onChange={(e) => set("groupBy", e.target.value)}>
            {def.groupByOptions!.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>,
        );
      case "valueOrQty":
        return wrap(
          "Show",
          <select className="input" value={f.valueOrQty} onChange={(e) => set("valueOrQty", e.target.value)}>
            <option>Value</option>
            <option>Qty</option>
          </select>,
          "w-32",
        );
      case "account":
        return wrap(
          "Account",
          <LinkInput
            value={f.account ?? ""}
            options={[
              { value: "", label: "All accounts" },
              ...data.erp.accounts.map((a) => ({ value: a.id, label: a.name, hint: a.number })),
            ]}
            onChange={(v) => set("account", v)}
          />,
          "w-64",
        );
      case "item":
        return wrap(
          "Item",
          <LinkInput
            value={f.item ?? ""}
            options={[{ value: "", label: "All items" }, ...listForLink(data, "item")]}
            onChange={(v) => set("item", v)}
          />,
          "w-64",
        );
      case "itemGroup":
        return wrap(
          "Item group",
          <select
            className="input"
            value={f.itemGroup ?? ""}
            onChange={(e) => set("itemGroup", e.target.value)}
          >
            <option value="">All groups</option>
            {recs(data, "item-group").map((g) => (
              <option key={g.id} value={g.name}>
                {g.name}
              </option>
            ))}
          </select>,
        );
      case "warehouse":
        return wrap(
          "Warehouse",
          <select
            className="input"
            value={f.warehouse ?? ""}
            onChange={(e) => set("warehouse", e.target.value)}
          >
            <option value="">All warehouses</option>
            {recs(data, "warehouse").map((w) => (
              <option key={w.id} value={w.name}>
                {w.warehouseName}
              </option>
            ))}
          </select>,
          "w-52",
        );
      case "party":
        return wrap(
          "Party",
          <input
            className="input"
            placeholder="Any"
            value={f.party ?? ""}
            onChange={(e) => set("party", e.target.value)}
          />,
        );
      case "voucherNo":
        return wrap(
          "Voucher no.",
          <input
            className="input"
            placeholder="Any"
            value={f.voucherNo ?? ""}
            onChange={(e) => set("voucherNo", e.target.value)}
          />,
          "w-36",
        );
    }
  };

  const chartData = r.chart?.data ?? r.rows.filter((x) => !x._bold);
  const Chart =
    r.chart?.kind === "line" ? LineChartBox : r.chart?.kind === "area" ? AreaChartBox : BarChartBox;

  return (
    <div className="space-y-5">
      <PageHeader
        title={def.label}
        subtitle={def.description}
        actions={
          <>
            <button
              className="btn-ghost"
              onClick={() =>
                downloadCsv(
                  `${def.key}.csv`,
                  r.rows.map((row) =>
                    Object.fromEntries(
                      r.columns.map((c) => [
                        c.label || c.key,
                        c.type === "money" ? Math.round((row[c.key] ?? 0) * 100) / 100 : (row[c.key] ?? ""),
                      ]),
                    ),
                  ),
                )
              }
            >
              <Download size={16} /> CSV
            </button>
            <button className="btn-ghost" onClick={() => window.print()}>
              <Printer size={16} /> Print
            </button>
            <FullViewButton state={f} />
          </>
        }
      />

      <div className="card no-print flex flex-wrap items-end gap-3 p-4">{def.filters.map(control)}</div>

      {r.summary && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {r.summary.map((s) => (
            <div key={s.label} className="card p-4">
              <p className="text-xs text-slate-500">{s.label}</p>
              <p
                className={`mt-1 text-lg font-semibold tabular-nums ${s.tone === "good" ? "text-emerald-700" : s.tone === "danger" ? "text-red-700" : s.tone === "warn" ? "text-amber-700" : "text-slate-900"}`}
              >
                {s.value}
              </p>
            </div>
          ))}
        </div>
      )}

      {r.chart && chartData.length > 0 && (
        <Card>
          <Chart
            data={chartData}
            xKey={r.chart.xKey}
            series={r.chart.series}
            money={r.chart.money}
            {...(r.chart.kind === "bar" ? { stacked: r.chart.stacked } : {})}
            height={280}
          />
        </Card>
      )}

      {r.note && <p className="text-xs text-slate-500">{r.note}</p>}

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table
            className={`pin-first min-w-full ${!full && r.columns.length > 7 ? "tbl-basic" : ""}`}
            data-keep={!full && r.columns.length > 7 ? 5 : undefined}
          >
            <thead className="grid-head sticky top-0 bg-slate-50">
              <tr>
                {r.columns.map((c) => (
                  <th
                    key={c.key}
                    className={`th ${c.type && c.type !== "text" && c.type !== "date" ? "text-right" : ""}`}
                    style={{ minWidth: c.width }}
                  >
                    {heading(c.label)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(full
                ? r.rows.slice(0, limit)
                : r.rows.length <= 8
                  ? r.rows
                  : [
                      ...r.rows.slice(0, 7),
                      ...(r.rows[r.rows.length - 1]?._bold ? [r.rows[r.rows.length - 1]] : []),
                    ]
              ).map((row, i) => (
                <tr key={i} className={row._bold ? "bg-slate-50/70" : "hover:bg-slate-50"}>
                  {r.columns.map((c, ci) => {
                    const v = row[c.key];
                    const num = c.type && c.type !== "text" && c.type !== "date";
                    const href =
                      c.key === "voucherNo" && typeof v === "string" ? docHref(data, portal, v) : null;
                    return (
                      <td
                        key={c.key}
                        className={`td ${num ? "text-right tabular-nums" : ""} ${row._bold ? "font-semibold text-slate-900" : ""} ${num && Number(v) < 0 ? "text-red-700" : ""}`}
                        style={
                          ci === 0 && row._indent
                            ? { paddingLeft: `calc(16px + ${row._indent} * var(--indent-step, 20px))` }
                            : undefined
                        }
                      >
                        {href ? (
                          <Link href={href} className="text-sky-700 hover:underline">
                            {v}
                          </Link>
                        ) : (
                          cellText(c, v)
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!r.rows.length && (
          <p className="p-8 text-center text-sm text-slate-500">Nothing for these filters.</p>
        )}
      </div>
      {!full && (r.rows.length > 8 || r.columns.length > 7) && (
        <div className="table-foot no-print -mt-3">
          <span>
            Showing {r.rows.length <= 8 ? r.rows.length : 7} of {r.rows.length.toLocaleString("en-CA")} rows
            {r.columns.length > 7 && <> · {r.columns.length - 6} more columns</>}
          </span>
          <button type="button" className="table-foot-btn" onClick={() => openFullView(f)}>
            <Maximize2 size={14} /> Open full view
          </button>
        </div>
      )}
      {full && r.rows.length > limit && (
        <button className="btn-ghost mx-auto block" onClick={() => setLimit(limit + 500)}>
          Show more ({r.rows.length - limit} rows left)
        </button>
      )}
    </div>
  );
}
