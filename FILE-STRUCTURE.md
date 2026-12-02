# Warehouse ERP: file structure

123 source files. Not listed: node_modules/ and .next/, which are rebuilt by npm install and npm run build.

## What's where

| Folder | What it holds |
|---|---|
| app/login | Sign-in page |
| app/[portal] | Every screen. [portal] is admin, rep, store or executive, so one page serves all four portals |
| app/[portal]/app/[doctype] | Generic list and form for every document type (invoice, PO, stock entry and so on) |
| app/[portal]/m, w, report | Module hubs, workspaces and the report viewer |
| app/[portal]/stores | 8 stores: sales, stock, count, accounts, and transfers between stores |
| app/[portal]/warehouse | Grocery, Bright Idea and Raw Material sections of the warehouse |
| app/[portal]/pos | Point-of-sale counter |
| components/ | Shared UI: Shell (sidebar, top bar, menus), charts, gauges, tables, command palette |
| components/pos, stores, erp | Parts for POS, store screens and the executive dashboard |
| lib/store.tsx | Loads and saves all data in the browser, signs users in |
| lib/erp/doctypes.ts | Definitions of every document type: fields, checks, and what happens on save and submit |
| lib/erp/ledger.ts | Accounting and stock postings when a document is submitted |
| lib/erp/modules.ts | Menus, hubs and which portal sees what |
| lib/erp/reports.ts, dashboard.ts, kpis.ts, trends.ts | Reports, dashboard figures and trends |
| lib/erp/seed*.ts, demoTopUp.ts | Sample data, and the top-up that keeps it current |
| scripts/gen-dark.js | Generates app/theme-dark.css (npm run theme:dark) |

## Full tree

```
erp/
├── app/
│   ├── [portal]/
│   │   ├── accounting/
│   │   │   └── chart/
│   │   │       └── page.tsx
│   │   ├── accounts/
│   │   │   └── page.tsx
│   │   ├── app/
│   │   │   └── [doctype]/
│   │   │       ├── [id]/
│   │   │       │   └── page.tsx
│   │   │       └── page.tsx
│   │   ├── approvals/
│   │   │   └── page.tsx
│   │   ├── banking/
│   │   │   └── page.tsx
│   │   ├── count/
│   │   │   └── page.tsx
│   │   ├── credit/
│   │   │   └── page.tsx
│   │   ├── handover/
│   │   │   └── page.tsx
│   │   ├── labels/
│   │   │   └── page.tsx
│   │   ├── m/
│   │   │   └── [module]/
│   │   │       └── page.tsx
│   │   ├── performance/
│   │   │   └── page.tsx
│   │   ├── pos/
│   │   │   └── page.tsx
│   │   ├── purchase-orders/
│   │   │   └── page.tsx
│   │   ├── quick/
│   │   │   └── page.tsx
│   │   ├── reorder/
│   │   │   └── page.tsx
│   │   ├── report/
│   │   │   └── [key]/
│   │   │       └── page.tsx
│   │   ├── reports/
│   │   │   └── page.tsx
│   │   ├── scan/
│   │   │   └── page.tsx
│   │   ├── settings/
│   │   │   └── page.tsx
│   │   ├── stock-ageing/
│   │   │   └── page.tsx
│   │   ├── stores/
│   │   │   ├── [id]/
│   │   │   │   ├── accounts/
│   │   │   │   │   └── page.tsx
│   │   │   │   ├── count/
│   │   │   │   │   └── page.tsx
│   │   │   │   ├── sales/
│   │   │   │   │   └── page.tsx
│   │   │   │   ├── stock/
│   │   │   │   │   └── page.tsx
│   │   │   │   ├── layout.tsx
│   │   │   │   └── page.tsx
│   │   │   ├── new/
│   │   │   │   └── page.tsx
│   │   │   ├── transfer/
│   │   │   │   └── [id]/
│   │   │   │       └── page.tsx
│   │   │   ├── transfers/
│   │   │   │   └── page.tsx
│   │   │   └── page.tsx
│   │   ├── suppliers/
│   │   │   ├── [id]/
│   │   │   │   └── page.tsx
│   │   │   └── page.tsx
│   │   ├── tasks/
│   │   │   └── page.tsx
│   │   ├── todo/
│   │   │   └── page.tsx
│   │   ├── trends/
│   │   │   └── page.tsx
│   │   ├── users/
│   │   │   └── page.tsx
│   │   ├── w/
│   │   │   └── [key]/
│   │   │       └── page.tsx
│   │   ├── warehouse/
│   │   │   ├── bright-idea/
│   │   │   │   └── page.tsx
│   │   │   ├── grocery/
│   │   │   │   ├── [tab]/
│   │   │   │   │   └── page.tsx
│   │   │   │   └── page.tsx
│   │   │   ├── raw-material/
│   │   │   │   ├── [tab]/
│   │   │   │   │   └── page.tsx
│   │   │   │   └── page.tsx
│   │   │   └── page.tsx
│   │   ├── layout.tsx
│   │   └── page.tsx
│   ├── login/
│   │   └── page.tsx
│   ├── globals.css
│   ├── layout.tsx
│   ├── page.tsx
│   └── theme-dark.css
├── components/
│   ├── erp/
│   │   ├── ExecutiveDashboard.tsx
│   │   └── LinkInput.tsx
│   ├── pos/
│   │   ├── BillsModal.tsx
│   │   ├── CloseShiftModal.tsx
│   │   ├── OpenShift.tsx
│   │   ├── PayModal.tsx
│   │   ├── Receipt.tsx
│   │   └── Terminal.tsx
│   ├── stores/
│   │   ├── bits.tsx
│   │   ├── LinesPicker.tsx
│   │   ├── StockTable.tsx
│   │   └── StoreView.tsx
│   ├── AutoLabels.tsx
│   ├── charts.tsx
│   ├── CommandPalette.tsx
│   ├── CountUp.tsx
│   ├── Gauge.tsx
│   ├── LinkGroups.tsx
│   ├── MyRequests.tsx
│   ├── PerformanceView.tsx
│   ├── PurchaseOrderParts.tsx
│   ├── Scanner.tsx
│   ├── Shell.tsx
│   ├── StockAction.tsx
│   ├── SupplierForm.tsx
│   ├── TargetGauges.tsx
│   ├── TrendBits.tsx
│   └── ui.tsx
├── lib/
│   ├── erp/
│   │   ├── ageing.ts
│   │   ├── credit.ts
│   │   ├── dashboard.ts
│   │   ├── demoTopUp.ts
│   │   ├── doctypes.ts
│   │   ├── handoff.ts
│   │   ├── kpis.ts
│   │   ├── ledger.ts
│   │   ├── modules.ts
│   │   ├── pos.ts
│   │   ├── reorder.ts
│   │   ├── reports.ts
│   │   ├── schemes.ts
│   │   ├── seed.ts
│   │   ├── seedDocs.ts
│   │   ├── seedPos.ts
│   │   ├── seedStores.ts
│   │   ├── storeOps.ts
│   │   ├── stores.ts
│   │   ├── sync.ts
│   │   ├── targets.ts
│   │   ├── todo.ts
│   │   ├── trends.ts
│   │   ├── types.ts
│   │   └── workspaces.ts
│   ├── actions.ts
│   ├── analytics.ts
│   ├── perf.ts
│   ├── seed.ts
│   ├── store.tsx
│   ├── types.ts
│   └── utils.ts
├── scripts/
│   └── gen-dark.js
├── .gitignore
├── .prettierignore
├── .prettierrc
├── AGENTS.md
├── next.config.mjs
├── package-lock.json
├── package.json
├── postcss.config.mjs
├── README.md
├── tailwind.config.ts
└── tsconfig.json
```
