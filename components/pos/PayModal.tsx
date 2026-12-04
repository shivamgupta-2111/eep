"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Banknote, CreditCard, Gift, Smartphone, Wallet } from "lucide-react";
import type { Rec } from "@/lib/erp/types";
import type { Payment } from "@/lib/erp/pos";
import { Modal } from "@/components/ui";
import { rs } from "./Receipt";

const ICON: Record<string, React.ElementType> = {
  Cash: Banknote,
  Debit: Smartphone,
  Card: CreditCard,
  Points: Gift,
};

/** notes a customer is likely to hand over */
function quickCash(total: number) {
  const out = new Set<number>([total]);
  for (const step of [5, 10, 20, 50, 100]) {
    const v = Math.ceil(total / step) * step;
    if (v > total) out.add(v);
  }
  return [...out].sort((a, b) => a - b).slice(0, 5);
}

export default function PayModal({
  open,
  onClose,
  total,
  modes,
  isReturn,
  allowCredit,
  onPay,
  error,
  points,
}: {
  open: boolean;
  onClose: () => void;
  total: number;
  modes: Rec[];
  isReturn?: boolean;
  allowCredit: boolean;
  onPay: (p: Payment[]) => void;
  error: string | null;
  /** the loyalty member's points that can go towards this bill */
  points?: {
    points: number;
    value: number;
    balance: number;
    reason: string;
    pointValue: number;
    name: string;
  };
}) {
  const baseModes = modes;
  modes = points
    ? [...baseModes, { id: "points", name: "Points", mode: "Points", account: "loyalty-rewards" } as Rec]
    : baseModes;
  const def = modes.find((m) => m.isDefault)?.mode ?? modes[0]?.mode ?? "Cash";
  const [amt, setAmt] = useState<Record<string, string>>({});
  const [ref, setRef] = useState<Record<string, string>>({});
  const [active, setActive] = useState(def);
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setAmt({ [def]: String(total) });
      setRef({});
      setActive(def);
      setTimeout(() => first.current?.select(), 50);
    }
  }, [open, total, def]);

  const paid = useMemo(() => Object.values(amt).reduce((s, v) => s + (Number(v) || 0), 0), [amt]);
  const cash = Number(amt.Cash) || 0;
  const over = Math.max(0, paid - total);
  const change = Math.min(over, cash);
  const due = Math.max(0, Math.round((total - paid) * 100) / 100);
  const badOver = over - change > 0.001;
  const ptsAmt = Number(amt.Points) || 0;
  const badPoints = !!points && ptsAmt > points.value + 0.001;
  const ok = !badOver && !badPoints && (due === 0 || (allowCredit && !isReturn));

  const setMode = (m: string, v: string) => setAmt((a) => ({ ...a, [m]: v }));
  const rest = (m: string) => {
    const others = Object.entries(amt).reduce((s, [k, v]) => (k === m ? s : s + (Number(v) || 0)), 0);
    let v = Math.max(0, Math.round((total - others) * 100) / 100);
    if (m === "Points" && points) v = Math.min(v, points.value);
    setMode(m, String(v));
    setActive(m);
  };

  const pay = () => {
    if (!ok) return;
    onPay(
      modes
        .map((m) => ({
          mode: m.mode,
          account: m.account,
          amount: Number(amt[m.mode]) || 0,
          reference:
            m.mode === "Points" && points
              ? `${Math.ceil(Math.round(((Number(amt.Points) || 0) / points.pointValue) * 100) / 100 - 1e-9)} pts`
              : ref[m.mode] || undefined,
        }))
        .filter((p) => p.amount > 0),
    );
  };

  return (
    <Modal open={open} onClose={onClose} title={isReturn ? "Refund" : "Take payment"} size="lg">
      <div
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            pay();
          }
        }}
      >
        <div className="on-dark rounded-xl bg-ink-900 px-5 py-4 text-white">
          <p className="text-xs uppercase tracking-wider text-slate-300">
            {isReturn ? "Refund due" : "Amount due"}
          </p>
          <p className="text-3xl font-semibold tabular-nums">{rs(total)}</p>
        </div>

        <div className="mt-4 grid gap-3">
          {modes.map((m, i) => {
            const Icon = ICON[m.mode] ?? Wallet;
            const on = active === m.mode;
            return (
              <div
                key={m.mode}
                className={`rounded-xl border p-3 transition ${on ? "border-ink-900 ring-2 ring-slate-100" : "border-slate-200"}`}
                onClick={() => setActive(m.mode)}
              >
                <div className="flex flex-wrap items-center gap-3">
                  <span className="flex w-24 items-center gap-2 font-medium">
                    <Icon size={18} className="text-slate-500" />{" "}
                    {m.mode === "Points" && points ? points.name : m.mode}
                  </span>
                  <input
                    ref={i === modes.findIndex((x) => x.mode === def) ? first : undefined}
                    aria-label={`${m.mode} amount`}
                    className="input min-w-0 flex-1 text-right text-lg tabular-nums"
                    inputMode="decimal"
                    value={amt[m.mode] ?? ""}
                    disabled={m.mode === "Points" && !!points && points.value <= 0}
                    placeholder="0"
                    onFocus={() => setActive(m.mode)}
                    onChange={(e) => setMode(m.mode, e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn-ghost px-2.5 py-1.5 text-xs"
                    onClick={() => rest(m.mode)}
                  >
                    {due > 0 || !(Number(amt[m.mode]) > 0) ? "Rest here" : "Exact"}
                  </button>
                </div>
                {m.mode === "Points" && points && (
                  <p
                    className={`mt-2 text-xs ${badPoints || points.reason ? "text-rose-600" : "text-slate-500"}`}
                  >
                    {points.reason
                      ? points.reason
                      : `Up to ${rs(points.value)} (${points.points.toLocaleString("en-CA")}) · balance ${points.balance.toLocaleString("en-CA")} ${points.name}`}
                    {ptsAmt > 0 &&
                      !badPoints &&
                      ` · uses ${Math.ceil(Math.round((ptsAmt / points.pointValue) * 100) / 100 - 1e-9).toLocaleString("en-CA")}`}
                  </p>
                )}
                {on && m.mode === "Cash" && !isReturn && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {quickCash(total).map((v) => (
                      <button
                        key={v}
                        type="button"
                        className="rounded-lg bg-slate-100 px-3 py-1.5 text-sm font-medium tabular-nums hover:bg-slate-200"
                        onClick={() => {
                          const others = paid - cash;
                          setMode("Cash", String(Math.max(0, v - others)));
                        }}
                      >
                        ${v.toLocaleString("en-CA")}
                      </button>
                    ))}
                  </div>
                )}
                {on && m.mode !== "Cash" && m.mode !== "Points" && (Number(amt[m.mode]) || 0) > 0 && (
                  <input
                    className="input mt-2"
                    placeholder={
                      m.mode === "Debit" ? "Interac ref (optional)" : "Card last 4 / approval code (optional)"
                    }
                    value={ref[m.mode] ?? ""}
                    onChange={(e) => setRef((r) => ({ ...r, [m.mode]: e.target.value }))}
                  />
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-4 grid grid-cols-3 gap-3 text-center">
          <div className="rounded-lg bg-slate-50 p-2.5">
            <p className="text-xs text-slate-500">Paid</p>
            <p className="font-semibold tabular-nums">{rs(paid)}</p>
          </div>
          <div className={`rounded-lg p-2.5 ${due > 0 ? "bg-amber-50" : "bg-slate-50"}`}>
            <p className="text-xs text-slate-500">
              {allowCredit && !isReturn && due > 0 ? "On account" : "Still due"}
            </p>
            <p className="font-semibold tabular-nums">{rs(due)}</p>
          </div>
          <div className={`rounded-lg p-2.5 ${change > 0 ? "bg-emerald-50" : "bg-slate-50"}`}>
            <p className="text-xs text-slate-500">Change</p>
            <p className="font-semibold tabular-nums text-emerald-700">{rs(change)}</p>
          </div>
        </div>
        {badOver && (
          <p className="mt-3 text-sm text-red-700">Only cash can be more than the bill (to give change).</p>
        )}
        {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <button className="btn-primary mt-4 w-full py-3 text-base" disabled={!ok} onClick={pay}>
          {isReturn ? `Refund ${rs(total)}` : due > 0 ? `Complete · ${rs(due)} on account` : "Complete sale"}
        </button>
        <p className="mt-2 text-center text-xs text-slate-400">Enter to complete · Esc to go back</p>
      </div>
    </Modal>
  );
}
