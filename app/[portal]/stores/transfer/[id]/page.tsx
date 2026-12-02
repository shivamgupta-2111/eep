"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, Ban, Check, PackageCheck, Printer, ShoppingCart, Truck, X } from "lucide-react";
import type { Rec, Row } from "@/lib/erp/types";
import { useStore } from "@/lib/store";
import { DOCTYPES, cancelRec } from "@/lib/erp/doctypes";
import { item, legacyQty, whName } from "@/lib/erp/ledger";
import { approve, can, dispatch, pack, receive, reject, storeByName, transferById } from "@/lib/erp/stores";
import { fmtDateTime, fmtMoney } from "@/lib/utils";
import { NoAccess, modalOpen } from "@/components/ui";
import { STAGE_HINT, StageBadge, Stepper } from "@/components/stores/bits";

const num = (v: string) => (v === "" ? NaN : Number(v));

export default function TransferPage() {
  const { id } = useParams<{ id: string }>();
  const { data, user, run } = useStore();
  const t = transferById(data, id);
  const base = `/${user!.role}`;
  const [qty, setQty] = useState<Record<string, string>>({});
  const [dmg, setDmg] = useState<Record<string, string>>({});
  const [form, setForm] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  // Esc cancels the reject box
  useEffect(() => {
    if (!rejecting) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && !modalOpen() && setRejecting(false);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [rejecting]);

  if (!t) return <p className="text-sm text-slate-500">Transfer not found.</p>;
  if (user!.role === "store" && t.storeId !== user!.storeId) return <NoAccess />;
  const st = storeByName(data, t.store);
  const rows: Row[] = t.rows ?? [];
  const stage: string = t.stage;
  const reached = (k: "approvedQty" | "pickedQty" | "receivedQty") => rows.some((r) => r[k] !== undefined);

  const act = (fn: Parameters<typeof run>[0], done: string) => {
    const e = run(fn);
    setErr(e);
    if (!e) {
      setQty({});
      setDmg({});
      setForm({});
      setRejecting(false);
      setFlash(done);
      setTimeout(() => setFlash(null), 3000);
    }
  };
  const qmap = (fallback: (r: Row) => number) =>
    Object.fromEntries(
      rows.map((r) => [r.itemCode, isNaN(num(qty[r.itemCode] ?? "")) ? fallback(r) : num(qty[r.itemCode])]),
    );

  const mode =
    stage === "Requested" && can(user!, "approve", t)
      ? "approve"
      : stage === "Approved" && can(user!, "pack", t)
        ? "pack"
        : stage === "Packed" && can(user!, "dispatch", t)
          ? "dispatch"
          : stage === "In transit" && can(user!, "receive", t)
            ? "receive"
            : null;

  const inputCol = mode === "approve" || mode === "pack" || mode === "receive";

  /** receiving: "arrived" is everything that came off the vehicle (blank = all that was sent),
   *  "damaged" is how many of those are broken */
  const count = (r: Row) => {
    const sent = Number(r.pickedQty) || 0;
    const a = num(qty[r.itemCode] ?? "");
    const arrived = isNaN(a) ? sent : a;
    const damaged = num(dmg[r.itemCode] ?? "") || 0;
    const problem =
      arrived < 0 || damaged < 0
        ? "Numbers can't be negative"
        : arrived > sent
          ? `Only ${sent} were sent. Count again`
          : damaged > arrived
            ? `Damaged can't be more than arrived (${arrived})`
            : "";
    return { sent, arrived, damaged, good: arrived - damaged, short: sent - arrived, problem };
  };
  const receiveProblems =
    mode === "receive" ? rows.filter((r) => (Number(r.pickedQty) || 0) > 0 && count(r).problem) : [];
  const avail = (r: Row) => legacyQty(data, item(data, r.itemCode)!, r.fromWarehouse);
  const short = mode === "approve" ? rows.filter((r) => avail(r) < r.requestedQty) : [];

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <Link
          href={user!.role === "store" ? `${base}/stores/transfers` : `${base}/stores`}
          className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"
        >
          <ArrowLeft size={16} /> {user!.role === "store" ? "Deliveries" : "Pipeline"}
        </Link>
        <div className="flex gap-2">
          {["Packed", "In transit", "Received", "Received with issues"].includes(stage) && (
            <button className="btn-ghost" onClick={() => window.print()}>
              <Printer size={16} /> Delivery challan
            </button>
          )}
          {user!.role === "admin" && ["Requested", "Approved", "Packed"].includes(stage) && (
            <button
              className="btn-ghost text-red-700"
              onClick={() =>
                act((d) => cancelRec(d, DOCTYPES["store-transfer"], t.id, user!), "Transfer cancelled")
              }
            >
              <Ban size={16} /> Cancel
            </button>
          )}
        </div>
      </div>

      {/* challan heading, print only */}
      <div className="hidden print:block">
        <p className="text-lg font-bold">{data.settings.firmName}</p>
        <p className="text-sm">DELIVERY CHALLAN · Stock transfer to own store (not a sale)</p>
      </div>

      <div className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-wider text-slate-500">Store transfer</p>
            <h1 className="text-2xl font-semibold">{t.name}</h1>
            <p className="mt-1 text-sm text-slate-600">
              Warehouse → <span className="font-medium text-slate-900">{t.storeName}</span>
              {st?.address ? <span className="text-slate-500"> · {st.address}</span> : null}
            </p>
          </div>
          <div className="text-right">
            <div className="flex items-center justify-end gap-2">
              {t.priority === "Urgent" && <span className="badge bg-red-50 text-red-700">Urgent</span>}
              <StageBadge stage={stage} />
            </div>
            <p className="mt-1 text-xs text-slate-500">{STAGE_HINT[stage]}</p>
            {t.requiredBy && <p className="text-xs text-slate-500">Needed by {t.requiredBy}</p>}
          </div>
        </div>
        <div className="mt-6">
          <Stepper t={t} />
        </div>
        {(t.vehicleNo || t.packages) && (
          <dl className="mt-5 grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-sm sm:grid-cols-4">
            {t.packages ? (
              <div>
                <dt className="text-xs text-slate-500">Packages</dt>
                <dd className="font-medium">
                  {t.packages}
                  {t.sealNo ? ` · seal ${t.sealNo}` : ""}
                </dd>
              </div>
            ) : null}
            {t.vehicleNo && (
              <>
                <div>
                  <dt className="text-xs text-slate-500">Vehicle</dt>
                  <dd className="font-medium">{t.vehicleNo}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Driver</dt>
                  <dd className="font-medium">
                    {t.driver}
                    {t.driverPhone ? ` · ${t.driverPhone}` : ""}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">
                    {stage === "In transit" ? "Expected" : "Arrived"}
                  </dt>
                  <dd className="font-medium">
                    {stage === "In transit" ? t.eta : t.receivedAt ? fmtDateTime(t.receivedAt) : ""}
                  </dd>
                </div>
              </>
            )}
          </dl>
        )}
        {stage === "Rejected" && (
          <p className="mt-4 rounded-lg bg-slate-100 px-3 py-2 text-sm">Rejected: {t.rejectReason}</p>
        )}
        {stage === "Received with issues" && (
          <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
            Some goods arrived short or damaged. {fmtMoney(t.lossValue ?? 0)} was written off to Stock
            Adjustment.
          </p>
        )}
      </div>

      {flash && (
        <p className="no-print rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{flash}</p>
      )}

      {/* items */}
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <h2 className="font-semibold">Items</h2>
          <p className="text-sm text-slate-500">
            {rows.length} items · {fmtMoney(t.totalValue ?? 0)} at cost
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="rtable min-w-full text-sm">
            <thead>
              <tr>
                <th className="th">SKU / Item</th>
                <th className="th">Source</th>
                <th className="th text-right">Requested</th>
                {reached("approvedQty") && <th className="th text-right">Approved</th>}
                {reached("pickedQty") && <th className="th text-right">Sent</th>}
                {reached("receivedQty") && <th className="th text-right">Received</th>}
                {reached("receivedQty") && <th className="th text-right">Damaged / Short</th>}
                {(mode === "approve" || mode === "pack") && <th className="th text-right">Warehouse Stock</th>}
                {inputCol && (
                  <th className="th no-print">
                    {mode === "approve" ? "Approve" : mode === "pack" ? "Picked" : "Arrived"}
                  </th>
                )}
                {mode === "receive" && <th className="th no-print">Damaged Qty</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => {
                const def =
                  mode === "approve"
                    ? Math.max(0, Math.min(r.requestedQty, avail(r)))
                    : mode === "pack"
                      ? r.approvedQty
                      : r.pickedQty;
                const loss = (r.damagedQty ?? 0) + (r.shortQty ?? 0);
                const c = mode === "receive" ? count(r) : null;
                return (
                  <tr key={r.itemCode}>
                    <td className="td">
                      <p className="font-medium">{r.itemName}</p>
                      <p className="text-xs text-slate-500">
                        {r.itemCode} · {r.uom}
                      </p>
                    </td>
                    <td className="td text-slate-600">{whName(data, r.fromWarehouse)}</td>
                    <td className="td text-right tabular-nums">{r.requestedQty}</td>
                    {reached("approvedQty") && (
                      <td
                        className={`td text-right tabular-nums ${r.approvedQty < r.requestedQty ? "text-amber-700" : ""}`}
                      >
                        {r.approvedQty ?? "—"}
                      </td>
                    )}
                    {reached("pickedQty") && (
                      <td
                        className={`td text-right tabular-nums ${r.pickedQty < r.approvedQty ? "text-amber-700" : ""}`}
                      >
                        {r.pickedQty ?? "—"}
                      </td>
                    )}
                    {reached("receivedQty") && (
                      <td className="td text-right tabular-nums">{r.receivedQty ?? "—"}</td>
                    )}
                    {reached("receivedQty") && (
                      <td
                        className={`td text-right tabular-nums ${loss ? "font-medium text-red-700" : "text-slate-400"}`}
                      >
                        {loss ? `${r.damagedQty ?? 0} / ${r.shortQty ?? 0}` : "—"}
                      </td>
                    )}
                    {(mode === "approve" || mode === "pack") && (
                      <td
                        className={`td text-right tabular-nums ${avail(r) < r.requestedQty ? "font-medium text-red-700" : "text-slate-500"}`}
                      >
                        {avail(r)}
                      </td>
                    )}
                    {inputCol && (
                      <td className="td no-print">
                        <input
                          aria-label={`${mode} ${r.itemName}`}
                          className="input w-24 text-right tabular-nums"
                          inputMode="decimal"
                          placeholder={String(def ?? 0)}
                          value={qty[r.itemCode] ?? ""}
                          onChange={(e) => setQty((q) => ({ ...q, [r.itemCode]: e.target.value }))}
                        />
                        {c && (c.problem || c.short > 0 || c.damaged > 0) && (
                          <span
                            className={`mt-1 block text-xs ${c.problem ? "font-medium text-red-700" : "text-amber-700"}`}
                          >
                            {c.problem ||
                              [c.short > 0 && `${c.short} short`, c.damaged > 0 && `${c.good} good`]
                                .filter(Boolean)
                                .join(" · ")}
                          </span>
                        )}
                      </td>
                    )}
                    {mode === "receive" && (
                      <td className="td no-print">
                        <input
                          aria-label={`damaged ${r.itemName}`}
                          className="input w-20 text-right tabular-nums"
                          inputMode="decimal"
                          placeholder="0"
                          value={dmg[r.itemCode] ?? ""}
                          onChange={(e) => setDmg((q) => ({ ...q, [r.itemCode]: e.target.value }))}
                        />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {inputCol && (
          <p className="no-print border-t border-slate-100 px-5 py-2 text-xs text-slate-500">
            Leave a box empty to use the grey number.
            {mode === "receive" &&
              " Arrived = everything that came off the vehicle, broken ones included. Anything that didn't arrive counts as short."}
          </p>
        )}
      </div>

      {/* the next step */}
      {mode && (
        <div className="no-print rounded-2xl bg-slate-900/[0.04] p-5">
          {mode === "approve" && (
            <>
              <h2 className="font-semibold">Approve this request</h2>
              {short.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
                  <span className="min-w-0 flex-1">
                    The warehouse doesn&apos;t have enough of {short.length} item{short.length > 1 ? "s" : ""}{" "}
                    ({short.map((r) => r.itemName).join(", ")}). Buy the shortfall from a supplier, or approve
                    what you have now (the boxes already show the most you can send).
                  </span>
                  <Link
                    href={`/admin/reorder?items=${short.map((r) => `${r.itemCode}:${r.requestedQty - Math.max(0, avail(r))}`).join(",")}&from=${t.name}`}
                    className="btn bg-red-600 px-3 py-1.5 text-xs text-white hover:bg-red-700"
                  >
                    <ShoppingCart size={14} /> Buy from supplier
                  </Link>
                </div>
              )}
              <p className="mt-1 text-sm text-slate-500">
                Lower a quantity if the warehouse can&apos;t spare it, or set it to 0 to leave the item out.
              </p>
              <input
                className="input mt-3"
                placeholder="Note for the store (optional)"
                value={form.note ?? ""}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
              />
              {rejecting ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <input
                    className="input min-w-0 flex-1"
                    autoFocus
                    placeholder="Why is it rejected?"
                    value={form.reason ?? ""}
                    onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  />
                  <button
                    className="btn bg-red-600 text-white hover:bg-red-700"
                    onClick={() => act((d) => reject(d, user!, t.id, form.reason ?? ""), "Request rejected")}
                  >
                    <X size={16} /> Reject
                  </button>
                  <button className="btn-ghost" onClick={() => setRejecting(false)}>
                    Back
                  </button>
                </div>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    className="btn bg-emerald-500 text-white hover:bg-emerald-600"
                    onClick={() =>
                      act(
                        (d) =>
                          approve(
                            d,
                            user!,
                            t.id,
                            qmap((r) => Math.max(0, Math.min(r.requestedQty, avail(r)))),
                            form.note ?? "",
                          ),
                        "Approved. The warehouse can now pick it.",
                      )
                    }
                  >
                    <Check size={16} /> Approve
                  </button>
                  <button className="btn-ghost text-red-700" onClick={() => setRejecting(true)}>
                    <X size={16} /> Reject…
                  </button>
                </div>
              )}
            </>
          )}

          {mode === "pack" && (
            <>
              <h2 className="font-semibold">Pick &amp; pack</h2>
              <p className="mt-1 text-sm text-slate-500">
                Enter what was actually picked if anything was short on the shelf.
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <label>
                  <span className="label">Packages (boxes / bags)</span>
                  <input
                    className="input"
                    inputMode="numeric"
                    value={form.packages ?? ""}
                    onChange={(e) => setForm({ ...form, packages: e.target.value })}
                  />
                </label>
                <label>
                  <span className="label">Seal no. (optional)</span>
                  <input
                    className="input"
                    value={form.seal ?? ""}
                    onChange={(e) => setForm({ ...form, seal: e.target.value })}
                  />
                </label>
                <label>
                  <span className="label">Note (optional)</span>
                  <input
                    className="input"
                    value={form.note ?? ""}
                    onChange={(e) => setForm({ ...form, note: e.target.value })}
                  />
                </label>
              </div>
              <button
                className="btn-primary mt-4"
                onClick={() =>
                  act(
                    (d) =>
                      pack(
                        d,
                        user!,
                        t.id,
                        qmap((r) => r.approvedQty),
                        {
                          packages: Number(form.packages) || 0,
                          sealNo: form.seal,
                          note: form.note,
                        },
                      ),
                    "Packed. Ready to dispatch.",
                  )
                }
              >
                <PackageCheck size={16} /> Mark packed
              </button>
            </>
          )}

          {mode === "dispatch" && (
            <>
              <h2 className="font-semibold">Dispatch</h2>
              <p className="mt-1 text-sm text-slate-500">
                Stock leaves the warehouse and shows as goods in transit until {t.storeName} receives it.
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-4">
                {[
                  ["vehicle", "Vehicle no."],
                  ["driver", "Driver"],
                  ["phone", "Driver phone"],
                ].map(([k, l]) => (
                  <label key={k}>
                    <span className="label">{l}</span>
                    <input
                      className="input"
                      value={form[k] ?? ""}
                      onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                    />
                  </label>
                ))}
                <label>
                  <span className="label">Expected arrival</span>
                  <input
                    className="input"
                    type="date"
                    value={form.eta ?? ""}
                    onChange={(e) => setForm({ ...form, eta: e.target.value })}
                  />
                </label>
              </div>
              <button
                className="btn-primary mt-4"
                onClick={() =>
                  act(
                    (d) =>
                      dispatch(d, user!, t.id, {
                        vehicleNo: form.vehicle ?? "",
                        driver: form.driver ?? "",
                        driverPhone: form.phone,
                        eta: form.eta,
                      }),
                    "Dispatched. The store will see it as arriving.",
                  )
                }
              >
                <Truck size={16} /> Dispatch
              </button>
            </>
          )}

          {mode === "receive" && (
            <>
              <h2 className="font-semibold">Receive at {t.storeName}</h2>
              <p className="mt-1 text-sm text-slate-500">
                Count everything that came off the vehicle and type it in Arrived (leave it empty if it all
                came). If some are broken, type how many in Damaged. Short and damaged goods are written off.
              </p>
              <input
                className="input mt-3"
                placeholder="Note (optional), e.g. two cartons wet"
                value={form.note ?? ""}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
              />
              {receiveProblems.length > 0 && (
                <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                  Check {receiveProblems.map((r) => r.itemName).join(", ")}:{" "}
                  {count(receiveProblems[0]).problem.toLowerCase()}.
                </p>
              )}
              <button
                className="btn mt-4 bg-emerald-500 text-white hover:bg-emerald-600"
                disabled={receiveProblems.length > 0}
                onClick={() =>
                  act(
                    (d) =>
                      receive(
                        d,
                        user!,
                        t.id,
                        Object.fromEntries(
                          rows.map((r) => {
                            const c = count(r);
                            return [r.itemCode, { received: Math.max(0, c.good), damaged: c.damaged }];
                          }),
                        ),
                        form.note ?? "",
                      ),
                    "Received. The stock is now on the store's books.",
                  )
                }
              >
                <Check size={16} /> Confirm receipt
              </button>
            </>
          )}
          {err && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
        </div>
      )}
      {!mode && err && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}

      {/* history */}
      <div className="card p-5">
        <h2 className="mb-3 font-semibold">History</h2>
        <ol className="relative space-y-4 border-l border-slate-200 pl-5">
          {[...(t.log ?? [])].reverse().map((l: Rec, i: number) => (
            <li key={i} className="relative">
              <span className="absolute -left-[26px] top-1 h-3 w-3 rounded-full bg-white ring-2 ring-slate-400" />
              <p className="text-sm">
                <span className="font-medium">{l.stage}</span>{" "}
                <span className="text-slate-500">by {l.by}</span>
              </p>
              <p className="text-xs text-slate-500">{fmtDateTime(l.at)}</p>
              {l.note && <p className="mt-0.5 text-sm text-slate-700">{l.note}</p>}
            </li>
          ))}
        </ol>
      </div>
      <div className="hidden print:grid print:grid-cols-3 print:gap-6 print:pt-16 print:text-sm">
        <p className="border-t border-slate-400 pt-1">Packed by</p>
        <p className="border-t border-slate-400 pt-1">Driver</p>
        <p className="border-t border-slate-400 pt-1">Received by (store)</p>
      </div>
    </div>
  );
}
