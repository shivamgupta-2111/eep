"use client";

import { createContext, useContext } from "react";
import { ExternalLink, FileText, Maximize2 } from "lucide-react";

/**
 * Full view: any page opened with ?full=1 shows without the sidebar and top bar,
 * with every table showing all its columns and rows. Tables elsewhere show the key
 * columns and the first rows, with a link that opens the full view in a new tab.
 */
export const FullViewContext = createContext(false);
export const useFullView = () => useContext(FullViewContext);

export const isFullUrl = () =>
  typeof window !== "undefined" && new URLSearchParams(window.location.search).get("full") === "1";

const stateKey = (path: string) => `erp-fullview:${path}`;

/** the current page's address with ?full=1 */
export function fullViewHref() {
  const u = new URL(window.location.href);
  u.searchParams.set("full", "1");
  return u.pathname + u.search + u.hash;
}

/** open this page's full view in a new tab, carrying filters / search along */
export function openFullView(state?: Record<string, unknown>) {
  try {
    if (state) localStorage.setItem(stateKey(window.location.pathname), JSON.stringify(state));
  } catch {}
  window.open(fullViewHref(), "_blank", "noopener");
}

/** in the full view, the filters the page had when it was opened */
export function readFullViewState<T extends Record<string, unknown>>(): Partial<T> {
  if (!isFullUrl()) return {};
  try {
    return JSON.parse(localStorage.getItem(stateKey(window.location.pathname)) ?? "{}");
  } catch {
    return {};
  }
}

export function FullViewButton({
  state,
  label = "Full view",
  className = "btn-ghost",
}: {
  state?: Record<string, unknown>;
  label?: string;
  className?: string;
}) {
  if (useFullView()) return null;
  return (
    <button
      type="button"
      className={`no-print ${className}`}
      onClick={() => openFullView(state)}
      title="Open every column and row in a new tab"
    >
      <Maximize2 size={15} /> {label}
    </button>
  );
}

/**
 * A long list shows its first few rows; "Full report" opens the page's full view in a new tab,
 * where every row is listed.
 */
export function ShortList<T>({
  items,
  limit = 5,
  children,
  noun = "rows",
}: {
  items: T[];
  limit?: number;
  children: (shown: T[]) => React.ReactNode;
  noun?: string;
}) {
  const full = useFullView();
  const shown = full ? items : items.slice(0, limit);
  return (
    <>
      {children(shown)}
      {!full && items.length > limit && (
        <div className="table-foot no-print">
          <span>
            Showing {limit} of {items.length} {noun}
          </span>
          <button type="button" className="table-foot-btn" onClick={() => openFullView()}>
            <Maximize2 size={14} /> Full report
          </button>
        </div>
      )}
    </>
  );
}

/**
 * An infographic in place of a table: the page shows the picture, with a "Full report" button under it
 * that opens the page's full view in a new tab, where the full table is shown instead.
 */
export function InfoReport({
  visual,
  table,
  state,
  note,
  label = "Full report",
}: {
  visual: React.ReactNode;
  table: React.ReactNode;
  /** filters / tabs to carry into the new tab */
  state?: Record<string, unknown>;
  /** e.g. "Top 8 of 24 items by value" */
  note?: React.ReactNode;
  label?: string;
}) {
  if (useFullView()) return <>{table}</>;
  return (
    <>
      {visual}
      <div className="table-foot no-print">
        <span>{note}</span>
        <button
          type="button"
          className="table-foot-btn"
          onClick={() => openFullView(state)}
          title="Open the full table in a new tab"
        >
          <FileText size={14} /> {label} <ExternalLink size={12} className="opacity-60" />
        </button>
      </div>
    </>
  );
}
