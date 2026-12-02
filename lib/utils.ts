import type { GroceryItem, RawImport, Section } from "./types";

export const uid = () => Math.random().toString(36).slice(2, 10);

export const DAY = 86_400_000;
export const today = () => new Date(new Date().toDateString());
/** yyyy-mm-dd in the computer's own time zone (toISOString would give yesterday in India before 5:30 am) */
export const isoDate = (d: Date = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
export const daysUntil = (iso: string) =>
  Math.round((new Date(iso + "T00:00:00").getTime() - today().getTime()) / DAY);

export const fmtDate = (iso: string) =>
  new Date(iso.length === 10 ? iso + "T00:00:00" : iso).toLocaleDateString("en-CA", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

export const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-CA", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

export const CURRENCY = "$";

/** $1,234 · $12.50 · $245.3K · $1.25M */
export function fmtMoney(n: number, currency = CURRENCY) {
  const abs = Math.abs(n);
  let s: string;
  if (abs >= 1e6) s = (abs / 1e6).toFixed(2) + "M";
  else if (abs >= 1e5) s = (abs / 1e3).toFixed(1) + "K";
  else if (abs >= 1000 || Number.isInteger(Math.round(abs * 100) / 100))
    s = abs.toLocaleString("en-CA", { maximumFractionDigits: 0 });
  else s = abs.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (n < 0 ? "-" : "") + currency + s;
}

export const fmtNum = (n: number) => n.toLocaleString("en-CA", { maximumFractionDigits: 0 });

export const totalQty = (i: GroceryItem) => i.storeQty + i.shelfQty;
export const isLow = (i: GroceryItem) => totalQty(i) <= i.reorderLevel;

export const rawExpiry = (r: RawImport) =>
  isoDate(addDays(new Date(r.arrivalDate + "T00:00:00"), r.shelfLifeDays));

export const SECTION_META: Record<Section, { label: string; color: string; href: string; blurb: string }> = {
  grocery: {
    label: "Grocery",
    color: "#3cc6b4",
    href: "grocery",
    blurb: "Stock, shelf items, expiry, backlog & suspicious activity",
  },
  "bright-idea": {
    label: "Bright Idea",
    color: "#9585f2",
    href: "bright-idea",
    blurb: "Products by supplier & region with low-quantity alerts",
  },
  "raw-material": {
    label: "Raw Material",
    color: "#6cb8ef",
    href: "raw-material",
    blurb: "Unprocessed food — grain, pulse, vegetables, meat. Import & export",
  },
};

// chart colours
export const SERIES = [
  "#2a78d6",
  "#eb6834",
  "#1baf7a",
  "#eda100",
  "#e87ba4",
  "#008300",
  "#6250d6",
  "#e34948",
];

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function lastNMonths(n: number) {
  const d = today();
  const out: { key: string; label: string }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1);
    out.push({
      key: `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}`,
      label: `${MONTHS[m.getMonth()]} ${String(m.getFullYear()).slice(2)}`,
    });
  }
  return out;
}

export function downloadCsv(filename: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.join(","), ...rows.map((r) => headers.map((h) => esc(r[h])).join(","))].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Sample data was first written in rupees. usd() turns one of those amounts into
 * dollars (about ₹60 = $1) with cents; usdR() gives a round figure for things like
 * rent, salaries and opening balances.
 */
export const FX_INR_PER_USD = 60;
export const usd = (inr: number) => Math.round((inr / FX_INR_PER_USD) * 100) / 100;
export const usdR = (inr: number, step = 10) =>
  Math.max(step, Math.round(inr / FX_INR_PER_USD / step) * step);
