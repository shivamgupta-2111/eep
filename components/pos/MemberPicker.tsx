"use client";

import { useMemo, useState } from "react";
import { Gift, Plus, Search, X } from "lucide-react";
import { useStore } from "@/lib/store";
import {
  findMembers,
  member,
  memberStats,
  phoneKey,
  pointsLabel,
  saveMember,
  TIER_TONE,
  loyaltySettings,
} from "@/lib/erp/loyalty";
import { Modal } from "@/components/ui";
import MemberForm, { blankMember } from "@/components/loyalty/MemberForm";
import { fmtMoney } from "@/lib/utils";

/** at the till: find the loyalty member by phone or name, or sign them up */
export default function MemberPicker({
  value,
  onChange,
  disabled,
  storeId,
}: {
  value?: string;
  onChange: (id: string | undefined) => void;
  disabled?: boolean;
  storeId?: string;
}) {
  const { data, user, run } = useStore();
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const hits = useMemo(() => findMembers(data, q), [data, q]);
  const m = member(data, value);
  if (!loyaltySettings(data).enabled) return null;

  if (m) {
    const st = memberStats(data, m.id);
    const s = loyaltySettings(data);
    return (
      <div className="mt-2 flex items-center gap-3 rounded-xl bg-gradient-to-r from-rose-50 via-violet-50 to-teal-50 px-3 py-2 ring-1 ring-violet-100">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-rose-400 via-violet-500 to-teal-400 text-xs font-bold text-white">
          {m.name
            .split(" ")
            .map((x) => x[0])
            .join("")
            .slice(0, 2)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 truncate text-sm font-semibold text-slate-900">
            {m.name}
            <span className={`badge ring-1 ${TIER_TONE[st.tier.name] ?? TIER_TONE.Silver}`}>
              {st.tier.name}
            </span>
          </p>
          <p className="truncate text-xs text-slate-500">
            {st.points.toLocaleString("en-CA")} {pointsLabel(data)} ({fmtMoney(st.points * s.pointValue)}) ·{" "}
            {m.phone}
          </p>
        </div>
        {!disabled && (
          <button
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-slate-700"
            aria-label="Remove member from the bill"
            onClick={() => onChange(undefined)}
          >
            <X size={16} />
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="relative mt-2">
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Gift
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-violet-400"
          />
          <input
            className="input pl-9"
            aria-label="Loyalty member"
            placeholder="Loyalty: phone or name"
            value={q}
            disabled={disabled}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && hits[0]) {
                e.preventDefault();
                onChange(hits[0].id);
                setQ("");
              }
            }}
          />
        </div>
        <button
          type="button"
          className="btn-ghost shrink-0 px-2.5"
          disabled={disabled}
          title="New loyalty member"
          aria-label="New loyalty member"
          onClick={() => {
            setErr(null);
            setAdding(true);
          }}
        >
          <Plus size={16} />
        </button>
      </div>
      {q.trim() && (
        <ul className="absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
          {hits.map((h) => (
            <li key={h.id}>
              <button
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-violet-50"
                onClick={() => {
                  onChange(h.id);
                  setQ("");
                }}
              >
                <Search size={14} className="text-slate-400" />
                <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{h.name}</span>
                <span className="text-xs text-slate-500">{h.phone}</span>
              </button>
            </li>
          ))}
          <li>
            <button
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-violet-700 hover:bg-violet-50"
              onClick={() => {
                setErr(null);
                setAdding(true);
              }}
            >
              <Plus size={14} />{" "}
              {hits.length ? "Someone else? Add a new member" : `No member found. Add "${q.trim()}"`}
            </button>
          </li>
        </ul>
      )}
      <Modal open={adding} onClose={() => setAdding(false)} title="New loyalty member">
        <MemberForm
          initial={phoneKey(q).length >= 3 ? blankMember(q.trim()) : { ...blankMember(), name: q.trim() }}
          saveLabel="Add and use on this bill"
          error={err}
          onCancel={() => setAdding(false)}
          onSave={(f) => {
            let id = "";
            const e = run((d) => {
              const r = saveMember(d, { ...f, storeId }, user!.name);
              if ("error" in r) return r.error;
              id = r.id;
            });
            if (e) return setErr(e);
            setAdding(false);
            setQ("");
            onChange(id);
          }}
        />
      </Modal>
    </div>
  );
}
