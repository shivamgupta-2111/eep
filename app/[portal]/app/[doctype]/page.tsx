"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Download, Plus } from "lucide-react";
import { useStore } from "@/lib/store";
import { DOCTYPES, linkLabel } from "@/lib/erp/doctypes";
import { recs, totalItemQty } from "@/lib/erp/ledger";
import { Badge, NoAccess, PageHeader, Table } from "@/components/ui";
import { FullViewButton, readFullViewState, useFullView } from "@/components/FullView";
import { heading } from "@/lib/headings";
import { SECTION_META, downloadCsv, fmtDate, fmtMoney } from "@/lib/utils";
import type { Section } from "@/lib/types";

export default function DocListPage() {
  const { doctype, portal } = useParams<{ doctype: string; portal: string }>();
  const { data, user } = useStore();
  const router = useRouter();
  const dt = DOCTYPES[doctype];
  const full = useFullView();
  const carried = useMemo(() => readFullViewState<{ q: string; status: string }>(), []);
  const [q, setQ] = useState(carried.q ?? "");
  const [status, setStatus] = useState(carried.status ?? "all");
  const [limit, setLimit] = useState(100);

  const rows = useMemo(() => {
    if (!dt) return [];
    const list = [...recs(data, dt.key)];
    list.sort(
      (a, b) =>
        String(b.postingDate ?? b.date ?? b.modified ?? "").localeCompare(
          String(a.postingDate ?? a.date ?? a.modified ?? ""),
        ) || String(b.name).localeCompare(String(a.name)),
    );
    return list.map((r) => ({ r, st: dt.status?.(data, r) ?? null }));
  }, [data, dt]);

  if (!dt) return <p className="text-sm text-slate-500">Unknown document type.</p>;
  if (!dt.view.includes(user!.role)) return <NoAccess />;
  const canEdit = dt.edit.includes(user!.role);

  const statuses = [...new Set(rows.map((x) => x.st?.label).filter(Boolean))] as string[];
  const filtered = rows.filter(({ r, st }) => {
    if (status !== "all" && st?.label !== status) return false;
    if (!q) return true;
    const hay = [r.name, dt.title(r), ...dt.list.map((c) => r[c.key])].join(" ").toLowerCase();
    return hay.includes(q.toLowerCase());
  });
  const base = `/${portal}/app/${dt.key}`;
  const isItem = dt.key === "item";

  // normal page: the key columns. Full view: every list column plus every other field of the record
  type Col = { key: string; label: string; money?: boolean; date?: boolean; link?: string; check?: boolean };
  const listKeys = new Set(dt.list.map((c) => c.key));
  const extra: Col[] = dt.fields
    .filter((x) => !listKeys.has(x.key) && x.key !== "name" && x.type !== "textarea")
    .map((x) => ({
      key: x.key,
      label: heading(x.label),
      money: x.type === "currency",
      date: x.type === "date",
      link: x.type === "link" ? x.link : undefined,
      check: x.type === "check",
    }));
  // the description column only when it says something the next column doesn't
  const showTitle =
    dt.submittable && (rows.some(({ r }) => dt.title(r) !== String(r[dt.list[0]?.key] ?? "")));
  const cols: Col[] = full ? [...dt.list, ...extra] : dt.list.slice(0, showTitle ? 2 : 3);

  const cell = (r: (typeof rows)[number]["r"], c: Col) => {
    const v = r[c.key];
    if (c.money) return fmtMoney(Number(v) || 0);
    if (c.date) return v ? fmtDate(v) : "—";
    if (c.key === "section") return SECTION_META[v as Section]?.label ?? v;
    if (c.key === "costCenter") return linkLabel(data, "cost-center", v);
    if (c.key === "warehouse") return linkLabel(data, "warehouse", v);
    if (c.key === "purchaseOrder") return linkLabel(data, "purchase-order", v);
    if ("check" in c && c.check) return v ? "Yes" : "No";
    if ("link" in c && c.link && v) return linkLabel(data, c.link as never, v);
    if (Array.isArray(v)) return `${v.length} lines`;
    return v === undefined || v === "" ? "—" : String(v);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={dt.plural}
        subtitle={dt.description}
        actions={
          <>
            <button
              className="btn-ghost"
              onClick={() =>
                downloadCsv(
                  `${dt.key}.csv`,
                  filtered.map(({ r, st }) => ({
                    ID: r.name,
                    ...(dt.submittable ? { Status: st?.label } : {}),
                    ...Object.fromEntries(dt.list.map((c) => [c.label, r[c.key] ?? ""])),
                  })),
                )
              }
            >
              <Download size={16} /> CSV
            </button>
            <FullViewButton state={{ q, status }} />
            {canEdit && (
              <Link href={`${base}/new`} className="btn-primary">
                <Plus size={16} /> New {dt.label}
              </Link>
            )}
          </>
        }
      />
      <div className="no-print flex flex-wrap items-center gap-2">
        <input
          className="input max-w-xs"
          placeholder={`Search ${dt.plural.toLowerCase()}…`}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {statuses.length > 1 && (
          <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">All statuses</option>
            {statuses.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        )}
        <span className="ml-auto text-sm text-slate-500">
          {filtered.length} {filtered.length === 1 ? "record" : "records"}
        </span>
      </div>
      <Table
        empty={!filtered.length}
        basic={false}
        preview={7}
        fullState={{ q, status }}
        total={filtered.length}
        head={
          <tr>
            <th className="th">{dt.submittable ? "Document No." : heading(dt.label)}</th>
            {showTitle && <th className="th">Description</th>}
            {cols.map((c) => (
              <th key={c.key} className={`th ${c.money ? "text-right" : ""}`}>
                {c.label}
              </th>
            ))}
            {isItem && <th className="th text-right">On-hand Qty</th>}
            {dt.status && <th className="th">Status</th>}
          </tr>
        }
      >
        {filtered.slice(0, full ? limit : 7).map(({ r, st }) => (
          <tr
            key={r.id}
            className="cursor-pointer hover:bg-slate-50"
            onClick={() => router.push(`${base}/${r.id}`)}
          >
            <td className="td font-medium text-slate-900">
              {isItem && (
                <span
                  className="mr-2 inline-block h-2 w-2 rounded-full"
                  style={{ background: SECTION_META[r.section as Section]?.color }}
                />
              )}
              {r.name}
            </td>
            {showTitle && <td className="td">{dt.title(r)}</td>}
            {cols.map((c) => (
              <td key={c.key} className={`td ${c.money ? "text-right tabular-nums" : ""}`}>
                {cell(r, c)}
              </td>
            ))}
            {isItem && (
              <td className="td text-right tabular-nums">
                {totalItemQty(data, r).toLocaleString("en-CA")} {r.uom}
              </td>
            )}
            {dt.status && (
              <td className="td">
                <Badge tone={st!.tone}>{st!.label}</Badge>
              </td>
            )}
          </tr>
        ))}
      </Table>
      {full && filtered.length > limit && (
        <button className="btn-ghost mx-auto block" onClick={() => setLimit(limit + 200)}>
          Show more ({filtered.length - limit} left)
        </button>
      )}
    </div>
  );
}
