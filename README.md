# Warehouse ERP

ERP for our warehouse, built with Next.js. The warehouse has three parts: **Grocery**, **Bright Idea** and **Raw Material**. On top of that there's full accounting (double entry), stock, buying and selling. There are three logins: admin, rep (staff on the floor) and executive (owner / management, view only).

## Getting started

```bash
npm install
npm run dev
```

Then open http://localhost:3000.

Demo logins (the login page also has one-click buttons for these):

- Admin: `admin@erp.com` / `admin123`
- Rep: `rep@erp.com` / `rep123`
- Store managers: `store1@erp.com` … `store8@erp.com` / `store123` (one per store)
- Executive: `exec@erp.com` / `exec123`

## What's in it

**Warehouse**

Hover over Warehouse in the sidebar and a popup shows the three sections.

- Grocery: inventory, shelf items, expiry, to order, backlog, suspicious activity (admin only), plus graphs.
- Bright Idea: product, supplier, region and quantity. Shows a low stock alert when quantity drops below the minimum.
- Raw Material: grain, pulses, vegetables and meat. Imports (arrival date, shelf life, quantity) and exports (shipment details, export date).

**Accounting** (hover over Accounting in the sidebar)

- Chart of Accounts (tree with balances), Sales Invoice (with GST), Payment Entry, Journal Entry (general entries).
- Banking: bank accounts, bank statement lines, and bank reconciliation with auto-match.
- Taxes: GST templates (5 / 12 / 18%, nil rated) and a GST summary report.
- Budgeting: yearly budgets per section. Each budget either warns or blocks entries that go over it.
- Reports: General Ledger, Trial Balance, Trial Balance for Party, Profit and Loss, Cash Flow, Balance Sheet, Consolidated Statement (all three sections side by side), Profitability Analysis, Accounts Receivable and Accounts Payable (with ageing).

**Stock**

- Stock dashboard, Stock Entry (receipt / issue / transfer), Stock Reconciliation, Delivery Note, Pick List, Landed Cost Voucher, Packing Slip.
- Serial numbers and batches. Serial numbers are tracked unit by unit, and batches carry expiry dates; when no batch is picked, the oldest stock goes out first.
- Reports: Stock Balance, Stock Ledger, Stock Projected Qty, Stock Ageing, Stock Analytics.

**Buying**

- Buying dashboard, Suppliers, Material Request, Supplier Quotation, Purchase Order, Purchase Receipt.
- Reports: Purchase Analytics, Purchase Register, Supplier Quotation Comparison.

**Selling**

- Selling dashboard, Customers, Quotation, Sales Invoice, Delivery Note.
- Reports: Sales Analytics, Sales Register (counter bills included).

**Buy stock** (admin sidebar → Buy stock)

- Lists everything the warehouse needs to buy:
  - **Out:** none left.
  - **Short for stores:** stores have asked for more than the warehouse has.
  - **Low:** at or under the reorder level.
  - **On order:** already covered by open purchase orders.
- Suggested quantity is enough to get back to 2 × the reorder level, plus what stores have asked for, minus what's already on order. It uses the usual supplier and the last price paid.
- Tick items and click "Create & send to suppliers" to make one purchase order per supplier. Receiving the PO puts the stock into the warehouse.
- The bell alerts the admin by name when an item runs out (for grocery that includes an empty store room, since stores are supplied from there), with one click to Buy stock with the quantity filled in. Low items get a separate "running low" alert. A store request the warehouse can't cover shows a "Buy from supplier" button that opens Buy stock with the shortfall filled in.

**Stores & dispatch** (sidebar → Stores & dispatch)

- 8 stores across Delhi NCR (Connaught Place, Karol Bagh, Lajpat Nagar, Dwarka, Rohini, Noida Sector 18, Gurugram, Saket). Each has its own stock location, a Store Manager login and a POS counter that sells all three sections from the store's shelf.
- Every warehouse-to-store movement is a Store Transfer that goes through five steps: **Requested → Approved → Packed → In transit → Received**.
  - The store manager asks for stock, or the admin pushes it with "Send stock to a store".
  - The admin approves, and can trim quantities to what the warehouse can spare, or rejects with a reason.
  - A warehouse rep picks and packs (packages, seal no.), then dispatches with vehicle and driver. Stock leaves the warehouse into Goods In Transit (WH-GIT).
  - The store counts what arrived. Damaged and short items are written off to Stock Adjustment, and the transfer is flagged "Received with issues".
- Every step records who did it and when. The transfer page shows the steps, a full history and a printable delivery challan.
- The pipeline board shows every open transfer by stage, urgent first, with how long each has waited, plus a card per store (stock, 7-day sales, low items, till open or closed).
- The store page shows stock in the store, what's on the way, counter sales for 14 days and low items. "Add items running low" fills a request in one tap.
- Reports: Store Transfers (fill rate, delivery time, losses, by transfer/store/item) and Profitability Analysis grouped by Store.
- Each store has its own back office (tabs Overview, Sales, Stock, Stock count, Accounts). The store manager's menu is split into Selling, Buying, Stock and Accounting.
  - **Sales:** sales by day, best sellers, cashiers, every bill (with receipt) and every till shift (with Z report).
  - **Stock:** what's in the store and every movement. Write off damaged or expired goods, or send stock back to the warehouse (the warehouse receives it from Stores & dispatch).
  - **Stock count:** count the shelves (blind count optional). Posting sets the store's stock and books the difference to Stock Adjustment.
  - **Accounts:** each store has its own cash account ("Cash - <store>" under Cash at Stores), fed by its till's cash sales. You can enter expenses paid from the drawer and deposits to the bank. There is a cash book with a running balance and a store P&L.

**Point of Sale** (sidebar → Point of Sale, or the POS tab on a rep's phone)

- Two counters out of the box: Grocery Counter (sells from the grocery shelf) and Bright Idea Counter. Each is a POS Profile with its warehouse, price list, payment modes (Cash, UPI, Card and the account each goes to), the most discount a rep can give, and whether credit sales are allowed.
- Open a shift with the cash in the drawer, then ring up bills: tap items, search, type or scan a barcode (USB scanner or phone camera). F2 jumps to search and F9 opens payment.
- Line and bill discounts (reps are capped by the profile), split payments, quick cash buttons with change, an 80 mm receipt to print, and holding a bill to serve the next customer.
- Returns against any earlier bill. You can only return what's still left on it, and the refund matches what the customer actually paid.
- Close the shift by counting the drawer. Any difference is booked to Cash Over / Short, and a Z report prints.
- Shelf prices are MRP, so GST is inside the price. Each bill posts sales, CGST/SGST, round off and cost of goods to the ledger, takes stock off the shelf, and counts towards the cashier's sales target.
- POS Register report: by bill, day, cashier, counter, payment mode or item. Executives can see it too.

**Items**: Items, Item Groups and Price Lists (Standard Selling, Wholesale, Standard Buying).

Documents follow Draft → Submitted → Cancelled. Submitting posts to the general ledger and the stock ledger, and cancelling reverses those entries. Each submitted document shows exactly what it posted. The **Create** button turns one document into the next:

- Quotation → Delivery Note or Sales Invoice
- Delivery Note → Sales Invoice, Pick List or Packing Slip
- Sales Invoice → Payment
- Material Request → Purchase Order, Supplier Quotation or Stock Entry
- Purchase Receipt → Landed Cost Voucher or Payment

**Admin side**

- Dashboard with sales, purchases, stock value and alerts.
- Approvals: big stock adjustments, write-offs and exports made by reps wait here until an admin approves them. The limits are set in Settings.
- Rep performance, daily tasks, shift handover, users and settings.

**Rep side** (mostly used on phones, so there's a bottom tab bar)

- Point of Sale, Scan, My tasks, Quick entry, Stock count, Shift handover, My performance.
- Stock entries, delivery notes, pick lists, packing slips, material requests and purchase receipts. Reps can't see accounting.

**Executive side** (view only)

- A dashboard with revenue, profit, cash, stock value, receivables, payables and GST, plus charts by month and by section.
- Headline reports only: P&L, Balance Sheet, Cash Flow, Consolidated, Profitability, Budget vs Actual, sales and purchase analytics, receivables, payables, stock and GST. Executives can't open or edit documents.

## How the books stay right

- Every stock change goes through `moveStock` (lib/erp/ledger.ts), which updates the section's quantity and writes a stock ledger line. The old warehouse screens use it too, so the stock ledger always matches what the Grocery / Bright Idea / Raw Material pages show.
- Every accounting posting goes through `postGL`, which refuses anything where debits ≠ credits.
- Sales and purchases recorded before the accounting module existed are turned into ledger entries on the fly, so the reports cover the whole year.
- The Trial Balance and Balance Sheet show a "Balanced ✓" check.

## Things to know

- Data is saved in the browser (localStorage) for now, so every browser has its own copy. Settings → "Reset demo data" puts the sample data back.
- Logins are only for demo, and passwords are stored as plain text. **Don't use this with real data yet.** The plan is Postgres + Prisma, with NextAuth for login.
- The camera only works on https or localhost. To test on a phone over wifi, run `npx next dev --experimental-https`.
- The financial year runs April to March.

## Folders

```
app/
  login/
  [portal]/              admin, rep or executive: same pages, different access
    m/[module]/          accounting, stock, buying, selling dashboards
    app/[doctype]/       list of any document type
    app/[doctype]/[id]/  form for any document ("new" for a new one)
    report/[key]/        any report
    accounting/chart/    chart of accounts
    banking/             bank reconciliation
    warehouse/           grocery, bright-idea, raw-material
    approvals/ purchase-orders/ suppliers/ performance/
    tasks/ scan/ quick/ count/ handover/ labels/
    reports/ accounts/ users/ settings/
components/
  erp/                   link picker, executive dashboard
lib/
  types.ts               data types
  seed.ts                sample data
  store.tsx              app state + localStorage
  actions.ts             warehouse stock actions + approvals
  perf.ts                rep and supplier stats
  erp/
    ledger.ts            general ledger, stock ledger, balances, outstanding
    doctypes.ts          every document type: fields, posting, cancelling
    reports.ts           all reports
    modules.ts           menus and who sees what
    seed.ts, seedDocs.ts chart of accounts, masters and sample documents
```

## Scripts

- `npm run dev`: start the dev server
- `npm run build`: production build
- `npm run format`: format the code with Prettier

### Deliveries and keyboard

- After you receive a purchase order it shows a green **Delivered** badge with the date (**Part delivered** if only some came). You see it in three places: "Orders from suppliers" at the top of Buy stock (waiting orders have a Receive button there), on the item's line ("delivered 01 Dec"), and in the Delivered tab of Purchase orders.
- **Esc** closes the open box, the alerts list or the phone menu. It only closes the top box when one box opened another. **Enter** in a field presses the box's main button, but only when there is just one. **Ctrl+S** saves a document form, **Ctrl+Enter** submits it. In POS, **F2** goes to search (Esc clears it) and **F9** takes payment.

### Look and feel

- Charts use soft gradients, rounded bars and smooth animation. When you hover a bar the others fade back, line points pop out, and a frosted tooltip shows the exact ₹ amount.
- The menu button (top left) or **Ctrl+B** folds the sidebar down to icons. Hover an icon to see its name; menus still fly out. The choice is remembered.
- Fewer buttons: row actions sit in one **⋯** menu (delete at the bottom in red). Alerts live only in the bell (top right), not on the dashboard. Dashboards have a soft colour-gradient background.
- Flat, frame-free layout: sections and number tiles sit straight on the page (a thin coloured line marks each number), tables use light dividers, tabs are underlined, and inputs are soft filled fields. Only things that float (pop-ups, menus, the POS cart) have a white surface (`.panel`).
- Pie (donut) charts for shares, with the total in the middle; point at a slice and it grows out and shows its amount and %. Admin dashboard: buying vs selling, stock value by section, sales by section, sales by store, where the stock is (warehouse / stores / on the road). Section detail charts (grocery categories, raw imports/exports) live on their own section pages, not the dashboard. Donuts also on Grocery (value by category), Bright Idea (value by supplier), Raw Material (stock by category), Stock (value by warehouse), the store dashboard (how customers paid, stock by section) and the executive dashboard (top customers, money owed by age).
- **Sales trends** (admin and executive, `/trends`): pick 7 / 30 / 90 days or this month; every figure is compared with the period just before (this month compares the same days of last month). Shows sales, orders, average order and margin with ▲/▼ %, a day-by-day overlay, top selling items, rising and slipping items, sections, stores, customers, and months that dropped 20%+. If sales fall 25%+ behind, the bell shows "Sales down …%". The admin dashboard has Top sellers and Slipping (30 days), and its "Sales this month" tile now compares like-for-like days.

### Fewer clicks & ideas from GSoft ERP

- **Ctrl+K / search box** in the header: jump to any page, open any record (invoice, item, customer, store…) or start something new; recent pages first. **+ New** menu in the header, a **+** next to each document in the mega-menus (straight to a new one), and breadcrumbs.
- **Schemes & offers** (Selling › Items): % off, ₹ off per unit, buy X get Y free, bill slabs and happy hours, by section / item group / item, with dates. Applied automatically at every POS counter; a hand-typed discount wins.
- **Credit control** (`/credit`): limits and payment terms per customer; a sales invoice over the limit is blocked; dues, overdue days, ageing donut and one-tap WhatsApp reminders; bell alert for customers over their limit.
- **WhatsApp**: send POS receipts and submitted invoices; admin "Day summary" (sales by store, cash vs UPI, returns, month so far).
- **Stock ageing & dead stock** (`/stock-ageing`): FIFO age buckets, dead (60+ days unsold) and slow movers.
- The admin dashboard no longer has the "Stock value by section" chart.
- **Menus combined into hubs** (admin, rep and executive portals): e.g. Accounting went from 23 entries to 10 ("Financial statements", "Ledgers", "Receivables & payables", "Banking", …). A hub opens its first screen with a tab strip across the top for its other screens. Breadcrumbs are links (module → group on the module page → hub → page).

### Board-ready UI

- Charts: dashed crosshair with a date pill and pulsing points (line/area), bars that grow in one by one and lift with a value bubble on hover, pie slices that slide out with a counting-up %, lines that draw in. KPI numbers count up; change chips fade in.
- Corporate palette: navy sidebar, navy→blue gradient buttons, blue/cyan/indigo series (`brand()` in `components/charts.tsx` maps older colours); green/amber/red only for status.
- Admin dashboard filter bar (MTD / QTD / YTD / 6 months / custom, section, store) driving every chart (`lib/erp/dashboard.ts`); drill-down from charts to the matching report or store page (admin and executive).
- Target vs actual gauges (sales vs target with "due by today", gross margin, stock turns); targets in Settings (`lib/erp/targets.ts`, `components/Gauge.tsx`).
- Data grids: sticky column headers, monospace right-aligned figures, compact/comfortable rows.
- Dark theme: sun/moon menu in the header (also row density), remembered per browser and applied before first paint. `app/theme-dark.css` is generated from the colour classes in use: run `npm run theme:dark` after adding new colour classes.
- Skeleton screen while loading; pages fade in.
- Dates are now the computer's own calendar date everywhere (`isoDate` in `lib/utils.ts`). Before, in India between midnight and 5:30 am, and for anything stamped "today", dates came out a day early, which made "this month" look empty on the 1st and 2nd.
- Demo data stays fresh: if the app hasn't been opened for some days, the store and warehouse counters ring up sales for the missing days on load (`lib/erp/demoTopUp.ts`), so "this month" is never empty. Turn off with `settings.demoTopUp = false`.
- Dashboard cards show their exact dates (e.g. 01 Dec 2026 – 02 Dec 2026). Esc also closes the New, Display and document Create menus and the store-transfer reject box.
