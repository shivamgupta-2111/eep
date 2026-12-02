"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import {
  ArrowLeft,
  Cake,
  Calendar,
  Gift,
  Heart,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Store,
} from "lucide-react";
import { useStore } from "@/lib/store";
import {
  addPoints,
  dayMonth,
  loyaltyOf,
  loyaltySettings,
  member,
  memberStats,
  pointsLabel,
  saveMember,
  TIER_TONE,
  whatsappLink,
} from "@/lib/erp/loyalty";
import { getRec, recs } from "@/lib/erp/ledger";
import { Card, Modal, NoAccess, StatCard, Table } from "@/components/ui";
import MemberForm from "@/components/loyalty/MemberForm";
import { fmtDate, fmtMoney } from "@/lib/utils";

const KIND_LABEL: Record<string, string> = {
  earn: "Earned",
  redeem: "Used at the till",
  welcome: "Welcome bonus",
  birthday: "Birthday bonus",
  anniversary: "Anniversary bonus",
  adjust: "Adjustment",
  reverse: "Return",
};

const yearsSince = (iso: string) => {
  if (!iso) return 0;
  const t = new Date();
  const d = new Date(iso + "T00:00:00");
  let y = t.getFullYear() - d.getFullYear();
  if (t.getMonth() < d.getMonth() || (t.getMonth() === d.getMonth() && t.getDate() < d.getDate())) y--;
  return y;
};

export default function MemberPage() {
  const { portal, id } = useParams<{ portal: string; id: string }>();
  const { data, user, run } = useStore();
  const [editing, setEditing] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [adj, setAdj] = useState({ points: "", note: "" });
  const m = member(data, id);
  const st = useMemo(() => (m ? memberStats(data, m.id) : null), [data, m]);
  if (!["admin", "rep", "store", "executive"].includes(user!.role)) return <NoAccess />;
  if (!m || !st) return <p className="text-sm text-slate-500">Member not found.</p>;
  const s = loyaltySettings(data);
  const P = pointsLabel(data);
  const canEdit = user!.role !== "executive";
  const txns = loyaltyOf(data)
    .txns.filter((t) => t.memberId === m.id)
    .sort((a, b) => b.date.localeCompare(a.date));
  const home = m.storeId ? getRec(data, "store", m.storeId) : undefined;
  const pct = st.next ? Math.min(100, (st.spend12 / st.next.minSpend) * 100) : 100;
  const billHref = (no: string) => {
    const b = recs(data, "pos-invoice").find((x) => x.name === no);
    return b ? `/${portal}/app/pos-invoice/${b.id}` : null;
  };

  return (
    <div className="space-y-6">
      <Link
        href={`/${portal}/loyalty`}
        className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"
      >
        <ArrowLeft size={15} /> All members
      </Link>

      <div className="card flex flex-wrap items-center gap-4">
        <span className="grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-rose-400 via-violet-500 to-teal-400 text-lg font-bold text-white shadow-lg shadow-violet-500/20">
          {m.name
            .split(" ")
            .map((x) => x[0])
            .join("")
            .slice(0, 2)}
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight text-slate-900">
            {m.name}
            <span className={`badge ring-1 ${TIER_TONE[st.tier.name] ?? TIER_TONE.Silver}`}>
              {st.tier.name}
            </span>
          </h1>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
            <span className="flex items-center gap-1.5">
              <Phone size={14} /> {m.phone}
            </span>
            {m.email && (
              <a href={`mailto:${m.email}`} className="flex items-center gap-1.5 hover:underline">
                <Mail size={14} /> {m.email}
              </a>
            )}
            <span className="flex items-center gap-1.5">
              <Calendar size={14} /> Member since {fmtDate(m.joinedOn)}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            className="btn bg-emerald-500 text-white hover:bg-emerald-600"
            href={whatsappLink(
              m.phone,
              `Hi ${m.name.split(" ")[0]}, you have ${st.points} ${P} (${fmtMoney(st.points * s.pointValue)}) at ${data.settings.firmName}. See you soon!`,
            )}
            target="_blank"
            rel="noreferrer"
          >
            <MessageCircle size={16} /> WhatsApp
          </a>
          {canEdit && (
            <>
              <button
                className="btn-ghost"
                onClick={() => {
                  setErr(null);
                  setEditing(true);
                }}
              >
                <Pencil size={15} /> Edit
              </button>
              {user!.role === "admin" && (
                <button
                  className="btn-ghost"
                  onClick={() => {
                    setErr(null);
                    setAdj({ points: "", note: "" });
                    setAdjusting(true);
                  }}
                >
                  <Plus size={15} /> Adjust {P}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
        <StatCard
          label={`${P} balance`}
          value={st.points.toLocaleString("en-CA")}
          icon={<Gift size={16} />}
          tone="good"
          hint={`Worth ${fmtMoney(st.points * s.pointValue)}${st.points < s.minRedeem ? ` · usable from ${s.minRedeem}` : ""}`}
        />
        <StatCard
          label="Total spend"
          value={fmtMoney(st.spend)}
          hint={`${fmtMoney(st.spend12)} in the last 12 months`}
        />
        <StatCard
          label="Visits"
          value={String(st.visits)}
          hint={st.lastVisit ? `Last on ${fmtDate(st.lastVisit)}` : "No visits yet"}
        />
        <StatCard
          label="Average bill"
          value={fmtMoney(st.avgBill)}
          hint={`${st.earned} earned · ${st.redeemed} used`}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Client details">
          <dl className="space-y-3 text-sm">
            {[
              ["Client name", m.name],
              ["Contact no.", m.phone],
              ["Email", m.email || "—"],
              [
                "Birthday",
                m.birthday ? (
                  <span className="flex items-center gap-1.5">
                    <Cake size={14} className="text-rose-400" /> {dayMonth(m.birthday)},{" "}
                    {m.birthday.slice(0, 4)} ({yearsSince(m.birthday)})
                  </span>
                ) : (
                  "—"
                ),
              ],
              [
                "Anniversary",
                m.anniversary ? (
                  <span className="flex items-center gap-1.5">
                    <Heart size={14} className="text-violet-400" /> {dayMonth(m.anniversary)},{" "}
                    {m.anniversary.slice(0, 4)} ({yearsSince(m.anniversary)} years)
                  </span>
                ) : (
                  "—"
                ),
              ],
              [
                "Home store",
                home ? (
                  <span className="flex items-center gap-1.5">
                    <Store size={14} className="text-slate-400" /> {String(home.storeName)}
                  </span>
                ) : (
                  "—"
                ),
              ],
              ["Messages", m.optIn ? "Agreed to WhatsApp and email" : "Has not agreed"],
              ["Notes", m.notes || "—"],
            ].map(([k, v]) => (
              <div key={String(k)} className="flex justify-between gap-4">
                <dt className="text-slate-500">{k}</dt>
                <dd className="text-right font-medium text-slate-800">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <div className="lg:col-span-2">
          <Card title="Tier" subtitle="By spend in the last 12 months">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-sm text-slate-500">Current tier</p>
                <p className="text-xl font-semibold text-slate-900">
                  {st.tier.name}{" "}
                  <span className="text-sm font-normal text-slate-500">
                    · ×{st.tier.multiplier} {P}
                  </span>
                </p>
              </div>
              <p className="text-right text-sm text-slate-600">
                {st.next ? (
                  <>
                    {fmtMoney(st.toNext)} more to <b>{st.next.name}</b>
                  </>
                ) : (
                  "Top tier 🎉"
                )}
              </p>
            </div>
            <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-900/[0.06]">
              <div
                className="share-seg h-full rounded-full bg-gradient-to-r from-rose-300 via-violet-400 to-teal-400"
                style={{ width: `${pct}%` }}
              />
            </div>
            <div className="mt-2 flex justify-between text-xs text-slate-500">
              {s.tiers.map((t) => (
                <span key={t.name}>
                  {t.name} {fmtMoney(t.minSpend)}+
                </span>
              ))}
            </div>
          </Card>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card title={`${P} history`}>
          <Table
            empty={!txns.length}
            head={
              <tr>
                <th className="th">Posting Date</th>
                <th className="th">Transaction Type</th>
                <th className="th">Invoice No.</th>
                <th className="th text-right">{P}</th>
              </tr>
            }
          >
            {txns.map((t) => {
              const href = t.billNo ? billHref(t.billNo) : null;
              return (
                <tr key={t.id}>
                  <td className="td">{fmtDate(t.date)}</td>
                  <td className="td">
                    {KIND_LABEL[t.kind] ?? t.kind}
                    {t.note && <span className="block text-xs text-slate-400">{t.note}</span>}
                  </td>
                  <td className="td">
                    {href ? (
                      <Link href={href} className="text-violet-700 hover:underline">
                        {t.billNo}
                      </Link>
                    ) : (
                      (t.billNo ?? "—")
                    )}
                  </td>
                  <td
                    className={`td text-right font-semibold tabular-nums ${t.points < 0 ? "text-rose-600" : "text-teal-700"}`}
                  >
                    {t.points > 0 ? "+" : ""}
                    {t.points}
                  </td>
                </tr>
              );
            })}
          </Table>
        </Card>
        <Card title="Bills">
          <Table
            empty={!st.bills.length}
            head={
              <tr>
                <th className="th">Invoice No.</th>
                <th className="th">Posting Date</th>
                <th className="th">POS Counter</th>
                <th className="th text-right">Grand Total</th>
              </tr>
            }
          >
            {st.bills.map((b) => (
              <tr key={b.id}>
                <td className="td">
                  <Link
                    href={`/${portal}/app/pos-invoice/${b.id}`}
                    className="text-violet-700 hover:underline"
                  >
                    {b.name}
                  </Link>
                  {b.isReturn && <span className="ml-2 text-xs text-rose-600">return</span>}
                </td>
                <td className="td">{fmtDate(b.postingDate)}</td>
                <td className="td">{b.posProfile}</td>
                <td className="td text-right tabular-nums">
                  {b.isReturn ? "-" : ""}
                  {fmtMoney(b.roundedTotal)}
                </td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>

      <Modal open={editing} onClose={() => setEditing(false)} title="Edit member">
        <MemberForm
          initial={{
            id: m.id,
            name: m.name,
            phone: m.phone,
            email: m.email,
            birthday: m.birthday,
            anniversary: m.anniversary,
            notes: m.notes,
            optIn: m.optIn,
          }}
          error={err}
          onCancel={() => setEditing(false)}
          onSave={(f) => {
            const e = run((d) => {
              const r = saveMember(d, { ...f, id: m.id }, user!.name);
              if ("error" in r) return r.error;
            });
            if (e) return setErr(e);
            setEditing(false);
          }}
        />
      </Modal>

      <Modal open={adjusting} onClose={() => setAdjusting(false)} title={`Adjust ${P}`}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const n = Math.round(Number(adj.points));
            if (!n) return setErr(`Enter the ${P} to add (or minus to take away)`);
            if (st.points + n < 0) return setErr(`Can take away at most ${st.points} ${P}`);
            if (!adj.note.trim()) return setErr("Add a reason");
            run((d) => addPoints(d, m.id, n, "adjust", adj.note.trim(), user!.name));
            setAdjusting(false);
          }}
        >
          <label className="block">
            <span className="label">{P} (use minus to take away)</span>
            <input
              className="input"
              type="number"
              autoFocus
              value={adj.points}
              onChange={(e) => setAdj({ ...adj, points: e.target.value })}
            />
          </label>
          <label className="block">
            <span className="label">Reason</span>
            <input
              className="input"
              placeholder="Goodwill for a late delivery"
              value={adj.note}
              onChange={(e) => setAdj({ ...adj, note: e.target.value })}
            />
          </label>
          {err && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{err}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={() => setAdjusting(false)}>
              Cancel
            </button>
            <button className="btn-primary">Save</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
