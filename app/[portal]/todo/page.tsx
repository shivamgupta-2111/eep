"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, ChevronRight, ListChecks, MessageCircle, PartyPopper } from "lucide-react";
import { useStore } from "@/lib/store";
import {
  TODO_GROUPS,
  approveWhatWeHave,
  decideApproval,
  receiveInFull,
  receiveReturn,
  sendPO,
  doJob,
  todoItems,
  type TodoItem,
  type TodoKind,
} from "@/lib/erp/todo";
import { creditRows, reminderLink } from "@/lib/erp/credit";
import { ReceivePOModal } from "@/components/PurchaseOrderParts";
import { NoAccess, PageHeader } from "@/components/ui";
import { fmtMoney } from "@/lib/utils";

const ago = (iso?: string) => {
  if (!iso) return "";
  const h = Math.round((Date.now() - Date.parse(iso.length === 10 ? iso + "T12:00:00" : iso)) / 36e5);
  if (h < 0) return `due in ${Math.ceil(-h / 24)}d`;
  return h < 24 ? `${Math.max(1, h)}h` : `${Math.round(h / 24)}d`;
};

export default function TodoPage() {
  const { data, user, run } = useStore();
  const router = useRouter();
  const items = useMemo(() => todoItems(data), [data]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);
  const [receiving, setReceiving] = useState<string | null>(null);
  if (user!.role !== "admin") return <NoAccess />;
  const base = `/${user!.role}`;
  const key = (i: TodoItem) => `${i.kind}:${i.id}`;

  // do one job (or many): every change goes through run(), so a failure leaves nothing half done
  const doIt = (kind: TodoKind, ids: string[]) => {
    let done = 0;
    const fails: string[] = [];
    run((d) => {
      for (const id of ids) {
        const e = doJob(d, user!, kind, id);
        if (e) fails.push(e);
        else done++;
      }
    });
    setPicked(new Set());
    const verb = {
      approval: "Approved",
      "store-request": "Approved",
      return: "Received",
      "po-draft": "Sent",
      "po-receive": "Received",
    }[kind as string];
    setFlash(
      fails.length
        ? {
            ok: false,
            text: `${done ? `${verb} ${done}. ` : ""}${fails.length} couldn't be done: ${fails[0]}`,
          }
        : { ok: true, text: `${verb} ${done} ${done === 1 ? "item" : "items"}.` },
    );
  };
  const reject = (id: string) => {
    run((d) => decideApproval(d, user!, id, false, "Rejected from the Action Centre list"));
    setFlash({ ok: true, text: "Rejected." });
  };

  const total = items.length;
  const dues = creditRows(data);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Action Centre"
        subtitle="Everything waiting for you, with the button that does it. Tick several to do them in one go."
      />

      {flash && (
        <div
          className={`flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-medium ${
            flash.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"
          }`}
        >
          <CheckCircle2 size={16} /> {flash.text}
          <button className="ml-auto text-xs underline" onClick={() => setFlash(null)}>
            Dismiss
          </button>
        </div>
      )}

      {!total && (
        <div className="grid place-items-center py-20 text-center">
          <PartyPopper size={40} className="text-violet-500" />
          <p className="mt-3 text-lg font-semibold">All caught up</p>
          <p className="text-sm text-slate-500">Nothing is waiting for you right now.</p>
        </div>
      )}

      {TODO_GROUPS.map((g) => {
        const rows = items.filter((i) => i.kind === g.kind);
        if (!rows.length) return null;
        const sel = rows.filter((r) => picked.has(key(r)));
        const all = sel.length === rows.length;
        const toggleAll = () =>
          setPicked((p) => {
            const n = new Set(p);
            for (const r of rows) all ? n.delete(key(r)) : n.add(key(r));
            return n;
          });
        const bulkGo = () => {
          if (g.kind === "buy") {
            const list = (sel.length ? sel : rows).map((r) => r.href.split("items=")[1]).join(",");
            return router.push(`${base}/reorder?items=${list}`);
          }
          doIt(
            g.kind,
            sel.map((r) => r.id),
          );
        };
        return (
          <section key={g.kind} className="card">
            <div className="mb-2 flex flex-wrap items-center gap-3">
              {g.bulk && (
                <input
                  type="checkbox"
                  aria-label={`Select all: ${g.title}`}
                  checked={all}
                  onChange={toggleAll}
                  className="h-4 w-4 accent-blue-600"
                />
              )}
              <h3 className="flex items-center gap-2 font-semibold text-slate-900">
                <span className="h-4 w-1 rounded-full bg-gradient-to-b from-violet-400 to-rose-300" />
                {g.title}
                <span className="rounded-full bg-slate-900/[0.06] px-2 text-xs font-medium text-slate-600">
                  {rows.length}
                </span>
              </h3>
              <span className="text-xs text-slate-500">{g.hint}</span>
              {g.bulk && sel.length > 0 && (
                <button className="btn-primary ml-auto h-8 px-3 text-xs" onClick={bulkGo}>
                  <ListChecks size={14} /> {g.bulk} ({sel.length})
                </button>
              )}
            </div>
            <ul className="divide-y divide-slate-200/70">
              {rows.map((r) => {
                const k = key(r);
                const credit = r.kind === "dues" ? dues.find((c) => c.customer.id === r.id) : undefined;
                return (
                  <li key={k} className="group flex flex-wrap items-center gap-3 py-2.5">
                    {g.bulk && (
                      <input
                        type="checkbox"
                        aria-label={`Select ${r.title}`}
                        checked={picked.has(k)}
                        onChange={() =>
                          setPicked((p) => {
                            const n = new Set(p);
                            n.has(k) ? n.delete(k) : n.add(k);
                            return n;
                          })
                        }
                        className="h-4 w-4 accent-blue-600"
                      />
                    )}
                    <Link href={`${base}/${r.href}`} className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 truncate text-sm font-medium text-slate-800 group-hover:text-violet-700">
                        {r.urgent && (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-red-500" title="Urgent" />
                        )}
                        {r.title}
                      </p>
                      <p className="truncate text-xs text-slate-500">{r.sub}</p>
                    </Link>
                    {r.amount != null && (
                      <span className="w-24 text-right text-sm font-medium tabular-nums text-slate-700">
                        {fmtMoney(r.amount)}
                      </span>
                    )}
                    <span className="w-14 text-right text-xs text-slate-400">{ago(r.since)}</span>
                    <span className="flex w-44 justify-end gap-1.5">
                      {r.kind === "approval" && (
                        <button className="btn-ghost h-8 px-2.5 text-xs" onClick={() => reject(r.id)}>
                          Reject
                        </button>
                      )}
                      {["approval", "store-request", "return", "po-draft"].includes(r.kind) && (
                        <button className="btn-primary h-8 px-3 text-xs" onClick={() => doIt(r.kind, [r.id])}>
                          {g.action}
                        </button>
                      )}
                      {r.kind === "po-receive" && (
                        <button className="btn-primary h-8 px-3 text-xs" onClick={() => setReceiving(r.id)}>
                          Receive
                        </button>
                      )}
                      {(r.kind === "to-pack" || r.kind === "to-dispatch" || r.kind === "buy") && (
                        <Link href={`${base}/${r.href}`} className="btn-primary h-8 px-3 text-xs">
                          {g.action} <ChevronRight size={14} />
                        </Link>
                      )}
                      {credit && (
                        <a
                          href={reminderLink(credit, data.settings.firmName)}
                          target="_blank"
                          rel="noreferrer"
                          className="btn h-8 bg-emerald-600 px-3 text-xs text-white hover:bg-emerald-700"
                        >
                          <MessageCircle size={14} /> Remind
                        </a>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {receiving && data.purchaseOrders.find((p) => p.id === receiving) && (
        <ReceivePOModal
          po={data.purchaseOrders.find((p) => p.id === receiving)!}
          onClose={() => setReceiving(null)}
          onDone={(m) => setFlash({ ok: true, text: m })}
        />
      )}
    </div>
  );
}
