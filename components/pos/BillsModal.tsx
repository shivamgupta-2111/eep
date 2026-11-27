"use client";

import { useState } from "react";
import { Pause, Printer, RotateCcw, Search, Trash2 } from "lucide-react";
import type { ErpData } from "@/lib/types";
import type { Rec } from "@/lib/erp/types";
import { DOCTYPES } from "@/lib/erp/doctypes";
import { recs } from "@/lib/erp/ledger";
import { heldBills, returnableLines } from "@/lib/erp/pos";
import { Badge, Modal, TabButtons } from "@/components/ui";
import { rs } from "./Receipt";

type Tab = "shift" | "held" | "find";

export default function BillsModal({
  open,
  onClose,
  d,
  shift,
  startTab = "shift",
  onReprint,
  onReturn,
  onResume,
  onDropHeld,
}: {
  open: boolean;
  onClose: () => void;
  d: ErpData;
  shift: Rec;
  startTab?: Tab;
  onReprint: (name: string) => void;
  onReturn: (name: string) => void;
  onResume: (r: Rec) => void;
  onDropHeld: (id: string) => void;
}) {
  const [tab, setTab] = useState<Tab>(startTab);
  const [q, setQ] = useState("");
  const [lastOpen, setLastOpen] = useState(false);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setTab(startTab);
      setQ("");
    }
  }
  const dt = DOCTYPES["pos-invoice"];
  const mine = recs(d, "pos-invoice")
    .filter((x) => x.openingEntry === shift.name && x.docstatus === 1)
    .sort((a, b) => b.name.localeCompare(a.name));
  const held = heldBills(d, shift);
  const found = q.trim()
    ? recs(d, "pos-invoice")
        .filter(
          (x) =>
            x.docstatus === 1 &&
            !x.isReturn &&
            (x.name.toLowerCase().includes(q.trim().toLowerCase()) ||
              x.customer.toLowerCase().includes(q.trim().toLowerCase())),
        )
        .slice(0, 20)
    : [];

  const row = (b: Rec) => {
    const st = dt.status!(d, b);
    const canReturn = !b.isReturn && returnableLines(d, b.name).length > 0;
    return (
      <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-medium">
            {b.name} <Badge tone={st.tone}>{st.label}</Badge>
          </p>
          <p className="truncate text-xs text-slate-500">
            {b.postingDate} {b.postingTime} · {b.customer} · {b.rows?.length} item(s)
            {b.isReturn ? ` · against ${b.returnAgainst}` : ""}
          </p>
        </div>
        <p className={`w-24 text-right font-semibold tabular-nums ${b.isReturn ? "text-red-700" : ""}`}>
          {b.isReturn ? "-" : ""}
          {rs(b.roundedTotal)}
        </p>
        <div className="flex gap-1.5">
          <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => onReprint(b.name)}>
            <Printer size={14} /> Receipt
          </button>
          {canReturn && (
            <button className="btn-ghost px-2.5 py-1.5 text-xs text-red-700" onClick={() => onReturn(b.name)}>
              <RotateCcw size={14} /> Return
            </button>
          )}
        </div>
      </li>
    );
  };

  return (
    <Modal open={open} onClose={onClose} title="Bills" size="xl">
      <TabButtons
        tabs={[
          { id: "shift" as Tab, label: "This shift", count: mine.length },
          { id: "held" as Tab, label: "On hold", count: held.length },
          { id: "find" as Tab, label: "Find a bill" },
        ]}
        active={tab}
        onChange={setTab}
      />
      <div className="mt-3 max-h-[60vh] overflow-y-auto">
        {tab === "shift" && (
          <ul className="divide-y divide-slate-100">
            {mine.map(row)}
            {!mine.length && (
              <p className="py-6 text-center text-sm text-slate-500">No bills yet this shift.</p>
            )}
          </ul>
        )}
        {tab === "held" && (
          <ul className="divide-y divide-slate-100">
            {held.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {h.customer} <span className="text-xs font-normal text-slate-500">{h.name}</span>
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    {h.rows?.map((r) => `${r.itemName} ×${r.qty}`).join(", ")}
                    {h.remarks ? ` · “${h.remarks}”` : ""}
                  </p>
                </div>
                <p className="font-semibold tabular-nums">{rs(h.roundedTotal)}</p>
                <button className="btn-primary px-3 py-1.5 text-xs" onClick={() => onResume(h)}>
                  <Pause size={14} /> Resume
                </button>
                <button
                  className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  aria-label="Discard held bill"
                  onClick={() => onDropHeld(h.id)}
                >
                  <Trash2 size={16} />
                </button>
              </li>
            ))}
            {!held.length && <p className="py-6 text-center text-sm text-slate-500">Nothing on hold.</p>}
          </ul>
        )}
        {tab === "find" && (
          <>
            <div className="relative">
              <Search size={16} className="absolute left-3 top-2.5 text-slate-400" />
              <input
                autoFocus
                className="input pl-9"
                placeholder="Bill number (e.g. POS-0042) or customer"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <ul className="mt-2 divide-y divide-slate-100">
              {found.map(row)}
              {q && !found.length && (
                <p className="py-6 text-center text-sm text-slate-500">No bill matches.</p>
              )}
            </ul>
          </>
        )}
      </div>
    </Modal>
  );
}
