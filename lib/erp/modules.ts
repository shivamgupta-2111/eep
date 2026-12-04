import type { Role } from "../types";
import { DOCTYPES } from "./doctypes";
import { REPORTS } from "./reports";

export interface ModLink {
  label: string;
  href: string; // relative to the portal
  roles: Role[];
  kind: "doc" | "report" | "page" | "hub";
  /** a hub: one menu entry that opens a page with these as tabs across the top */
  tabs?: ModLink[];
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

export const doc = (key: string, label?: string): ModLink => ({
  label: label ?? DOCTYPES[key].plural,
  href: `app/${key}`,
  roles: DOCTYPES[key].view,
  kind: "doc",
});
export const rep = (key: string, label?: string): ModLink => ({
  label: label ?? REPORTS[key].label,
  href: `report/${key}`,
  roles: REPORTS[key].roles,
  kind: "report",
});
export const page = (label: string, href: string, roles: Role[]): ModLink => ({
  label,
  href,
  roles,
  kind: "page",
});
/** several related screens behind one menu entry; switch between them with tabs */
export const hub = (label: string, tabs: ModLink[]): ModLink => ({
  label,
  href: tabs[0].href,
  roles: [...new Set(tabs.flatMap((t) => t.roles))],
  kind: "hub",
  tabs,
});

export const MODULES: ModuleDef[] = [
  {
    key: "accounting",
    label: "Accounting",
    color: "#1e40af",
    blurb: "Invoices, payments, journal entries, banking, tax and budgets",
    groups: [
      {
        title: "Entries & setup",
        links: [
          hub("Invoices & payments", [doc("sales-invoice"), doc("payment-entry"), doc("journal-entry")]),
          hub("Banking & tax", [
            page("Bank Reconciliation", "banking", ["admin"]),
            doc("bank-account"),
            doc("bank-transaction"),
            rep("gst-summary"),
            doc("tax-template"),
          ]),
          hub("Accounts & budgets", [
            page("Chart of Accounts", "accounting/chart", ["admin"]),
            page("Accounts overview", "accounts", ["admin"]),
            doc("cost-center"),
            doc("budget"),
            rep("budget-variance"),
          ]),
        ],
      },
      {
        title: "Reports",
        links: [
          hub("Financial statements", [
            rep("profit-and-loss"),
            rep("balance-sheet"),
            rep("cash-flow"),
            page("Cash flow forecast", "cash-forecast", ["admin", "executive"]),
            rep("consolidated", "Consolidated Statement"),
            rep("profitability"),
          ]),
          hub("Ledgers & dues", [
            rep("general-ledger"),
            rep("trial-balance"),
            rep("trial-balance-party"),
            rep("accounts-receivable"),
            rep("accounts-payable"),
          ]),
        ],
      },
    ],
  },
  {
    key: "stock",
    label: "Stock",
    color: "#0d9488",
    blurb: "Stock entries, deliveries, picking, packing, serials, batches and stock reports",
    groups: [
      {
        title: "Transactions",
        links: [
          hub("Stores & transfers", [
            page("Stores & dispatch", "stores", ["admin", "rep"]),
            doc("store-transfer"),
            doc("store"),
            rep("store-transfers"),
          ]),
          hub("Moves & deliveries", [
            doc("stock-entry"),
            doc("stock-reconciliation"),
            doc("landed-cost-voucher"),
            doc("delivery-note"),
            doc("pick-list"),
            doc("packing-slip"),
          ]),
          hub("Warehouses, serials & batches", [doc("warehouse"), doc("serial-no"), doc("batch")]),
        ],
      },
      {
        title: "Reports",
        links: [
          hub("Stock reports", [
            rep("stock-balance"),
            rep("stock-ledger"),
            rep("stock-projected-qty"),
            rep("stock-analytics"),
            page("Ageing & dead stock", "stock-ageing", ["admin", "executive"]),
            rep("stock-ageing", "Ageing by warehouse"),
          ]),
        ],
      },
    ],
  },
  {
    key: "buying",
    label: "Buying",
    color: "#0891b2",
    blurb: "Requests, supplier quotes, purchase orders and goods received",
    groups: [
      {
        title: "Purchasing",
        links: [
          hub("Orders & receipts", [
            page("Buy stock (reorder)", "reorder", ["admin"]),
            page("Purchase Orders", "purchase-orders", ["admin"]),
            doc("purchase-receipt"),
            doc("material-request"),
            doc("supplier-quotation"),
            rep("supplier-quotation-comparison"),
          ]),
          hub("Suppliers & items", [
            page("Suppliers", "suppliers", ["admin"]),
            doc("item"),
            doc("item-group"),
            doc("price-list"),
          ]),
          hub("Purchase reports", [
            rep("purchase-analytics"),
            rep("purchase-register"),
            rep("accounts-payable"),
          ]),
        ],
      },
    ],
  },
  {
    key: "selling",
    label: "Selling",
    color: "#2563eb",
    blurb: "Customers, quotations, invoices, deliveries and the shop counter (POS)",
    groups: [
      {
        title: "Selling",
        links: [
          hub("Invoices & customers", [
            doc("sales-invoice"),
            doc("customer"),
            doc("quotation"),
            doc("delivery-note"),
          ]),
          hub("Counter (POS)", [
            page("POS terminal", "pos", ["admin", "rep"]),
            doc("pos-invoice"),
            doc("pos-opening-entry", "Shift openings"),
            doc("pos-closing-entry", "Shift closings"),
            doc("pos-profile"),
          ]),
          hub("Items, prices & offers", [doc("item"), doc("item-group"), doc("price-list"), doc("scheme")]),
          hub("Sales reports", [
            page("Sales trends", "trends", ["admin", "executive"]),
            page("Credit control", "credit", ["admin", "executive"]),
            page("Cash flow forecast", "cash-forecast", ["admin", "executive"]),
            page("Loyalty & rewards", "loyalty", ["admin", "rep", "store", "executive"]),
            rep("sales-analytics"),
            rep("sales-register"),
            rep("pos-register"),
            rep("accounts-receivable"),
            rep("profitability"),
          ]),
        ],
      },
    ],
  },
];

/** the hub a link belongs to, and its tabs the role may see */
export function visibleLink(l: ModLink, role: Role): ModLink | null {
  if (!l.tabs) return l.roles.includes(role) ? l : null;
  const tabs = l.tabs.filter((t) => t.roles.includes(role));
  if (!tabs.length) return null;
  if (tabs.length === 1) return tabs[0];
  return { ...l, href: tabs[0].href, tabs };
}

export const visibleGroups = (m: ModuleDef, role: Role) =>
  m.groups
    .map((g) => ({ ...g, links: g.links.map((l) => visibleLink(l, role)).filter(Boolean) as ModLink[] }))
    .filter((g) => g.links.length);

/** the executive portal: headline reports only */
export const EXECUTIVE_LINKS: ModGroup[] = [
  {
    title: "Financial statements",
    links: [
      hub("Statements", [
        rep("profit-and-loss"),
        rep("balance-sheet"),
        rep("cash-flow"),
        rep("consolidated", "Consolidated Statement"),
      ]),
      rep("profitability"),
      rep("budget-variance"),
    ],
  },
  {
    title: "Sales & purchasing",
    links: [
      hub("Sales", [
        rep("sales-analytics"),
        rep("sales-register"),
        rep("pos-register", "Counter (POS) sales"),
      ]),
      hub("Purchasing", [rep("purchase-analytics"), rep("purchase-register")]),
      hub("Receivables & payables", [rep("accounts-receivable"), rep("accounts-payable")]),
    ],
  },
  {
    title: "Stock & tax",
    links: [
      hub("Stock", [rep("stock-balance"), rep("stock-ageing"), rep("stock-analytics")]),
      rep("store-transfers"),
      rep("gst-summary"),
    ],
  },
];

export function executiveAllowed(path: string) {
  // path is everything after /executive
  if (["", "/", "/trends", "/credit", "/stock-ageing", "/cash-forecast", "/loyalty"].includes(path))
    return true;
  if (/^\/loyalty\/[\w-]+$/.test(path)) return true;
  if (path === "/stores" || /^\/stores\/(transfer\/)?[\w-]+$/.test(path)) return !path.endsWith("/new");
  if (/^\/stores\/[\w-]+\/(sales|stock|count|accounts)$/.test(path)) return true;
  const m = path.match(/^\/report\/([\w-]+)/);
  if (m)
    return EXECUTIVE_LINKS.some((g) =>
      g.links.some((l) => (l.tabs ?? [l]).some((t) => t.href === `report/${m[1]}`)),
    );
  return false;
}

/** store managers: their dashboard, the POS, and their own store's pages */
export function storeAllowed(path: string, storeId?: string) {
  if (
    path === "" ||
    path === "/" ||
    path === "/pos" ||
    path === "/loyalty" ||
    /^\/loyalty\/[\w-]+$/.test(path)
  )
    return true;
  if (path === "/stores/new" || path === "/stores/transfers" || path.startsWith("/stores/transfer/"))
    return true;
  return !!storeId && (path === `/stores/${storeId}` || path.startsWith(`/stores/${storeId}/`));
}
