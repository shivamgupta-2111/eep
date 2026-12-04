"use client";

import { pointsLabel } from "@/lib/erp/loyalty";
import type { ErpData } from "@/lib/types";
import type { Rec } from "@/lib/erp/types";
import { getRec } from "@/lib/erp/ledger";

export const rs = (n: number) =>
  "$" + (Number(n) || 0).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** prints only the receipt (or Z report) block, sized for an 80mm printer */
export function printReceipt() {
  document.documentElement.classList.add("print-receipt");
  const done = () => {
    document.documentElement.classList.remove("print-receipt");
    window.removeEventListener("afterprint", done);
  };
  window.addEventListener("afterprint", done);
  window.print();
  setTimeout(done, 1500);
}

const Line = ({ l, r, bold }: { l: React.ReactNode; r: React.ReactNode; bold?: boolean }) => (
  <div className={`flex justify-between gap-3 ${bold ? "font-semibold" : ""}`}>
    <span>{l}</span>
    <span className="tabular-nums">{r}</span>
  </div>
);

export default function Receipt({ d, bill }: { d: ErpData; bill: Rec }) {
  const prof = getRec(d, "pos-profile", bill.posProfile);
  const sign = bill.isReturn ? -1 : 1;
  const when = new Date(`${bill.postingDate}T${bill.postingTime || "00:00"}`);
  const P = pointsLabel(d);
  return (
    <div
      id="pos-receipt"
      className="mx-auto w-full max-w-[320px] bg-white font-mono text-[12px] leading-5 text-slate-900"
    >
      <div className="text-center">
        <p className="text-sm font-bold">{d.settings.firmName}</p>
        <p>{prof?.name}</p>
        <p className="mt-1 font-semibold">{bill.isReturn ? "CREDIT NOTE / RETURN" : "TAX INVOICE"}</p>
      </div>
      <div className="my-2 border-t border-dashed border-slate-400" />
      <Line l={`Bill: ${bill.name}`} r={when.toLocaleDateString("en-CA")} />
      <Line l={`Cashier: ${bill.cashier}`} r={bill.postingTime} />
      <p>Customer: {bill.customer}</p>
      {bill.isReturn && <p>Against: {bill.returnAgainst}</p>}
      <div className="my-2 border-t border-dashed border-slate-400" />
      {(bill.rows ?? []).map((r, i) => (
        <div key={i} className="mb-1">
          <p className="truncate">{r.itemName}</p>
          <Line
            l={
              <span className="text-slate-600">
                {r.qty} × {rs(r.rate)}
                {r.discountPct ? ` -${r.discountPct}%` : ""}
                {r.gstRate ? ` · ${r.gstRate}%` : ""}
              </span>
            }
            r={rs(sign * r.amount)}
          />
        </div>
      ))}
      <div className="my-2 border-t border-dashed border-slate-400" />
      <Line l={`Items ${bill.totalQty}`} r={rs(sign * bill.grossTotal)} />
      {bill.discountAmount > 0 && <Line l="Discount" r={"-" + rs(bill.discountAmount)} />}
      <Line l="Taxable value" r={rs(sign * bill.netTotal)} />
      {(bill.taxes ?? []).map((t: Rec, i: number) => (
        <Line key={i} l={t.description} r={rs(sign * t.amount)} />
      ))}
      {!!bill.roundingAdjustment && <Line l="Round off" r={rs(sign * bill.roundingAdjustment)} />}
      <div className="my-1 border-t border-slate-400" />
      <div className="text-[14px]">
        <Line l={bill.isReturn ? "REFUND" : "TOTAL"} r={rs(bill.roundedTotal)} bold />
      </div>
      <div className="my-1 border-t border-slate-400" />
      {(bill.payments ?? []).map((p: Rec, i: number) => (
        <Line
          key={i}
          l={`${p.mode === "Points" ? P : p.mode}${p.reference ? ` (${p.reference})` : ""}`}
          r={rs(p.amount)}
        />
      ))}
      {bill.changeAmount > 0 && <Line l="Change" r={rs(bill.changeAmount)} />}
      {bill.outstandingAmount > 0 && <Line l="On account" r={rs(bill.outstandingAmount)} bold />}
      {bill.loyaltyMember && (
        <>
          <div className="my-2 border-t border-dashed border-slate-400" />
          <Line l={`Rewards: ${bill.loyaltyMemberName ?? "Member"}`} r="" />
          {!!bill.pointsRedeemed && <Line l={`${P} used`} r={`-${bill.pointsRedeemed}`} />}
          <Line
            l={bill.isReturn ? `${P} taken back` : `${P} earned`}
            r={`${bill.pointsEarned > 0 ? "+" : ""}${bill.pointsEarned ?? 0}`}
          />
          {bill.pointsBalance !== undefined && (
            <Line l={`${P} balance`} r={String(bill.pointsBalance)} bold />
          )}
        </>
      )}
      <div className="my-2 border-t border-dashed border-slate-400" />
      <p className="text-center text-[11px] text-slate-600">Prices include tax. Thank you for your business.</p>
    </div>
  );
}
