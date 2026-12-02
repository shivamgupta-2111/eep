// Credit control (udhaar): each customer has a limit and payment terms.
// A bill that would take them over the limit is stopped, and overdue bills can be chased on WhatsApp.

import type { ErpData } from "@/lib/types";
import { fmtMoney } from "@/lib/utils";
import { outstanding, recs, round2 } from "./ledger";
import type { Rec, Row } from "./types";

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const todayStr = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};

export interface CreditRow {
  customer: Rec;
  name: string;
  limit: number;
  due: number;
  available: number;
  overdue: number;
  oldestDays: number; // days the oldest unpaid bill is past its terms
  bills: { voucherNo: string; date: string; outstanding: number; daysLate: number }[];
  status: "Over limit" | "Near limit" | "Overdue" | "OK" | "No limit";
}

export function creditRows(d: ErpData, asOf = todayStr()): CreditRow[] {
  const open = outstanding(d, "Customer").filter((r) => r.outstanding > 0.5);
  return recs(d, "customer").map((c) => {
    const terms = Number(c.paymentTermsDays ?? 30);
    const bills = open
      .filter((b) => b.party === c.name)
      .map((b) => ({
        voucherNo: b.voucherNo,
        date: b.date,
        outstanding: b.outstanding,
        daysLate: Math.max(0, daysBetween(b.date, asOf) - terms),
      }))
      .sort((a, b) => a.date.localeCompare(b.date));
    const due = round2(bills.reduce((s, b) => s + b.outstanding, 0));
    const overdue = round2(bills.filter((b) => b.daysLate > 0).reduce((s, b) => s + b.outstanding, 0));
    const limit = Number(c.creditLimit ?? 0);
    const status: CreditRow["status"] =
      limit > 0 && due > limit
        ? "Over limit"
        : limit > 0 && due >= limit * 0.8
          ? "Near limit"
          : overdue > 0
            ? "Overdue"
            : limit > 0
              ? "OK"
              : "No limit";
    return {
      customer: c,
      name: c.name,
      limit,
      due,
      available: limit > 0 ? round2(limit - due) : Infinity,
      overdue,
      oldestDays: bills.reduce((m, b) => Math.max(m, b.daysLate), 0),
      bills,
      status,
    };
  });
}

export function creditOf(d: ErpData, customer: string) {
  return creditRows(d).find((r) => r.name === customer);
}

/**
 * Would this bill take the customer over their limit? Returns a message to show, or null if fine.
 * A limit of 0 means "no credit limit set".
 */
export function creditBlock(d: ErpData, customer: string, billAmount: number): string | null {
  const c = creditOf(d, customer);
  if (!c || c.limit <= 0) return null;
  if (c.due + billAmount <= c.limit) return null;
  const fmt = (n: number) => fmtMoney(n);
  return `${customer} is over their credit limit: ${fmt(c.due)} already due + this bill ${fmt(billAmount)} is more than the ${fmt(c.limit)} limit. Take a payment first, or raise their limit on the customer page (Credit control).`;
}

/** a ready-to-send WhatsApp reminder (opens WhatsApp with the text filled in) */
export function reminderLink(r: CreditRow, firm: string) {
  const fmt = (n: number) => fmtMoney(n);
  const lines = r.bills
    .slice(0, 6)
    .map(
      (b) =>
        `• ${b.voucherNo} (${b.date}): ${fmt(b.outstanding)}${b.daysLate ? `, ${b.daysLate} days late` : ""}`,
    );
  const text = [
    `Namaste ${r.name},`,
    `This is a friendly reminder from ${firm}. ${fmt(r.due)} is due on your account:`,
    ...lines,
    `Please arrange the payment at the earliest. Thank you!`,
  ].join("\n");
  return waLink(String(r.customer.phone ?? ""), text);
}

/** wa.me link; phone is cleaned to digits with India's 91 in front */
export function waLink(phone: string, text: string) {
  let p = phone.replace(/\D/g, "");
  if (p.length === 10) p = "91" + p;
  return `https://wa.me/${p}?text=${encodeURIComponent(text)}`;
}

/** a bill as a WhatsApp message: items, total and how it was paid */
export function billText(firm: string, bill: Rec, pointsName = "Maple Points") {
  const fmt = (n: number) => "$" + Number(n ?? 0).toLocaleString("en-CA", { maximumFractionDigits: 2 });
  const rows = (bill.rows ?? []).map(
    (r: Row) =>
      `• ${r.itemName ?? r.itemCode} × ${r.qty}${r.discountPct ? ` (-${+Number(r.discountPct).toFixed(1)}%)` : ""} = ${fmt(r.netAmount ?? r.amount)}`,
  );
  const paid = (bill.payments ?? [])
    .map((p: Row) => `${p.mode === "Points" ? pointsName : p.mode} ${fmt(p.amount)}`)
    .join(", ");
  const total = bill.roundedTotal || bill.grandTotal;
  return [
    `*${firm}*`,
    `${bill.isReturn ? "Refund" : "Bill"} ${bill.name} · ${bill.postingDate}`,
    "",
    ...rows,
    "",
    bill.discountAmount ? `Discount: -${fmt(bill.discountAmount)}` : "",
    `*Total: ${fmt(total)}*`,
    paid ? `Paid: ${paid}` : bill.outstandingAmount ? `Due: ${fmt(bill.outstandingAmount)}` : "",
    bill.loyaltyMember && !bill.isReturn
      ? `${pointsName}: +${bill.pointsEarned ?? 0} earned${bill.pointsRedeemed ? `, ${bill.pointsRedeemed} used` : ""} · balance ${bill.pointsBalance ?? "—"}`
      : "",
    "",
    "Thank you for shopping with us!",
  ]
    .filter((x, i, a) => x !== "" || a[i - 1] !== "")
    .join("\n");
}
