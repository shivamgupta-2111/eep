import { isoDate } from "@/lib/utils";
// what the warehouse is running out of, and turning that into purchase orders
import type { ErpData, Section, User } from "../types";
import { getRec, isoAdd, recs, round2, totalItemQty, warehousesFor, legacyQty } from "./ledger";

const uid = () => Math.random().toString(36).slice(2, 10);
const today = () => isoDate();

export type ReorderStatus = "Out" | "Short for stores" | "Low" | "On order" | "OK";

/** the supplier we usually buy an item from */
export function usualSupplier(d: ErpData, code: string): string {
  const it = getRec(d, "item", code);
  if (!it) return "";
  let name = "";
  if (it.section === "grocery") name = d.grocery.find((g) => g.id === it.refId)?.supplier ?? "";
  else if (it.section === "bright-idea") name = d.bright.find((b) => b.id === it.refId)?.supplierName ?? "";
  else
    name =
      [...d.imports]
        .filter((x) => x.product === it.refId && x.supplier && x.supplier !== "Stock entry")
        .sort((a, b) => b.arrivalDate.localeCompare(a.arrivalDate))[0]?.supplier ?? "";
  const sup =
    d.suppliers.find((s) => s.name === name) ??
    d.suppliers.find((s) => s.sections.includes(it.section as Section));
  return sup?.id ?? "";
}

/** last price paid for an item (purchase orders first, then the item's cost) */
export function lastPrice(d: ErpData, code: string, supplierId?: string): number {
  const it = getRec(d, "item", code);
  if (!it) return 0;
  const lines = d.purchaseOrders
    .filter((p) => p.status !== "cancelled" && (!supplierId || p.supplierId === supplierId))
    .sort((a, b) => b.createdOn.localeCompare(a.createdOn))
    .flatMap((p) => p.lines);
  return lines.find((l) => l.refId === it.refId)?.unitPrice ?? round2(it.valuationRate ?? 0);
}

const roundUp = (n: number, uom: string) => {
  const step = /kg/i.test(uom) ? 50 : n > 40 ? 10 : 5;
  return Math.ceil(n / step) * step;
};

export function reorderRows(d: ErpData) {
  // stock promised to stores but not yet sent
  const reserved = new Map<string, number>();
  const asked = new Map<string, number>();
  for (const t of recs(d, "store-transfer")) {
    if (t.docstatus !== 1) continue;
    for (const r of t.rows ?? []) {
      if (t.stage === "Requested")
        asked.set(r.itemCode, (asked.get(r.itemCode) ?? 0) + (Number(r.requestedQty) || 0));
      if (t.stage === "Approved" || t.stage === "Packed")
        reserved.set(
          r.itemCode,
          (reserved.get(r.itemCode) ?? 0) + (Number(r.pickedQty ?? r.approvedQty) || 0),
        );
    }
  }
  // already ordered from suppliers
  const onOrder = new Map<string, { qty: number; pos: string[] }>();
  for (const p of d.purchaseOrders) {
    if (!["draft", "sent", "partial"].includes(p.status)) continue;
    for (const l of p.lines) {
      const left = l.qty - l.receivedQty;
      if (left <= 0) continue;
      const x = onOrder.get(l.refId) ?? { qty: 0, pos: [] };
      x.qty += left;
      if (!x.pos.includes(p.poNo)) x.pos.push(p.poNo);
      onOrder.set(l.refId, x);
    }
  }

  return recs(d, "item")
    .filter((it) => !it.disabled)
    .map((it) => {
      const whs = warehousesFor(it.section);
      const inWh = whs.reduce((s, w) => s + legacyQty(d, it, w), 0);
      // stores are only supplied from the first one (the grocery store room), so empty there = out
      const room = legacyQty(d, it, whs[0]);
      const res = reserved.get(it.name) ?? 0;
      const ask = asked.get(it.name) ?? 0;
      const ord = onOrder.get(it.refId) ?? { qty: 0, pos: [] };
      const level = Number(it.reorderLevel) || 0;
      const free = inWh - res;
      const need = Math.max(0, level * 2 + ask - free - ord.qty);
      let status: ReorderStatus = "OK";
      if (inWh <= 0 || room <= 0) status = "Out";
      else if (free < ask) status = "Short for stores";
      else if (inWh <= level) status = "Low";
      if (status !== "OK" && need <= 0) status = "On order";
      const supplierId = usualSupplier(d, it.name);
      return {
        code: it.name as string,
        refId: it.refId as string,
        name: it.itemName as string,
        section: it.section as Section,
        uom: it.uom as string,
        inWarehouse: round2(inWh),
        storeRoom: round2(room),
        empty: inWh <= 0 || room <= 0,
        reserved: round2(res),
        asked: round2(ask),
        onOrder: round2(ord.qty),
        pos: ord.pos,
        reorderLevel: level,
        inStores: round2(totalItemQty(d, it) - inWh),
        status,
        suggest: need > 0 ? roundUp(need, it.uom) : 0,
        supplierId,
        price: lastPrice(d, it.name, supplierId),
      };
    });
}
export type ReorderRow = ReturnType<typeof reorderRows>[number];

/** one purchase order per supplier (and section); returns the PO numbers */
export function createPurchaseOrders(
  d: ErpData,
  u: User,
  lines: { itemCode: string; qty: number; supplierId: string; unitPrice: number }[],
  opts: { send: boolean; expectedOn?: string; note?: string },
): { made: string[] } | { error: string } {
  const good = lines.filter((l) => l.qty > 0);
  if (!good.length) return { error: "Pick at least one item with a quantity" };
  const groups = new Map<string, { supplierId: string; section: Section; lines: typeof good }>();
  for (const l of good) {
    const it = getRec(d, "item", l.itemCode);
    if (!it) return { error: `Item ${l.itemCode} not found` };
    if (!l.supplierId || !d.suppliers.some((s) => s.id === l.supplierId))
      return { error: `Pick a supplier for ${it.itemName}` };
    if (!(l.unitPrice > 0)) return { error: `Enter a price for ${it.itemName}` };
    const k = `${l.supplierId}|${it.section}`;
    const g = groups.get(k) ?? {
      supplierId: l.supplierId,
      section: it.section as Section,
      lines: [] as typeof good,
    };
    g.lines.push(l);
    groups.set(k, g);
  }
  const made: string[] = [];
  for (const g of groups.values()) {
    const sup = d.suppliers.find((s) => s.id === g.supplierId)!;
    const n = Math.max(3000, ...d.purchaseOrders.map((p) => Number(p.poNo.split("-")[1]) || 0)) + 1;
    d.purchaseOrders.unshift({
      id: uid(),
      poNo: `PO-${n}`,
      supplierId: sup.id,
      section: g.section,
      createdOn: today(),
      createdBy: u.name,
      expectedOn:
        opts.expectedOn ||
        isoAdd(today(), Math.min(7, Math.max(2, Math.round(sup.paymentTermsDays / 10) || 3))),
      status: opts.send ? "sent" : "draft",
      notes: opts.note || "From reorder list",
      lines: g.lines.map((l) => {
        const it = getRec(d, "item", l.itemCode)!;
        return {
          refId: it.refId,
          name: it.itemName,
          qty: l.qty,
          unitPrice: round2(l.unitPrice),
          receivedQty: 0,
        };
      }),
    });
    made.push(`PO-${n}`);
  }
  return { made };
}

export const needsBuying = (r: ReorderRow) =>
  r.status === "Out" || r.status === "Short for stores" || r.status === "Low";
