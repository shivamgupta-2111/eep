// eight stores across Canada, supplied from the warehouse, with a few weeks of history
import type { ErpData, User } from "../types";
import type { Row } from "./types";
import { addDays, isoDate, today } from "../utils";
import { DOCTYPES, newRec, saveRec, submitRec } from "./doctypes";
import { WH, getRec, legacyQty, recs } from "./ledger";
import { posItems } from "./pos";
import { POINTS_ACCOUNT, POINTS_MODE, loyaltySettings, redeemLimit } from "./loyalty";
import { approve, dispatch, pack, receive, reject, requestStock, storeStock, transferById } from "./stores";
import { cashInHand, postStoreCount, receiveBack, sendBack, storeCashEntry, writeOff } from "./storeOps";

const STORES: [string, string, string, string][] = [
  ["Downtown Toronto", "Toronto, ON", "Neha Gupta", "220 Yonge St, Toronto, ON M5B 2H1"],
  ["Vancouver Kitsilano", "Vancouver, BC", "Rohit Bansal", "2150 W 4th Ave, Vancouver, BC V6K 1N6"],
  ["Montreal Plateau", "Montreal, QC", "Priya Nair", "4325 Rue Saint-Denis, Montreal, QC H2J 2K9"],
  ["Calgary Beltline", "Calgary, AB", "Sameer Khan", "1101 17 Ave SW, Calgary, AB T2T 0B4"],
  ["Ottawa ByWard Market", "Ottawa, ON", "Kavya Reddy", "55 ByWard Market Sq, Ottawa, ON K1N 9C3"],
  ["Edmonton Whyte Ave", "Edmonton, AB", "Aman Chopra", "10330 82 Ave NW, Edmonton, AB T6E 1Z8"],
  ["Winnipeg Exchange", "Winnipeg, MB", "Divya Menon", "123 Bannatyne Ave, Winnipeg, MB R3B 0R3"],
  ["Halifax Waterfront", "Halifax, NS", "Karan Sethi", "1869 Upper Water St, Halifax, NS B3J 1S9"],
];
const AREA_CODES = ["416", "604", "514", "403", "613", "780", "204", "902"];

const VEHICLES = ["ON BXTR 482", "ON CKLM 117", "AB BRT 4093", "BC LK7 66P"];
const DRIVERS: [string, string][] = [
  ["Ramesh Yadav", "416-555-0142"],
  ["Sunil Kumar", "416-555-0187"],
  ["Mukesh Tiwari", "647-555-0119"],
  ["Imran Ali", "905-555-0163"],
];

export function seedStores(d: ErpData, rnd: () => number) {
  const int = (a: number, b: number) => Math.floor(rnd() * (b - a + 1)) + a;
  const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const shuffle = <T>(a: T[]) => [...a].sort(() => rnd() - 0.5);
  const fails: string[] = [];
  const ok = (e: string | null | { error: string } | object, what: string) => {
    const msg = typeof e === "string" ? e : e && "error" in e ? e.error : null;
    if (msg) fails.push(`${what}: ${msg}`);
    return !msg;
  };
  const at = (n: number, h: number, m = 0) => {
    const t = addDays(today(), -n);
    t.setHours(h, m, 0, 0);
    return t;
  };
  const day = (n: number) => isoDate(addDays(today(), -n));

  const admin = d.users.find((u) => u.role === "admin")!;
  const rep = d.users.find((u) => u.name === "Ravi Kumar") ?? admin;

  /* masters: transit + one stock location, cost centre, counter and manager per store */
  recs(d, "warehouse").push({
    id: WH.transit,
    name: WH.transit,
    warehouseName: "Goods In Transit",
    section: "transit",
    address: "On the road to stores",
  });
  d.erp.accounts.push({
    id: "store-cash",
    name: "Cash at Stores",
    number: "1115",
    parent: "current-assets",
    isGroup: true,
    rootType: "Asset",
    accountType: "",
  });
  const managers: User[] = [];
  STORES.forEach(([area, city, manager, address], i) => {
    const code = `S${String(i + 1).padStart(2, "0")}`;
    const id = `store-${code.toLowerCase()}`;
    const wh = `WH-${code}`;
    const storeName = `${area} Store`;
    d.erp.accounts.push({
      id: `cash-${code.toLowerCase()}`,
      name: `Cash - ${storeName}`,
      number: `1115${i + 1}`,
      parent: "store-cash",
      isGroup: false,
      rootType: "Asset",
      accountType: "Cash",
    });
    recs(d, "warehouse").push({ id: wh, name: wh, warehouseName: `${storeName}`, section: "store", address });
    recs(d, "store").push({
      id,
      name: code,
      storeName,
      city,
      address,
      phone: `(${AREA_CODES[i]}) ${int(100, 999)}-${int(1000, 9999)}`,
      manager,
      warehouse: wh,
      deliveryDays: i >= 5 ? 2 : 1,
      disabled: false,
    });
    recs(d, "pos-profile").push({
      id: `pos-${code.toLowerCase()}`,
      name: `${area} Counter`,
      section: "all",
      storeId: id,
      warehouse: wh,
      priceList: "Standard Selling",
      customer: "Walk-in Customer",
      maxDiscount: 5,
      allowCredit: false,
      disabled: false,
      payments: [
        { mode: "Cash", account: `cash-${code.toLowerCase()}`, isDefault: true },
        { mode: "Debit", account: "hdfc", isDefault: false },
        { mode: "Card", account: "hdfc", isDefault: false },
      ],
    });
    const u: User = {
      id: `u-${code.toLowerCase()}`,
      name: manager,
      email: `store${i + 1}@erp.com`,
      password: "store123",
      role: "store",
      active: true,
      sections: ["grocery", "bright-idea", "raw-material"],
      monthlySalesTarget: 2500,
      weeklyTaskTarget: 0,
      storeId: id,
    };
    d.users.push(u);
    managers.push(u);
  });
  const storeList = recs(d, "store");

  /* what a store might ask for */
  const items = recs(d, "item").filter((it) => !it.disabled && !it.hasSerial);
  const basket = () => {
    const g = shuffle(items.filter((x) => x.section === "grocery")).slice(0, int(6, 9));
    const b = shuffle(items.filter((x) => x.section === "bright-idea")).slice(0, int(2, 4));
    const r = shuffle(items.filter((x) => x.section === "raw-material")).slice(0, int(1, 2));
    const lines: { itemCode: string; qty: number }[] = [];
    for (const it of [...g, ...b, ...r]) {
      const src =
        it.section === "grocery" ? WH.groceryStore : it.section === "bright-idea" ? WH.bright : WH.raw;
      const have = legacyQty(d, it, src);
      const want =
        it.section === "raw-material" ? int(30, 80) : it.section === "bright-idea" ? int(4, 10) : int(12, 30);
      const qty = Math.min(want, Math.floor(have * 0.09));
      if (qty >= (it.section === "raw-material" ? 5 : 2)) lines.push({ itemCode: it.name, qty });
    }
    return lines;
  };

  const driverFor = (k: number) => {
    const [driver, driverPhone] = DRIVERS[k % DRIVERS.length];
    return { vehicleNo: VEHICLES[k % VEHICLES.length], driver, driverPhone };
  };

  /** walk a request through the pipeline, stopping at `until` */
  const flow = (
    s: number,
    n: number,
    until: "Requested" | "Approved" | "Packed" | "In transit" | "Received" | "Issues" | "Rejected",
    opts: {
      priority?: string;
      notes?: string;
      byAdmin?: boolean;
      extra?: { itemCode: string; qty: number }[];
    } = {},
  ) => {
    const st = storeList[s];
    const mgr = managers[s];
    const extra = opts.extra ?? [];
    const lines = [...basket().filter((l) => !extra.some((x) => x.itemCode === l.itemCode)), ...extra];
    if (!lines.length) return;
    const res = requestStock(d, opts.byAdmin ? admin : mgr, st.name, lines, {
      date: day(n),
      when: at(n, 9, int(0, 50)),
      priority: opts.priority,
      notes:
        opts.notes ??
        pick(["Weekly restock", "Weekend rush coming", "Running low on staples", "Regular order"]),
      requiredBy: day(n - 2),
    });
    if (!ok(res, `request ${st.name}`) || !("id" in res)) return;
    const id = res.id;
    if (until === "Requested") return;
    if (until === "Rejected") {
      ok(reject(d, admin, id, "Duplicate of the earlier request. Merged into it.", at(n, 11)), "reject");
      return;
    }
    const t = transferById(d, id)!;
    // approve most lines in full, trim the odd one
    const approved = Object.fromEntries(
      t.rows!.map((r: Row) => [
        r.itemCode,
        rnd() < 0.15 && !extra.some((x) => x.itemCode === r.itemCode)
          ? Math.max(1, Math.floor(r.requestedQty * 0.6))
          : r.requestedQty,
      ]),
    );
    if (!ok(approve(d, admin, id, approved, "", at(n, 10, int(0, 59))), "approve") || until === "Approved")
      return;
    if (
      !ok(
        pack(
          d,
          rep,
          id,
          {},
          { packages: int(3, 9), sealNo: `SL-${int(10000, 99999)}` },
          at(n, 13, int(0, 59)),
        ),
        "pack",
      )
    )
      return;
    if (until === "Packed") return;
    if (
      !ok(dispatch(d, rep, id, driverFor(s + n), at(n, 15, int(0, 40))), "dispatch") ||
      until === "In transit"
    )
      return;
    const got: Record<string, { received: number; damaged: number }> = {};
    if (until === "Issues") {
      const rows = t.rows!.filter((r: Row) => r.pickedQty > 2);
      const bad = rows[0];
      const shortRow = rows[1];
      if (bad) got[bad.itemCode] = { received: bad.pickedQty - 2, damaged: 2 };
      if (shortRow) got[shortRow.itemCode] = { received: shortRow.pickedQty - 1, damaged: 0 };
    }
    const recvDay = Math.max(0, n - (Number(st.deliveryDays) || 1));
    ok(
      receive(
        d,
        mgr,
        id,
        got,
        until === "Issues" ? "Two packs crushed, one carton short" : "",
        at(recvDay, 10, int(0, 59)),
      ),
      "receive",
    );
  };

  /* history: opening stock, then a restock, then today's pipeline */
  storeList.forEach((_, s) =>
    flow(s, 20, "Received", { byAdmin: true, notes: "Opening stock for the store" }),
  );
  storeList.forEach((_, s) => flow(s, 11 - (s % 3), s === 2 ? "Issues" : "Received"));

  // store POS: a week of shifts
  for (let n = 7; n >= 0; n--)
    storeList.forEach((st, s) => {
      if (n === 0 && s >= 4) return; // half the stores haven't opened their till yet today
      posShift(
        d,
        managers[s],
        `pos-s${String(s + 1).padStart(2, "0")}`,
        n,
        n === 0 ? 2 : int(3, 6),
        n !== 0,
        int,
        pick,
        at,
        day,
        fails,
      );
    });

  // back office: expenses, bank deposits, a shelf count, write-offs and returns
  storeList.forEach((st, s) => {
    const mgr = managers[s];
    const sid = st.id;
    const deposit = (n: number) => {
      const cash = cashInHand(d, st, day(n));
      if (cash > 40)
        ok(
          storeCashEntry(
            d,
            mgr,
            sid,
            {
              kind: "Deposit",
              amount: Math.floor((cash * 0.7) / 10) * 10,
              bank: "hdfc",
              reference: `DEP${int(10000, 99999)}`,
            },
            at(n, 18, 30),
          ),
          "deposit",
        );
    };
    // in date order, the way a manager would enter them
    ok(
      storeCashEntry(
        d,
        mgr,
        sid,
        {
          kind: "Expense",
          amount: int(3, 9) * 2,
          category: "Tea & staff welfare",
          note: "Week's tea and water",
        },
        at(5, 12),
      ),
      "expense",
    );
    deposit(5);
    ok(
      storeCashEntry(
        d,
        mgr,
        sid,
        {
          kind: "Expense",
          amount: int(2, 5) * 3,
          category: "Cleaning & supplies",
          note: "Mop heads, cleaner",
        },
        at(2, 11),
      ),
      "expense",
    );
    deposit(2);
    if (s % 2 === 0) {
      const cash = cashInHand(d, st, day(1));
      const bill = Math.min(int(30, 58), Math.floor(cash * 0.8));
      if (bill > 0)
        ok(
          storeCashEntry(
            d,
            mgr,
            sid,
            {
              kind: "Expense",
              amount: bill,
              category: "Electricity",
              reference: `HYD-${int(100000, 999999)}`,
            },
            at(1, 16),
          ),
          "expense",
        );
    }
    const stock = storeStock(d, st).filter((x) => x.qty > 3);
    const counted = Object.fromEntries(
      shuffle(stock)
        .slice(0, 8)
        .map((x) => [x.code, rnd() < 0.3 ? Math.max(0, x.qty - int(1, 2)) : x.qty]),
    );
    ok(postStoreCount(d, mgr, sid, counted, "Weekly shelf count", at(3, 20)), "count");
  });
  {
    const st = storeList[1];
    const x = storeStock(d, st).filter((y) => y.section === "grocery" && y.qty > 3)[0];
    if (x)
      ok(
        writeOff(
          d,
          managers[1],
          st.id,
          [{ itemCode: x.code, qty: 2 }],
          "Damaged",
          "Packs torn in the rack",
          at(2, 15),
        ),
        "write-off",
      );
    const st2 = storeList[4];
    const y = storeStock(d, st2).filter((z) => z.qty > 3)[0];
    if (y)
      ok(
        writeOff(d, managers[4], st2.id, [{ itemCode: y.code, qty: 1 }], "Expired", "", at(1, 10)),
        "write-off",
      );
    const back = (s: number, n: number, receive: boolean) => {
      const items = storeStock(d, storeList[s])
        .filter((z) => z.qty > 6)
        .slice(0, 2);
      if (!items.length) return;
      const res = sendBack(
        d,
        managers[s],
        storeList[s].id,
        items.map((z) => ({ itemCode: z.code, qty: z.uom === "Kg" || z.uom === "kg" ? 5 : 1 })),
        { reason: "Slow seller, not moving", vehicleNo: "ON BXTR 482" },
        at(n, 17),
      );
      if (ok(res, "send back") && receive && "name" in res)
        ok(receiveBack(d, rep, res.name, at(n - 1, 11)), "receive back");
    };
    back(2, 4, true);
    back(5, 0, false);
  }

  // a slow Bright Idea line: the holiday order takes every last one
  const ghee = recs(d, "item")
    .filter((x) => x.section === "bright-idea" && !x.hasSerial && legacyQty(d, x, WH.bright) > 0)
    .sort((a, b) => legacyQty(d, a, WH.bright) - legacyQty(d, b, WH.bright))[0];
  const lastGhee = ghee ? legacyQty(d, ghee, WH.bright) : 0;
  flow(0, 1, "In transit", {
    priority: "Urgent",
    notes: "Holiday stock-up",
    extra: lastGhee > 0 ? [{ itemCode: ghee.name, qty: lastGhee }] : [],
  });
  flow(5, 2, "In transit");
  flow(1, 0, "Packed");
  flow(2, 0, "Approved");
  // Calgary Beltline wants more rice than the warehouse has
  const rice = recs(d, "item").find((x) => /basmati/i.test(x.itemName))!;
  flow(3, 0, "Requested", {
    priority: "Urgent",
    notes: "Out of rice and flour",
    extra: [{ itemCode: rice.name, qty: legacyQty(d, rice, WH.groceryStore) + 200 }],
  });
  flow(4, 0, "Requested");
  flow(6, 3, "Issues");
  flow(7, 3, "Rejected", { notes: "Extra order" });
  flow(7, 2, "Received");

  if (fails.length && typeof console !== "undefined") console.warn("seed stores:", fails.slice(0, 12));
  return fails;
}

export function posShift(
  d: ErpData,
  u: User,
  profId: string,
  n: number,
  bills: number,
  close: boolean,
  int: (a: number, b: number) => number,
  pick: <T>(a: T[]) => T,
  at: (n: number, h: number, m?: number) => Date,
  day: (n: number) => string,
  fails: string[],
) {
  const prof = getRec(d, "pos-profile", profId);
  if (!prof) return;
  const run = (dt: string, r: Row) => {
    const T = DOCTYPES[dt];
    const e = saveRec(d, T, r as never) ?? submitRec(d, T, r.id, u);
    if (e) fails.push(`${dt}: ${e}`);
    return e ? null : recs(d, dt).find((x) => x.id === r.id)!;
  };
  const oe = run(
    "pos-opening-entry",
    newRec(d, DOCTYPES["pos-opening-entry"], u, {
      posProfile: prof.name,
      postingDate: day(n),
      balances: prof.payments.map((p: Row) => ({
        mode: p.mode,
        openingAmount: p.mode === "Cash" ? 200 : 0,
      })),
    }),
  );
  if (!oe) return;
  oe.periodStart = at(n, 9, int(30, 55)).toISOString();
  for (let b = 0; b < bills; b++) {
    const stock = posItems(d, prof).filter((i) => !i.serial && i.stock >= 3 && i.price > 0);
    if (!stock.length) break;
    const chosen = [
      ...new Map(Array.from({ length: int(1, 3) }, () => pick(stock)).map((l) => [l.code, l])).values(),
    ];
    const r = newRec(d, DOCTYPES["pos-invoice"], u, {
      posProfile: prof.name,
      openingEntry: oe.name,
      postingDate: day(n),
      postingTime: `${String(10 + Math.floor((b / bills) * 9)).padStart(2, "0")}:${String(int(0, 59)).padStart(2, "0")}`,
      cashier: u.name,
      customer: "Walk-in Customer",
      rows: chosen.map((l) => ({
        itemCode: l.code,
        itemName: l.name,
        uom: l.uom,
        qty: l.uom === "kg" ? int(2, 5) : int(1, 2),
        rate: l.price,
        discountPct: 0,
        gstRate: l.gst,
        warehouse: prof.warehouse,
      })),
    });
    const total = r.roundedTotal;
    r.payments =
      int(0, 9) < 5
        ? [{ mode: "Cash", account: prof.payments[0].account, amount: Math.ceil(total / 5) * 5 }]
        : [{ mode: int(0, 4) ? "Debit" : "Card", account: "hdfc", amount: total }];
    // loyalty members (once there are some): about 2 in 5 bills, and now and then they pay part with points
    const members = (d.loyalty?.members ?? []).filter(
      (m) => m.joinedOn <= day(n) && (!prof.storeId || !m.storeId || m.storeId === prof.storeId),
    );
    if (members.length && int(0, 9) < 4) {
      const m = pick(members);
      r.loyaltyMember = m.id;
      const lim = redeemLimit(d, m.id, total);
      if (lim.points && int(0, 9) < 4) {
        const pts = Math.max(loyaltySettings(d).minRedeem, Math.floor(lim.points * (0.5 + int(0, 5) / 10)));
        const value = Math.round(Math.min(lim.points, pts) * loyaltySettings(d).pointValue * 100) / 100;
        r.payments = [
          {
            mode: POINTS_MODE,
            account: POINTS_ACCOUNT,
            amount: value,
            reference: `${Math.min(lim.points, pts)} pts`,
          },
          { mode: "Card", account: "hdfc", amount: Math.round((total - value) * 100) / 100 },
        ];
      }
    }
    run("pos-invoice", r);
  }
  if (!close) return;
  const c = newRec(d, DOCTYPES["pos-closing-entry"], u, { openingEntry: oe.name, postingDate: day(n) });
  DOCTYPES["pos-closing-entry"].compute!(d, c);
  c.payments = c.payments.map((p: Row) => ({ ...p, counted: p.expected }));
  const done = run("pos-closing-entry", c);
  if (done) done.periodEnd = at(n, 21, int(0, 20)).toISOString();
}
