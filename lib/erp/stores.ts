// warehouse → store pipeline: request, approve, pack, dispatch, receive
import type { ErpData, Section, User } from "../types";
import type { Rec, Row } from "./types";
import { DOCTYPES, STAGES, newRec, pickSerials, saveRec, sourceWarehouse, submitRec } from "./doctypes";
import { CC, WH, getRec, item, legacyQty, moveStock, postGL, recs, round2, whName } from "./ledger";
import { pushActivity } from "../actions";

export { STAGES };
export type Stage = (typeof STAGES)[number] | "Received with issues" | "Rejected" | "Cancelled" | "Draft";

export const stores = (d: ErpData) => recs(d, "store").filter((s) => !s.disabled);
export const storeById = (d: ErpData, id?: string) =>
  id ? recs(d, "store").find((s) => s.id === id) : undefined;
export const storeByName = (d: ErpData, name?: string) => (name ? getRec(d, "store", name) : undefined);
export const storeOfUser = (d: ErpData, u: User) => storeById(d, u.storeId);

export const transfers = (d: ErpData) => recs(d, "store-transfer");
export const transferById = (d: ErpData, id: string) =>
  transfers(d).find((t) => t.id === id || t.name === id);

/** index of the stage in the 5-step pipeline (issues count as the last step) */
export const stageIndex = (stage: string) =>
  stage === "Received with issues" ? 4 : STAGES.indexOf(stage as (typeof STAGES)[number]);

export const isOpen = (t: Rec) =>
  t.docstatus === 1 && ["Requested", "Approved", "Packed", "In transit"].includes(t.stage);

const sectionsOf = (t: Rec): string[] => [...new Set((t.rows ?? []).map((r: Row) => r.section as string))];

/* ---------- who can do what ---------- */

export function can(u: User, action: "request" | "approve" | "pack" | "dispatch" | "receive", t?: Rec) {
  if (u.role === "admin") return true;
  if (u.role === "executive") return false;
  if (action === "request" || action === "receive")
    return u.role === "store" && (!t || t.storeId === u.storeId);
  if (action === "pack" || action === "dispatch")
    return u.role === "rep" && (!t || sectionsOf(t).some((s) => u.sections.includes(s as never)));
  return false;
}

/* ---------- steps ---------- */

const stamp = (when?: Date) => (when ?? new Date()).toISOString();

function log(t: Rec, stage: string, u: User, note = "", when?: Date) {
  t.log = [...(t.log ?? []), { stage, at: stamp(when), by: u.name, note }];
}

/** a store asks for stock (or the admin pushes stock to a store) */
export function requestStock(
  d: ErpData,
  u: User,
  storeName: string,
  lines: { itemCode: string; qty: number }[],
  opts: { priority?: string; requiredBy?: string; notes?: string; date?: string; when?: Date } = {},
): { name: string; id: string } | { error: string } {
  const st = storeByName(d, storeName);
  if (!st) return { error: "Pick a store" };
  if (u.role === "store" && st.id !== u.storeId)
    return { error: "You can only request stock for your own store" };
  const dt = DOCTYPES["store-transfer"];
  const r = newRec(d, dt, u, {
    store: st.name,
    storeId: st.id,
    priority: opts.priority ?? "Normal",
    requiredBy: opts.requiredBy ?? "",
    notes: opts.notes ?? "",
    ...(opts.date ? { postingDate: opts.date } : {}),
    rows: lines.filter((l) => l.qty > 0).map((l) => ({ itemCode: l.itemCode, requestedQty: l.qty })),
  });
  const e = saveRec(d, dt, r) ?? submitRec(d, dt, r.id, u);
  if (e) return { error: e };
  const t = transferById(d, r.id)!;
  t.storeId = st.id;
  if (opts.when) {
    t.requestedAt = stamp(opts.when);
    t.log = t.log.map((x: Row) => ({ ...x, at: t.requestedAt }));
  }
  return { name: t.name, id: t.id };
}

export function approve(
  d: ErpData,
  u: User,
  id: string,
  qty: Record<string, number>,
  note = "",
  when?: Date,
): string | null {
  const t = transferById(d, id);
  if (!t || t.stage !== "Requested") return "Only a requested transfer can be approved";
  if (!can(u, "approve", t)) return "Only an admin can approve store requests";
  let any = false;
  for (const row of t.rows!) {
    const q = Math.max(0, Number(qty[row.itemCode] ?? row.requestedQty) || 0);
    const have = legacyQty(d, item(d, row.itemCode)!, row.fromWarehouse);
    if (q > have) return `${row.itemName}: only ${have} ${row.uom} in ${whName(d, row.fromWarehouse)}`;
    row.approvedQty = q;
    if (q > 0) any = true;
  }
  if (!any) return "Approve at least one item, or reject the request";
  t.stage = "Approved";
  t.approvedBy = u.name;
  t.approvedAt = stamp(when);
  log(t, "Approved", u, note, when);
  DOCTYPES["store-transfer"].compute!(d, t);
  return null;
}

export function reject(d: ErpData, u: User, id: string, reason: string, when?: Date): string | null {
  const t = transferById(d, id);
  if (!t || t.stage !== "Requested") return "Only a requested transfer can be rejected";
  if (!can(u, "approve", t)) return "Only an admin can reject store requests";
  if (!reason.trim()) return "Say why it's rejected, so the store knows";
  t.stage = "Rejected";
  t.rejectReason = reason;
  log(t, "Rejected", u, reason, when);
  return null;
}

export function pack(
  d: ErpData,
  u: User,
  id: string,
  picked: Record<string, number>,
  info: { packages: number; sealNo?: string; note?: string },
  when?: Date,
): string | null {
  const t = transferById(d, id);
  if (!t || t.stage !== "Approved") return "Only an approved transfer can be packed";
  if (!can(u, "pack", t)) return "You don't handle these sections";
  let any = false;
  for (const row of t.rows!) {
    const q = Math.max(0, Number(picked[row.itemCode] ?? row.approvedQty) || 0);
    if (q > row.approvedQty)
      return `${row.itemName}: you can't send more than the ${row.approvedQty} approved`;
    const have = legacyQty(d, item(d, row.itemCode)!, row.fromWarehouse);
    if (q > have) return `${row.itemName}: only ${have} ${row.uom} left in ${whName(d, row.fromWarehouse)}`;
    row.pickedQty = q;
    if (q > 0) any = true;
  }
  if (!any) return "Nothing was picked";
  if (!(info.packages > 0)) return "How many boxes / bags is it packed in?";
  t.stage = "Packed";
  t.packages = info.packages;
  t.sealNo = info.sealNo ?? "";
  t.packedBy = u.name;
  t.packedAt = stamp(when);
  const short = t.rows!.filter((r: Row) => r.pickedQty < r.approvedQty).length;
  log(
    t,
    "Packed",
    u,
    [`${info.packages} package(s)`, short ? `${short} item(s) short-picked` : "", info.note ?? ""]
      .filter(Boolean)
      .join(" · "),
    when,
  );
  DOCTYPES["store-transfer"].compute!(d, t);
  return null;
}

/** goods leave the warehouse: stock moves into Goods In Transit */
export function dispatch(
  d: ErpData,
  u: User,
  id: string,
  info: { vehicleNo: string; driver: string; driverPhone?: string; eta?: string; note?: string },
  when?: Date,
): string | null {
  const t = transferById(d, id);
  if (!t || t.stage !== "Packed") return "Pack the transfer before dispatching it";
  if (!can(u, "dispatch", t)) return "You don't handle these sections";
  if (!info.vehicleNo.trim() || !info.driver.trim()) return "Enter the vehicle number and driver";
  const date = (when ?? new Date()).toISOString().slice(0, 10);
  for (const row of t.rows!) {
    if (!(row.pickedQty > 0)) continue;
    const it = item(d, row.itemCode)!;
    row.rate = it.valuationRate ?? row.rate ?? 0;
    let serials: string[] | undefined;
    if (it.hasSerial) {
      const s = pickSerials(d, it.name, row.fromWarehouse, row.pickedQty, []);
      if (typeof s === "string") return s;
      serials = s;
      row.serialNos = s.join(", ");
    }
    const base = {
      itemCode: it.name,
      rate: row.rate,
      date,
      voucherType: "Store Transfer",
      voucherNo: t.name,
      party: t.storeName,
      serialNos: serials,
    };
    const e =
      moveStock(d, { ...base, warehouse: row.fromWarehouse, qty: -row.pickedQty }) ??
      moveStock(d, { ...base, warehouse: WH.transit, qty: row.pickedQty });
    if (e) return e;
  }
  const st = storeByName(d, t.store)!;
  t.stage = "In transit";
  t.vehicleNo = info.vehicleNo.trim().toUpperCase();
  t.driver = info.driver.trim();
  t.driverPhone = info.driverPhone ?? "";
  t.dispatchedBy = u.name;
  t.dispatchedAt = stamp(when);
  const eta = new Date(t.dispatchedAt);
  eta.setDate(eta.getDate() + (Number(st.deliveryDays) || 1));
  t.eta = info.eta || eta.toISOString().slice(0, 10);
  log(
    t,
    "In transit",
    u,
    [`${t.vehicleNo} · ${t.driver}`, info.note ?? ""].filter(Boolean).join(" · "),
    when,
  );
  DOCTYPES["store-transfer"].compute!(d, t);
  return null;
}

/** the store checks what arrived; good stock goes on the store's books, the rest is written off */
export function receive(
  d: ErpData,
  u: User,
  id: string,
  got: Record<string, { received: number; damaged: number }>,
  note = "",
  when?: Date,
): string | null {
  const t = transferById(d, id);
  if (!t || t.stage !== "In transit") return "Only a transfer in transit can be received";
  if (!can(u, "receive", t)) return "Only this store's manager (or an admin) can receive it";
  const st = storeByName(d, t.store)!;
  const date = (when ?? new Date()).toISOString().slice(0, 10);
  let lossValue = 0;
  const lossBySec = new Map<string, number>();
  for (const row of t.rows!) {
    if (!(row.pickedQty > 0)) {
      row.receivedQty = 0;
      row.damagedQty = 0;
      continue;
    }
    const g = got[row.itemCode] ?? { received: row.pickedQty, damaged: 0 };
    const rec = Math.max(0, Number(g.received) || 0);
    const dmg = Math.max(0, Number(g.damaged) || 0);
    if (rec + dmg > row.pickedQty)
      return `${row.itemName}: ${row.pickedQty} were sent, you entered ${rec + dmg}`;
    row.receivedQty = rec;
    row.damagedQty = dmg;
    row.shortQty = round2(row.pickedQty - rec - dmg);
    const serials = row.serialNos
      ? String(row.serialNos)
          .split(/[\s,]+/)
          .filter(Boolean)
      : [];
    const base = { itemCode: row.itemCode, rate: row.rate, date, voucherNo: t.name, party: t.storeName };
    const lost = round2(row.pickedQty - rec);
    const sr = serials.length ? serials : undefined;
    let e = rec
      ? moveStock(d, {
          ...base,
          warehouse: WH.transit,
          qty: -rec,
          voucherType: "Store Transfer",
          serialNos: sr?.slice(0, rec),
        })
      : null;
    if (!e && rec)
      e = moveStock(d, {
        ...base,
        warehouse: st.warehouse,
        qty: rec,
        voucherType: "Store Transfer",
        serialNos: sr?.slice(0, rec),
      });
    if (!e && lost > 0)
      e = moveStock(d, {
        ...base,
        warehouse: WH.transit,
        qty: -lost,
        voucherType: "Store Transfer Loss",
        serialNos: sr?.slice(rec),
      });
    if (e) return e;
    if (lost > 0) {
      lossValue += lost * row.rate;
      lossBySec.set(row.section, (lossBySec.get(row.section) ?? 0) + lost * row.rate);
      for (const s of serials.slice(rec)) {
        const x = recs(d, "serial-no").find((y) => y.name === s);
        if (x) Object.assign(x, { status: "Inactive", warehouse: "" });
      }
    }
  }
  lossValue = round2(lossValue);
  if (lossValue > 0) {
    const base = {
      date,
      voucherType: "Store Transfer",
      voucherNo: t.name,
      remarks: `Short / damaged on the way to ${t.storeName}`,
    };
    const e = postGL(
      d,
      [...lossBySec].flatMap(([sec, v]) => [
        { ...base, account: "stock-adj", debit: round2(v), credit: 0, costCenter: CC[sec as Section] },
        { ...base, account: "stock", debit: 0, credit: round2(v), costCenter: CC[sec as Section] },
      ]),
    );
    if (e) return e;
  }
  const issues = t.rows!.some((r: Row) => (r.damagedQty ?? 0) > 0 || (r.shortQty ?? 0) > 0);
  t.stage = issues ? "Received with issues" : "Received";
  t.lossValue = lossValue;
  t.receivedBy = u.name;
  t.receivedAt = stamp(when);
  const damaged = t.rows!.reduce((s: number, r: Row) => s + (r.damagedQty ?? 0), 0);
  const short = t.rows!.reduce((s: number, r: Row) => s + (r.shortQty ?? 0), 0);
  log(
    t,
    t.stage,
    u,
    [
      issues
        ? `${damaged} damaged, ${short} short (₹${lossValue.toLocaleString("en-IN")} written off)`
        : "All items OK",
      note,
    ]
      .filter(Boolean)
      .join(" · "),
    when,
  );
  if (!when)
    for (const row of t.rows!)
      if (row.receivedQty)
        pushActivity(d, {
          section: row.section,
          action: `Received at ${t.storeName} (${t.name})`,
          itemName: row.itemName,
          delta: row.receivedQty,
          userName: u.name,
        });
  DOCTYPES["store-transfer"].compute!(d, t);
  return null;
}

/* ---------- numbers for screens ---------- */

export function storeStock(d: ErpData, st: Rec) {
  const last = new Map<string, number>();
  for (const e of d.erp.sle)
    if (e.warehouse === st.warehouse && e.qty > 0 && e.voucherType === "Store Transfer")
      last.set(e.itemCode, e.qty);
  const lastIn = (code: string) => last.get(code) ?? 4;
  return recs(d, "item")
    .map((it) => {
      const qty = legacyQty(d, it, st.warehouse);
      return {
        code: it.name as string,
        name: it.itemName as string,
        section: it.section as string,
        group: it.itemGroup as string,
        uom: it.uom as string,
        qty,
        rate: it.valuationRate as number,
        value: round2(qty * (it.valuationRate ?? 0)),
        // running low = under a third of the last delivery of it
        low: Math.max(2, Math.ceil(lastIn(it.name) * 0.3)),
        incoming: transfers(d)
          .filter((t) => t.store === st.name && isOpen(t))
          .reduce((s, t) => {
            const r = t.rows!.find((x: Row) => x.itemCode === it.name);
            return s + (r ? (r.pickedQty ?? r.approvedQty ?? r.requestedQty ?? 0) : 0);
          }, 0),
      };
    })
    .filter((x) => x.qty > 0 || x.incoming > 0 || last.has(x.code));
}

export function storeSummary(d: ErpData, st: Rec, today = new Date().toISOString().slice(0, 10)) {
  const stock = storeStock(d, st);
  const mine = transfers(d).filter((t) => t.store === st.name && t.docstatus === 1);
  const bills = recs(d, "pos-invoice").filter(
    (b) => b.docstatus === 1 && getRec(d, "pos-profile", b.posProfile)?.storeId === st.id,
  );
  const sign = (b: Rec) => (b.isReturn ? -1 : 1);
  const since = new Date(today);
  since.setDate(since.getDate() - 6);
  const week = since.toISOString().slice(0, 10);
  return {
    stockValue: round2(stock.reduce((s, x) => s + x.value, 0)),
    items: stock.filter((x) => x.qty > 0).length,
    low: stock.filter((x) => x.qty <= x.low).length,
    out: stock.filter((x) => x.qty <= 0).length,
    open: mine.filter(isOpen).length,
    inTransit: mine.filter((t) => t.stage === "In transit"),
    issues: mine.filter((t) => t.stage === "Received with issues").length,
    salesToday: bills
      .filter((b) => b.postingDate === today)
      .reduce((s, b) => s + sign(b) * b.roundedTotal, 0),
    salesWeek: bills.filter((b) => b.postingDate >= week).reduce((s, b) => s + sign(b) * b.roundedTotal, 0),
    billsToday: bills.filter((b) => b.postingDate === today && !b.isReturn).length,
    openShift: recs(d, "pos-opening-entry").find(
      (x) =>
        x.status === "Open" && x.docstatus === 1 && getRec(d, "pos-profile", x.posProfile)?.storeId === st.id,
    ),
  };
}

/** hours between two stamps, for lead times */
export const hoursBetween = (a?: string, b?: string) =>
  a && b ? Math.max(0, (new Date(b).getTime() - new Date(a).getTime()) / 36e5) : null;

export const sourceOf = sourceWarehouse;
