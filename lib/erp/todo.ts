// The admin's Action Centre: every job that's waiting, in one list, each with the button that does it.

import type { ErpData, User } from "../types";
import { isoDate } from "../utils";
import { creditRows } from "./credit";
import { getRec, item, legacyQty, recs } from "./ledger";
import { reorderRows } from "./reorder";
import { approve as approveTransfer, transfers } from "./stores";
import { receiveBack } from "./storeOps";
import { performAction, receivePO } from "../actions";
import { poValue } from "../perf";

export type TodoKind =
  | "approval"
  | "store-request"
  | "to-pack"
  | "to-dispatch"
  | "return"
  | "po-draft"
  | "po-receive"
  | "dues"
  | "buy";

export interface TodoItem {
  id: string; // the record id
  kind: TodoKind;
  title: string;
  sub: string;
  amount?: number;
  since?: string; // when it started waiting
  urgent?: boolean;
  href: string; // relative to the portal: where to open it
}

export const TODO_GROUPS: { kind: TodoKind; title: string; hint: string; bulk?: string; action: string }[] = [
  {
    kind: "approval",
    title: "Approvals from reps",
    hint: "Adjustments, write-offs and exports",
    bulk: "Approve selected",
    action: "Approve",
  },
  {
    kind: "store-request",
    title: "Store requests to approve",
    hint: "Approves what the warehouse has",
    bulk: "Approve selected",
    action: "Approve",
  },
  { kind: "to-pack", title: "To pick and pack", hint: "Approved, waiting in the warehouse", action: "Pack" },
  {
    kind: "to-dispatch",
    title: "Ready to dispatch",
    hint: "Packed, waiting for a vehicle",
    action: "Dispatch",
  },
  {
    kind: "return",
    title: "Coming back from stores",
    hint: "Receive into the warehouse",
    bulk: "Receive selected",
    action: "Receive",
  },
  {
    kind: "po-draft",
    title: "Purchase orders to send",
    hint: "Drafts not yet sent to the supplier",
    bulk: "Send selected",
    action: "Send",
  },
  {
    kind: "po-receive",
    title: "Deliveries to receive",
    hint: "Ordered from suppliers",
    bulk: "Receive in full",
    action: "Receive",
  },
  {
    kind: "buy",
    title: "Out of stock or short",
    hint: "Buy from suppliers",
    bulk: "Buy selected",
    action: "Buy",
  },
  { kind: "dues", title: "Overdue payments", hint: "Customers past their terms", action: "Remind" },
];

export function todoItems(d: ErpData): TodoItem[] {
  const out: TodoItem[] = [];
  const today = isoDate();
  for (const a of d.approvals.filter((x) => x.status === "pending"))
    out.push({
      id: a.id,
      kind: "approval",
      title: a.summary,
      sub: `${a.kind} · ${a.requestedBy}`,
      amount: a.value || undefined,
      since: a.at,
      href: "approvals",
    });
  for (const t of transfers(d).filter((x) => x.docstatus === 1)) {
    const base = {
      id: t.id as string,
      title: `${t.name} · ${t.storeName ?? t.store}`,
      sub: `${(t.rows ?? []).length} items · ${t.totalQty ?? ""} units`,
      amount: Number(t.totalValue ?? 0) || undefined,
      urgent: t.priority === "Urgent",
      href: `stores/transfer/${t.id}`,
    };
    if (t.stage === "Requested") out.push({ ...base, kind: "store-request", since: t.requestedAt });
    if (t.stage === "Approved") out.push({ ...base, kind: "to-pack", since: t.approvedAt });
    if (t.stage === "Packed") out.push({ ...base, kind: "to-dispatch", since: t.packedAt });
  }
  for (const r of recs(d, "store-return").filter((x) => x.stage === "On the way back"))
    out.push({
      id: r.id,
      kind: "return",
      title: `${r.name} · ${getRec(d, "store", r.store)?.storeName ?? r.store ?? ""}`,
      sub: r.reason ?? "",
      amount: Number(r.totalValue ?? 0) || undefined,
      since: r.sentAt,
      href: "stores",
    });
  for (const p of d.purchaseOrders) {
    const sup = d.suppliers.find((s) => s.id === p.supplierId)?.name ?? "";
    if (p.status === "draft")
      out.push({
        id: p.id,
        kind: "po-draft",
        title: `${p.poNo} · ${sup}`,
        sub: `${p.lines.length} items`,
        amount: poValue(p),
        since: p.createdOn,
        href: `purchase-orders?po=${p.id}`,
      });
    if (p.status === "sent" || p.status === "partial")
      out.push({
        id: p.id,
        kind: "po-receive",
        title: `${p.poNo} · ${sup}`,
        sub: `${p.status === "partial" ? "Part delivered · " : ""}expected ${p.expectedOn}`,
        amount: poValue(p),
        since: p.expectedOn,
        urgent: p.expectedOn < today,
        href: `purchase-orders?po=${p.id}`,
      });
  }
  for (const r of reorderRows(d).filter((x) => x.status === "Out" || x.status === "Short for stores"))
    out.push({
      id: r.code,
      kind: "buy",
      title: r.name,
      sub: `${r.status} · ${r.inWarehouse} ${r.uom} in the warehouse`,
      urgent: r.status === "Out",
      href: `reorder?items=${r.code}:${r.suggest || 1}`,
    });
  for (const c of creditRows(d)
    .filter((x) => x.overdue > 0)
    .sort((a, b) => b.overdue - a.overdue))
    out.push({
      id: c.customer.id,
      kind: "dues",
      title: c.name,
      sub: `${c.oldestDays} days late · ${c.bills.length} bill${c.bills.length > 1 ? "s" : ""}`,
      amount: c.overdue,
      urgent: c.oldestDays > 60,
      href: "credit",
    });
  return out;
}

/** approve a store request for whatever the warehouse can give (all of it, if it's there) */
export function approveWhatWeHave(d: ErpData, u: User, id: string) {
  const t = transfers(d).find((x) => x.id === id);
  if (!t) return "Not found";
  const qty: Record<string, number> = {};
  for (const r of t.rows ?? []) {
    const it = item(d, r.itemCode);
    qty[r.itemCode] = Math.min(
      Number(r.requestedQty ?? 0),
      it ? Math.max(0, legacyQty(d, it, r.fromWarehouse)) : 0,
    );
  }
  return approveTransfer(d, u, id, qty, "Approved from the Action Centre list");
}

/** receive everything still due on a purchase order */
export function receiveInFull(d: ErpData, u: User, poId: string) {
  const p = d.purchaseOrders.find((x) => x.id === poId);
  if (!p) return "Not found";
  return receivePO(
    d,
    poId,
    p.lines.map((l) => Math.max(0, l.qty - l.receivedQty)),
    undefined,
    u.name,
  );
}

export function sendPO(d: ErpData, poId: string) {
  const p = d.purchaseOrders.find((x) => x.id === poId);
  if (!p || p.status !== "draft") return "Only a draft can be sent";
  p.status = "sent";
  return null;
}

export const receiveReturn = (d: ErpData, u: User, id: string) => receiveBack(d, u, id);

/** approve or reject a rep's request (same as the Approvals page), usable many times in one change */
export function decideApproval(d: ErpData, u: User, id: string, ok: boolean, note?: string) {
  const req = d.approvals.find((r) => r.id === id);
  if (!req || req.status !== "pending") return "Request not found";
  if (ok) {
    const err = performAction(d, req.action, req.requestedBy);
    if (err) return err;
  }
  req.status = ok ? "approved" : "rejected";
  req.decidedBy = u.name;
  req.decidedAt = new Date().toISOString();
  req.note = note;
  req.seenByRequester = false;
  return null;
}

/** the one-click job for a Action Centre line (used by the Action Centre page and by Ctrl+K commands) */
export function doJob(d: ErpData, u: User, kind: TodoKind, id: string): string | null {
  if (kind === "approval") return decideApproval(d, u, id, true);
  if (kind === "store-request") return approveWhatWeHave(d, u, id);
  if (kind === "return") return receiveReturn(d, u, id) || null;
  if (kind === "po-draft") return sendPO(d, id);
  if (kind === "po-receive") return receiveInFull(d, u, id) || null;
  return "Not a one-click job";
}
