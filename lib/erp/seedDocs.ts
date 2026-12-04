import type { ErpData, User } from "../types";
import type { Rec } from "./types";
import { addDays, isoDate, today, usd, usdR } from "../utils";
import {
  DOCTYPES,
  makePurchaseOrders,
  newRec,
  openInvoices,
  receiptFromPO,
  saveRec,
  submitRec,
} from "./doctypes";
import { CC, WH, allGL, item, recs, round2 } from "./ledger";
import { FY_LABEL } from "./seed";

const day = (n: number) => isoDate(addDays(today(), -n));

/** sample documents, created through the same code users go through */
export function seedDocs(d: ErpData, rnd: () => number) {
  const admin: User = d.users.find((u) => u.role === "admin")!;
  const ravi: User = d.users.find((u) => u.name === "Ravi Kumar") ?? admin;
  const int = (a: number, b: number) => Math.floor(rnd() * (b - a + 1)) + a;
  const fails: string[] = [];

  const make = (dt: string, init: Partial<Rec>, opts: { submit?: boolean; user?: User } = {}): Rec | null => {
    const T = DOCTYPES[dt];
    const u = opts.user ?? admin;
    const r = newRec(d, T, u, init);
    for (const row of r.rows ?? [])
      if (row.itemCode && !row.itemName) row.itemName = item(d, row.itemCode)?.itemName;
    const e = saveRec(d, T, r);
    if (e) {
      fails.push(`${dt}: ${e}`);
      return null;
    }
    if (opts.submit !== false && T.submittable) {
      const s = submitRec(d, T, r.id, u);
      if (s) fails.push(`${dt} ${r.name}: ${s}`);
    }
    return recs(d, dt).find((x) => x.id === r.id) ?? null;
  };
  const code = (name: string) => recs(d, "item").find((i) => i.itemName.startsWith(name))!.name;
  const row = (name: string, qty: number, extra: Record<string, unknown> = {}) => {
    const it = recs(d, "item").find((i) => i.itemName.startsWith(name))!;
    return { itemCode: it.name, qty, warehouse: it.defaultWarehouse, ...extra };
  };

  /* selling */
  const q1 = make("quotation", {
    customer: "Green Valley Restaurant Group Inc.",
    postingDate: day(12),
    validTill: day(-3),
    rows: [row("Basmati Rice", 40), row("Canola Oil", 60), row("Chicken Breast", 50)],
  });
  make("quotation", {
    customer: "CityMart Retail Group Inc.",
    postingDate: day(5),
    validTill: day(-10),
    rows: [row("Marie Biscuits", 120), row("Orange Pekoe Tea", 30), row("Sugar", 100)],
  });
  const q3 = make("quotation", {
    customer: "Prestige Lighting Design Inc.",
    postingDate: day(20),
    validTill: day(5),
    taxTemplate: "Sales Tax 13%",
    rows: [row("LED Bulb", 100), row("Emergency Lamp", 20)],
  });
  const q4 = make("quotation", {
    customer: "HomeStore Canada Inc.",
    postingDate: day(34),
    validTill: day(19),
    taxTemplate: "Sales Tax 13%",
    rows: [row("Table Lamp", 15)],
  });
  if (q4) q4.status = "Lost";

  const invoices: (Rec | null)[] = [];
  invoices.push(
    make("sales-invoice", {
      customer: "Harbourview Hospitality Supply Co.",
      postingDate: day(52),
      dueDate: day(22),
      updateStock: true,
      rows: [row("Basmati Rice", 25), row("Extra Virgin Olive Oil", 30)],
    }),
  );
  invoices.push(
    make("sales-invoice", {
      customer: "Ridgeway Electrical Contractors Ltd.",
      postingDate: day(44),
      dueDate: day(14),
      updateStock: true,
      taxTemplate: "Sales Tax 13%",
      rows: [row("Ceiling Fan", 6), row("Extension Board", 20)],
    }),
  );
  invoices.push(
    make("sales-invoice", {
      customer: "Annapurna Foods Inc.",
      postingDate: day(38),
      dueDate: day(8),
      updateStock: true,
      taxTemplate: "Zero Rated",
      rows: [row("Wheat", 600), row("Chickpeas", 250)],
    }),
  );
  invoices.push(
    make("sales-invoice", {
      customer: "CityMart Retail Group Inc.",
      postingDate: day(26),
      dueDate: day(-4),
      updateStock: true,
      priceList: "Wholesale",
      taxTemplate: "Sales Tax 13%",
      rows: [row("Potato Chips", 80), row("Instant Ramen", 40), row("Tomato Ketchup", 24)],
    }),
  );
  invoices.push(
    make("sales-invoice", {
      customer: "Green Valley Restaurant Group Inc.",
      postingDate: day(15),
      dueDate: day(-15),
      updateStock: true,
      rows: [row("Basmati Rice", 20), row("Sugar", 30), row("Atlantic Salmon", 15)],
    }),
  );
  invoices.push(
    make("sales-invoice", {
      customer: "Prestige Lighting Design Inc.",
      postingDate: day(9),
      dueDate: day(-21),
      updateStock: true,
      taxTemplate: "Sales Tax 13%",
      rows: [row("LED Bulb", 60), row("Emergency Lamp", 8)],
    }),
  );
  if (q3) q3.status = "Ordered";

  // delivery notes: one billed, one waiting, one draft with a pick list and packing slip
  const dn1 = make("delivery-note", {
    customer: "Global Agri Exports Ltd.",
    postingDate: day(18),
    taxTemplate: "Zero Rated",
    vehicleNo: "ON BTRK 223",
    driver: "VRL Logistics",
    rows: [row("Maize", 400), row("Mung Beans", 150)],
  });
  if (dn1) {
    const T = DOCTYPES["delivery-note"];
    const map = T.makes!.find((m) => m.target === "sales-invoice")!.map(d, dn1);
    invoices.push(make("sales-invoice", { ...map, postingDate: day(17), dueDate: day(-13) }));
  }
  make("delivery-note", {
    customer: "Al Noor International Trading Ltd.",
    postingDate: day(4),
    taxTemplate: "Zero Rated",
    vehicleNo: "ON CXLM 901",
    driver: "Maersk",
    rows: [row("Onion", 300)],
  });
  const dn3 = make(
    "delivery-note",
    {
      customer: "Green Valley Restaurant Group Inc.",
      postingDate: day(0),
      fromQuotation: q1?.name,
      rows: [row("Basmati Rice", 40), row("Canola Oil", 60), row("Chicken Breast", 50)],
    },
    { submit: false },
  );
  if (dn3) {
    const T = DOCTYPES["delivery-note"];
    make("pick-list", T.makes!.find((m) => m.target === "pick-list")!.map(d, dn3), {
      submit: false,
      user: ravi,
    });
    make(
      "packing-slip",
      { ...T.makes!.find((m) => m.target === "packing-slip")!.map(d, dn3), toCase: 3 },
      { submit: false, user: ravi },
    );
  }

  // payments: some invoices paid, one partly
  const pay = (inv: Rec | null, frac: number, daysAfter: number) => {
    if (!inv) return;
    const amt = round2(inv.grandTotal * frac);
    make("payment-entry", {
      paymentType: "Receive",
      party: inv.customer,
      postingDate: isoDate(addDays(new Date(inv.postingDate + "T00:00:00"), daysAfter)),
      account: "hdfc",
      amount: amt,
      mode: "Bank Transfer",
      referenceNo: `UTR${int(100000000, 999999999)}`,
      rows: [
        { voucherNo: inv.name, voucherType: "Sales Invoice", outstanding: inv.grandTotal, allocated: amt },
      ],
    });
  };
  pay(invoices[0], 1, 20);
  pay(invoices[1], 1, 25);
  pay(invoices[2], 0.5, 18);
  pay(invoices[6], 1, 9);

  // clear two older unpaid supplier bills
  for (const sup of ["Northern Grain Corporation", "Prairie Agricultural Co-operative Ltd."]) {
    const open = openInvoices(d, "Supplier", sup)
      .filter((o) => o.voucherNo.startsWith("LEG-"))
      .slice(0, 1);
    if (!open.length) continue;
    make("payment-entry", {
      paymentType: "Pay",
      party: sup,
      postingDate: day(int(3, 10)),
      account: "hdfc",
      amount: open[0].outstanding,
      mode: "Bank Transfer",
      referenceNo: `NEFT${int(1000000, 9999999)}`,
      rows: open.map((o) => ({ ...o, allocated: o.outstanding })),
    });
  }

  /* buying */
  const mr1 = make(
    "material-request",
    {
      requestType: "Purchase",
      postingDate: day(6),
      scheduleDate: day(-4),
      reason: "Low stock before the festival week",
      rows: [row("Canola Oil", 120), row("Sugar", 200), row("Orange Pekoe Tea", 60)],
    },
    { user: ravi },
  );
  make(
    "material-request",
    {
      requestType: "Purchase",
      postingDate: day(2),
      scheduleDate: day(-8),
      reason: "Dealer orders coming in",
      rows: [row("LED Tube Light", 100), row("Smart Plug", 40)],
    },
    { user: ravi },
  );
  make(
    "material-request",
    {
      requestType: "Material Transfer",
      postingDate: day(1),
      scheduleDate: day(-1),
      reason: "Refill shelves",
      rows: [
        row("Marie Biscuits", 30, { warehouse: WH.groceryShelf }),
        row("Soy Sauce", 25, { warehouse: WH.groceryShelf }),
      ],
    },
    { user: ravi },
  );
  if (mr1) makePurchaseOrders(d, mr1, admin);

  for (const [sup, f] of [
    ["Metropolitan Wholesale Distributors Inc.", 1.0],
    ["Summit Food Distributors Ltd.", 0.96],
    ["Granite Peak Foods Ltd.", 1.04],
  ] as const) {
    make("supplier-quotation", {
      supplier: sup,
      postingDate: day(int(3, 8)),
      validTill: day(-12),
      terms: "Delivery in 4 days. 30 days credit.",
      rows: [row("Basmati Rice", 100), row("All-Purpose Flour", 80), row("Chicken Breast", 120)].map((r) => ({
        ...r,
        rate: round2((item(d, r.itemCode)!.valuationRate || 2) * f * (0.97 + rnd() * 0.06)),
      })),
    });
  }

  // receipts: part of an open PO, a raw material lot with freight, and LED stock
  const openPO = d.purchaseOrders.find((p) => p.status === "sent" && p.section === "grocery");
  if (openPO) {
    const pr = receiptFromPO(d, openPO.id, admin)!;
    pr.postingDate = day(1);
    pr.rows = pr.rows!.slice(0, 1);
    make("purchase-receipt", pr);
  }
  const prRaw = make("purchase-receipt", {
    supplier: "Northern Grain Corporation",
    postingDate: day(11),
    supplierInvoiceNo: "BG/26/1184",
    taxTemplate: "Purchase Tax 5%",
    rows: [row("Wheat", 2000, { rate: usd(25) }), row("Paddy Rice", 1500, { rate: usd(33) })],
  });
  make("purchase-receipt", {
    supplier: "Lumen Lighting Solutions Inc.",
    postingDate: day(7),
    supplierInvoiceNo: "LI-4471",
    taxTemplate: "Purchase Tax 13%",
    rows: [row("LED Bulb", 200), row("Ceiling Fan", 10)],
  });
  if (prRaw)
    make("landed-cost-voucher", {
      postingDate: day(10),
      distributeBy: "Qty",
      receipts: [{ purchaseReceipt: prRaw.name }],
      charges: [
        { description: "Truck freight to warehouse", account: "eiv", amount: usdR(14500) },
        { description: "Unloading labour", account: "eiv", amount: usdR(3200) },
      ],
    });

  /* stock */
  make(
    "stock-entry",
    {
      purpose: "Material Transfer",
      postingDate: day(3),
      remarks: "Morning shelf refill",
      rows: [
        {
          itemCode: code("Marie Biscuits"),
          qty: 20,
          sWarehouse: WH.groceryStore,
          tWarehouse: WH.groceryShelf,
        },
        { itemCode: code("Potato Chips"), qty: 24, sWarehouse: WH.groceryStore, tWarehouse: WH.groceryShelf },
      ],
    },
    { user: ravi },
  );
  make("stock-entry", {
    purpose: "Material Issue",
    postingDate: day(8),
    remarks: "Damaged in rain leak, written off",
    rows: [{ itemCode: code("Detergent"), qty: 6, sWarehouse: WH.groceryStore }],
  });
  make("stock-entry", {
    purpose: "Material Receipt",
    postingDate: day(21),
    remarks: "Free samples from supplier",
    rows: [{ itemCode: code("Night Lamp"), qty: 12, tWarehouse: WH.bright, basicRate: 0.01 }],
  });
  make("stock-reconciliation", {
    postingDate: day(13),
    remarks: "Monthly count, seasonings and sauces aisle",
    rows: ["Italian Seasoning", "Maple Syrup", "Soy Sauce"].map((n) => {
      const it = recs(d, "item").find((i) => i.itemName.startsWith(n))!;
      const g = d.grocery.find((x) => x.id === it.refId)!;
      return {
        itemCode: it.name,
        warehouse: WH.groceryStore,
        qty: Math.max(0, g.storeQty + int(-4, 1)),
        valuationRate: it.valuationRate,
      };
    }),
  });

  /* accounting */
  for (let m = 1; m <= 7; m++) {
    const date = isoDate(new Date(today().getFullYear(), today().getMonth() - m + 1, 0));
    if (date < `${FY_LABEL.slice(0, 4)}-04-30`) continue;
    make("journal-entry", {
      entryType: "Depreciation Entry",
      postingDate: date,
      remark: "Monthly depreciation on equipment and vehicles",
      rows: [
        { account: "depreciation", debit: usdR(28500), costCenter: CC.general },
        { account: "acc-dep", credit: usdR(28500), costCenter: CC.general },
      ],
    });
    make("journal-entry", {
      entryType: "Bank Entry",
      postingDate: date,
      remark: "Term loan interest",
      rows: [
        { account: "interest", debit: usdR(13750), costCenter: CC.general },
        { account: "hdfc", credit: usdR(13750), costCenter: CC.general },
      ],
    });
    make("journal-entry", {
      entryType: "Contra Entry",
      postingDate: isoDate(addDays(new Date(date + "T00:00:00"), -1)),
      remark: "Counter cash deposited in bank",
      rows: [
        { account: "hdfc", debit: usdR(280000), costCenter: CC.general },
        { account: "cash", credit: usdR(280000), costCenter: CC.general },
      ],
    });
    const fuel = usdR(int(18000, 32000));
    make("journal-entry", {
      entryType: "Bank Entry",
      postingDate: isoDate(addDays(new Date(date + "T00:00:00"), -int(2, 12))),
      remark: "Diesel and delivery van running",
      rows: [
        { account: "transport", debit: fuel, costCenter: CC["raw-material"] },
        { account: "hdfc", credit: fuel, costCenter: CC.general },
      ],
    });
  }
  make("journal-entry", {
    entryType: "Journal Entry",
    postingDate: day(16),
    remark: "Holiday promotion flyers and radio spots",
    rows: [
      { account: "marketing", debit: usdR(42000), costCenter: CC.grocery },
      { account: "creditors", credit: usdR(42000), party: "Shree Printers", costCenter: CC.general },
    ],
  });

  /* budgets */
  const lines = (m: number) => [
    { account: "salary", amount: usdR(1500000) * m },
    { account: "rent", amount: usdR(750000) * m },
    { account: "electricity", amount: usdR(300000) * m },
    { account: "transport", amount: usdR(300000) * m },
    { account: "marketing", amount: usdR(150000) * m },
    { account: "office", amount: usdR(60000) * m },
  ];
  make("budget", {
    name: `Company budget ${FY_LABEL}`,
    costCenter: CC.general,
    fiscalYear: FY_LABEL,
    action: "Warn",
    rows: lines(1),
  });
  make("budget", {
    name: `Raw Material transport ${FY_LABEL}`,
    costCenter: CC["raw-material"],
    fiscalYear: FY_LABEL,
    action: "Stop",
    rows: [{ account: "transport", amount: usdR(260000) }],
  });

  /* bank statement lines + clearance for the RBC account */
  const bankLines = allGL(d).filter(
    (e) => e.account === "hdfc" && e.date >= day(75) && e.voucherNo !== "JV-0001",
  );
  const byVoucher = new Map<string, { date: string; amt: number }>();
  for (const e of bankLines) {
    const v = byVoucher.get(e.voucherNo) ?? { date: e.date, amt: 0 };
    v.amt += e.debit - e.credit;
    byVoucher.set(e.voucherNo, v);
  }
  let k = 0;
  for (const [vno, v] of byVoucher) {
    if (Math.abs(v.amt) < 1) continue;
    const lag = int(0, 3);
    const date = isoDate(addDays(new Date(v.date + "T00:00:00"), lag));
    if (date > day(0) || rnd() < 0.12) continue; // not on the statement yet
    recs(d, "bank-transaction").push({
      id: `bt${++k}`,
      name: `BT-${String(k).padStart(4, "0")}`,
      bankAccount: "RBC Chequing 1002-5012345",
      date,
      description: v.amt > 0 ? `NEFT CR ${vno}` : `NEFT DR ${vno}`,
      deposit: v.amt > 0 ? Math.round(v.amt * 100) / 100 : 0,
      withdrawal: v.amt < 0 ? Math.round(-v.amt * 100) / 100 : 0,
      reference: vno,
      matchedVoucher: date < day(12) ? vno : "",
    });
    if (date < day(12)) d.erp.clearance[vno] = date;
  }
  recs(d, "bank-transaction").push(
    {
      id: "bt-x1",
      name: "BT-X001",
      bankAccount: "RBC Chequing 1002-5012345",
      date: day(9),
      description: "SMS ALERT + ACCOUNT KEEPING CHARGES",
      deposit: 0,
      withdrawal: usd(590),
      reference: "",
      matchedVoucher: "",
    },
    {
      id: "bt-x2",
      name: "BT-X002",
      bankAccount: "RBC Chequing 1002-5012345",
      date: day(5),
      description: "INT.PD SWEEP FD 30042",
      deposit: usd(3840),
      withdrawal: 0,
      reference: "",
      matchedVoucher: "",
    },
  );

  if (fails.length && typeof console !== "undefined") console.warn("seed docs:", fails);
  return fails;
}
