"use client";

import { useState } from "react";
import { LogOut, Printer } from "lucide-react";
import type { ErpData } from "@/lib/types";
import type { Rec } from "@/lib/erp/types";
import { shiftSummary } from "@/lib/erp/pos";
import { fmtDateTime } from "@/lib/utils";
import { Modal } from "@/components/ui";
import { printReceipt, rs } from "./Receipt";

export default function CloseShiftModal({
  open,
  onClose,
  d,
  shift,
  onConfirm,
  error,
}: {
  open: boolean;
  onClose: () => void;
  d: ErpData;
  shift: Rec;
  onConfirm: (counted: Record<string, number>, remarks: string) => void;
  error: string | null;
}) {
  const s = shiftSummary(d, shift.name);
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [remarks, setRemarks] = useState("");
  const [lastOpen, setLastOpen] = useState(false);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      // card and debit come from the bank statement; cash has to be counted
      setCounted(
        Object.fromEntries(s.modes.filter((m) => m.mode !== "Cash").map((m) => [m.mode, String(m.expected)])),
      );
      setRemarks("");
    }
  }
  const missing = s.modes.some((m) => counted[m.mode] === undefined || counted[m.mode] === "");
  const diffs = s.modes.map((m) => ({ ...m, diff: (Number(counted[m.mode]) || 0) - m.expected }));
  const totalDiff = diffs.reduce((t, m) => t + (counted[m.mode] ? m.diff : 0), 0);

  return (
    <Modal open={open} onClose={onClose} title="Close shift" size="lg">
      <p className="text-sm text-slate-500">
        {shift.posProfile} · {shift.cashier} · opened{" "}
        {shift.periodStart ? fmtDateTime(shift.periodStart) : ""}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Bills", String(s.bills)],
          ["Returns", s.returnBills ? `${s.returnBills} · ${rs(s.returns)}` : "0"],
          ["Net takings", rs(s.total)],
          ["Tax included", rs(s.tax)],
        ].map(([l, v]) => (
          <div key={l} className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs text-slate-500">{l}</p>
            <p className="font-semibold tabular-nums">{v}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 overflow-x-auto">
        <table className="rtable min-w-full text-sm">
          <thead>
            <tr>
              <th className="th pl-0">Payment Mode</th>
              <th className="th text-right">Opening Balance</th>
              <th className="th text-right">Collected</th>
              <th className="th text-right">Expected</th>
              <th className="th">Physical Count</th>
              <th className="th text-right">Variance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {diffs.map((m) => (
              <tr key={m.mode}>
                <td className="td pl-0 font-medium">{m.mode}</td>
                <td className="td text-right tabular-nums">{rs(m.opening)}</td>
                <td className="td text-right tabular-nums">{rs(m.collected)}</td>
                <td className="td text-right font-medium tabular-nums">{rs(m.expected)}</td>
                <td className="td">
                  <input
                    aria-label={`${m.mode} counted`}
                    className="input w-32 text-right tabular-nums"
                    inputMode="decimal"
                    placeholder={m.mode === "Cash" ? "Count it" : ""}
                    value={counted[m.mode] ?? ""}
                    onChange={(e) => setCounted((c) => ({ ...c, [m.mode]: e.target.value }))}
                  />
                </td>
                <td
                  className={`td text-right tabular-nums ${
                    counted[m.mode] === undefined || counted[m.mode] === ""
                      ? "text-slate-400"
                      : Math.abs(m.diff) < 0.01
                        ? "text-emerald-700"
                        : "text-red-700"
                  }`}
                >
                  {counted[m.mode] === undefined || counted[m.mode] === ""
                    ? "—"
                    : Math.abs(m.diff) < 0.01
                      ? "Matches"
                      : (m.diff > 0 ? "+" : "") + rs(m.diff)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!missing && Math.abs(totalDiff) >= 0.01 && (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          The drawer is {totalDiff < 0 ? "short" : "over"} by {rs(Math.abs(totalDiff))}. It will be booked to
          Cash Over / Short.
        </p>
      )}
      <label className="mt-3 block">
        <span className="label">Note (optional)</span>
        <input className="input" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
      </label>
      {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <button
        className="btn-primary mt-4 w-full py-3"
        disabled={missing}
        onClick={() =>
          onConfirm(Object.fromEntries(Object.entries(counted).map(([k, v]) => [k, Number(v) || 0])), remarks)
        }
      >
        <LogOut size={18} /> Close shift
      </button>
    </Modal>
  );
}

/** printable end-of-shift summary */
export function ZReport({ d, closing }: { d: ErpData; closing: Rec }) {
  const s = shiftSummary(d, closing.openingEntry);
  return (
    <div id="pos-receipt" className="mx-auto w-full max-w-[320px] bg-white font-mono text-[12px] leading-5">
      <p className="text-center text-sm font-bold">{d.settings.firmName}</p>
      <p className="text-center">SHIFT CLOSED · Z REPORT</p>
      <div className="my-2 border-t border-dashed border-slate-400" />
      <p>
        {closing.name} · {closing.posProfile}
      </p>
      <p>Cashier: {closing.cashier}</p>
      <p>Opened: {closing.periodStart ? fmtDateTime(closing.periodStart) : ""}</p>
      <p>Closed: {closing.periodEnd ? fmtDateTime(closing.periodEnd) : ""}</p>
      <div className="my-2 border-t border-dashed border-slate-400" />
      {[
        ["Bills", s.bills],
        ["Returns", s.returnBills],
        ["Items sold", s.qty],
        ["Taxable", rs(s.net)],
        ["Tax", rs(s.tax)],
        ["Net takings", rs(s.total)],
      ].map(([l, v]) => (
        <div key={String(l)} className="flex justify-between">
          <span>{l}</span>
          <span>{v}</span>
        </div>
      ))}
      <div className="my-2 border-t border-dashed border-slate-400" />
      {(closing.payments ?? []).map((p: Rec) => (
        <div key={p.mode} className="mb-1">
          <p className="font-semibold">{p.mode}</p>
          <div className="flex justify-between">
            <span>Expected</span>
            <span>{rs(p.expected)}</span>
          </div>
          <div className="flex justify-between">
            <span>Counted</span>
            <span>{rs(p.counted)}</span>
          </div>
          {!!p.difference && (
            <div className="flex justify-between font-semibold">
              <span>Difference</span>
              <span>{rs(p.difference)}</span>
            </div>
          )}
        </div>
      ))}
      <div className="my-2 border-t border-dashed border-slate-400" />
      <p className="font-semibold">Top items</p>
      {s.topItems.map((t) => (
        <div key={t.name} className="flex justify-between gap-2">
          <span className="truncate">
            {t.name} ×{t.qty}
          </span>
          <span>{rs(t.amount)}</span>
        </div>
      ))}
    </div>
  );
}

export function ZReportModal({ d, closing, onDone }: { d: ErpData; closing: Rec; onDone: () => void }) {
  return (
    <Modal open onClose={onDone} title="Shift closed">
      <div className="max-h-[55vh] overflow-y-auto rounded-lg bg-slate-900/[0.035] p-3">
        <ZReport d={d} closing={closing} />
      </div>
      <div className="mt-4 flex gap-2">
        <button className="btn-ghost flex-1" onClick={printReceipt}>
          <Printer size={16} /> Print Z report
        </button>
        <button className="btn-primary flex-1" onClick={onDone}>
          Done
        </button>
      </div>
    </Modal>
  );
}
