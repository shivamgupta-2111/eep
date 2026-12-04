import type { ErpData } from "../types";
import type { Account, AccountType, ErpCore, Rec, RootType } from "./types";
import { addDays, isoDate, today, usdR } from "../utils";
import { taxSplit } from "./tax";
import { CC, WH, allGL, normParty, recordSLE, round2 } from "./ledger";

type A = [
  id: string,
  name: string,
  number: string,
  parent: string | null,
  isGroup: boolean,
  root: RootType,
  type?: AccountType,
];

const ACCOUNTS: A[] = [
  ["assets", "Assets", "1000", null, true, "Asset"],
  ["current-assets", "Current Assets", "1100", "assets", true, "Asset"],
  ["cash", "Cash", "1110", "current-assets", false, "Asset", "Cash"],
  ["bank-accounts", "Bank Accounts", "1120", "current-assets", true, "Asset"],
  ["hdfc", "RBC - Business Chequing", "1121", "bank-accounts", false, "Asset", "Bank"],
  ["sbi", "TD - Business Chequing", "1122", "bank-accounts", false, "Asset", "Bank"],
  ["debtors", "Debtors", "1130", "current-assets", false, "Asset", "Receivable"],
  ["stock-assets", "Stock Assets", "1140", "current-assets", true, "Asset"],
  ["stock", "Stock In Hand", "1141", "stock-assets", false, "Asset", "Stock"],
  ["tax-assets", "Tax Assets", "1150", "current-assets", true, "Asset"],
  ["in-cgst", "Input Tax Credit (federal)", "1151", "tax-assets", false, "Asset", "Tax"],
  ["in-sgst", "Input Tax Credit (provincial)", "1152", "tax-assets", false, "Asset", "Tax"],
  ["fixed-assets", "Fixed Assets", "1200", "assets", true, "Asset"],
  ["equipment", "Warehouse Equipment", "1210", "fixed-assets", false, "Asset", "Fixed Asset"],
  ["vehicles", "Vehicles", "1220", "fixed-assets", false, "Asset", "Fixed Asset"],
  ["acc-dep", "Accumulated Depreciation", "1290", "fixed-assets", false, "Asset", "Fixed Asset"],

  ["liabilities", "Liabilities", "2000", null, true, "Liability"],
  ["current-liabilities", "Current Liabilities", "2100", "liabilities", true, "Liability"],
  ["creditors", "Creditors", "2110", "current-liabilities", false, "Liability", "Payable"],
  ["duties-taxes", "Duties and Taxes", "2120", "current-liabilities", true, "Liability"],
  ["out-cgst", "Tax Payable (federal)", "2121", "duties-taxes", false, "Liability", "Tax"],
  ["out-sgst", "Tax Payable (provincial)", "2122", "duties-taxes", false, "Liability", "Tax"],
  ["salary-payable", "Salary Payable", "2130", "current-liabilities", false, "Liability", "Payable"],
  ["loans", "Loans (Liabilities)", "2200", "liabilities", true, "Liability"],
  ["loan", "RBC Term Loan", "2210", "loans", false, "Liability", "Loan"],

  ["equity", "Equity", "3000", null, true, "Equity"],
  ["capital", "Capital Account", "3100", "equity", false, "Equity", "Equity"],
  ["retained", "Retained Earnings", "3200", "equity", false, "Equity", "Equity"],

  ["income", "Income", "4000", null, true, "Income"],
  ["direct-income", "Sales", "4100", "income", true, "Income"],
  ["sales-grocery", "Sales - Grocery", "4110", "direct-income", false, "Income", "Income Account"],
  ["sales-bright", "Sales - Bright Idea", "4120", "direct-income", false, "Income", "Income Account"],
  ["sales-raw", "Sales - Raw Material", "4130", "direct-income", false, "Income", "Income Account"],
  ["indirect-income", "Indirect Income", "4200", "income", true, "Income"],
  ["other-income", "Interest and Other Income", "4210", "indirect-income", false, "Income", "Income Account"],

  ["expenses", "Expenses", "5000", null, true, "Expense"],
  ["direct-expenses", "Direct Expenses", "5100", "expenses", true, "Expense"],
  ["cogs", "Cost of Goods Sold", "5110", "direct-expenses", false, "Expense", "Cost of Goods Sold"],
  ["stock-adj", "Stock Adjustment", "5120", "direct-expenses", false, "Expense", "Stock Adjustment"],
  [
    "eiv",
    "Freight and Landing Charges",
    "5130",
    "direct-expenses",
    false,
    "Expense",
    "Expenses Included In Valuation",
  ],
  ["indirect-expenses", "Indirect Expenses", "5200", "expenses", true, "Expense"],
  ["salary", "Salary", "5210", "indirect-expenses", false, "Expense", "Expense Account"],
  ["rent", "Rent", "5220", "indirect-expenses", false, "Expense", "Expense Account"],
  ["electricity", "Electricity", "5230", "indirect-expenses", false, "Expense", "Expense Account"],
  ["transport", "Transport and Fuel", "5240", "indirect-expenses", false, "Expense", "Expense Account"],
  ["office", "Office Expenses", "5250", "indirect-expenses", false, "Expense", "Expense Account"],
  ["marketing", "Marketing", "5260", "indirect-expenses", false, "Expense", "Expense Account"],
  ["loyalty-rewards", "Loyalty Rewards", "5265", "indirect-expenses", false, "Expense", "Expense Account"],
  ["bank-charges", "Bank Charges", "5270", "indirect-expenses", false, "Expense", "Expense Account"],
  ["depreciation", "Depreciation", "5280", "indirect-expenses", false, "Expense", "Expense Account"],
  ["interest", "Interest on Loan", "5290", "indirect-expenses", false, "Expense", "Expense Account"],
  ["round-off", "Round Off", "5295", "indirect-expenses", false, "Expense", "Round Off"],
  ["cash-short", "Cash Over / Short", "5296", "indirect-expenses", false, "Expense", "Expense Account"],
];

export const FY_START = (() => {
  const t = today();
  const y = t.getMonth() >= 3 ? t.getFullYear() : t.getFullYear() - 1;
  return `${y}-04-01`;
})();
export const FY_LABEL = `${FY_START.slice(0, 4)}-${String(Number(FY_START.slice(2, 4)) + 1)}`;

const GROCERY_TAX: Record<string, number> = {
  Staples: 5,
  Oils: 5,
  Dairy: 5,
  Bakery: 5,
  Snacks: 13,
  Beverages: 13,
  Spices: 5,
  Household: 13,
  "Personal Care": 13,
  Sauces: 13,
  Meat: 5,
  Seafood: 5,
};

export function buildCore(d: ErpData, rnd: () => number): ErpCore {
  const int = (a: number, b: number) => Math.floor(rnd() * (b - a + 1)) + a;
  const accounts: Account[] = ACCOUNTS.map(([id, name, number, parent, isGroup, rootType, accountType]) => ({
    id,
    name,
    number,
    parent,
    isGroup,
    rootType,
    accountType: accountType ?? "",
  }));
  const core: ErpCore = { accounts, gl: [], sle: [], records: {}, clearance: {}, counters: {} };
  const R = (k: string) => (core.records[k] ??= []);
  let n = 0;
  const id = () => `r${++n}`;
  const t0 = today();

  /* cost centers & warehouses */
  R("cost-center").push(
    { id: CC.general, name: "Main", costCenterName: "Main", parent: "", isGroup: true },
    { id: CC.grocery, name: "Grocery", costCenterName: "Grocery", parent: "Main", isGroup: false },
    {
      id: CC["bright-idea"],
      name: "Bright Idea",
      costCenterName: "Bright Idea",
      parent: "Main",
      isGroup: false,
    },
    {
      id: CC["raw-material"],
      name: "Raw Material",
      costCenterName: "Raw Material",
      parent: "Main",
      isGroup: false,
    },
  );
  R("warehouse").push(
    {
      id: WH.groceryStore,
      name: WH.groceryStore,
      warehouseName: "Grocery - Store Room",
      section: "grocery",
      address: "Block A, ground floor",
    },
    {
      id: WH.groceryShelf,
      name: WH.groceryShelf,
      warehouseName: "Grocery - Shelf",
      section: "grocery",
      address: "Block A, sales floor",
    },
    {
      id: WH.bright,
      name: WH.bright,
      warehouseName: "Bright Idea Store",
      section: "bright-idea",
      address: "Block B",
    },
    {
      id: WH.raw,
      name: WH.raw,
      warehouseName: "Raw Material Store",
      section: "raw-material",
      address: "Godown 1 & cold room",
    },
  );

  /* tax templates */
  for (const rate of [5, 13]) {
    R("tax-template").push({
      id: id(),
      name: `Sales Tax ${rate}%`,
      templateType: "Sales",
      rows: taxSplit(rate).map((t) => ({ account: t.out, description: t.label, rate: t.rate })),
    });
    R("tax-template").push({
      id: id(),
      name: `Purchase Tax ${rate}%`,
      templateType: "Purchase",
      rows: taxSplit(rate).map((t) => ({ account: t.in, description: t.label, rate: t.rate })),
    });
  }
  R("tax-template").push({ id: id(), name: "Zero Rated", templateType: "Sales", rows: [] });

  /* item groups */
  const groups: [string, string, number | null][] = [
    ["All Item Groups", "", null],
    ["Grocery", "All Item Groups", null],
    ...Object.entries(GROCERY_TAX).map(([g, r]) => [g, "Grocery", r] as [string, string, number]),
    ["Bright Idea", "All Item Groups", 13],
    ["Lighting", "Bright Idea", 13],
    ["Electrical", "Bright Idea", 13],
    ["Raw Material", "All Item Groups", 0],
    ["Grain", "Raw Material", 0],
    ["Pulse", "Raw Material", 0],
    ["Vegetable", "Raw Material", 0],
    ["Meat", "Raw Material", 0],
  ];
  for (const [name, parent, tax] of groups)
    R("item-group").push({
      id: id(),
      name,
      parent,
      isGroup:
        !["Lighting", "Electrical", "Grain", "Pulse", "Vegetable", "Meat"].includes(name) &&
        !GROCERY_TAX[name],
      taxRate: tax,
    });

  /* items */
  const SERIAL = /Ceiling Fan|Emergency Lamp|Smart Plug|Torch/;
  for (const g of d.grocery) {
    const perishable = ["Dairy", "Bakery", "Beverages"].includes(g.category);
    R("item").push({
      id: id(),
      name: g.sku,
      itemName: g.name,
      itemGroup: g.category,
      uom: g.unit,
      section: "grocery",
      defaultWarehouse: WH.groceryStore,
      valuationRate: g.costPrice,
      standardRate: g.sellPrice,
      hasSerial: false,
      hasBatch: perishable,
      refId: g.id,
      shelfLifeDays: perishable ? 15 : 270,
      reorderLevel: g.reorderLevel,
      barcode: g.barcode,
      disabled: false,
      description: "",
    });
  }
  d.bright.forEach((b, i) => {
    R("item").push({
      id: id(),
      name: `BI-${String(2001 + i)}`,
      itemName: b.productName,
      itemGroup: /LED|Lamp|Light|Bulb|Torch/.test(b.productName) ? "Lighting" : "Electrical",
      uom: "Nos",
      section: "bright-idea",
      defaultWarehouse: WH.bright,
      valuationRate: round2(b.unitPrice * 0.72),
      standardRate: b.unitPrice,
      hasSerial: SERIAL.test(b.productName),
      hasBatch: false,
      refId: b.id,
      shelfLifeDays: 0,
      reorderLevel: b.minQuantity,
      barcode: b.barcode,
      disabled: false,
      description: "",
    });
  });
  const rawProducts = [...new Map(d.imports.map((i) => [i.product, i])).values()];
  for (const r of rawProducts) {
    const lastCost = d.imports
      .filter((i) => i.product === r.product)
      .reduce((s, i, _, a) => s + i.costPerKg / a.length, 0);
    R("item").push({
      id: id(),
      name: `RM-${r.product
        .toUpperCase()
        .replace(/[^A-Z]/g, "")
        .slice(0, 8)}`,
      itemName: r.product,
      itemGroup: r.category,
      uom: "Kg",
      section: "raw-material",
      defaultWarehouse: WH.raw,
      valuationRate: round2(lastCost),
      standardRate: round2(lastCost * 1.25),
      hasSerial: false,
      hasBatch: true,
      refId: r.product,
      shelfLifeDays: r.shelfLifeDays,
      reorderLevel: r.category === "Meat" ? 100 : 500,
      barcode: "",
      disabled: false,
      description: "",
    });
  }
  const items = R("item");

  /* price lists */
  R("price-list").push(
    {
      id: id(),
      name: "Standard Selling",
      priceListType: "Selling",
      currency: "CAD",
      enabled: true,
      rows: items.map((i) => ({ itemCode: i.name, rate: i.standardRate })),
    },
    {
      id: id(),
      name: "Wholesale",
      priceListType: "Selling",
      currency: "CAD",
      enabled: true,
      rows: items.map((i) => ({ itemCode: i.name, rate: round2(i.standardRate * 0.92) })),
    },
    {
      id: id(),
      name: "Standard Buying",
      priceListType: "Buying",
      currency: "CAD",
      enabled: true,
      rows: items.map((i) => ({ itemCode: i.name, rate: i.valuationRate })),
    },
  );

  /* customers */
  const custs: [string, string, string][] = [
    ["Walk-in Customer", "Individual", "Local"],
    ["Counter Sales", "Individual", "Local"],
    ["Annapurna Foods Inc.", "Commercial", "North"],
    ["Global Agri Exports Ltd.", "Commercial", "West"],
    ["CityMart Retail Group Inc.", "Retail", "Local"],
    ["Harbourview Hospitality Supply Co.", "Commercial", "South"],
    ["Al Noor International Trading Ltd.", "Commercial", "Export"],
    ["Ridgeway Electrical Contractors Ltd.", "Dealer", "North"],
    ["Prestige Lighting Design Inc.", "Dealer", "East"],
    ["HomeStore Canada Inc.", "Retail", "West"],
    ["City Electric Supply Ltd.", "Dealer", "Local"],
    ["Green Valley Restaurant Group Inc.", "Commercial", "Local"],
  ];
  for (const [name, group, territory] of custs)
    R("customer").push({
      id: id(),
      name,
      customerGroup: group,
      territory,
      gstin:
        group === "Individual"
          ? ""
          : `${int(10, 36)}${String(int(0, 25)).padStart(2, "0")}${int(1000, 9999)}7 RT000${int(1, 9)}`,
      phone: `+1 (${["416", "905", "604", "403", "514"][int(70000, 99999) % 5]}) 555-${String(int(10000, 99999)).slice(-4)}`,
      email: group === "Individual" ? "" : `accounts@${name.toLowerCase().replace(/[^a-z]/g, "")}.ca`,
      creditLimit: group === "Individual" ? 0 : int(2, 10) * 2000,
      paymentTermsDays: group === "Individual" ? 0 : 30,
    });

  /* bank accounts */
  R("bank-account").push(
    {
      id: id(),
      name: "RBC Chequing 1002-5012345",
      account: "hdfc",
      bank: "Royal Bank of Canada",
      accountNo: "50200012345",
      ifsc: "00102-003",
      isDefault: true,
    },
    {
      id: id(),
      name: "TD Chequing 3987-6543210",
      account: "sbi",
      bank: "TD Canada Trust",
      accountNo: "39876543210",
      ifsc: "04567-004",
      isDefault: false,
    },
  );

  /* ---------- stock ledger history ---------- */
  const dd: ErpData = { ...d, erp: core };
  const itemByRef = new Map(items.map((i) => [i.refId, i]));
  for (const g of d.grocery) {
    const it = itemByRef.get(g.id)!;
    const latest = isoDate(addDays(t0, -60));
    const date = g.addedOn < FY_START ? FY_START : g.addedOn > latest ? latest : g.addedOn;
    const batchNo = it.hasBatch ? `${it.name}-B${g.expiryDate.replace(/-/g, "").slice(2)}` : undefined;
    if (batchNo)
      R("batch").push({
        id: id(),
        name: batchNo,
        itemCode: it.name,
        mfgDate: isoDate(addDays(new Date(g.expiryDate + "T00:00:00"), -15)),
        expiryDate: g.expiryDate,
        supplier: g.supplier,
      });
    recordSLE(dd, {
      itemCode: it.name,
      warehouse: WH.groceryStore,
      qty: g.storeQty,
      rate: g.costPrice,
      date,
      voucherType: "Opening Stock",
      voucherNo: "STE-OPENING",
      batchNo,
    });
    recordSLE(dd, {
      itemCode: it.name,
      warehouse: WH.groceryShelf,
      qty: g.shelfQty,
      rate: g.costPrice,
      date,
      voucherType: "Opening Stock",
      voucherNo: "STE-OPENING",
      batchNo,
    });
  }
  for (const b of d.bright) {
    const it = itemByRef.get(b.id)!;
    const dt = isoDate(addDays(t0, -int(60, 200)));
    const date = dt < FY_START ? FY_START : dt;
    const serials = it.hasSerial
      ? Array.from({ length: b.quantity }, (_, k) => `${it.name}-${String(k + 1).padStart(5, "0")}`)
      : undefined;
    if (serials)
      for (const s of serials)
        R("serial-no").push({
          id: id(),
          name: s,
          itemCode: it.name,
          warehouse: WH.bright,
          status: "Active",
          purchaseDoc: "Opening",
          purchaseDate: date,
          supplier: b.supplierName,
          warrantyExpiry: isoDate(addDays(new Date(date + "T00:00:00"), 365)),
        });
    recordSLE(dd, {
      itemCode: it.name,
      warehouse: WH.bright,
      qty: b.quantity,
      rate: it.valuationRate,
      date,
      voucherType: "Opening Stock",
      voucherNo: "STE-OPENING",
    });
  }
  // raw: every import is a batch; push exports later if there wasn't enough stock on the day
  const bal = new Map<string, number>();
  const events = [
    ...d.imports.map((i) => ({ kind: "in" as const, date: i.arrivalDate, i })),
    ...d.exports.map((x) => ({ kind: "out" as const, date: x.exportDate, x })),
  ].sort((a, b) => a.date.localeCompare(b.date) || (a.kind === "in" ? -1 : 1));
  const pendingOut: typeof d.exports = [];
  const flush = (date: string) => {
    for (const x of [...pendingOut]) {
      const have = bal.get(x.product) ?? 0;
      if (have >= x.quantity) {
        if (x.exportDate < date) x.exportDate = date;
        bal.set(x.product, have - x.quantity);
        const it = itemByRef.get(x.product)!;
        recordSLE(dd, {
          itemCode: it.name,
          warehouse: WH.raw,
          qty: -x.quantity,
          rate: it.valuationRate,
          date: x.exportDate,
          voucherType: "Delivery (export)",
          voucherNo: x.shipmentNo,
        });
        pendingOut.splice(pendingOut.indexOf(x), 1);
      }
    }
  };
  for (const e of events) {
    if (e.kind === "in") {
      const it = itemByRef.get(e.i.product)!;
      const batchNo = `${it.name}-${e.i.arrivalDate.replace(/-/g, "").slice(2)}-${e.i.id}`;
      R("batch").push({
        id: id(),
        name: batchNo,
        itemCode: it.name,
        mfgDate: e.i.arrivalDate,
        expiryDate: isoDate(addDays(new Date(e.i.arrivalDate + "T00:00:00"), e.i.shelfLifeDays)),
        supplier: e.i.supplier,
      });
      bal.set(e.i.product, (bal.get(e.i.product) ?? 0) + e.i.quantity);
      recordSLE(dd, {
        itemCode: it.name,
        warehouse: WH.raw,
        qty: e.i.quantity,
        rate: e.i.costPerKg,
        date: e.i.arrivalDate,
        voucherType: "Purchase Receipt",
        voucherNo: `IMP-${e.i.id}`,
        batchNo,
      });
      flush(e.date);
    } else {
      pendingOut.push(e.x);
      flush(e.date);
    }
  }
  // exports that never had enough stock: shrink them to what's left
  for (const x of pendingOut) {
    const have = bal.get(x.product) ?? 0;
    x.quantity = Math.max(0, Math.floor(have * 0.5));
    if (!x.quantity) continue;
    bal.set(x.product, have - x.quantity);
    const it = itemByRef.get(x.product)!;
    recordSLE(dd, {
      itemCode: it.name,
      warehouse: WH.raw,
      qty: -x.quantity,
      rate: it.valuationRate,
      date: x.exportDate,
      voucherType: "Delivery (export)",
      voucherNo: x.shipmentNo,
    });
  }
  d.exports = d.exports.filter((x) => x.quantity > 0);
  for (const t of d.transactions)
    if (t.type === "selling" && t.section === "raw-material") {
      const x = d.exports.find((e) => t.description.startsWith(`Export ${e.shipmentNo}:`));
      if (x) {
        t.date = x.exportDate;
        t.amount = x.quantity * x.pricePerKg;
        t.description = `Export ${x.shipmentNo}: ${x.product} ${x.quantity} kg`;
      }
    }

  /* ---------- opening balances (start of the financial year) ---------- */
  const stockValue =
    d.grocery.reduce((s, g) => s + (g.storeQty + g.shelfQty) * g.costPrice, 0) +
    items
      .filter((i) => i.section === "bright-idea")
      .reduce((s, i) => s + (d.bright.find((b) => b.id === i.refId)?.quantity ?? 0) * i.valuationRate, 0) +
    items
      .filter((i) => i.section === "raw-material")
      .reduce((s, i) => s + (bal.get(i.refId) ?? 0) * i.valuationRate, 0);
  const gl0 = allGL(dd);
  const stockMoves = gl0.filter((e) => e.account === "stock").reduce((s, e) => s + e.debit - e.credit, 0);
  const bankMoves = gl0.filter((e) => e.account === "hdfc").reduce((s, e) => s + e.debit - e.credit, 0);
  const openingStock = Math.max(usdR(250000), round2(stockValue - stockMoves));
  const openingHdfc = Math.max(usdR(3500000), round2(-bankMoves + usdR(1800000)));
  const opening = {
    hdfc: openingHdfc,
    sbi: usdR(850000),
    cash: usdR(150000),
    stock: openingStock,
    equipment: usdR(1800000),
    vehicles: usdR(950000),
  };
  const totalDr = Object.values(opening).reduce((s, v) => s + v, 0);
  const loan = usdR(1500000);
  core.counters["JV"] = 1;
  R("journal-entry").push({
    id: id(),
    name: "JV-0001",
    docstatus: 1,
    entryType: "Opening Entry",
    postingDate: FY_START,
    remark: "Opening balances for the financial year",
    rows: [
      ...Object.entries(opening).map(([account, debit]) => ({
        account,
        debit,
        credit: 0,
        costCenter: CC.general,
      })),
      { account: "loan", debit: 0, credit: loan, costCenter: CC.general },
      { account: "capital", debit: 0, credit: round2(totalDr - loan), costCenter: CC.general },
    ],
    totalDebit: totalDr,
    totalCredit: totalDr,
    createdBy: "Admin",
  });
  for (const r of R("journal-entry")[0].rows!)
    core.gl.push({
      id: `op-${r.account}`,
      date: FY_START,
      account: r.account,
      debit: r.debit,
      credit: r.credit,
      voucherType: "Journal Entry",
      voucherNo: "JV-0001",
      costCenter: CC.general,
      remarks: "Opening",
    });

  // tidy party names on old transactions so reports group them
  for (const t of d.transactions) if (t.type === "selling") t.party = normParty(t.party);

  return core;
}
