// Six workspaces instead of a long menu: Home · Sell · Buy · Stock · Money · Team.
// Every screen lives in exactly one workspace, so nothing appears twice in the menu.

import type { Role } from "../types";
import { doc, hub, page, rep, visibleLink, type ModGroup, type ModLink } from "./modules";

export interface Workspace {
  key: "sell" | "buy" | "stock" | "money" | "team";
  label: string;
  blurb: string;
  color: string;
  groups: ModGroup[];
  /** the big buttons at the top of the workspace */
  shortcuts: { label: string; href: string; primary?: boolean }[];
}

const A: Role[] = ["admin"];

export const WORKSPACES: Workspace[] = [
  {
    key: "sell",
    label: "Sell",
    blurb: "Invoices, customers, the shop counters and how sales are going",
    color: "#2563eb",
    shortcuts: [
      { label: "New sales invoice", href: "app/sales-invoice/new", primary: true },
      { label: "Open the POS", href: "pos" },
      { label: "New quotation", href: "app/quotation/new" },
    ],
    groups: [
      {
        title: "Sales",
        links: [
          doc("sales-invoice"),
          doc("customer"),
          hub("Quotations & deliveries", [doc("quotation"), doc("delivery-note")]),
        ],
      },
      {
        title: "Shop counters",
        links: [
          page("POS terminal", "pos", ["admin", "rep"]),
          hub("POS bills & shifts", [
            doc("pos-invoice"),
            doc("pos-opening-entry", "Shift openings"),
            doc("pos-closing-entry", "Shift closings"),
            doc("pos-profile"),
            rep("pos-register"),
          ]),
          doc("scheme"),
        ],
      },
      {
        title: "How sales are going",
        links: [
          page("Sales trends", "trends", ["admin", "executive"]),
          hub("Sales reports", [rep("sales-analytics"), rep("sales-register")]),
        ],
      },
    ],
  },
  {
    key: "buy",
    label: "Buy",
    blurb: "What to reorder, purchase orders, deliveries and suppliers",
    color: "#0891b2",
    shortcuts: [
      { label: "Buy stock (what's running out)", href: "reorder", primary: true },
      { label: "New purchase order", href: "purchase-orders?new=1" },
      { label: "Receive a delivery", href: "purchase-orders?tab=open" },
    ],
    groups: [
      {
        title: "Purchasing",
        links: [
          page("Buy stock (reorder)", "reorder", A),
          hub("Purchase orders & receipts", [
            page("Purchase Orders", "purchase-orders", A),
            doc("purchase-receipt"),
          ]),
          hub("Requests & quotes", [
            doc("material-request"),
            doc("supplier-quotation"),
            rep("supplier-quotation-comparison"),
          ]),
          page("Suppliers", "suppliers", A),
        ],
      },
      {
        title: "Reports",
        links: [hub("Purchase reports", [rep("purchase-analytics"), rep("purchase-register")])],
      },
    ],
  },
  {
    key: "stock",
    label: "Stock",
    blurb: "The three warehouse sections, the 8 stores, stock moves, counts and stock reports",
    color: "#0d9488",
    shortcuts: [
      { label: "Send stock to a store", href: "stores/new", primary: true },
      { label: "Count stock", href: "count" },
      { label: "Scan & labels", href: "scan" },
    ],
    groups: [
      {
        title: "Warehouse",
        links: [
          page("Grocery", "warehouse/grocery", A),
          page("Bright Idea", "warehouse/bright-idea", A),
          page("Raw Material", "warehouse/raw-material", A),
          page("Stock counts", "count", A),
          page("Scan & labels", "scan", A),
        ],
      },
      {
        title: "Stores & moves",
        links: [
          hub("Stores & transfers", [
            page("Stores & dispatch", "stores", A),
            doc("store-transfer"),
            doc("store"),
            rep("store-transfers", "Transfer report"),
          ]),
          hub("Stock moves", [doc("stock-entry"), doc("stock-reconciliation"), doc("landed-cost-voucher")]),
          hub("Picking & packing", [doc("pick-list"), doc("packing-slip")]),
        ],
      },
      {
        title: "Items & reports",
        links: [
          hub("Items & prices", [doc("item"), doc("item-group"), doc("price-list")]),
          hub("Warehouses, serials & batches", [doc("warehouse"), doc("serial-no"), doc("batch")]),
          hub("Stock reports", [
            rep("stock-balance"),
            rep("stock-ledger"),
            rep("stock-projected-qty"),
            rep("stock-analytics"),
          ]),
          hub("Stock ageing & dead stock", [
            page("Ageing & dead stock", "stock-ageing", ["admin", "executive"]),
            rep("stock-ageing", "Ageing by warehouse"),
          ]),
        ],
      },
    ],
  },
  {
    key: "money",
    label: "Money",
    blurb: "Payments, receivables and payables, banking, tax and the financial statements",
    color: "#1e40af",
    shortcuts: [
      { label: "Record a payment", href: "app/payment-entry/new", primary: true },
      { label: "Credit control", href: "credit" },
      { label: "Profit and Loss", href: "report/profit-and-loss" },
    ],
    groups: [
      {
        title: "Transactions",
        links: [
          doc("payment-entry"),
          doc("journal-entry"),
          page("Credit control", "credit", ["admin", "executive"]),
        ],
      },
      {
        title: "Banking & setup",
        links: [
          hub("Banking", [
            page("Bank Reconciliation", "banking", A),
            doc("bank-account"),
            doc("bank-transaction"),
          ]),
          hub("Tax & budgets", [
            rep("gst-summary"),
            rep("budget-variance"),
            doc("budget"),
            doc("tax-template"),
          ]),
          hub("Accounts & cost centers", [
            page("Chart of Accounts", "accounting/chart", A),
            page("Accounts overview", "accounts", A),
            doc("cost-center"),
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
            rep("consolidated", "Consolidated Statement"),
          ]),
          hub("Ledgers", [rep("general-ledger"), rep("trial-balance"), rep("trial-balance-party")]),
          hub("Receivables & payables", [rep("accounts-receivable"), rep("accounts-payable")]),
          rep("profitability"),
        ],
      },
    ],
  },
  {
    key: "team",
    label: "Team",
    blurb: "Approvals, tasks, handover notes, performance, logins and settings",
    color: "#4f46e5",
    shortcuts: [
      { label: "Approvals", href: "approvals", primary: true },
      { label: "Assign a task", href: "tasks" },
      { label: "Write a handover note", href: "handover" },
    ],
    groups: [
      {
        title: "Day to day",
        links: [
          page("Approvals", "approvals", A),
          page("Daily tasks", "tasks", A),
          page("Shift handover", "handover", A),
        ],
      },
      {
        title: "People",
        links: [page("Rep performance", "performance", A), page("Users & logins", "users", A)],
      },
      {
        title: "Admin",
        links: [page("Quick reports", "reports", A), page("Settings", "settings", A)],
      },
    ],
  },
];

export const workspaceGroups = (w: Workspace, role: Role): ModGroup[] =>
  w.groups
    .map((g) => ({ ...g, links: g.links.map((l) => visibleLink(l, role)).filter(Boolean) as ModLink[] }))
    .filter((g) => g.links.length);
