"use client";

// Demo AI assistant: a floating "Ask AI" chat with a fixed set of questions.
// Answers are worked out from the live ERP data (no model is called), and every
// answer carries links that open the PO / report in a new tab.

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Bot, Send, Sparkles, X } from "lucide-react";
import { useStore } from "@/lib/store";
import { REPORTS, defaultFilters } from "@/lib/erp/reports";
import { poOverdue, poValue } from "@/lib/perf";
import { daysUntil, fmtDate, fmtMoney, isoDate, today } from "@/lib/utils";
import { recs, getRec } from "@/lib/erp/ledger";
import { stores, transfers } from "@/lib/erp/stores";
import type { ErpData, Role, Section } from "@/lib/types";

type Answer = {
  text: string;
  facts?: { label: string; value: string }[];
  links: { label: string; sub?: string; href: string }[];
};

type Question = {
  id: string;
  q: string;
  keywords: string[];
  roles: Role[];
  section?: Section; // only shown to users who can see this section
  answer: (d: ErpData, base: string) => Answer;
};

const STATUS: Record<string, string> = {
  draft: "Draft",
  sent: "Ordered",
  partial: "Part delivered",
  received: "Delivered",
  cancelled: "Cancelled",
};

const supplierName = (d: ErpData, id: string) =>
  d.suppliers.find((s) => s.id === id)?.name ?? "Unknown supplier";
const poHref = (base: string, id: string) => `${base}/purchase-orders?po=${encodeURIComponent(id)}`;

/** runs a report and returns its headline numbers plus a link to open it */
function reportAnswer(
  d: ErpData,
  base: string,
  key: string,
  intro: string,
  filters: Record<string, string> = {},
): Answer {
  const def = REPORTS[key];
  const f = { ...defaultFilters(), groupBy: def.groupByOptions?.[0] ?? "", ...filters };
  let facts: Answer["facts"] = [];
  try {
    facts = (def.run(d, f).summary ?? []).slice(0, 4).map((s) => ({ label: s.label, value: s.value }));
  } catch {
    facts = [];
  }
  const qs = new URLSearchParams(filters).toString();
  return {
    text: intro,
    facts,
    links: [
      {
        label: `Open ${def.label}`,
        sub: def.description,
        href: `${base}/report/${key}${qs ? `?${qs}` : ""}`,
      },
    ],
  };
}

const QUESTIONS: Question[] = [
  {
    id: "latest-po",
    q: "What's our latest purchase order?",
    keywords: [
      "latest po",
      "last po",
      "recent po",
      "latest purchase",
      "last purchase",
      "newest po",
      "new po",
    ],
    roles: ["admin"],
    answer: (d, base) => {
      const po = [...d.purchaseOrders].sort(
        (a, b) => b.createdOn.localeCompare(a.createdOn) || b.poNo.localeCompare(a.poNo),
      )[0];
      if (!po)
        return {
          text: "There are no purchase orders yet.",
          links: [{ label: "Create a PO", href: `${base}/purchase-orders?new=1` }],
        };
      return {
        text: `The latest purchase order is ${po.poNo}, raised on ${fmtDate(po.createdOn)} to ${supplierName(d, po.supplierId)}.`,
        facts: [
          { label: "PO number", value: po.poNo },
          { label: "Value", value: fmtMoney(poValue(po)) },
          { label: "Status", value: STATUS[po.status] ?? po.status },
          { label: "Expected", value: fmtDate(po.expectedOn) },
        ],
        links: [
          {
            label: `Open ${po.poNo}`,
            sub: `${po.lines.length} item${po.lines.length === 1 ? "" : "s"}`,
            href: poHref(base, po.id),
          },
        ],
      };
    },
  },
  {
    id: "overdue-po",
    q: "Which purchase orders are overdue?",
    keywords: ["overdue", "late", "delayed", "pending po", "open po"],
    roles: ["admin"],
    answer: (d, base) => {
      const late = d.purchaseOrders
        .filter(poOverdue)
        .sort((a, b) => a.expectedOn.localeCompare(b.expectedOn));
      if (!late.length) {
        const open = d.purchaseOrders.filter((p) => p.status === "sent" || p.status === "partial");
        return {
          text: `Good news: no deliveries are overdue. ${open.length} purchase order${open.length === 1 ? " is" : "s are"} still open and on time.`,
          links: [{ label: "Open purchase orders", href: `${base}/purchase-orders?tab=open` }],
        };
      }
      return {
        text: `${late.length} purchase order${late.length === 1 ? " is" : "s are"} past the expected delivery date, worth ${fmtMoney(late.reduce((s, p) => s + poValue(p), 0))} in total. The oldest ones:`,
        links: late.slice(0, 3).map((p) => ({
          label: `Open ${p.poNo}`,
          sub: `${supplierName(d, p.supplierId)} · due ${fmtDate(p.expectedOn)} · ${fmtMoney(poValue(p))}`,
          href: poHref(base, p.id),
        })),
      };
    },
  },
  {
    id: "profit",
    q: "How is our profit this year?",
    keywords: ["profit", "loss", "p&l", "pnl", "income", "margin", "earning"],
    roles: ["admin", "executive"],
    answer: (d, base) =>
      reportAnswer(d, base, "profit-and-loss", "Here's the Profit and Loss for this financial year so far:"),
  },
  {
    id: "sales-month",
    q: "Show me this month's sales",
    keywords: ["sales", "sold", "revenue", "invoice", "this month"],
    roles: ["admin", "executive"],
    answer: (d, base) => {
      const now = isoDate(today());
      return reportAnswer(
        d,
        base,
        "sales-register",
        `Sales invoices from 1 ${new Date(now).toLocaleString("en", { month: "long" })} to today:`,
        { from: `${now.slice(0, 7)}-01`, to: now },
      );
    },
  },
  {
    id: "stock",
    q: "What's our current stock position?",
    keywords: ["stock", "inventory", "balance", "quantity", "warehouse"],
    roles: ["admin", "rep", "executive"],
    answer: (d, base) => reportAnswer(d, base, "stock-balance", "Current stock across the warehouse:"),
  },
];

QUESTIONS.push(
  {
    id: "expiry",
    q: "Which items expire this week?",
    keywords: ["expir", "expire", "spoil", "best before", "use by"],
    roles: ["admin", "rep"],
    section: "grocery",
    answer: (d, base) => {
      const expired = d.grocery.filter((g) => daysUntil(g.expiryDate) < 0);
      const week = d.grocery
        .filter((g) => {
          const n = daysUntil(g.expiryDate);
          return n >= 0 && n <= 7;
        })
        .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
      const soonest = week
        .slice(0, 3)
        .map((g) => `${g.name} (${fmtDate(g.expiryDate)})`)
        .join(", ");
      return {
        text: week.length
          ? `${week.length} grocery item${week.length === 1 ? " expires" : "s expire"} in the next 7 days. Soonest: ${soonest}.`
          : "Nothing in grocery expires in the next 7 days.",
        facts: [
          { label: "Expiring in 7 days", value: String(week.length) },
          { label: "Already expired", value: String(expired.length) },
        ],
        links: [{ label: "Open grocery expiry list", href: `${base}/warehouse/grocery/expiry` }],
      };
    },
  },
  {
    id: "owes",
    q: "Which customers have the largest balances?",
    keywords: ["owe", "receivable", "outstanding", "unpaid", "debtor", "due from"],
    roles: ["admin", "executive"],
    answer: (d, base) => {
      const def = REPORTS["accounts-receivable"];
      const res = def.run(d, { ...defaultFilters(), groupBy: "Party" });
      const rows = res.rows
        .filter((r) => !r._bold && Number(r.outstanding) > 0)
        .sort((a, b) => Number(b.outstanding) - Number(a.outstanding));
      const total = rows.reduce((s, r) => s + Number(r.outstanding), 0);
      if (!rows.length)
        return {
          text: "There are no outstanding customer balances.",
          links: [{ label: "Open Accounts Receivable", href: `${base}/report/accounts-receivable` }],
        };
      return {
        text: `Accounts receivable total ${fmtMoney(total)} across ${rows.length} customer${rows.length === 1 ? "" : "s"}. The ${Math.min(3, rows.length)} largest balances:`,
        facts: rows
          .slice(0, 3)
          .map((r) => ({ label: String(r.party), value: fmtMoney(Number(r.outstanding)) })),
        links: [
          {
            label: "Open Accounts Receivable",
            sub: "Grouped by customer, with ageing",
            href: `${base}/report/accounts-receivable?groupBy=Party`,
          },
        ],
      };
    },
  },
  {
    id: "top-store",
    q: "Which store sold the most this month?",
    keywords: ["store", "branch", "outlet", "best store", "top store"],
    roles: ["admin", "executive"],
    answer: (d, base) => {
      const from = `${isoDate(today()).slice(0, 7)}-01`;
      const bills = recs(d, "pos-invoice").filter((b) => b.docstatus === 1 && b.postingDate >= from);
      const ranked = stores(d)
        .map((st) => {
          const mine = bills.filter((b) => getRec(d, "pos-profile", b.posProfile)?.storeId === st.id);
          return {
            st,
            sales: mine.reduce((s, b) => s + (b.isReturn ? -1 : 1) * Number(b.roundedTotal || 0), 0),
            bills: mine.filter((b) => !b.isReturn).length,
          };
        })
        .sort((a, b) => b.sales - a.sales);
      const top = ranked[0];
      if (!top || top.sales <= 0)
        return {
          text: "No store has made a sale yet this month.",
          links: [{ label: "Open stores", href: `${base}/stores` }],
        };
      const name = String(top.st.storeName ?? top.st.name);
      return {
        text: `${name} is the top store this month with ${fmtMoney(top.sales)} from ${top.bills} bills.`,
        facts: ranked
          .slice(0, 4)
          .map((r) => ({ label: String(r.st.storeName ?? r.st.name), value: fmtMoney(r.sales) })),
        links: [
          {
            label: `Open ${name} sales`,
            sub: "Bills, returns and daily totals",
            href: `${base}/stores/${top.st.id}/sales`,
          },
        ],
      };
    },
  },
  {
    id: "approvals",
    q: "What needs my approval?",
    keywords: ["approv", "pending", "waiting", "sign off", "request"],
    roles: ["admin"],
    answer: (d, base) => {
      const pending = d.approvals.filter((a) => a.status === "pending");
      const requested = transfers(d).filter((t) => t.docstatus === 1 && t.stage === "Requested");
      const value = pending.reduce((s, a) => s + (a.value || 0), 0);
      const links: Answer["links"] = [];
      if (pending.length)
        links.push({
          label: "Open Approvals",
          sub: pending
            .slice(0, 2)
            .map((a) => a.summary)
            .join(" · "),
          href: `${base}/approvals`,
        });
      if (requested.length)
        links.push({
          label: "Open store transfer requests",
          sub: requested
            .slice(0, 3)
            .map((t) => String(getRec(d, "store", t.store)?.storeName ?? t.store))
            .join(", "),
          href: `${base}/stores/transfers`,
        });
      if (!links.length) links.push({ label: "Open Approvals", href: `${base}/approvals` });
      return {
        text:
          pending.length || requested.length
            ? `You have ${pending.length} stock request${pending.length === 1 ? "" : "s"} and ${requested.length} store transfer${requested.length === 1 ? "" : "s"} waiting for you.`
            : "You're all caught up. Nothing is waiting for your approval.",
        facts: [
          { label: "Stock requests", value: String(pending.length) },
          { label: "Value", value: fmtMoney(value) },
          { label: "Store transfers", value: String(requested.length) },
        ],
        links,
      };
    },
  },
);

const match = (text: string, list: Question[]) => {
  const t = text.toLowerCase();
  // the question with the longest matching keyword wins ("pending po" beats "pending")
  let best: Question | undefined;
  let len = 0;
  for (const q of list)
    for (const k of q.keywords)
      if (t.includes(k) && k.length > len) {
        best = q;
        len = k.length;
      }
  return best;
};

type Msg = { from: "me" | "ai"; text: string; answer?: Answer; suggest?: boolean };

export default function AiAssistant({ base }: { base: string }) {
  const { data, user } = useStore();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [typing, setTyping] = useState(false);
  const [input, setInput] = useState("");
  const scroller = useRef<HTMLDivElement>(null);

  const questions = useMemo(
    () =>
      QUESTIONS.filter(
        (q) => user && q.roles.includes(user.role) && (!q.section || user.sections.includes(q.section)),
      ),
    [user],
  );

  // Ctrl+J / Cmd+J opens and closes the assistant
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setOpen((v) => !v);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [msgs, typing]);

  if (!questions.length) return null;

  const ask = (text: string, q?: Question) => {
    if (typing) return;
    const hit = q ?? match(text, questions);
    setMsgs((m) => [...m, { from: "me", text }]);
    setInput("");
    setTyping(true);
    setTimeout(
      () => {
        setTyping(false);
        setMsgs((m) => [
          ...m,
          hit
            ? { from: "ai", text: "", answer: hit.answer(data, base) }
            : {
                from: "ai",
                text: "This is a demo, so I can only answer a few set questions for now. Try one of these:",
                suggest: true,
              },
        ]);
      },
      650 + Math.random() * 450,
    );
  };

  const chips = (
    <div className="flex flex-wrap gap-1.5">
      {questions.map((q) => (
        <button
          key={q.id}
          disabled={typing}
          onClick={() => ask(q.q, q)}
          className="rounded-full border border-violet-200 bg-violet-50 px-3 py-1.5 text-left text-xs font-medium text-violet-700 transition hover:bg-violet-100 disabled:opacity-50"
        >
          {q.q}
        </button>
      ))}
    </div>
  );

  return (
    <div className="no-print">
      {!open && (
        // a small round button, so it never hides what's under it; the label slides out on hover
        <button
          onClick={() => setOpen(true)}
          className="group fixed bottom-20 right-4 z-40 flex h-11 items-center rounded-full bg-gradient-to-br from-rose-400 via-violet-500 to-teal-400 pl-3 pr-3 text-sm font-semibold text-white opacity-90 shadow-lg transition-all hover:opacity-100 hover:shadow-xl lg:bottom-5 lg:right-5"
          aria-label="Ask AI"
          title="Ask AI (Ctrl+J)"
        >
          <Sparkles size={18} className="shrink-0" />
          <span className="max-w-0 overflow-hidden whitespace-nowrap transition-all duration-200 group-hover:ml-2 group-hover:max-w-[120px] group-focus-visible:ml-2 group-focus-visible:max-w-[120px]">
            Ask AI
            <kbd className="ml-2 rounded bg-white/25 px-1.5 py-0.5 text-[10px] font-medium">Ctrl J</kbd>
          </span>
        </button>
      )}

      {open && (
        <div className="fixed inset-x-2 bottom-2 z-50 flex max-h-[80vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:inset-x-auto sm:bottom-5 sm:right-5 sm:w-[400px]">
          <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
            <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-rose-400 via-violet-500 to-teal-400 text-white">
              <Bot size={16} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900">ERP Assistant</p>
              <p className="text-[11px] text-slate-500">Demo · answers from your live data · Ctrl+J</p>
            </div>
            <button
              onClick={() => setOpen(false)}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              aria-label="Close"
            >
              <X size={18} />
            </button>
          </div>

          <div ref={scroller} className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
            <div className="rounded-2xl rounded-tl-sm bg-slate-100 px-3 py-2 text-sm text-slate-800">
              Hi {user?.name?.split(" ")[0]}! Ask me about purchase orders, sales, stock, stores or approvals.
              Pick a question to start:
            </div>
            {msgs.length === 0 && chips}

            {msgs.map((m, i) =>
              m.from === "me" ? (
                <div key={i} className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-violet-600 px-3 py-2 text-sm text-white">
                    {m.text}
                  </div>
                </div>
              ) : (
                <div key={i} className="space-y-2">
                  <div className="max-w-[92%] space-y-2 rounded-2xl rounded-tl-sm bg-slate-100 px-3 py-2 text-sm text-slate-800">
                    <p>{m.answer?.text ?? m.text}</p>
                    {!!m.answer?.facts?.length && (
                      <div className="grid grid-cols-2 gap-1.5">
                        {m.answer.facts.map((f) => (
                          <div key={f.label} className="rounded-lg bg-white px-2 py-1.5">
                            <p className="text-[10px] uppercase tracking-wide text-slate-500">{f.label}</p>
                            <p className="truncate text-sm font-semibold text-slate-900">{f.value}</p>
                          </div>
                        ))}
                      </div>
                    )}
                    {m.answer?.links.map((l) => (
                      <a
                        key={l.href}
                        href={l.href}
                        target="_blank"
                        rel="noopener"
                        className="flex items-center gap-2 rounded-lg border border-violet-200 bg-white px-2.5 py-2 transition hover:border-violet-400 hover:bg-violet-50"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold text-violet-700">{l.label}</span>
                          {l.sub && (
                            <span className="block truncate text-[11px] text-slate-500">{l.sub}</span>
                          )}
                        </span>
                        <ArrowUpRight size={16} className="shrink-0 text-violet-500" />
                      </a>
                    ))}
                  </div>
                  {(m.suggest || i === msgs.length - 1) && !typing && chips}
                </div>
              ),
            )}

            {typing && (
              <div className="flex w-16 items-center justify-center gap-1 rounded-2xl rounded-tl-sm bg-slate-100 px-3 py-3">
                {[0, 150, 300].map((d) => (
                  <span
                    key={d}
                    className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400"
                    style={{ animationDelay: `${d}ms` }}
                  />
                ))}
              </div>
            )}
          </div>

          <form
            className="flex items-center gap-2 border-t border-slate-200 p-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (input.trim()) ask(input.trim());
            }}
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about POs, sales, stock, stores…"
              className="input h-10 flex-1"
            />
            <button className="btn-primary h-10 px-3" disabled={!input.trim() || typing} aria-label="Send">
              <Send size={16} />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
