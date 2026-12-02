"use client";

import Link from "next/link";
import { Maximize2, MoreHorizontal, X } from "lucide-react";
import { openFullView, useFullView } from "./FullView";
import ScrollStrip from "./ScrollStrip";
import { CountUpText } from "./CountUp";
import { Children, isValidElement, useEffect, useRef, useState } from "react";

export function PageHeader({
  title,
  subtitle,
  accent,
  actions,
}: {
  title: string;
  subtitle?: string;
  accent?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <div className="flex items-center gap-2.5">
          {accent && <span className="h-6 w-1.5 rounded-full" style={{ background: accent }} />}
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
        </div>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = "default",
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: "default" | "warn" | "danger" | "good";
}) {
  // soft pastels: lavender, peach, pink and mint
  const t = {
    default: {
      chip: "from-violet-400 to-purple-300 shadow-violet-300/40",
      rule: "from-violet-300 to-purple-200",
    },
    warn: { chip: "from-amber-300 to-orange-300 shadow-orange-300/40", rule: "from-amber-200 to-orange-300" },
    danger: { chip: "from-rose-400 to-rose-300 shadow-rose-300/40", rule: "from-rose-300 to-rose-200" },
    good: {
      chip: "from-teal-300 to-emerald-300 shadow-teal-300/40",
      rule: "from-teal-200 to-emerald-300",
    },
  }[tone];
  // no box: a thin coloured line on the left, then the number
  return (
    <div className="relative py-1 pl-4">
      <span className={`absolute inset-y-1 left-0 w-[3px] rounded-full bg-gradient-to-b ${t.rule}`} />
      <div className="flex items-center gap-2">
        {icon && (
          <span
            className={`rounded-lg bg-gradient-to-br p-1.5 text-white shadow-sm [&_svg]:h-3.5 [&_svg]:w-3.5 ${t.chip}`}
          >
            {icon}
          </span>
        )}
        <p className="text-sm font-medium text-slate-500">{label}</p>
      </div>
      <p className="mt-1.5 break-words text-2xl font-bold tabular-nums tracking-tight text-slate-900 sm:text-[28px] sm:leading-9">
        {typeof value === "string" || typeof value === "number" ? (
          <CountUpText text={String(value)} />
        ) : (
          value
        )}
      </p>
      {hint && <div className="chip-in mt-0.5 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

export function TabLinks({
  tabs,
  active,
}: {
  tabs: { href: string; label: string; count?: number }[];
  active: string;
}) {
  return (
    <ScrollStrip className="no-print mb-6 border-b border-slate-200" innerClassName="gap-1">
      {tabs.map((t) => {
        const on = t.href === active;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={on ? "page" : undefined}
            className={`-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition ${
              on ? "border-ink-900 text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {t.label}
            {t.count !== undefined && t.count > 0 && (
              <span className="rounded-full bg-slate-100 px-1.5 text-xs text-slate-600">{t.count}</span>
            )}
          </Link>
        );
      })}
    </ScrollStrip>
  );
}

export function TabButtons<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: { id: T; label: string; count?: number }[];
  active: T;
  onChange: (t: T) => void;
}) {
  return (
    <ScrollStrip className="no-print max-w-full border-b border-slate-200" innerClassName="gap-1">
      {tabs.map((t) => (
        <button
          key={t.id}
          aria-selected={active === t.id}
          onClick={() => onChange(t.id)}
          className={`-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition ${
            active === t.id
              ? "border-violet-600 text-slate-900"
              : "border-transparent text-slate-500 hover:text-slate-800"
          }`}
        >
          {t.label}
          {t.count !== undefined && (
            <span className="ml-1.5 rounded-full bg-slate-900/[0.06] px-1.5 text-xs text-slate-600">
              {t.count}
            </span>
          )}
        </button>
      ))}
    </ScrollStrip>
  );
}

/** open modals, newest last. Esc and Enter only go to the top one */
const modalStack: symbol[] = [];

/** true while any modal is open, so page-level shortcuts can stay out of the way */
export const modalOpen = () => modalStack.length > 0;

export function Modal({
  open,
  onClose,
  title,
  children,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  size?: "md" | "lg" | "xl";
}) {
  const box = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const me = Symbol("modal");
    modalStack.push(me);
    const back = document.activeElement as HTMLElement | null;
    // put the cursor in the first field so you can type straight away
    const first = box.current?.querySelector<HTMLElement>(
      "input:not([type=hidden]):not([disabled]):not([readonly]), select:not([disabled]), textarea:not([disabled])",
    );
    (first ?? box.current)?.focus({ preventScroll: true });
    const h = (e: KeyboardEvent) => {
      // only the modal on top reacts, so Esc in a modal opened from another modal closes just that one
      if (modalStack[modalStack.length - 1] !== me || e.defaultPrevented) return;
      if (e.key === "Escape") {
        e.preventDefault();
        closeRef.current();
        return;
      }
      if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
      const t = e.target as HTMLElement | null;
      if (!t || !box.current?.contains(t) || t.tagName !== "INPUT") return;
      const inp = t as HTMLInputElement;
      if (["checkbox", "radio", "file", "button", "submit", "search"].includes(inp.type)) return;
      // search and pick-from-list boxes use Enter themselves
      if (
        /search|scan/i.test(inp.placeholder) ||
        inp.getAttribute("aria-autocomplete") ||
        t.closest("[data-no-enter]")
      )
        return;
      if (t.closest("form")) return; // the form submits itself
      // Enter in a field = press the main button of this modal
      const btns = [...box.current.querySelectorAll<HTMLButtonElement>("button.btn-primary")].filter(
        (b) => !b.disabled && b.offsetParent !== null,
      );
      // only when there is one clear main button, so Enter never guesses between two actions
      const main = btns.length === 1 ? btns[0] : null;
      if (main) {
        e.preventDefault();
        main.click();
      }
    };
    window.addEventListener("keydown", h);
    return () => {
      window.removeEventListener("keydown", h);
      const i = modalStack.indexOf(me);
      if (i >= 0) modalStack.splice(i, 1);
      if (back && document.contains(back)) back.focus({ preventScroll: true });
    };
  }, [open]);
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-2 pt-4 sm:p-4 sm:pt-[10vh]"
      onMouseDown={(e) => {
        // close on a click on the dark backdrop only, not when a text selection ends outside the box
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        ref={box}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`panel w-full p-4 outline-none sm:p-5 ${size === "xl" ? "max-w-4xl" : size === "lg" ? "max-w-2xl" : "max-w-lg"}`}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button
            onClick={onClose}
            className="rounded p-1 text-slate-500 hover:bg-slate-100"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

export function Badge({
  tone,
  children,
}: {
  tone: "good" | "warn" | "danger" | "info" | "muted";
  children: React.ReactNode;
}) {
  const cls = {
    // soft pastels: turquoise for good, peach for warning, pink for problems, lavender for info
    good: "bg-teal-50 text-teal-700 ring-1 ring-teal-200",
    warn: "bg-orange-50 text-orange-700 ring-1 ring-orange-200",
    danger: "bg-rose-50 text-rose-700 ring-1 ring-rose-200",
    info: "bg-violet-50 text-violet-700 ring-1 ring-violet-200",
    muted: "bg-slate-100 text-slate-600 ring-1 ring-slate-200",
  }[tone];
  return <span className={`badge ${cls}`}>{children}</span>;
}

/** how many columns a table head has */
function countCols(head: React.ReactNode): number {
  let n = 0;
  const walk = (node: React.ReactNode) =>
    Children.forEach(node, (c) => {
      if (!isValidElement(c)) return;
      const el = c as React.ReactElement<{ children?: React.ReactNode }>;
      if (el.type === "th" || el.type === "td") n++;
      else walk(el.props.children);
    });
  walk(head);
  return n;
}

/**
 * A data grid. On normal pages it shows the key columns (the first `basic` plus the last one,
 * usually the status) and the first `preview` rows, with a footer that opens the full view in a
 * new tab. In the full view (?full=1) every column and row is shown.
 * Pass basic={false} / preview={false} to always show everything.
 */
export function Table({
  head,
  children,
  empty,
  basic = 5,
  preview = 7,
  fullState,
  total,
}: {
  head: React.ReactNode;
  children: React.ReactNode;
  empty?: boolean;
  basic?: number | false;
  preview?: number | false;
  /** filters / search to carry into the full view */
  fullState?: Record<string, unknown>;
  /** the real number of records, when the page only passes the first few rows */
  total?: number;
}) {
  const full = useFullView();
  const rows = Children.toArray(children);
  const cols = countCols(head);
  const hideCols = !full && basic !== false && cols > basic + 1 ? cols - basic - 1 : 0;
  const shown = !full && preview !== false ? rows.slice(0, preview) : rows;
  const all = Math.max(total ?? 0, rows.length);
  const hiddenRows = all - shown.length;
  return (
    <div>
      {/* a data grid: long lists scroll inside, with the column names staying on top */}
      <div className={`grid-scroll overflow-auto ${full ? "grid-full" : ""}`}>
        <table
          className={`rtable flat-table min-w-full ${hideCols ? "tbl-basic" : ""}`}
          data-keep={hideCols ? basic : undefined}
        >
          <thead className="grid-head border-b border-slate-200">{head}</thead>
          <tbody className="divide-y divide-slate-200/70">{shown}</tbody>
        </table>
      </div>
      {empty && <p className="p-8 text-center text-sm text-slate-500">Nothing to show here.</p>}
      {(hideCols > 0 || hiddenRows > 0) && (
        <div className="table-foot no-print">
          <span>
            Showing {shown.length.toLocaleString("en-CA")} of {all.toLocaleString("en-CA")} records
            {hideCols > 0 && (
              <>
                {" "}
                · {hideCols} more {hideCols === 1 ? "column" : "columns"}
              </>
            )}
          </span>
          <button type="button" className="table-foot-btn" onClick={() => openFullView(fullState)}>
            <Maximize2 size={14} /> Open full view
          </button>
        </div>
      )}
    </div>
  );
}

export function Card({
  title,
  subtitle,
  children,
  action,
}: {
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <section className="card min-w-0">
      {(title || action) && (
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            {title && (
              <h3 className="flex items-center gap-2 font-semibold text-slate-900">
                <span className="h-4 w-1 rounded-full bg-gradient-to-b from-rose-400 via-violet-400 to-teal-400" />
                {title}
              </h3>
            )}
            {subtitle && <p className="pl-3 text-xs text-slate-500">{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function NoAccess() {
  return (
    <div className="mx-auto mt-16 max-w-md p-8 text-center">
      <h2 className="text-lg font-semibold">No access</h2>
      <p className="mt-2 text-sm text-slate-500">
        Your account doesn&apos;t have permission to view this page. Ask an admin to assign it.
      </p>
    </div>
  );
}

export interface RowAction {
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  hint?: string;
}

/**
 * The "⋯" button at the end of a table row. All the row's actions live in one small menu
 * instead of a line of icons, so there is one thing to click per row and nothing is hit by mistake.
 * Danger actions (delete) sit at the bottom, split off by a line.
 */
export function RowMenu({
  actions,
  label = "Actions",
}: {
  actions: (RowAction | false | null | undefined)[];
  label?: string;
}) {
  const list = actions.filter(Boolean) as RowAction[];
  const [pos, setPos] = useState<{ top: number; right: number; up: boolean } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pos) return;
    menu.current?.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus();
    const close = () => setPos(null);
    const down = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        btn.current?.focus();
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const items = [
          ...(menu.current?.querySelectorAll<HTMLButtonElement>("button:not([disabled])") ?? []),
        ];
        const i = items.indexOf(document.activeElement as HTMLButtonElement);
        items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
      }
    };
    document.addEventListener("mousedown", down);
    window.addEventListener("keydown", key, true);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", down);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [pos]);
  if (!list.length) return null;
  const safe = list.filter((a) => !a.danger);
  const danger = list.filter((a) => a.danger);
  const item = (a: RowAction) => (
    <button
      key={a.label}
      role="menuitem"
      disabled={a.disabled}
      title={a.hint}
      onClick={() => {
        setPos(null);
        a.onClick();
      }}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm outline-none transition disabled:cursor-not-allowed disabled:opacity-40 ${
        a.danger
          ? "text-red-600 hover:bg-red-50 focus:bg-red-50"
          : "text-slate-700 hover:bg-slate-100 focus:bg-slate-100"
      }`}
    >
      {a.icon && (
        <span className={`[&_svg]:h-4 [&_svg]:w-4 ${a.danger ? "" : "text-slate-400"}`}>{a.icon}</span>
      )}
      {a.label}
    </button>
  );
  return (
    <>
      <button
        ref={btn}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={!!pos}
        title={label}
        onClick={(e) => {
          e.stopPropagation();
          if (pos) return setPos(null);
          const r = e.currentTarget.getBoundingClientRect();
          const up = r.bottom + 48 * list.length + 24 > window.innerHeight;
          setPos({ top: up ? r.top - 6 : r.bottom + 6, right: window.innerWidth - r.right, up });
        }}
        className={`rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 ${pos ? "bg-slate-100 text-slate-900" : ""}`}
      >
        <MoreHorizontal size={18} />
      </button>
      {pos && (
        <div
          className={`fixed z-[60] ${pos.up ? "-translate-y-full" : ""}`}
          style={{ top: pos.top, right: pos.right }}
          onClick={(e) => e.stopPropagation()}
        >
          <div
            ref={menu}
            role="menu"
            className="menu-pop min-w-[190px] rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/10"
          >
            {safe.map(item)}
            {!!safe.length && !!danger.length && <div className="my-1 border-t border-slate-100" />}
            {danger.map(item)}
          </div>
        </div>
      )}
    </>
  );
}
