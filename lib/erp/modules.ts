import type { Role } from "../types";
import { DOCTYPES } from "./doctypes";
import { REPORTS } from "./reports";

export interface ModLink {
  label: string;
  href: string; // relative to the portal
  roles: Role[];
  kind: "doc" | "report" | "page";
}
export interface ModGroup {
  title: string;
  links: ModLink[];
}
export interface ModuleDef {
  key: string;
  label: string;
  color: string;
  blurb: string;
  groups: ModGroup[];
}

const doc = (key: string, label?: string): ModLink => ({
  label: label ?? DOCTYPES[key].plural,
  href: `app/${key}`,
  roles: DOCTYPES[key].view,
  kind: "doc",
});
const rep = (key: string, label?: string): ModLink => ({
  label: label ?? REPORTS[key].label,
  href: `report/${key}`,
  roles: REPORTS[key].roles,
  kind: "report",
});
const page = (label: string, href: string, roles: Role[]): ModLink => ({ label, href, roles, kind: "page" });

export const MODULES: ModuleDef[] = [
  {
    key: "accounting",
    label: "Accounting",
    color: "#6250d6",
    blurb: "Invoices, payments, journal entries, banking, GST and budgets",
    groups: [
      { title: "Transactions", links: [doc("sales-invoice"), doc("payment-entry"), doc("journal-entry")] },
      {
        title: "Setup",
        links: [
          page("Chart of Accounts", "accounting/chart", ["admin"]),
          doc("cost-center"),
          doc("tax-template"),
          doc("budget"),
          page("Accounts overview", "accounts", ["admin"]),
        ],
      },
      {
        title: "Banking & taxes",
        links: [
          page("Bank Reconciliation", "banking", ["admin"]),
          doc("bank-account"),
          doc("bank-transaction"),
          rep("gst-summary"),
          rep("budget-variance"),
        ],
      },
      {
        title: "Financial reports",
        links: [
          rep("general-ledger"),
          rep("trial-balance"),
          rep("trial-balance-party"),
          rep("profit-and-loss"),
          rep("balance-sheet"),
          rep("cash-flow"),
          rep("consolidated", "Consolidated Statement"),
          rep("profitability"),
          rep("accounts-receivable"),
          rep("accounts-payable"),
        ],
      },
    ],
  },
  {
    key: "stock",
    label: "Stock",
    color: "#1baf7a",
    blurb: "Stock entries, deliveries, picking, packing, serials, batches and stock reports",
    groups: [
      {
        title: "Stores",
        links: [
          page("Stores & dispatch", "stores", ["admin", "rep"]),
          doc("store-transfer"),
          doc("store"),
          rep("store-transfers"),
        ],
      },
      {
        title: "Transactions",
        links: [
          doc("stock-entry"),
          doc("stock-reconciliation"),
          doc("delivery-note"),
          doc("pick-list"),
          doc("packing-slip"),
          doc("landed-cost-voucher"),
        ],
      },
      { title: "Serial & batch", links: [doc("serial-no"), doc("batch"), doc("warehouse")] },
      {
        title: "Reports",
        links: [
          rep("stock-balance"),
          rep("stock-ledger"),
          rep("stock-projected-qty"),
          rep("stock-ageing"),
          rep("stock-analytics"),
        ],
      },
    ],
  },
  {
    key: "buying",
    label: "Buying",
    color: "#eb6834",
    blurb: "Requests, supplier quotes, purchase orders and goods received",
    groups: [
      {
        title: "Purchasing",
        links: [
          page("Buy stock (reorder)", "reorder", ["admin"]),
          page("Suppliers", "suppliers", ["admin"]),
          doc("material-request"),
          doc("supplier-quotation"),
          page("Purchase Orders", "purchase-orders", ["admin"]),
          doc("purchase-receipt"),
        ],
      },
      { title: "Items", links: [doc("item"), doc("item-group"), doc("price-list")] },
      {
        title: "Reports",
        links: [
          rep("purchase-analytics"),
          rep("purchase-register"),
          rep("supplier-quotation-comparison"),
          rep("accounts-payable"),
        ],
      },
    ],
  },
  {
    key: "selling",
    label: "Selling",
    color: "#2a78d6",
    blurb: "Customers, quotations, invoices, deliveries and the shop counter (POS)",
    groups: [
      {
        title: "Sales",
        links: [doc("customer"), doc("quotation"), doc("sales-invoice"), doc("delivery-note")],
      },
      {
        title: "Point of Sale",
        links: [
          page("POS terminal", "pos", ["admin", "rep"]),
          doc("pos-invoice"),
          doc("pos-opening-entry", "Shift openings"),
          doc("pos-closing-entry", "Shift closings"),
          doc("pos-profile"),
          rep("pos-register"),
        ],
      },
      { title: "Items", links: [doc("item"), doc("item-group"), doc("price-list")] },
      {
        title: "Reports",
        links: [
          rep("sales-analytics"),
          rep("sales-register"),
          rep("pos-register"),
          rep("accounts-receivable"),
          rep("profitability"),
        ],
      },
    ],
  },
];

export const visibleGroups = (m: ModuleDef, role: Role) =>
  m.groups
    .map((g) => ({ ...g, links: g.links.filter((l) => l.roles.includes(role)) }))
    .filter((g) => g.links.length);

/** the executive portal: headline reports only */
export const EXECUTIVE_LINKS: ModGroup[] = [
  {
    title: "Financial statements",
    links: [
      rep("profit-and-loss"),
      rep("balance-sheet"),
      rep("cash-flow"),
      rep("consolidated", "Consolidated Statement"),
      rep("profitability"),
      rep("budget-variance"),
    ],
  },
  {
    title: "Sales & purchasing",
    links: [
      rep("sales-analytics"),
      rep("sales-register"),
      rep("pos-register", "Counter (POS) sales"),
      rep("accounts-receivable"),
      rep("purchase-analytics"),
      rep("purchase-register"),
      rep("accounts-payable"),
    ],
  },
  {
    title: "Stock & tax",
    links: [
      rep("stock-balance"),
      rep("store-transfers"),
      rep("stock-ageing"),
      rep("stock-analytics"),
      rep("gst-summary"),
    ],
  },
];

export function executiveAllowed(path: string) {
  // path is everything after /executive
  if (path === "" || path === "/") return true;
  if (path === "/stores" || /^\/stores\/(transfer\/)?[\w-]+$/.test(path)) return !path.endsWith("/new");
  if (/^\/stores\/[\w-]+\/(sales|stock|count|accounts)$/.test(path)) return true;
  const m = path.match(/^\/report\/([\w-]+)/);
  if (m) return EXECUTIVE_LINKS.some((g) => g.links.some((l) => l.href === `report/${m[1]}`));
  return false;
}

/** store managers: their dashboard, the POS, and their own store's pages */
export function storeAllowed(path: string, storeId?: string) {
  if (path === "" || path === "/" || path === "/pos") return true;
  if (path === "/stores/new" || path === "/stores/transfers" || path.startsWith("/stores/transfer/"))
    return true;
  return !!storeId && (path === `/stores/${storeId}` || path.startsWith(`/stores/${storeId}/`));
}
