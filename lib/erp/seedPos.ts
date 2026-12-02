// two counters with ten days of shifts, so the POS screens and reports have history
import type { ErpData, User } from "../types";
import type { Rec, Row } from "./types";
import { addDays, isoDate, today } from "../utils";
import { DOCTYPES, newRec, saveRec, submitRec } from "./doctypes";
import { WH, getRec, recs, round2 } from "./ledger";
import { posItems, returnableLines } from "./pos";

const day = (n: number) => isoDate(addDays(today(), -n));
const at = (n: number, h: number, m = 0) => {
  const t = addDays(today(), -n);
  t.setHours(h, m, 0, 0);
  return t;
};

export function seedPOS(d: ErpData, rnd: () => number) {
  const int = (a: number, b: number) => Math.floor(rnd() * (b - a + 1)) + a;
  const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const fails: string[] = [];
  const admin = d.users.find((u) => u.role === "admin")!;
  const anita = d.users.find((u) => u.name === "Anita Singh") ?? admin;
  const ravi = d.users.find((u) => u.name === "Ravi Kumar") ?? admin;

  const payments = (cashAcc = "cash") => [
    { mode: "Cash", account: cashAcc, isDefault: true },
    { mode: "Debit", account: "hdfc", isDefault: false },
    { mode: "Card", account: "hdfc", isDefault: false },
  ];
  recs(d, "pos-profile").push(
    {
      id: "pos-grocery",
      name: "Grocery Counter",
      section: "grocery",
      warehouse: WH.groceryShelf,
      priceList: "Standard Selling",
      customer: "Walk-in Customer",
      maxDiscount: 5,
      allowCredit: false,
      disabled: false,
      payments: payments(),
    },
    {
      id: "pos-bright",
      name: "Bright Idea Counter",
      section: "bright-idea",
      warehouse: WH.bright,
      priceList: "Standard Selling",
      customer: "Walk-in Customer",
      maxDiscount: 10,
      allowCredit: true,
      disabled: false,
      payments: payments(),
    },
  );

  const run = (dt: string, r: Rec, u: User) => {
    const T = DOCTYPES[dt];
    const e = saveRec(d, T, r) ?? submitRec(d, T, r.id, u);
    if (e) fails.push(`${dt}: ${e}`);
    return e ? null : recs(d, dt).find((x) => x.id === r.id)!;
  };

  const tender = (total: number) => {
    const steps = [1, 5, 10, 20, 50, 100];
    const s = pick(steps.filter((x) => x >= total / 20).concat([100]));
    return Math.max(total, Math.ceil(total / s) * s);
  };

  const shift = (n: number, u: User, profId: string, bills: number, close: boolean) => {
    const prof = getRec(d, "pos-profile", profId)!;
    const oe = run(
      "pos-opening-entry",
      newRec(d, DOCTYPES["pos-opening-entry"], u, {
        posProfile: prof.name,
        postingDate: day(n),
        balances: prof.payments.map((p: Row) => ({
          mode: p.mode,
          openingAmount: p.mode === "Cash" ? 2000 : 0,
        })),
      }),
      u,
    );
    if (!oe) return;
    oe.periodStart = at(n, 9, int(0, 20)).toISOString();
    const made: Rec[] = [];
    for (let b = 0; b < bills; b++) {
      const stock = posItems(d, prof).filter((i) => !i.serial && i.stock >= 4 && i.price > 0);
      if (!stock.length) break;
      const lines = Array.from({ length: int(1, prof.section === "grocery" ? 4 : 2) }, () => pick(stock));
      const rows = [...new Map(lines.map((l) => [l.code, l])).values()].map((l) => ({
        itemCode: l.code,
        itemName: l.name,
        uom: l.uom,
        qty: int(1, Math.min(3, l.stock - 2)),
        rate: l.price,
        discountPct: 0,
        gstRate: l.gst,
        warehouse: prof.warehouse,
      }));
      const r = newRec(d, DOCTYPES["pos-invoice"], u, {
        posProfile: prof.name,
        openingEntry: oe.name,
        postingDate: day(n),
        postingTime: `${String(10 + Math.floor((b / bills) * 9)).padStart(2, "0")}:${String(int(0, 59)).padStart(2, "0")}`,
        cashier: u.name,
        customer: "Walk-in Customer",
        additionalDiscountPct: prof.section === "bright-idea" && rnd() < 0.25 ? pick([2, 5]) : 0,
        rows,
      });
      const total = r.roundedTotal;
      const k = rnd();
      r.payments =
        k < 0.5
          ? [{ mode: "Cash", account: "cash", amount: tender(total) }]
          : k < 0.85
            ? [{ mode: "Debit", account: "hdfc", amount: total, reference: `INT${int(100000, 999999)}` }]
            : k < 0.93
              ? [{ mode: "Card", account: "hdfc", amount: total, reference: `XX${int(1000, 9999)}` }]
              : [
                  { mode: "Debit", account: "hdfc", amount: round2(total / 2) },
                  { mode: "Cash", account: "cash", amount: round2(total - round2(total / 2)) },
                ];
      const done = run("pos-invoice", r, u);
      if (done) made.push(done);
    }
    // the odd return
    if (made.length > 3 && rnd() < 0.35) {
      const orig = pick(made);
      const lines = returnableLines(d, orig.name).slice(0, 1);
      if (lines.length) {
        const r = newRec(d, DOCTYPES["pos-invoice"], u, {
          posProfile: prof.name,
          openingEntry: oe.name,
          postingDate: day(n),
          postingTime: "18:10",
          cashier: u.name,
          customer: orig.customer,
          isReturn: true,
          returnAgainst: orig.name,
          remarks: pick(["Damaged pack", "Wrong item picked", "Customer changed mind"]),
          rows: lines.map((l) => ({ ...l, qty: 1, warehouse: prof.warehouse })),
        });
        r.payments = [{ mode: "Cash", account: "cash", amount: r.roundedTotal }];
        run("pos-invoice", r, u);
      }
    }
    if (!close) return;
    const c = newRec(d, DOCTYPES["pos-closing-entry"], u, { openingEntry: oe.name, postingDate: day(n) });
    DOCTYPES["pos-closing-entry"].compute!(d, c);
    const short = rnd() < 0.2 ? pick([-5, -2, 1, -10]) : 0;
    c.payments = c.payments.map((p: Row) => ({
      ...p,
      counted: p.mode === "Cash" ? round2(p.expected + short) : p.expected,
    }));
    c.remarks = short ? (short < 0 ? "Drawer short" : "Drawer over") : "";
    const done = run("pos-closing-entry", c, u);
    if (done) done.periodEnd = at(n, 20, int(0, 30)).toISOString();
  };

  for (let n = 10; n >= 1; n--) {
    shift(n, n % 3 === 0 ? ravi : anita, "pos-grocery", int(5, 8), true);
    if (n % 2 === 0) shift(n, ravi, "pos-bright", int(2, 4), true);
  }
  // Anita's shift is running right now
  shift(0, anita, "pos-grocery", 4, false);

  if (fails.length && typeof console !== "undefined") console.warn("seed pos:", fails.slice(0, 5));
  return fails;
}
