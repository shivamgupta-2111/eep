"use client";

// Ctrl+K: one box to go anywhere, find any record and start any document.
// Fewer clicks: type "sinv 6", "basmati", "new po", "saket" and press Enter.

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Clock, CornerDownLeft, FileText, Plus, Search, Zap } from "lucide-react";
import { useStore } from "@/lib/store";
import { DOCTYPES } from "@/lib/erp/doctypes";
import { recs } from "@/lib/erp/ledger";
import { doJob, todoItems, type TodoKind } from "@/lib/erp/todo";
import { creditRows, reminderLink } from "@/lib/erp/credit";

/** words you can start a command with, and the Action Centre jobs each one does */
const VERBS: Record<string, { kinds: TodoKind[]; past: string }> = {
  approve: { kinds: ["approval", "store-request"], past: "Approved" },
  reject: { kinds: ["approval"], past: "Rejected" },
  send: { kinds: ["po-draft"], past: "Sent" },
  receive: { kinds: ["po-receive", "return"], past: "Received" },
  pack: { kinds: ["to-pack"], past: "" },
  dispatch: { kinds: ["to-dispatch"], past: "" },
  buy: { kinds: ["buy"], past: "" },
  remind: { kinds: ["dues"], past: "" },
};
const VERB_LABEL: Record<string, string> = {
  approve: "Approve",
  reject: "Reject",
  send: "Send",
  receive: "Receive in full",
  pack: "Pack",
  dispatch: "Dispatch",
  buy: "Buy",
  remind: "WhatsApp a reminder to",
};
export const COMMAND_EXAMPLES = ["approve all", "receive PO-", "send PO-", "remind ", "approve STR-"];

export interface Jump {
  label: string;
  href: string; // absolute
  group: string; // where it lives, e.g. "Accounting › Transactions"
  kind: "page" | "new" | "record" | "action";
  hint?: string;
  keywords?: string;
  /** breadcrumb links for this page */
  trail?: { label: string; href: string }[];
  /** a command: does the job right here instead of opening a page; returns what happened */
  run?: () => { ok: boolean; text: string };
  /** open in a new tab (WhatsApp) */
  external?: boolean;
}

const RECENT_KEY = "erp-recent-v1";

/** remember the last pages opened (per browser), for the "Recent" list */
export function rememberVisit(href: string) {
  try {
    const list: string[] = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    const next = [href, ...list.filter((h) => h !== href)].slice(0, 8);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {}
}
function recent(): string[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
  } catch {
    return [];
  }
}

/** simple fuzzy score: every word must appear; earlier and whole-word hits score higher */
function score(text: string, q: string) {
  const t = text.toLowerCase();
  let s = 0;
  for (const w of q.toLowerCase().split(/\s+/).filter(Boolean)) {
    const i = t.indexOf(w);
    if (i < 0) return -1;
    s += 100 - Math.min(i, 90) + (i === 0 || t[i - 1] === " " ? 30 : 0);
    // a whole-word hit ("po" for purchase order) beats a prefix of a longer word ("pos")
    if (new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(t)) s += 60;
  }
  return s;
}

const KIND_ICON = { page: ArrowRight, new: Plus, record: FileText, action: Zap } as const;

export default function CommandPalette({
  open,
  onClose,
  pages,
  actions,
  base,
}: {
  open: boolean;
  onClose: () => void;
  pages: Jump[];
  actions: Jump[];
  base: string;
}) {
  const { data, user, run } = useStore();
  const [done, setDone] = useState<{ ok: boolean; text: string } | null>(null);
  const router = useRouter();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
      setDone(null);
      setTimeout(() => input.current?.focus(), 0);
    }
  }, [open]);

  // every record the user may open: invoices, items, customers, stores…
  const records = useMemo<Jump[]>(() => {
    if (!open || !user) return [];
    const out: Jump[] = [];
    for (const dt of Object.values(DOCTYPES)) {
      if (!dt.view.includes(user.role)) continue;
      for (const r of recs(data, dt.key)) {
        const title = dt.title(r);
        out.push({
          label: title && title !== r.name ? `${r.name} · ${title}` : String(r.name),
          href: `${base}/app/${dt.key}/${r.id}`,
          group: dt.label,
          kind: "record",
        });
      }
    }
    return out;
  }, [open, data, user, base]);

  // "receive PO-3024", "approve all", "remind sharma": do the job from here
  const commands = useMemo<Jump[]>(() => {
    if (!open || !user || user.role !== "admin") return [];
    const m = q
      .trim()
      .toLowerCase()
      .match(/^(\w+)\s*(.*)$/);
    if (!m) return [];
    const verbKey = Object.keys(VERBS).find((v) => v.startsWith(m[1]) && m[1].length >= 3);
    if (!verbKey) return [];
    const verb = VERBS[verbKey];
    const rest = m[2].trim();
    const items = todoItems(data).filter((i) => verb.kinds.includes(i.kind));
    const once = (fn: () => { ok: boolean; text: string }) => fn;
    const doMany = (list: typeof items, ok = true) =>
      once(() => {
        let n = 0;
        const fails: string[] = [];
        run((d) => {
          for (const i of list) {
            const e =
              verbKey === "reject"
                ? doReject(d, i.id)
                : ok
                  ? doJob(d, user, i.kind, i.id)
                  : "Not a one-click job";
            if (e) fails.push(`${i.title.split(" · ")[0]}: ${e}`);
            else n++;
          }
        });
        return fails.length
          ? {
              ok: false,
              text: `${n ? `${verb.past} ${n}. ` : ""}${fails.length} couldn't be done. ${fails[0]}`,
            }
          : { ok: true, text: `${verb.past} ${n === 1 ? list[0].title : `${n} items`}.` };
      });
    const doReject = (d: Parameters<Parameters<typeof run>[0]>[0], id: string) => {
      const r = d.approvals.find((a) => a.id === id);
      if (!r || r.status !== "pending") return "Request not found";
      r.status = "rejected";
      r.decidedBy = user.name;
      r.decidedAt = new Date().toISOString();
      r.note = "Rejected from search";
      return null;
    };
    const out: Jump[] = [];
    const words = rest.toLowerCase().split(/\s+/).filter(Boolean);
    const hit = items.filter((i) => words.every((w) => `${i.title} ${i.sub}`.toLowerCase().includes(w)));
    if (verb.past && items.length > 1 && (!rest || "all".startsWith(rest.toLowerCase())))
      out.push({
        label: `${VERB_LABEL[verbKey]} all ${items.length} waiting`,
        href: `cmd:${verbKey}:all`,
        group: "Do it now",
        kind: "action",
        hint: verbKey === "approve" ? "approvals and store requests" : undefined,
        run: doMany(items),
      });
    const firm = data.settings.firmName;
    const credit = verbKey === "remind" ? creditRows(data) : [];
    for (const i of (rest && !"all".startsWith(rest.toLowerCase()) ? hit : items).slice(0, 8)) {
      const c = credit.find((r) => r.customer.id === i.id);
      out.push({
        label: `${VERB_LABEL[verbKey]} ${i.title}`,
        href: c ? reminderLink(c, firm) : verb.past ? `cmd:${verbKey}:${i.id}` : `${base}/${i.href}`,
        group: "Do it now",
        kind: "action",
        hint: i.sub,
        external: !!c,
        run: verb.past ? doMany([i]) : undefined,
      });
    }
    if (!out.length)
      out.push({
        label: `Nothing to ${verbKey}${rest ? ` matching “${rest}”` : ""} right now`,
        href: `${base}/todo`,
        group: "Do it now",
        kind: "page",
        hint: "Open Action Centre",
      });
    return out;
  }, [open, q, data, user, run, base]);

  const results = useMemo(() => {
    const query = q.trim();
    if (!query) {
      const byHref = new Map(pages.map((p) => [p.href, p]));
      const rec = recent()
        .map((h) => byHref.get(h))
        .filter(Boolean)
        .slice(0, 5) as Jump[];
      return [
        ...rec.map((r) => ({ ...r, hint: r.hint ?? r.group, group: "Recent" })),
        ...actions.slice(0, 6).map((a) => ({ ...a, hint: a.hint ?? a.group, group: "Quick actions" })),
        ...(user?.role === "admin"
          ? COMMAND_EXAMPLES.map((c) => ({
              label: `Type “${c.trim()}…”`,
              href: `try:${c}`,
              group: "Do jobs from here",
              kind: "action" as const,
              hint: "fills the box",
            }))
          : []),
      ];
    }
    const seen = new Set<string>();
    const pool = [...actions, ...pages, ...records].filter((j) => !seen.has(j.href) && !!seen.add(j.href));
    const ranked = pool
      .map((j) => ({
        j,
        s: score(`${j.label} ${j.group} ${j.keywords ?? ""}`, query) + (j.kind === "record" ? -20 : 0),
      }))
      .filter((x) => x.s >= 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 14)
      .map((x) => x.j);
    return [...commands, ...(commands.length ? ranked.slice(0, 8) : ranked)];
  }, [q, pages, actions, records, commands, user]);

  useEffect(() => setSel(0), [q]);
  useEffect(() => {
    list.current?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  if (!open) return null;
  const go = (j: Jump) => {
    if (j.href.startsWith("try:")) {
      setQ(j.href.slice(4));
      input.current?.focus();
      return;
    }
    if (j.run) {
      setDone(j.run());
      setQ("");
      input.current?.focus();
      return;
    }
    if (j.external) {
      window.open(j.href, "_blank", "noopener");
      setDone({ ok: true, text: "WhatsApp opened with the reminder filled in." });
      return;
    }
    onClose();
    rememberVisit(j.href);
    router.push(j.href);
  };

  // group the results under small headings, keeping their order
  const groups: { name: string; items: { j: Jump; i: number }[] }[] = [];
  results.forEach((j, i) => {
    const name = q.trim()
      ? j.group === "Do it now"
        ? "Do it now"
        : j.kind === "record"
          ? "Records"
          : j.kind === "page"
            ? "Pages"
            : "Actions"
      : j.group;
    const g = groups.find((x) => x.name === name) ?? groups[groups.push({ name, items: [] }) - 1];
    g.items.push({ j, i });
  });

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center bg-slate-900/40 p-3 pt-[12vh] backdrop-blur-[2px]"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label="Search and jump"
    >
      <div className="panel menu-pop w-full max-w-2xl overflow-hidden">
        <div className="flex items-center gap-3 border-b border-slate-100 px-4">
          <Search size={18} className="shrink-0 text-slate-400" />
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setSel((s) => Math.min(s + 1, results.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSel((s) => Math.max(s - 1, 0));
              } else if (e.key === "Enter" && results[sel]) {
                e.preventDefault();
                go(results[sel]);
              }
            }}
            placeholder="Jump to a page, find a record, type “new”… or a job: “receive PO-3024”, “approve all”"
            className="h-14 flex-1 bg-transparent text-[15px] outline-none placeholder:text-slate-400"
            aria-label="Search"
          />
          <kbd className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-500">
            Esc
          </kbd>
        </div>
        {done && (
          <div
            role="status"
            className={`flex items-center gap-2 px-4 py-2.5 text-sm ${
              done.ok ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"
            }`}
          >
            {done.ok ? <Check size={15} /> : <Zap size={15} />}
            {done.text}
          </div>
        )}
        <div ref={list} className="max-h-[56vh] overflow-y-auto p-2">
          {!results.length && (
            <p className="px-3 py-10 text-center text-sm text-slate-500">Nothing matches “{q}”.</p>
          )}
          {groups.map((g) => (
            <div key={g.name} className="mb-1">
              <p className="flex items-center gap-1.5 px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {g.name === "Recent" && <Clock size={11} />}
                {g.name}
              </p>
              {g.items.map(({ j, i }) => {
                const Icon = KIND_ICON[j.kind];
                return (
                  <button
                    key={j.href + j.label}
                    data-i={i}
                    onMouseMove={() => setSel(i)}
                    onClick={() => go(j)}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm ${
                      sel === i ? "bg-violet-50 text-violet-900" : "text-slate-700"
                    }`}
                  >
                    <span
                      className={`grid h-7 w-7 shrink-0 place-items-center rounded-md ${
                        j.kind === "new" || j.kind === "action"
                          ? "bg-gradient-to-br from-violet-400 to-rose-300 text-white"
                          : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      <Icon size={14} />
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium">{j.label}</span>
                    <span className="shrink-0 truncate text-xs text-slate-400">{j.hint ?? j.group}</span>
                    {sel === i && <CornerDownLeft size={14} className="shrink-0 text-violet-500" />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="flex items-center gap-4 border-t border-slate-100 bg-slate-50/60 px-4 py-2 text-[11px] text-slate-500">
          <span>
            <kbd className="font-semibold">↑ ↓</kbd> move
          </span>
          <span>
            <kbd className="font-semibold">Enter</kbd> open
          </span>
          <span>
            <kbd className="font-semibold">Ctrl K</kbd> open this from anywhere
          </span>
        </div>
      </div>
    </div>
  );
}
