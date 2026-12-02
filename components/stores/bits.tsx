"use client";
import { isoDate } from "@/lib/utils";

import Link from "next/link";
import { Check, ClipboardCheck, PackageCheck, Send, Truck, X } from "lucide-react";
import type { Rec, Row } from "@/lib/erp/types";
import { STAGES, stageIndex } from "@/lib/erp/stores";
import { fmtDateTime } from "@/lib/utils";
import { Badge } from "@/components/ui";

export const STAGE_ICON = [Send, ClipboardCheck, PackageCheck, Truck, Check];
export const STAGE_HINT: Record<string, string> = {
  Requested: "Waiting for the admin to approve",
  Approved: "Waiting for the warehouse to pick and pack",
  Packed: "Packed, waiting for a vehicle",
  "In transit": "On the road to the store",
  Received: "Delivered and checked",
  "Received with issues": "Delivered, some items short or damaged",
  Rejected: "Not approved",
  Cancelled: "Cancelled",
};

export const stageTone = (stage: string): "good" | "warn" | "danger" | "info" | "muted" =>
  stage === "Received"
    ? "good"
    : stage === "Received with issues"
      ? "danger"
      : stage === "Requested"
        ? "warn"
        : stage === "Rejected" || stage === "Cancelled"
          ? "muted"
          : "info";

export const StageBadge = ({ stage }: { stage: string }) => <Badge tone={stageTone(stage)}>{stage}</Badge>;

/** "3h", "2d" since a timestamp */
export function age(iso?: string, now = Date.now()) {
  if (!iso) return "";
  const h = (now - new Date(iso).getTime()) / 36e5;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))}m`;
  if (h < 48) return `${Math.round(h)}h`;
  return `${Math.round(h / 24)}d`;
}

const stepTime = (t: Rec, i: number) =>
  [t.requestedAt, t.approvedAt, t.packedAt, t.dispatchedAt, t.receivedAt][i] as string | undefined;
const stepBy = (t: Rec, i: number) =>
  [t.requestedBy, t.approvedBy, t.packedBy, t.dispatchedBy, t.receivedBy][i] as string | undefined;

/** the five steps across the top of a transfer */
export function Stepper({ t }: { t: Rec }) {
  const at = stageIndex(t.stage);
  const dead = t.stage === "Rejected" || t.stage === "Cancelled";
  return (
    <ol className="grid grid-cols-5 gap-1">
      {STAGES.map((s, i) => {
        const done = !dead && i <= at;
        const current = !dead && i === at + 1;
        const Icon = STAGE_ICON[i];
        const issue = i === 4 && t.stage === "Received with issues";
        return (
          <li key={s} className="relative flex flex-col items-center text-center">
            {i > 0 && (
              <span
                className={`absolute right-1/2 top-4 h-0.5 w-full -translate-y-1/2 ${done ? "bg-emerald-500" : "bg-slate-200"}`}
                aria-hidden
              />
            )}
            <span
              className={`relative z-[1] grid h-8 w-8 place-items-center rounded-full ring-4 ring-white ${
                issue
                  ? "bg-red-600 text-white"
                  : done
                    ? "bg-emerald-600 text-white"
                    : current
                      ? "bg-white text-slate-900 ring-2 ring-slate-900"
                      : "bg-slate-100 text-slate-400"
              }`}
            >
              {dead && i === 1 ? <X size={16} /> : <Icon size={15} />}
            </span>
            <span
              className={`mt-1.5 text-[11px] font-semibold leading-tight sm:text-xs ${done || current ? "text-slate-900" : "text-slate-400"}`}
            >
              {i === 4 && issue ? "Received*" : s}
            </span>
            {done && stepTime(t, i) && (
              <span className="mt-0.5 hidden text-[11px] leading-tight text-slate-500 sm:block">
                {fmtDateTime(stepTime(t, i)!)}
                <br />
                {stepBy(t, i)}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** compact card used on the pipeline board and lists */
export function TransferCard({ t, href, showStore = true }: { t: Rec; href: string; showStore?: boolean }) {
  const qty = (t.rows ?? []).reduce(
    (s: number, r: Row) => s + Number(r.pickedQty ?? r.approvedQty ?? r.requestedQty ?? 0),
    0,
  );
  const since = [t.requestedAt, t.approvedAt, t.packedAt, t.dispatchedAt, t.receivedAt][
    Math.max(0, stageIndex(t.stage))
  ];
  const late = t.stage === "In transit" && t.eta && t.eta < isoDate();
  return (
    <Link
      href={href}
      className="block rounded-xl bg-white p-3 shadow-[0_1px_3px_rgba(15,23,42,0.06)] transition hover:shadow-md"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="whitespace-nowrap text-sm font-semibold">{t.name}</span>
        <span className="flex items-center gap-1.5">
          {t.priority === "Urgent" && <Badge tone="danger">Urgent</Badge>}
          <span className="text-[11px] text-slate-400" title="Time in this stage">
            {age(since)}
          </span>
        </span>
      </div>
      {showStore && <p className="mt-0.5 truncate text-sm text-slate-700">{t.storeName}</p>}
      <p className="mt-1 text-xs text-slate-500">
        {t.rows?.length ?? 0} items · {qty.toLocaleString("en-CA")} units · $
        {Math.round(t.totalValue ?? 0).toLocaleString("en-CA")}
      </p>
      {t.stage === "In transit" && (
        <p className={`mt-1 text-xs ${late ? "font-medium text-red-700" : "text-slate-500"}`}>
          {t.vehicleNo} · ETA {t.eta}
          {late ? " · late" : ""}
        </p>
      )}
      {(t.stage === "Received with issues" || t.stage === "Rejected") && (
        <div className="mt-1.5">
          <StageBadge stage={t.stage} />
        </div>
      )}
    </Link>
  );
}
