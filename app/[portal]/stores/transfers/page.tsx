"use client";

import Link from "next/link";
import { useState } from "react";
import { PackagePlus } from "lucide-react";
import { useStore } from "@/lib/store";
import { isOpen, storeOfUser, transfers } from "@/lib/erp/stores";
import { PageHeader, TabButtons } from "@/components/ui";
import { TransferCard } from "@/components/stores/bits";

type Tab = "open" | "done" | "all";

export default function Deliveries() {
  const { data, user } = useStore();
  const [tab, setTab] = useState<Tab>("open");
  const base = `/${user!.role}`;
  const mine = user!.role === "store" ? storeOfUser(data, user!) : undefined;
  const list = transfers(data)
    .filter((t) => t.docstatus === 1 && (!mine || t.store === mine.name))
    .sort((a, b) => (b.requestedAt ?? "").localeCompare(a.requestedAt ?? ""));
  const arriving = list.filter((t) => t.stage === "In transit");
  const moving = list.filter((t) => isOpen(t) && t.stage !== "In transit");
  const done = list.filter((t) => !isOpen(t));
  const shown = tab === "open" ? moving : tab === "done" ? done : list;

  return (
    <div className="space-y-5">
      <PageHeader
        title={mine ? "Deliveries" : "Store transfers"}
        subtitle={
          mine
            ? `Everything coming from the warehouse to ${mine.storeName}.`
            : "Every transfer to every store."
        }
        actions={
          <Link href={`${base}/stores/new`} className="btn-primary">
            <PackagePlus size={16} /> {mine ? "Request stock" : "Send stock"}
          </Link>
        }
      />

      {arriving.length > 0 && (
        <div className="rounded-2xl bg-gradient-to-r from-violet-500/10 to-indigo-500/5 p-4">
          <h2 className="font-semibold">On the way ({arriving.length})</h2>
          <p className="mb-3 text-xs text-slate-500">
            {mine
              ? "When the vehicle arrives, open it and count what came in."
              : "Waiting for the store to receive."}
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {arriving.map((t) => (
              <TransferCard key={t.id} t={t} href={`${base}/stores/transfer/${t.id}`} showStore={!mine} />
            ))}
          </div>
        </div>
      )}

      <TabButtons
        tabs={[
          { id: "open" as Tab, label: "In progress", count: moving.length },
          { id: "done" as Tab, label: "Delivered & closed", count: done.length },
          { id: "all" as Tab, label: "All", count: list.length },
        ]}
        active={tab}
        onChange={setTab}
      />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((t) => (
          <div key={t.id}>
            <TransferCard t={t} href={`${base}/stores/transfer/${t.id}`} showStore={!mine} />
            <p className="mt-1 px-1 text-[11px] text-slate-500">
              {t.stage} · asked {t.postingDate}
              {t.requestedBy ? ` by ${t.requestedBy}` : ""}
            </p>
          </div>
        ))}
        {!shown.length && <p className="text-sm text-slate-500">Nothing here.</p>}
      </div>
    </div>
  );
}
