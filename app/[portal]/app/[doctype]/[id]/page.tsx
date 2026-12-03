"use client";

import { useClickAway } from "@/lib/useClickAway";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Ban,
  Check,
  ChevronDown,
  MessageCircle,
  Plus,
  Printer,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { useStore } from "@/lib/store";
import { billText, creditOf, waLink } from "@/lib/erp/credit";
import {
  DOCTYPES,
  type DocType,
  type Field,
  cancelRec,
  deleteRec,
  fillItemRow,
  linkLabel,
  listForLink,
  makePurchaseOrders,
  newRec,
  openInvoices,
  receiptFromPO,
  saveRec,
  submitRec,
} from "@/lib/erp/doctypes";
import { accountName, allGL, getRec, item, legacyQty, recs, whName } from "@/lib/erp/ledger";
import { setDraft, takeDraft } from "@/lib/erp/handoff";
import type { Rec, Row } from "@/lib/erp/types";
import LinkInput from "@/components/erp/LinkInput";
import { Badge, Card, NoAccess, modalOpen } from "@/components/ui";
import { fmtDate, fmtMoney } from "@/lib/utils";
import type { ErpData } from "@/lib/types";

const money = (n: number) =>
  "$" + (Number(n) || 0).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function FieldInput({
  d,
  field,
  value,
  rec,
  row,
  readOnly,
  onChange,
  compact,
}: {
  d: ErpData;
  field: Field;
  value: unknown;
  rec: Rec;
  row?: Row;
  readOnly: boolean;
  onChange: (v: unknown) => void;
  compact?: boolean;
}) {
  const pad = compact ? "py-1.5" : "";
  const link = field.linkFor?.(rec) ?? field.link;
  if (field.type === "readonly" || readOnly) {
    let shown: string;
    if (field.type === "check") shown = value ? "Yes" : "No";
    else if (field.type === "currency") shown = money(Number(value));
    else if (field.type === "date") shown = value ? fmtDate(String(value)) : "—";
    else if (field.type === "link") shown = linkLabel(d, link, String(value ?? ""));
    else if (typeof value === "number") shown = value.toLocaleString("en-CA", { maximumFractionDigits: 2 });
    else shown = value === undefined || value === "" ? "—" : String(value);
    return (
      <div className={`${compact ? "px-2 py-1.5" : "py-2"} min-h-[36px] truncate text-sm text-slate-800`}>
        {shown}
      </div>
    );
  }
  switch (field.type) {
    case "link":
      return (
        <LinkInput
          compact={compact}
          value={String(value ?? "")}
          options={listForLink(d, link!, (row ?? rec) as Rec)}
          onChange={onChange}
        />
      );
    case "select":
      return (
        <select
          className={`input ${pad}`}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
        >
          {field.options!.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      );
    case "check":
      return (
        <label className="flex h-[38px] items-center gap-2 text-sm">
          <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />
          {compact ? "" : "Yes"}
        </label>
      );
    case "textarea":
      return (
        <textarea
          className="input"
          rows={2}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case "date":
      return (
        <input
          type="date"
          className={`input ${pad}`}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case "number":
    case "currency":
      return (
        <input
          type="number"
          step="any"
          className={`input text-right tabular-nums ${pad}`}
          value={value === undefined || value === null ? "" : String(value)}
          onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))}
        />
      );
    default:
      return (
        <input
          className={`input ${pad}`}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }
}

function Connections({ d, rec, portal }: { d: ErpData; rec: Rec; portal: string }) {
  const links = useMemo(() => {
    if (!rec.name) return [];
    const out: { dt: DocType; r: Rec }[] = [];
    const needle = `"${rec.name}"`;
    for (const dt of Object.values(DOCTYPES)) {
      if (!dt.submittable) continue;
      for (const r of recs(d, dt.key))
        if (r.id !== rec.id && JSON.stringify(r).includes(needle)) out.push({ dt, r });
    }
    return out.slice(0, 20);
  }, [d, rec]);
  if (!links.length) return null;
  return (
    <Card title="Connected documents">
      <ul className="flex flex-wrap gap-2">
        {links.map(({ dt, r }) => {
          const st = dt.status?.(d, r);
          return (
            <li key={r.id}>
              <Link
                href={`/${portal}/app/${dt.key}/${r.id}`}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900/[0.035] px-3 py-1.5 text-sm hover:bg-slate-50"
              >
                <span className="text-slate-500">{dt.label}</span>
                <b className="font-medium">{r.name}</b>
                {st && <Badge tone={st.tone}>{st.label}</Badge>}
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export default function DocFormPage() {
  const { doctype, id, portal } = useParams<{ doctype: string; id: string; portal: string }>();
  const { data, user, run } = useStore();
  const router = useRouter();
  const dt = DOCTYPES[doctype];
  const saved = dt ? recs(data, dt.key).find((r) => r.id === id) : undefined;
  const isNew = id === "new";
  const [draft, setDraftState] = useState<Rec | null>(null);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const [makeOpen, setMakeOpen] = useState(false);
  const makeRef = useClickAway(makeOpen, () => setMakeOpen(false));
  // Esc closes the "Create" menu
  useEffect(() => {
    if (!makeOpen) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && !modalOpen() && setMakeOpen(false);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [makeOpen]);

  useEffect(() => {
    if (!dt || !user) return;
    if (isNew) setDraftState(newRec(data, dt, user, takeDraft(dt.key) ?? {}));
    else if (saved) setDraftState(structuredClone(saved));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doctype, id, saved?.docstatus, saved?.modified]);

  // store transfers have their own pipeline screen once they're submitted
  useEffect(() => {
    if (doctype === "store-transfer" && saved && saved.docstatus !== 0)
      router.replace(`/${portal}/stores/transfer/${saved.id}`);
  }, [doctype, saved, portal, router]);

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(""), 4000);
    return () => clearTimeout(t);
  }, [flash]);

  // Ctrl+S saves, Ctrl+Enter submits (like ERPNext)
  const keys = useRef({ save: () => {}, submit: () => {}, ok: false, canSubmit: false, dirty: false });
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || modalOpen()) return;
      const k = keys.current;
      if (e.key.toLowerCase() === "s") {
        e.preventDefault(); // never the browser's "save page" box
        if (k.ok && k.dirty) k.save();
      } else if (e.key === "Enter" && k.canSubmit) {
        e.preventDefault();
        k.submit();
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  if (!dt) return <p className="text-sm text-slate-500">Unknown document type.</p>;
  if (!dt.view.includes(user!.role)) return <NoAccess />;
  if (!isNew && !saved) return <p className="text-sm text-slate-500">Not found.</p>;
  if (!draft) return null;

  const canEdit = dt.edit.includes(user!.role);
  const docstatus = draft.docstatus ?? 0;
  const locked = !canEdit || (dt.submittable && docstatus !== 0);
  const st = !isNew ? dt.status?.(data, saved!) : null;
  const dirty = isNew || JSON.stringify(saved) !== JSON.stringify(draft);

  const mutate = (fn: (r: Rec) => void) =>
    setDraftState((prev) => {
      const n = structuredClone(prev!);
      fn(n);
      dt.compute?.(data, n);
      return n;
    });

  const setField = (k: string, v: unknown) => mutate((r) => void (r[k] = v));
  const setCell = (table: string, i: number, k: string, v: unknown) =>
    mutate((r) => {
      const row = r[table][i];
      row[k] = v;
      if (k === "itemCode") fillItemRow(data, dt, r, row);
      if (dt.key === "stock-reconciliation" && k === "warehouse") {
        const it = item(data, row.itemCode);
        if (it) row.currentQty = legacyQty(data, it, String(v));
      }
    });

  const doSave = () => {
    setError("");
    const copy = structuredClone(draft);
    const err = run((d) => saveRec(d, dt, copy));
    if (err) return setError(err);
    setFlash("Saved");
    if (isNew) router.replace(`/${portal}/app/${dt.key}/${copy.id}`);
  };
  const doSubmit = () => {
    setError("");
    const copy = structuredClone(draft);
    const err = run((d) => saveRec(d, dt, copy) ?? submitRec(d, dt, copy.id, user!));
    if (err) return setError(err);
    setFlash("Submitted");
    if (isNew) router.replace(`/${portal}/app/${dt.key}/${copy.id}`);
  };
  keys.current = {
    save: doSave,
    submit: doSubmit,
    ok: !locked,
    canSubmit: !locked && !!dt.submittable,
    dirty,
  };
  const doCancel = () => {
    if (!confirm(`Cancel ${draft.name}? This reverses its accounting and stock entries.`)) return;
    const err = run((d) => cancelRec(d, dt, draft.id, user!));
    if (err) setError(err);
    else setFlash("Cancelled");
  };
  const doDelete = () => {
    if (!confirm(`Delete ${draft.name || "this draft"}?`)) return;
    const err = run((d) => deleteRec(d, dt, draft.id));
    if (err) return setError(err);
    router.replace(`/${portal}/app/${dt.key}`);
  };
  const doMake = (i: number) => {
    const m = dt.makes![i];
    setMakeOpen(false);
    if (m.target === "purchase-order") {
      let msg = "";
      const err = run((d) => {
        const src = recs(d, dt.key).find((x) => x.id === draft.id)!;
        const res = makePurchaseOrders(
          d,
          { ...src, rows: m.map(d, src).rows ?? src.rows },
          user!,
          m.map(d, src).supplier,
        );
        if (!res.made.length)
          return "No purchase order made: raw material is bought through Purchase Receipts directly";
        if (src.status !== "Ordered") src.status = "Ordered";
        msg = `Made ${res.made.join(", ")}${res.skipped.length ? `. Skipped raw material: ${res.skipped.join(", ")}` : ""}`;
      });
      if (err) return setError(err);
      setFlash(msg);
      return;
    }
    setDraft(m.target, m.map(data, saved ?? draft));
    router.push(`/${portal}/app/${m.target}/new`);
  };

  const makes = (dt.makes ?? [])
    .map((m, i) => ({ m, i }))
    .filter(
      ({ m }) =>
        (!m.when || m.when(data, saved ?? draft)) && DOCTYPES[m.target]?.edit.includes(user!.role) !== false,
    );
  const gl = !isNew && docstatus === 1 ? allGL(data).filter((e) => e.voucherNo === draft.name) : [];
  const sle = !isNew && docstatus === 1 ? data.erp.sle.filter((e) => e.voucherNo === draft.name) : [];
  const visibleFields = dt.fields.filter((f) => !f.hidden?.(draft));

  // extra buttons for a few document types
  const extras: { label: string; run: () => void }[] = [];
  if (!locked && dt.key === "payment-entry" && draft.party && draft.paymentType !== "Internal Transfer")
    extras.push({
      label: "Get outstanding invoices",
      run: () =>
        mutate((r) => {
          let left = Number(r.amount) || 0;
          const auto = !left;
          r.rows = openInvoices(data, r.paymentType === "Pay" ? "Supplier" : "Customer", r.party).map((o) => {
            const alloc = auto ? 0 : Math.min(left, o.outstanding);
            left -= alloc;
            return { ...o, allocated: alloc };
          });
          if (auto)
            r.amount = Math.round(r.rows.reduce((s: number, x: Row) => s + x.outstanding, 0) * 100) / 100;
          if (auto) r.rows.forEach((x: Row) => (x.allocated = x.outstanding));
        }),
    });
  if (!locked && dt.key === "purchase-receipt" && draft.purchaseOrder)
    extras.push({
      label: "Get items from PO",
      run: () =>
        mutate((r) => {
          const pr = receiptFromPO(data, r.purchaseOrder, user!);
          if (pr) {
            r.rows = pr.rows ?? [];
            r.supplier ||= pr.supplier;
          }
        }),
    });
  if (!locked && dt.key === "stock-reconciliation")
    extras.push({
      label: "Add every item in a warehouse",
      run: () => {
        const wh = prompt("Warehouse code (WH-GS, WH-GSH, WH-BI or WH-RM)", "WH-GS");
        if (!wh) return;
        mutate((r) => {
          const have = new Set((r.rows ?? []).map((x: Row) => x.itemCode + wh));
          for (const it of recs(data, "item").filter((i) => !i.disabled && !i.hasSerial)) {
            const q = legacyQty(data, it, wh);
            if (!q || have.has(it.name + wh)) continue;
            (r.rows ??= []).push({
              itemCode: it.name,
              itemName: it.itemName,
              warehouse: wh,
              currentQty: q,
              qty: q,
              valuationRate: it.valuationRate,
            });
          }
        });
      },
    });

  const title = isNew ? `New ${dt.label}` : draft.name;

  return (
    <div className="space-y-5">
      <Link
        href={`/${portal}/app/${dt.key}`}
        className="no-print inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"
      >
        <ArrowLeft size={14} /> {dt.plural}
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{dt.label}</p>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            {st && <Badge tone={st.tone}>{st.label}</Badge>}
            {!isNew && dirty && !locked && <Badge tone="warn">Not saved</Badge>}
          </div>
          {dt.submittable && <p className="mt-1 text-sm text-slate-500">{dt.title(draft)}</p>}
        </div>
        <div className="no-print flex flex-wrap gap-2">
          {extras.map((x) => (
            <button key={x.label} className="btn-ghost" onClick={x.run}>
              {x.label}
            </button>
          ))}
          {!isNew && (
            <button className="btn-ghost" onClick={() => window.print()}>
              <Printer size={16} /> Print
            </button>
          )}
          {["sales-invoice", "pos-invoice", "delivery-note", "quotation"].includes(dt.key) &&
            docstatus === 1 && (
              <a
                className="btn bg-emerald-500 text-white hover:bg-emerald-600"
                target="_blank"
                rel="noreferrer"
                href={waLink(
                  String(getRec(data, "customer", draft.customer)?.phone ?? ""),
                  billText(data.settings.firmName, draft),
                )}
              >
                <MessageCircle size={16} /> WhatsApp
              </a>
            )}
          {makes.length > 0 && !dirty && (
            <div className="relative" ref={makeRef}>
              <button className="btn-ghost" onClick={() => setMakeOpen((v) => !v)}>
                Create <ChevronDown size={14} />
              </button>
              {makeOpen && (
                <div className="absolute right-0 z-30 mt-1 w-56 rounded-lg border border-slate-200 bg-white py-1 shadow-xl">
                  {makes.map(({ m, i }) => (
                    <button
                      key={m.label}
                      className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50"
                      onClick={() => doMake(i)}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {canEdit && (!dt.submittable || docstatus === 0) && !isNew && (
            <button className="btn-ghost text-red-600" onClick={doDelete}>
              <Trash2 size={16} /> Delete
            </button>
          )}
          {canEdit && dt.submittable && docstatus === 1 && (
            <button className="btn-ghost text-red-600" onClick={doCancel}>
              <Ban size={16} /> Cancel
            </button>
          )}
          {!locked && (
            <button
              className={dt.submittable ? "btn-ghost" : "btn-primary"}
              onClick={doSave}
              disabled={!dirty}
              title="Save (Ctrl+S)"
            >
              <Save size={16} /> Save
            </button>
          )}
          {!locked && dt.submittable && (
            <button className="btn-primary" onClick={doSubmit} title="Submit (Ctrl+Enter)">
              <Check size={16} /> Submit
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <X size={16} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}
      {flash && !error && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {flash}
        </div>
      )}

      {["sales-invoice", "delivery-note", "sales-order", "quotation"].includes(dt.key) && draft.customer && (
        <CreditBar customer={draft.customer} bill={docstatus === 0 ? Number(draft.grandTotal ?? 0) : 0} />
      )}

      <section className="card p-5">
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleFields.map((f) => (
            <div key={f.key} className={f.wide ? "sm:col-span-2 lg:col-span-3" : ""}>
              <span className="label">
                {f.label}
                {f.required && !locked && <span className="text-red-500"> *</span>}
              </span>
              <FieldInput
                d={data}
                field={f}
                value={draft[f.key]}
                rec={draft}
                readOnly={locked || (!isNew && !dt.submittable && f.key === "name")}
                onChange={(v) => setField(f.key, v)}
              />
            </div>
          ))}
        </div>
      </section>

      {dt.tables?.map((t) => {
        const rows: Row[] = draft[t.key] ?? [];
        return (
          <section key={t.key} className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
              <h3 className="font-semibold">{t.label}</h3>
              <span className="text-xs text-slate-500">{rows.length} row(s)</span>
            </div>
            <div className="overflow-x-auto">
              <table className="rtable stack min-w-full">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="th w-10">#</th>
                    {t.fields.map((f) => (
                      <th key={f.key} className="th" style={{ minWidth: f.width }}>
                        {f.label}
                      </th>
                    ))}
                    {!locked && <th className="th w-10" />}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((row, i) => (
                    <tr key={i}>
                      <td className="td text-slate-400">{i + 1}</td>
                      {t.fields.map((f) => (
                        <td key={f.key} className="px-2 py-1.5 align-top" style={{ minWidth: f.width }}>
                          <FieldInput
                            compact
                            d={data}
                            field={f}
                            value={row[f.key]}
                            rec={draft}
                            row={row}
                            readOnly={locked}
                            onChange={(v) => setCell(t.key, i, f.key, v)}
                          />
                        </td>
                      ))}
                      {!locked && (
                        <td className="px-2 py-1.5 align-top">
                          <button
                            className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                            onClick={() => mutate((r) => r[t.key].splice(i, 1))}
                            aria-label="Remove row"
                          >
                            <X size={16} />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!rows.length && <p className="px-5 py-4 text-sm text-slate-500">No rows yet.</p>}
            {!locked && (
              <div className="border-t border-slate-100 px-5 py-3">
                <button
                  className="btn-ghost px-3 py-1.5 text-xs"
                  onClick={() =>
                    mutate((r) =>
                      r[t.key].push(
                        dt.key === "journal-entry" ? { costCenter: "cc-main", debit: 0, credit: 0 } : {},
                      ),
                    )
                  }
                >
                  <Plus size={14} /> Add row
                </button>
              </div>
            )}
          </section>
        );
      })}

      <Totals dt={dt} r={draft} d={data} />

      {!isNew && <Connections d={data} rec={saved!} portal={portal} />}

      {(gl.length > 0 || sle.length > 0) && (
        <div className="grid gap-5 xl:grid-cols-2">
          {gl.length > 0 && (
            <Card title="Accounting entries" subtitle="What this document posted to the general ledger">
              <div className="overflow-x-auto">
                <table className="rtable min-w-full text-sm">
                  <thead>
                    <tr>
                      <th className="th pl-0">Ledger Account</th>
                      <th className="th text-right">Debit</th>
                      <th className="th text-right">Credit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {gl.map((e) => (
                      <tr key={e.id}>
                        <td className="td pl-0">
                          {accountName(data, e.account)}
                          {e.party && <span className="block text-xs text-slate-500">{e.party}</span>}
                        </td>
                        <td className="td text-right tabular-nums">{e.debit ? money(e.debit) : ""}</td>
                        <td className="td text-right tabular-nums">{e.credit ? money(e.credit) : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          {sle.length > 0 && (
            <Card title="Stock entries" subtitle="What this document moved in the stock ledger">
              <div className="overflow-x-auto">
                <table className="rtable min-w-full text-sm">
                  <thead>
                    <tr>
                      <th className="th pl-0">SKU / Item</th>
                      <th className="th">Warehouse</th>
                      <th className="th text-right">Quantity</th>
                      <th className="th text-right">Unit Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sle.map((e) => (
                      <tr key={e.id}>
                        <td className="td pl-0">{item(data, e.itemCode)?.itemName ?? e.itemCode}</td>
                        <td className="td">{whName(data, e.warehouse)}</td>
                        <td
                          className={`td text-right tabular-nums ${e.qty < 0 ? "text-red-700" : "text-emerald-700"}`}
                        >
                          {e.qty > 0 ? "+" : ""}
                          {e.qty}
                        </td>
                        <td className="td text-right tabular-nums">{money(e.rate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {!isNew && (draft.createdBy || draft.submittedBy) && (
        <p className="text-xs text-slate-400">
          {draft.createdBy && `Created by ${draft.createdBy}`}
          {draft.submittedBy && ` · submitted by ${draft.submittedBy}`}
          {draft.cancelledBy && ` · cancelled by ${draft.cancelledBy}`}
        </p>
      )}
    </div>
  );
}

function Totals({ dt, r, d }: { dt: DocType; r: Rec; d: ErpData }) {
  if (r.netTotal !== undefined && r.grandTotal !== undefined)
    return (
      <div className="flex justify-end">
        <div className="card w-full max-w-sm p-5 text-sm">
          <div className="flex justify-between py-1">
            <span className="text-slate-500">Total qty</span>
            <span className="tabular-nums">{(r.totalQty ?? 0).toLocaleString("en-CA")}</span>
          </div>
          <div className="flex justify-between py-1">
            <span className="text-slate-500">Net total</span>
            <span className="tabular-nums">{money(r.netTotal)}</span>
          </div>
          {(r.taxes ?? []).map((t: Row, i: number) => (
            <div key={i} className="flex justify-between py-1">
              <span className="text-slate-500">{t.description}</span>
              <span className="tabular-nums">{money(t.amount)}</span>
            </div>
          ))}
          <div className="mt-2 flex justify-between border-t border-slate-200 pt-3 text-base font-semibold">
            <span>Grand total</span>
            <span className="tabular-nums">{money(r.grandTotal)}</span>
          </div>
        </div>
      </div>
    );
  if (dt.key === "journal-entry")
    return (
      <div className="flex justify-end">
        <div className="card w-full max-w-sm p-5 text-sm">
          <div className="flex justify-between py-1">
            <span className="text-slate-500">Total debit</span>
            <span className="tabular-nums">{money(r.totalDebit)}</span>
          </div>
          <div className="flex justify-between py-1">
            <span className="text-slate-500">Total credit</span>
            <span className="tabular-nums">{money(r.totalCredit)}</span>
          </div>
          <div
            className={`mt-2 flex justify-between border-t border-slate-200 pt-3 font-semibold ${Math.abs(r.difference ?? 0) > 0.05 ? "text-red-700" : "text-emerald-700"}`}
          >
            <span>Difference</span>
            <span className="tabular-nums">{money(r.difference)}</span>
          </div>
        </div>
      </div>
    );
  const pairs: [string, string][] = [];
  if (dt.key === "payment-entry")
    pairs.push(
      ["Amount", money(r.amount)],
      ["Allocated to invoices", money(r.allocatedTotal)],
      ["Unallocated (advance)", money((r.amount || 0) - (r.allocatedTotal || 0))],
    );
  if (dt.key === "stock-entry")
    pairs.push(["Total qty", String(r.totalQty ?? 0)], ["Total value", money(r.totalValue)]);
  if (dt.key === "stock-reconciliation")
    pairs.push(["Items", String(r.rowsCount ?? 0)], ["Value change", money(r.totalDiff)]);
  if (dt.key === "packing-slip")
    pairs.push(
      ["Cases", String(r.cases ?? 0)],
      ["Net weight", `${r.netWeight ?? 0} kg`],
      ["Gross weight", `${r.grossWeight ?? 0} kg`],
    );
  if (dt.key === "landed-cost-voucher") pairs.push(["Total charges", money(r.totalCharges)]);
  if (dt.key === "budget") pairs.push(["Annual total", money(r.total)]);
  if (!pairs.length) return null;
  return (
    <div className="flex justify-end">
      <div className="card w-full max-w-sm p-5 text-sm">
        {pairs.map(([k, v]) => (
          <div key={k} className="flex justify-between py-1">
            <span className="text-slate-500">{k}</span>
            <span className="font-medium tabular-nums">{v}</span>
          </div>
        ))}
        {dt.key === "landed-cost-voucher" && r.applied?.length > 0 && (
          <ul className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-xs text-slate-600">
            {r.applied.map((a: Row) => (
              <li key={a.itemCode} className="flex justify-between">
                <span>{item(d, a.itemCode)?.itemName}</span>
                <span>+{money(a.perUnit)} / unit</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** the customer's credit position, shown on sales documents */
function CreditBar({ customer, bill }: { customer: string; bill: number }) {
  const { data } = useStore();
  const c = creditOf(data, customer);
  if (!c || (c.limit <= 0 && c.due <= 0)) return null;
  const after = c.due + bill;
  const over = c.limit > 0 && after > c.limit;
  const pct = c.limit > 0 ? Math.min(100, (after / c.limit) * 100) : 0;
  return (
    <div
      className={`flex flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl px-4 py-3 text-sm ${
        over
          ? "bg-red-500/10 text-red-900"
          : c.overdue
            ? "bg-amber-500/10 text-amber-900"
            : "bg-slate-900/[0.03] text-slate-700"
      }`}
    >
      <span className="font-semibold">{over ? "Over credit limit" : "Credit"}</span>
      <span>
        Due now <b className="tabular-nums">{fmtMoney(c.due)}</b>
        {bill > 0 && (
          <>
            {" "}
            + this bill <b className="tabular-nums">{fmtMoney(bill)}</b>
          </>
        )}
      </span>
      {c.limit > 0 && (
        <span className="flex min-w-[180px] flex-1 items-center gap-2">
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-900/10">
            <span
              className={`block h-full rounded-full ${over ? "bg-red-500" : pct > 80 ? "bg-amber-500" : "bg-emerald-500"}`}
              style={{ width: `${pct}%` }}
            />
          </span>
          <span className="tabular-nums text-xs">limit {fmtMoney(c.limit)}</span>
        </span>
      )}
      {c.overdue > 0 && (
        <span className="text-xs">
          {fmtMoney(c.overdue)} overdue, oldest {c.oldestDays} days late
        </span>
      )}
    </div>
  );
}
