"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { ClipboardCheck, PackageMinus, PackagePlus, Undo2 } from "lucide-react";
import type { Rec } from "@/lib/erp/types";
import { useStore } from "@/lib/store";
import { item, recs } from "@/lib/erp/ledger";
import { storeById, storeStock } from "@/lib/erp/stores";
import { WRITE_OFF_REASONS, canManage, receiveBack, sendBack, writeOff } from "@/lib/erp/storeOps";
import { fmtDateTime, fmtMoney } from "@/lib/utils";
import { Badge, Modal } from "@/components/ui";
import StockTable from "@/components/stores/StockTable";
import LinesPicker, { type Line } from "@/components/stores/LinesPicker";

const WHAT: Record<string, (q: number) => string> = {
  "Store Transfer": (q) => (q > 0 ? "Delivery from warehouse" : "Sent back to warehouse"),
  "POS Invoice": () => "Sold",
  "POS Return": () => "Customer return",
  "Store Stock Count": (q) => (q > 0 ? "Count: found extra" : "Count: missing"),
  "Store Write-off": () => "Written off",
  "Stock Reconciliation": () => "Stock correction",
};

export default function StoreStockPage() {
  const { id } = useParams<{ id: string }>();
  const { data, user, run } = useStore();
  const st = storeById(data, id)!;
  const mine = canManage(user!, st);
  const base = `/${user!.role}`;
  const [modal, setModal] = useState<null | "writeoff" | "back">(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [reason, setReason] = useState("Damaged");
  const [note, setNote] = useState("");
  const [vehicle, setVehicle] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const stock = useMemo(() => storeStock(data, st).filter((x) => x.qty > 0), [data, st]);
  const moves = useMemo(
    () =>
      data.erp.sle
        .filter((e) => e.warehouse === st.warehouse)
        .sort((a, b) => b.date.localeCompare(a.date) || b.voucherNo.localeCompare(a.voucherNo))
        .slice(0, 60),
    [data, st.warehouse],
  );
  const returns = recs(data, "store-return").filter((r) => r.storeId === st.id);
  const writeoffs = recs(data, "store-writeoff").filter((r) => r.storeId === st.id);

  const open = (m: "writeoff" | "back") => {
    setModal(m);
    setLines([]);
    setReason(m === "writeoff" ? "Damaged" : "Slow seller, not moving");
    setNote("");
    setVehicle("");
    setErr(null);
  };
  const done = (msg: string) => {
    setModal(null);
    setFlash(msg);
    setTimeout(() => setFlash(null), 3500);
  };
  const submit = () => {
    let name = "";
    const e = run((d) => {
      const r =
        modal === "writeoff"
          ? writeOff(d, user!, st.id, lines, reason, note)
          : sendBack(d, user!, st.id, lines, { reason, vehicleNo: vehicle, note });
      if ("error" in r) return r.error;
      name = r.name;
    });
    if (e) return setErr(e);
    done(
      modal === "writeoff"
        ? `${name}: written off and taken out of stock.`
        : `${name}: on its way back to the warehouse.`,
    );
  };

  return (
    <div className="space-y-5">
      {mine && (
        <div className="flex flex-wrap gap-2">
          {user!.role === "store" && (
            <Link href={`${base}/stores/new`} className="btn-primary">
              <PackagePlus size={16} /> Request stock
            </Link>
          )}
          <Link href={`${base}/stores/${st.id}/count`} className="btn-ghost">
            <ClipboardCheck size={16} /> Count stock
          </Link>
          <button className="btn-ghost" onClick={() => open("writeoff")}>
            <PackageMinus size={16} /> Write off damaged / expired
          </button>
          <button className="btn-ghost" onClick={() => open("back")}>
            <Undo2 size={16} /> Send back to warehouse
          </button>
        </div>
      )}
      {flash && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{flash}</p>}

      <StockTable st={st} />

      {returns.length > 0 && (
        <div className="card overflow-hidden">
          <h2 className="border-b border-slate-100 px-4 py-3 font-semibold">Sent back to the warehouse</h2>
          <div className="overflow-x-auto">
            <table className="rtable min-w-full text-sm">
              <thead>
                <tr>
                  <th className="th">Return</th>
                  <th className="th">Sent</th>
                  <th className="th">Line Items</th>
                  <th className="th">Reason Code</th>
                  <th className="th text-right">Value ($)</th>
                  <th className="th">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {returns.map((r) => (
                  <tr key={r.id}>
                    <td className="td font-medium">{r.name}</td>
                    <td className="td text-slate-600">
                      {fmtDateTime(r.sentAt)} · {r.sentBy}
                    </td>
                    <td className="td">{(r.rows ?? []).map((x) => `${x.itemName} ×${x.qty}`).join(", ")}</td>
                    <td className="td text-slate-600">{r.reason}</td>
                    <td className="td text-right tabular-nums">{fmtMoney(r.totalValue)}</td>
                    <td className="td">
                      {r.stage === "On the way back" ? (
                        user!.role === "admin" || user!.role === "rep" ? (
                          <button
                            className="btn-primary px-2.5 py-1 text-xs"
                            onClick={() => {
                              const e = run((d) => receiveBack(d, user!, r.id));
                              if (e) setFlash(e);
                            }}
                          >
                            Receive at warehouse
                          </button>
                        ) : (
                          <Badge tone="info">On the way back</Badge>
                        )
                      ) : (
                        <Badge tone="good">Back in warehouse</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {writeoffs.length > 0 && (
        <div className="card overflow-hidden">
          <h2 className="border-b border-slate-100 px-4 py-3 font-semibold">Written off</h2>
          <div className="overflow-x-auto">
            <table className="rtable min-w-full text-sm">
              <thead>
                <tr>
                  <th className="th">Entry Type</th>
                  <th className="th">Timestamp</th>
                  <th className="th">Line Items</th>
                  <th className="th">Reason Code</th>
                  <th className="th text-right">Write-off Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {writeoffs.map((r) => (
                  <tr key={r.id}>
                    <td className="td font-medium">{r.name}</td>
                    <td className="td text-slate-600">
                      {fmtDateTime(r.at)} · {r.by}
                    </td>
                    <td className="td">{(r.rows ?? []).map((x) => `${x.itemName} ×${x.qty}`).join(", ")}</td>
                    <td className="td">
                      {r.reason}
                      {r.note ? <span className="text-slate-500"> · {r.note}</span> : null}
                    </td>
                    <td className="td text-right tabular-nums text-red-700">{fmtMoney(r.totalValue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="card overflow-hidden">
        <div className="border-b border-slate-100 px-4 py-3">
          <h2 className="font-semibold">Stock movements</h2>
          <p className="text-xs text-slate-500">
            Everything that came into or went out of the store, newest first.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="rtable min-w-full text-sm">
            <thead>
              <tr>
                <th className="th">Posting Date</th>
                <th className="th">SKU / Item</th>
                <th className="th">Event Details</th>
                <th className="th text-right">Quantity</th>
                <th className="th">Reference No.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {moves.map((m) => (
                <tr key={m.id}>
                  <td className="td text-slate-600">{m.date}</td>
                  <td className="td font-medium">{item(data, m.itemCode)?.itemName ?? m.itemCode}</td>
                  <td className="td">{(WHAT[m.voucherType] ?? (() => m.voucherType))(m.qty)}</td>
                  <td
                    className={`td text-right font-medium tabular-nums ${m.qty > 0 ? "text-emerald-700" : "text-red-700"}`}
                  >
                    {m.qty > 0 ? "+" : ""}
                    {m.qty}
                  </td>
                  <td className="td text-slate-500">{m.voucherNo}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={!!modal}
        onClose={() => setModal(null)}
        title={
          modal === "writeoff" ? "Write off damaged or expired stock" : "Send stock back to the warehouse"
        }
        size="lg"
      >
        <p className="text-sm text-slate-500">
          {modal === "writeoff"
            ? "These items come off the store's stock and their cost is booked as a loss."
            : "These items leave the store now. They go back on the warehouse's books when the warehouse receives them."}
        </p>
        <div className="mt-3">
          <LinesPicker items={stock} lines={lines} setLines={setLines} />
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label">Reason</span>
            {modal === "writeoff" ? (
              <select className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
                {WRITE_OFF_REASONS.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            ) : (
              <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
            )}
          </label>
          {modal === "back" ? (
            <label className="block">
              <span className="label">Vehicle (optional)</span>
              <input className="input" value={vehicle} onChange={(e) => setVehicle(e.target.value)} />
            </label>
          ) : (
            <label className="block">
              <span className="label">Note (optional)</span>
              <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
          )}
        </div>
        {err && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
        <button className="btn-primary mt-4 w-full" disabled={!lines.length} onClick={submit}>
          {modal === "writeoff" ? "Write off" : "Send back"}
        </button>
      </Modal>
    </div>
  );
}
