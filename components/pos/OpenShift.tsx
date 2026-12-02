"use client";

import Link from "next/link";
import { useState } from "react";
import { Lightbulb, LogIn, ShoppingBasket, Store } from "lucide-react";
import { useStore } from "@/lib/store";
import { openShift, profilesFor } from "@/lib/erp/pos";
import { recs } from "@/lib/erp/ledger";
import { SECTION_META, fmtDateTime } from "@/lib/utils";
import { Badge } from "@/components/ui";
import { rs } from "./Receipt";

export default function OpenShift() {
  const { data, user, run } = useStore();
  const profiles = profilesFor(data, user!);
  const [pick, setPick] = useState(profiles[0]?.name ?? "");
  const prof = profiles.find((p) => p.name === pick);
  const [amounts, setAmounts] = useState<Record<string, string>>({ Cash: "2000" });
  const [err, setErr] = useState<string | null>(null);
  const base = `/${user!.role}`;

  const recent = recs(data, "pos-opening-entry")
    .filter(
      (x) => x.docstatus === 1 && (user!.role === "admin" || profiles.some((p) => p.name === x.posProfile)),
    )
    .sort((a, b) => (b.periodStart ?? "").localeCompare(a.periodStart ?? ""))
    .slice(0, 6);

  const go = () => {
    if (!prof) return;
    const e = run((d) =>
      openShift(
        d,
        user!,
        prof.name,
        prof.payments.map((p: { mode: string }) => ({
          mode: p.mode,
          openingAmount: Number(amounts[p.mode]) || 0,
        })),
      ),
    );
    setErr(e);
  };

  if (!profiles.length)
    return (
      <div className="card mx-auto max-w-md p-8 text-center">
        <p className="font-semibold">No counter for you</p>
        <p className="mt-1 text-sm text-slate-500">
          There's no POS counter set up for you yet. Ask an admin to add one.
        </p>
      </div>
    );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="card p-5 sm:p-6">
        <h2 className="text-lg font-semibold">Open your shift</h2>
        <p className="mt-1 text-sm text-slate-500">
          Pick your counter and count the cash in the drawer. Every bill you ring up goes against this shift
          until you close it.
        </p>

        <p className="label mt-5">Counter</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {profiles.map((p) => {
            const meta = SECTION_META[p.section as "grocery" | "bright-idea"] ?? {
              color: "#f4a979",
              label: "Store · all sections",
            };
            const Icon = p.section === "grocery" ? ShoppingBasket : p.section === "all" ? Store : Lightbulb;
            const on = p.name === pick;
            return (
              <button
                key={p.id}
                onClick={() => setPick(p.name)}
                className={`flex items-center gap-3 rounded-xl border p-4 text-left transition ${
                  on ? "border-ink-900 ring-2 ring-slate-200" : "border-slate-200 hover:border-slate-300"
                }`}
              >
                <span
                  className="grid h-10 w-10 place-items-center rounded-lg text-white"
                  style={{ background: meta.color }}
                >
                  <Icon size={20} />
                </span>
                <span className="min-w-0">
                  <span className="block font-medium">{p.name}</span>
                  <span className="block text-xs text-slate-500">
                    {meta.label} · {p.payments.map((x: { mode: string }) => x.mode).join(", ")}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {prof && (
          <>
            <p className="label mt-5">Opening balance</p>
            <div className="grid gap-3 sm:grid-cols-3">
              {prof.payments.map((p: { mode: string }) => (
                <label key={p.mode} className="block">
                  <span className="mb-1 block text-xs text-slate-500">{p.mode}</span>
                  <input
                    className="input tabular-nums"
                    inputMode="decimal"
                    value={amounts[p.mode] ?? ""}
                    placeholder="0"
                    onChange={(e) => setAmounts((a) => ({ ...a, [p.mode]: e.target.value }))}
                  />
                </label>
              ))}
            </div>
          </>
        )}
        {err && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
        <button className="btn-primary mt-6 w-full py-3 text-base sm:w-auto" onClick={go} disabled={!prof}>
          <LogIn size={18} /> Open shift
        </button>
      </div>

      <div className="card p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-semibold">Recent shifts</h3>
          {user!.role !== "store" && (
            <Link
              href={`${base}/app/pos-opening-entry`}
              className="text-xs font-medium text-sky-700 hover:underline"
            >
              All
            </Link>
          )}
        </div>
        <ul className="divide-y divide-slate-100">
          {recent.map((s) => {
            const bills = recs(data, "pos-invoice").filter(
              (x) => x.openingEntry === s.name && x.docstatus === 1,
            );
            const total = bills.reduce((t, b) => t + (b.isReturn ? -1 : 1) * b.roundedTotal, 0);
            return (
              <li key={s.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{s.cashier}</span>
                  <span className="block text-xs text-slate-500">
                    {s.posProfile} · {s.periodStart ? fmtDateTime(s.periodStart) : s.postingDate}
                  </span>
                </span>
                <span className="text-right">
                  <span className="block tabular-nums">{rs(total)}</span>
                  <Badge tone={s.status === "Open" ? "good" : "muted"}>{s.status}</Badge>
                </span>
              </li>
            );
          })}
          {!recent.length && <li className="py-3 text-sm text-slate-500">No shifts yet.</li>}
        </ul>
      </div>
    </div>
  );
}
