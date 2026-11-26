// keeps the warehouse screens (grocery / bright idea / raw material) and the stock ledger in step
import type { BrightProduct, ErpData, GroceryItem, RawCategory } from "../types";
import type { Rec } from "./types";
import { isoDate, today, uid } from "../utils";
import { WH, itemByRef, legacyQty, recordSLE, recs, warehousesFor } from "./ledger";

export function ensureItemForGrocery(d: ErpData, g: GroceryItem): Rec {
  let it = itemByRef(d, g.id);
  if (!it) {
    it = {
      id: uid(),
      name: g.sku,
      itemName: g.name,
      itemGroup: g.category,
      uom: g.unit,
      section: "grocery",
      defaultWarehouse: WH.groceryStore,
      valuationRate: g.costPrice,
      standardRate: g.sellPrice,
      hasSerial: false,
      hasBatch: false,
      refId: g.id,
      shelfLifeDays: 180,
      reorderLevel: g.reorderLevel,
      barcode: g.barcode,
      disabled: false,
      description: "",
    };
    recs(d, "item").unshift(it);
  } else
    Object.assign(it, {
      itemName: g.name,
      itemGroup: g.category,
      standardRate: g.sellPrice,
      reorderLevel: g.reorderLevel,
      barcode: g.barcode,
    });
  return it;
}

export function ensureItemForBright(d: ErpData, b: BrightProduct): Rec {
  let it = itemByRef(d, b.id);
  if (!it) {
    const n = recs(d, "item").filter((x) => x.section === "bright-idea").length;
    it = {
      id: uid(),
      name: `BI-${2001 + n}`,
      itemName: b.productName,
      itemGroup: "Electrical",
      uom: "Nos",
      section: "bright-idea",
      defaultWarehouse: WH.bright,
      valuationRate: Math.round(b.unitPrice * 0.72),
      standardRate: b.unitPrice,
      hasSerial: false,
      hasBatch: false,
      refId: b.id,
      shelfLifeDays: 0,
      reorderLevel: b.minQuantity,
      barcode: b.barcode,
      disabled: false,
      description: "",
    };
    recs(d, "item").unshift(it);
  } else
    Object.assign(it, {
      itemName: b.productName,
      standardRate: b.unitPrice,
      reorderLevel: b.minQuantity,
      barcode: b.barcode,
    });
  return it;
}

export function ensureItemForRaw(
  d: ErpData,
  product: string,
  category: RawCategory,
  shelfLifeDays: number,
  cost: number,
): Rec {
  let it = itemByRef(d, product);
  if (!it) {
    let code = `RM-${product
      .toUpperCase()
      .replace(/[^A-Z]/g, "")
      .slice(0, 8)}`;
    if (recs(d, "item").some((x) => x.name === code)) code += `-${uid().slice(0, 3).toUpperCase()}`;
    it = {
      id: uid(),
      name: code,
      itemName: product,
      itemGroup: category,
      uom: "Kg",
      section: "raw-material",
      defaultWarehouse: WH.raw,
      valuationRate: cost,
      standardRate: Math.round(cost * 1.25),
      hasSerial: false,
      hasBatch: true,
      refId: product,
      shelfLifeDays,
      reorderLevel: 500,
      barcode: "",
      disabled: false,
      description: "",
    };
    recs(d, "item").unshift(it);
  }
  return it;
}

export const snapshot = (d: ErpData, it: Rec) => warehousesFor(it.section).map((w) => legacyQty(d, it, w));

/** after a screen changed quantities directly, write the difference to the stock ledger */
export function logStockChange(
  d: ErpData,
  it: Rec,
  before: number[],
  voucherType: string,
  voucherNo: string,
  rate?: number,
) {
  warehousesFor(it.section).forEach((w, i) => {
    const diff = legacyQty(d, it, w) - (before[i] ?? 0);
    if (diff)
      recordSLE(d, {
        itemCode: it.name,
        warehouse: w,
        qty: diff,
        rate: rate ?? it.valuationRate ?? 0,
        date: isoDate(today()),
        voucherType,
        voucherNo,
      });
  });
}
