// Keeps the demo data alive: if the app hasn't been opened for a few days, the counters "trade"
// the missing days (real POS bills through the normal posting), so this month is never empty.

import type { ErpData, User } from "../types";
import type { Row } from "./types";
import { addDays, isoDate, today } from "../utils";
import { DOCTYPES, newRec, saveRec, submitRec } from "./doctypes";
import { recs } from "./ledger";
import { posShift } from "./seedStores";
import { buildSalesHistory } from "./history";

export function keepDemoFresh(d: ErpData, now = today()): number {
  // older saved data: add the monthly history that trends use for the long periods
  if (!d.salesHistory) d.salesHistory = buildSalesHistory(d, now);
  if (d.settings.demoTopUp === false) return 0;
  const bills = recs(d, "pos-invoice").filter((b) => b.docstatus === 1);
  if (!bills.length) return 0;
  const last = bills.reduce((m, b) => (b.postingDate > m ? b.postingDate : m), "");
  const todayStr = isoDate(now);
  if (last >= todayStr) return 0;
  const gap = Math.min(30, Math.round((Date.parse(todayStr) - Date.parse(last)) / 864e5));
  if (gap <= 0) return 0;

  // a repeatable "random" per day, so the same gap always fills the same way
  let seed = Number(todayStr.replace(/-/g, "")) % 2147483647;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const int = (a: number, b: number) => Math.floor(rnd() * (b - a + 1)) + a;
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const at = (n: number, h: number, m = 0) => {
    const t = addDays(now, -n);
    t.setHours(h, m, 0, 0);
    return t;
  };
  const day = (n: number) => isoDate(addDays(now, -n));
  const fails: string[] = [];
  const before = bills.length;

  // close yesterday's tills first (a cashier can only have one open shift)
  for (const oe of recs(d, "pos-opening-entry").filter((x) => x.docstatus === 1 && x.status === "Open")) {
    const u = d.users.find((x) => x.name === oe.user || x.name === oe.cashier || x.name === oe.owner);
    const by = u ?? d.users.find((x) => x.role === "admin")!;
    const c = newRec(d, DOCTYPES["pos-closing-entry"], by, { openingEntry: oe.name, postingDate: oe.postingDate });
    DOCTYPES["pos-closing-entry"].compute!(d, c);
    c.payments = (c.payments ?? []).map((p: Row) => ({ ...p, counted: p.expected }));
    const e = saveRec(d, DOCTYPES["pos-closing-entry"], c) ?? submitRec(d, DOCTYPES["pos-closing-entry"], c.id, by);
    if (e) fails.push(`close ${oe.name}: ${e}`);
  }

  const counters: { prof: string; user?: User }[] = [
    { prof: "pos-grocery", user: d.users.find((u) => u.name === "Anita Singh") },
    { prof: "pos-bright", user: d.users.find((u) => u.name === "Ravi Kumar") },
    ...recs(d, "pos-profile")
      .filter((p) => p.storeId && !p.disabled)
      .map((p) => ({ prof: p.id as string, user: d.users.find((u) => u.role === "store" && u.storeId === p.storeId) })),
  ];
  for (let n = gap - 1; n >= 0; n--)
    for (const c of counters) {
      if (!c.user) continue;
      // today: some tills are still open and haven't rung up much yet
      posShift(d, c.user, c.prof, n, n === 0 ? int(1, 3) : int(3, 7), n !== 0, int, pick, at, day, fails);
    }
  if (fails.length && typeof console !== "undefined") console.warn("demo top-up:", fails.slice(0, 8));
  return recs(d, "pos-invoice").filter((b) => b.docstatus === 1).length - before;
}
