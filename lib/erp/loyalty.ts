// Loyalty programme (Reelo-style): members with their contact details, birthday and anniversary;
// points earned on every counter bill, redeemed at the till like a voucher, tiers by yearly spend,
// and bonus points with a wish on birthdays and anniversaries.
//
// Accounting: earning points posts nothing. Redeeming is a "Points" payment on the POS bill, posted
// to the Loyalty Rewards expense account, so sales stay at full value and the reward shows as a cost.

import type { ErpData } from "../types";
import type { Rec } from "./types";
import { getRec, invalidateGL, recs, round2 } from "./ledger";

export interface LoyaltyMember {
  id: string;
  name: string;
  phone: string;
  email: string;
  birthday: string; // yyyy-mm-dd ("" if not given)
  anniversary: string; // yyyy-mm-dd ("" if not given)
  joinedOn: string;
  storeId?: string; // where they joined
  notes: string;
  optIn: boolean; // agreed to WhatsApp / email messages
}

export type PointsKind = "earn" | "redeem" | "welcome" | "birthday" | "anniversary" | "adjust" | "reverse";

export interface PointsTxn {
  id: string;
  memberId: string;
  date: string;
  kind: PointsKind;
  points: number; // + earned, - used
  billNo?: string;
  note?: string;
  by?: string;
}

export interface Tier {
  name: string;
  minSpend: number; // spend in the last 12 months
  multiplier: number;
}

export interface LoyaltySettings {
  enabled: boolean;
  pointsName?: string; // what customers see, e.g. "Maple Points"
  earnPerDollar: number; // points per $1 paid
  pointValue: number; // $ per point when redeemed
  minRedeem: number; // points needed before they can be used
  maxRedeemPct: number; // most of a bill that can be paid with points
  welcomeBonus: number;
  birthdayBonus: number;
  anniversaryBonus: number;
  tiers: Tier[];
}

export interface Wish {
  memberId: string;
  kind: "birthday" | "anniversary";
  year: number;
  at: string;
  channel: "WhatsApp" | "Email";
  bonus: number;
}

export interface LoyaltyData {
  settings: LoyaltySettings;
  members: LoyaltyMember[];
  txns: PointsTxn[];
  wishes: Wish[];
  seeded?: boolean; // the starter members were added
}

export const POINTS_MODE = "Points";

/** "May 14" from a yyyy-mm-dd date */
export const dayMonth = (iso: string) =>
  iso ? new Date(iso + "T00:00:00").toLocaleDateString("en-CA", { month: "short", day: "numeric" }) : "—";
export const POINTS_ACCOUNT = "loyalty-rewards";

export const DEFAULT_LOYALTY: LoyaltySettings = {
  enabled: true,
  pointsName: "Maple Points",
  earnPerDollar: 1,
  pointValue: 0.05,
  minRedeem: 100,
  maxRedeemPct: 50,
  welcomeBonus: 50,
  birthdayBonus: 200,
  anniversaryBonus: 150,
  tiers: [
    { name: "Silver", minSpend: 0, multiplier: 1 },
    { name: "Gold", minSpend: 500, multiplier: 1.25 },
    { name: "Platinum", minSpend: 1500, multiplier: 1.5 },
  ],
};

const uid = () => Math.random().toString(36).slice(2, 10);
const ymd = (t: Date) =>
  `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;

export const loyaltyOf = (d: ErpData): LoyaltyData => {
  d.loyalty ??= { settings: { ...DEFAULT_LOYALTY }, members: [], txns: [], wishes: [] };
  return d.loyalty;
};
export const loyaltySettings = (d: ErpData) => loyaltyOf(d).settings;
/** the programme's name for points, e.g. "Maple Points" */
export const pointsLabel = (d: ErpData) => loyaltySettings(d).pointsName?.trim() || "Maple Points";
export const member = (d: ErpData, id?: string) =>
  id ? loyaltyOf(d).members.find((m) => m.id === id) : undefined;

/** digits only, so "+1 (416) 555-0101" and "4165550101" match */
export const phoneKey = (p: string) => p.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");

export function pointsBalance(d: ErpData, id: string) {
  return loyaltyOf(d).txns.reduce((s, t) => (t.memberId === id ? s + t.points : s), 0);
}

/** the member's counter bills (sales and returns) */
export function memberBills(d: ErpData, id: string) {
  return recs(d, "pos-invoice")
    .filter((b) => b.docstatus === 1 && b.loyaltyMember === id)
    .sort((a, b) => String(b.postingDate).localeCompare(String(a.postingDate)));
}

export function memberStats(d: ErpData, id: string, now = new Date()) {
  const bills = memberBills(d, id);
  const yearAgo = ymd(new Date(now.getFullYear() - 1, now.getMonth(), now.getDate()));
  let spend = 0,
    spend12 = 0,
    visits = 0;
  for (const b of bills) {
    const v = (b.isReturn ? -1 : 1) * Number(b.roundedTotal ?? 0);
    spend += v;
    if (b.postingDate >= yearAgo) spend12 += v;
    if (!b.isReturn) visits++;
  }
  const last = bills.find((b) => !b.isReturn)?.postingDate as string | undefined;
  const txns = loyaltyOf(d).txns.filter((t) => t.memberId === id);
  const earned = txns.filter((t) => t.points > 0).reduce((s, t) => s + t.points, 0);
  const redeemed = -txns.filter((t) => t.kind === "redeem").reduce((s, t) => s + t.points, 0);
  return {
    bills,
    visits,
    spend: round2(spend),
    spend12: round2(spend12),
    lastVisit: last ?? "",
    avgBill: visits ? round2(spend / visits) : 0,
    points: pointsBalance(d, id),
    earned,
    redeemed,
    ...tierFor(d, spend12),
  };
}

/** tier from the last 12 months' spend, and how far to the next one */
export function tierFor(d: ErpData, spend12: number) {
  const tiers = [...loyaltySettings(d).tiers].sort((a, b) => a.minSpend - b.minSpend);
  let tier = tiers[0];
  for (const t of tiers) if (spend12 >= t.minSpend) tier = t;
  const next = tiers.find((t) => t.minSpend > spend12);
  return { tier, next, toNext: next ? round2(next.minSpend - spend12) : 0 };
}

export const TIER_TONE: Record<string, string> = {
  Silver: "bg-slate-100 text-slate-700 ring-slate-200",
  Gold: "bg-amber-50 text-amber-700 ring-amber-200",
  Platinum: "bg-violet-50 text-violet-700 ring-violet-200",
};

export function findMembers(d: ErpData, q: string, limit = 8) {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  const digits = phoneKey(s);
  return loyaltyOf(d)
    .members.filter(
      (m) =>
        m.name.toLowerCase().includes(s) ||
        m.email.toLowerCase().includes(s) ||
        (digits.length >= 3 && phoneKey(m.phone).includes(digits)),
    )
    .slice(0, limit);
}

/** adds or updates a member; returns an error, or the member */
export function saveMember(
  d: ErpData,
  input: Partial<LoyaltyMember> & { name: string; phone: string },
  by?: string,
): { error: string } | LoyaltyMember {
  const L = loyaltyOf(d);
  const name = input.name.trim();
  const phone = input.phone.trim();
  const email = (input.email ?? "").trim();
  if (!name) return { error: "Enter the client's name" };
  if (phoneKey(phone).length < 10) return { error: "Enter a 10-digit contact number" };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "That email doesn't look right" };
  const dup = L.members.find((m) => m.id !== input.id && phoneKey(m.phone) === phoneKey(phone));
  if (dup) return { error: `${dup.name} already has this number` };
  for (const k of ["birthday", "anniversary"] as const)
    if (input[k] && input[k]! > ymd(new Date())) return { error: `The ${k} can't be in the future` };
  const existing = input.id ? L.members.find((m) => m.id === input.id) : undefined;
  if (existing) {
    Object.assign(existing, { ...input, name, phone, email });
    return existing;
  }
  const m: LoyaltyMember = {
    id: uid(),
    name,
    phone,
    email,
    birthday: input.birthday ?? "",
    anniversary: input.anniversary ?? "",
    joinedOn: input.joinedOn ?? ymd(new Date()),
    storeId: input.storeId,
    notes: input.notes ?? "",
    optIn: input.optIn ?? true,
  };
  L.members.push(m);
  const bonus = L.settings.welcomeBonus;
  if (bonus > 0)
    L.txns.push({
      id: uid(),
      memberId: m.id,
      date: m.joinedOn,
      kind: "welcome",
      points: bonus,
      note: "Welcome bonus",
      by,
    });
  return m;
}

export function addPoints(
  d: ErpData,
  memberId: string,
  points: number,
  kind: PointsKind,
  note: string,
  by?: string,
  date = ymd(new Date()),
) {
  if (!points) return;
  loyaltyOf(d).txns.push({ id: uid(), memberId, date, kind, points: Math.round(points), note, by });
}

/** most points a bill can take: the member's balance, capped at maxRedeemPct of the bill */
export function redeemLimit(d: ErpData, memberId: string | undefined, billTotal: number) {
  const s = loyaltySettings(d);
  if (!memberId || !s.enabled || billTotal <= 0) return { points: 0, value: 0, balance: 0, reason: "" };
  const balance = pointsBalance(d, memberId);
  if (balance < s.minRedeem)
    return {
      points: 0,
      value: 0,
      balance,
      reason: `Needs ${s.minRedeem} ${pointsLabel(d)} to redeem (has ${balance})`,
    };
  const cap = Math.floor((billTotal * s.maxRedeemPct) / 100 / s.pointValue);
  const points = Math.min(balance, cap);
  return { points, value: round2(points * s.pointValue), balance, reason: "" };
}

export const pointsFor = (d: ErpData, amount: number) =>
  Math.ceil(round2(amount / loyaltySettings(d).pointValue) - 1e-9);

/** checks a POS bill's Points payment (called from the POS invoice validation) */
export function checkPointsPayment(d: ErpData, r: Rec): string | null {
  const paid = (r.payments ?? [])
    .filter((p: Rec) => p.mode === POINTS_MODE)
    .reduce((s: number, p: Rec) => s + Number(p.amount || 0), 0);
  if (!paid) return null;
  if (r.isReturn) return `${pointsLabel(d)} can't be used to refund`;
  if (!r.loyaltyMember || !member(d, r.loyaltyMember))
    return `Add the loyalty member before using ${pointsLabel(d)}`;
  const lim = redeemLimit(d, r.loyaltyMember, Number(r.roundedTotal) || 0);
  if (lim.reason) return lim.reason;
  if (paid > lim.value + 0.001)
    return `${pointsLabel(d)} can pay up to $${lim.value.toFixed(2)} of this bill (${lim.points})`;
  return null;
}

/** after a counter bill is submitted: take off points used, add points earned */
export function pointsAfterBill(d: ErpData, r: Rec, by?: string) {
  const s = loyaltySettings(d);
  if (!s.enabled) return;
  const L = loyaltyOf(d);
  if (r.isReturn) {
    const orig = recs(d, "pos-invoice").find((x) => x.name === r.returnAgainst);
    const mid = orig?.loyaltyMember;
    if (!mid || !orig?.pointsEarned) return;
    r.loyaltyMember = mid;
    r.loyaltyMemberName = member(d, mid)?.name;
    // take back the share of points earned on what came back
    const share = Math.min(1, Number(r.roundedTotal) / Math.max(0.01, Number(orig.roundedTotal)));
    const back = Math.round(orig.pointsEarned * share);
    r.pointsEarned = -back;
    if (back)
      L.txns.push({
        id: uid(),
        memberId: mid,
        date: r.postingDate,
        kind: "reverse",
        points: -back,
        billNo: r.name,
        note: `Return against ${orig.name}`,
        by,
      });
    r.pointsBalance = pointsBalance(d, mid);
    return;
  }
  const mid = r.loyaltyMember;
  if (!mid || !member(d, mid)) return;
  r.loyaltyMemberName = member(d, mid)!.name;
  const usedValue = (r.payments ?? [])
    .filter((p: Rec) => p.mode === POINTS_MODE)
    .reduce((t: number, p: Rec) => t + Number(p.amount || 0), 0);
  const used = usedValue ? pointsFor(d, usedValue) : 0;
  if (used)
    L.txns.push({
      id: uid(),
      memberId: mid,
      date: r.postingDate,
      kind: "redeem",
      points: -used,
      billNo: r.name,
      note: `Paid $${usedValue.toFixed(2)} with ${pointsLabel(d)}`,
      by,
    });
  const before = memberStats(d, mid);
  const base = Math.max(0, Number(r.roundedTotal) - usedValue);
  const earned = Math.floor(base * s.earnPerDollar * before.tier.multiplier);
  if (earned)
    L.txns.push({
      id: uid(),
      memberId: mid,
      date: r.postingDate,
      kind: "earn",
      points: earned,
      billNo: r.name,
      note: `${before.tier.name} ×${before.tier.multiplier}`,
      by,
    });
  r.pointsEarned = earned;
  r.pointsRedeemed = used;
  r.pointsBalance = pointsBalance(d, mid);
}

/* ---------- birthdays and anniversaries ---------- */

export interface Celebration {
  member: LoyaltyMember;
  kind: "birthday" | "anniversary";
  date: string; // this year's date
  inDays: number;
  years: number; // turning / married for
  wished: boolean;
}

/** birthdays and anniversaries falling in the next `days` days (0 = today only) */
export function celebrations(d: ErpData, days: number, now = new Date()): Celebration[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const L = loyaltyOf(d);
  const out: Celebration[] = [];
  for (const m of L.members)
    for (const kind of ["birthday", "anniversary"] as const) {
      const v = m[kind];
      if (!v) continue;
      const [y, mo, da] = v.split("-").map(Number);
      let next = new Date(today.getFullYear(), mo - 1, da);
      if (next < today) next = new Date(today.getFullYear() + 1, mo - 1, da);
      const inDays = Math.round((next.getTime() - today.getTime()) / 864e5);
      if (inDays > days) continue;
      out.push({
        member: m,
        kind,
        date: ymd(next),
        inDays,
        years: next.getFullYear() - y,
        wished: L.wishes.some((w) => w.memberId === m.id && w.kind === kind && w.year === next.getFullYear()),
      });
    }
  return out.sort((a, b) => a.inDays - b.inDays || a.member.name.localeCompare(b.member.name));
}

export function wishText(d: ErpData, c: Celebration) {
  const s = loyaltySettings(d);
  const bonus = c.kind === "birthday" ? s.birthdayBonus : s.anniversaryBonus;
  const first = c.member.name.split(" ")[0];
  const firm = d.settings.firmName;
  const line =
    c.kind === "birthday"
      ? `Happy birthday, ${first}! 🎂`
      : `Happy anniversary, ${first}! 💐 Wishing you both many more happy years.`;
  return `${line} To celebrate, we've added ${bonus} bonus ${pointsLabel(d)} to your ${firm} rewards (worth $${(bonus * s.pointValue).toFixed(2)}). See you soon at your nearest store!`;
}

export const whatsappLink = (phone: string, text: string) => {
  const digits = phoneKey(phone);
  return `https://wa.me/1${digits}?text=${encodeURIComponent(text)}`;
};
export const mailLink = (email: string, subject: string, text: string) =>
  `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;

/** records the wish and gives the bonus (once per member, kind and year) */
export function sendWish(d: ErpData, c: Celebration, channel: Wish["channel"], by?: string) {
  const L = loyaltyOf(d);
  const year = Number(c.date.slice(0, 4));
  if (L.wishes.some((w) => w.memberId === c.member.id && w.kind === c.kind && w.year === year)) return 0;
  const bonus = c.kind === "birthday" ? L.settings.birthdayBonus : L.settings.anniversaryBonus;
  L.wishes.push({ memberId: c.member.id, kind: c.kind, year, at: new Date().toISOString(), channel, bonus });
  if (bonus)
    L.txns.push({
      id: uid(),
      memberId: c.member.id,
      date: ymd(new Date()),
      kind: c.kind,
      points: bonus,
      note: `${c.kind === "birthday" ? "Birthday" : "Anniversary"} bonus ${year}`,
      by,
    });
  return bonus;
}

/* ---------- programme numbers ---------- */

export function loyaltySummary(d: ErpData, now = new Date()) {
  const L = loyaltyOf(d);
  const s = L.settings;
  const from90 = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 90));
  const monthStart = ymd(new Date(now.getFullYear(), now.getMonth(), 1));
  const bills = recs(d, "pos-invoice").filter((b) => b.docstatus === 1 && !b.isReturn);
  const memberBills90 = bills.filter((b) => b.loyaltyMember && b.postingDate >= from90);
  const all90 = bills.filter((b) => b.postingDate >= from90);
  const active = new Set(memberBills90.map((b) => b.loyaltyMember));
  const visitsBy = new Map<string, number>();
  for (const b of memberBills90) visitsBy.set(b.loyaltyMember, (visitsBy.get(b.loyaltyMember) ?? 0) + 1);
  const repeat = [...visitsBy.values()].filter((v) => v > 1).length;
  const outstanding = L.txns.reduce((t, x) => t + x.points, 0);
  const earned = L.txns.filter((x) => x.points > 0 && x.kind !== "adjust").reduce((t, x) => t + x.points, 0);
  const redeemed = -L.txns.filter((x) => x.kind === "redeem").reduce((t, x) => t + x.points, 0);
  const sum = (xs: Rec[]) => xs.reduce((t, b) => t + Number(b.roundedTotal || 0), 0);
  return {
    members: L.members.length,
    newThisMonth: L.members.filter((m) => m.joinedOn >= monthStart).length,
    active: active.size,
    repeatRate: active.size ? Math.round((repeat / active.size) * 100) : 0,
    memberSales90: sum(memberBills90),
    shareOfSales: sum(all90) ? Math.round((sum(memberBills90) / sum(all90)) * 100) : 0,
    avgMemberBill: memberBills90.length ? sum(memberBills90) / memberBills90.length : 0,
    avgOtherBill:
      all90.length - memberBills90.length
        ? (sum(all90) - sum(memberBills90)) / (all90.length - memberBills90.length)
        : 0,
    outstanding,
    liability: round2(outstanding * s.pointValue),
    earned,
    redeemed,
    redeemRate: earned ? Math.round((redeemed / earned) * 100) : 0,
  };
}

/* ---------- starter data ---------- */

const FIRST = [
  "Olivia",
  "Liam",
  "Emma",
  "Noah",
  "Ava",
  "Ethan",
  "Sophia",
  "Lucas",
  "Chloe",
  "Benjamin",
  "Mia",
  "Jacob",
  "Aarav",
  "Priya",
  "Arjun",
  "Ananya",
  "Wei",
  "Mei",
  "Hiro",
  "Yuki",
  "Fatima",
  "Omar",
  "Layla",
  "Zain",
  "Isabella",
  "Mateo",
  "Camila",
  "Diego",
  "Grace",
  "Owen",
  "Hannah",
  "Nathan",
  "Simran",
  "Rohan",
  "Kavya",
  "Daniel",
  "Sarah",
  "Michael",
  "Emily",
  "James",
  "Jasmine",
  "Ryan",
  "Nina",
  "Leo",
  "Amelia",
  "Jack",
  "Zoe",
  "Ali",
];
const LAST = [
  "Tremblay",
  "Martin",
  "Roy",
  "Gagnon",
  "Lee",
  "Wilson",
  "Johnson",
  "MacDonald",
  "Taylor",
  "Brown",
  "Smith",
  "Patel",
  "Singh",
  "Sharma",
  "Chen",
  "Wong",
  "Nguyen",
  "Kim",
  "Khan",
  "Ahmed",
  "Garcia",
  "Rodriguez",
  "Campbell",
  "Anderson",
  "Thompson",
  "White",
  "Kaur",
  "Gill",
  "Li",
  "Tanaka",
];
const AREA = ["416", "647", "604", "514", "403", "613", "780", "204", "902", "905"];

/** a starter set of members, attached to some of the counter bills already in the data */
export function seedLoyalty(d: ErpData, now = new Date()) {
  if (d.loyalty?.seeded || d.loyalty?.members.length) return;
  let seed = 7310;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const int = (a: number, b: number) => Math.floor(rnd() * (b - a + 1)) + a;
  const L = loyaltyOf(d);
  const storeIds = recs(d, "store").map((s) => s.id as string);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const used = new Set<string>();
  for (let i = 0; i < 48; i++) {
    let name = "";
    do name = `${FIRST[int(0, FIRST.length - 1)]} ${LAST[int(0, LAST.length - 1)]}`;
    while (used.has(name));
    used.add(name);
    const age = int(22, 68);
    // a few birthdays and anniversaries land today and this week, so the celebrations list has something
    const bd =
      i < 2
        ? new Date(today.getFullYear() - age, today.getMonth(), today.getDate())
        : i < 6
          ? new Date(today.getFullYear() - age, today.getMonth(), today.getDate() + int(1, 6))
          : new Date(today.getFullYear() - age, int(0, 11), int(1, 28));
    const married = rnd() < 0.55;
    const ad = married
      ? i === 6
        ? new Date(today.getFullYear() - int(3, 25), today.getMonth(), today.getDate())
        : i < 10
          ? new Date(today.getFullYear() - int(3, 25), today.getMonth(), today.getDate() + int(1, 20))
          : new Date(today.getFullYear() - int(1, Math.max(2, age - 24)), int(0, 11), int(1, 28))
      : null;
    const joined = new Date(today.getFullYear(), today.getMonth(), today.getDate() - int(5, 400));
    const [f, l] = name.split(" ");
    const m: LoyaltyMember = {
      id: `lm${i + 1}`,
      name,
      phone: `+1 (${AREA[i % AREA.length]}) 555-${String(1000 + i * 137 + int(0, 99)).slice(-4)}`,
      email:
        rnd() < 0.85
          ? `${f.toLowerCase()}.${l.toLowerCase()}${int(1, 99)}@${["gmail.com", "outlook.com", "yahoo.ca", "icloud.com"][int(0, 3)]}`
          : "",
      birthday: rnd() < 0.92 || i < 6 ? ymd(bd) : "",
      anniversary: ad ? ymd(ad) : "",
      joinedOn: ymd(joined),
      storeId: storeIds.length ? storeIds[i % storeIds.length] : undefined,
      notes: "",
      optIn: rnd() < 0.9,
    };
    L.members.push(m);
    L.txns.push({
      id: uid(),
      memberId: m.id,
      date: m.joinedOn,
      kind: "welcome",
      points: L.settings.welcomeBonus,
      note: "Welcome bonus",
    });
  }

  // members shop at "their" store: about 2 in 5 counter bills there carry a member
  const byStore = new Map<string, LoyaltyMember[]>();
  for (const m of L.members) if (m.storeId) byStore.set(m.storeId, [...(byStore.get(m.storeId) ?? []), m]);
  const bills = recs(d, "pos-invoice")
    .filter((b) => b.docstatus === 1 && !b.isReturn)
    .sort((a, b) => String(a.postingDate).localeCompare(String(b.postingDate)));
  for (const b of bills) {
    const st = getRec(d, "pos-profile", b.posProfile)?.storeId;
    const pool = st ? byStore.get(st) : L.members;
    if (!pool?.length || rnd() > 0.42) continue;
    const m = pool[int(0, pool.length - 1)];
    if (m.joinedOn > b.postingDate) continue;
    b.loyaltyMember = m.id;
    b.loyaltyMemberName = m.name;
    const tier = memberStats(d, m.id, new Date(b.postingDate + "T00:00:00")).tier;
    // in today's open shifts, some members pay part of the bill with points (posted like the till does)
    let usedValue = 0;
    const shiftOpen = recs(d, "pos-opening-entry").find((o) => o.name === b.openingEntry)?.status === "Open";
    const cash = (b.payments ?? []).find((p: Rec) => p.mode !== POINTS_MODE);
    if (shiftOpen && cash && rnd() < 0.9) {
      const lim = redeemLimit(d, m.id, Number(b.roundedTotal));
      const pts = Math.min(lim.points, Math.floor(lim.points * (0.4 + rnd() * 0.6)));
      const value = round2(pts * L.settings.pointValue);
      const entry = d.erp.gl.find(
        (e) => e.voucherNo === b.name && e.account === cash.account && e.debit > value,
      );
      if (pts >= L.settings.minRedeem && value > 0 && entry && cash.amount - (b.changeAmount ?? 0) >= value) {
        usedValue = value;
        cash.amount = round2(cash.amount - value);
        b.payments.push({
          mode: POINTS_MODE,
          account: POINTS_ACCOUNT,
          amount: value,
          reference: `${pts} pts`,
        });
        entry.debit = round2(entry.debit - value);
        d.erp.gl.push({ ...entry, id: uid(), account: POINTS_ACCOUNT, debit: value, credit: 0 });
        invalidateGL(d);
        b.pointsRedeemed = pts;
        L.txns.push({
          id: uid(),
          memberId: m.id,
          date: b.postingDate,
          kind: "redeem",
          points: -pts,
          billNo: b.name,
          note: `Paid $${value.toFixed(2)} with points`,
        });
      }
    }
    const earned = Math.floor(
      (Number(b.roundedTotal) - usedValue) * L.settings.earnPerDollar * tier.multiplier,
    );
    b.pointsEarned = earned;
    b.pointsRedeemed ??= 0;
    if (earned)
      L.txns.push({
        id: uid(),
        memberId: m.id,
        date: b.postingDate,
        kind: "earn",
        points: earned,
        billNo: b.name,
        note: `${tier.name} ×${tier.multiplier}`,
      });
    b.pointsBalance = pointsBalance(d, m.id);
  }

  // last year's birthday and anniversary bonuses that were already sent
  for (const c of celebrations(d, 366, today)) {
    if (c.inDays < 30 || rnd() > 0.7) continue;
    const last = new Date(c.date + "T00:00:00");
    last.setFullYear(last.getFullYear() - 1);
    if (ymd(last) < c.member.joinedOn) continue;
    const bonus = c.kind === "birthday" ? L.settings.birthdayBonus : L.settings.anniversaryBonus;
    L.wishes.push({
      memberId: c.member.id,
      kind: c.kind,
      year: last.getFullYear(),
      at: ymd(last),
      channel: "WhatsApp",
      bonus,
    });
    L.txns.push({
      id: uid(),
      memberId: c.member.id,
      date: ymd(last),
      kind: c.kind,
      points: bonus,
      note: `${c.kind === "birthday" ? "Birthday" : "Anniversary"} bonus ${last.getFullYear()}`,
    });
  }
  L.seeded = true;
}

/** older saved data: the Loyalty Rewards account and the starter members */
export function ensureLoyalty(d: ErpData) {
  if (!d.erp.accounts.some((a) => a.id === POINTS_ACCOUNT))
    d.erp.accounts.push({
      id: POINTS_ACCOUNT,
      name: "Loyalty Rewards",
      number: "5265",
      parent: "indirect-expenses",
      isGroup: false,
      rootType: "Expense",
      accountType: "Expense Account",
    });
  seedLoyalty(d);
}
