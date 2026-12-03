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

- Two counters out of the box: Grocery Counter (sells from the grocery shelf) and Bright Idea Counter. Each is a POS Profile with its warehouse, price list, payment modes (Cash, Debit, Card, Points and the account each goes to), the most discount a rep can give, and whether credit sales are allowed.
- Open a shift with the cash in the drawer, then ring up bills: tap items, search, type or scan a barcode (USB scanner or phone camera). F2 jumps to search and F9 opens payment.
- Line and bill discounts (reps are capped by the profile), split payments, quick cash buttons with change, an 80 mm receipt to print, and holding a bill to serve the next customer.
- Returns against any earlier bill. You can only return what's still left on it, and the refund matches what the customer actually paid.
- Close the shift by counting the drawer. Any difference is booked to Cash Over / Short, and a Z report prints.
- Shelf prices include GST/HST. Each bill posts sales, GST (federal) and HST (provincial), round off and cost of goods to the ledger, takes stock off the shelf, and counts towards the cashier's sales target.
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

- Charts use soft gradients, rounded bars and smooth animation. When you hover a bar the others fade back, line points pop out, and a frosted tooltip shows the exact $ amount.
- The menu button (top left) or **Ctrl+B** folds the sidebar down to icons. Hover an icon to see its name; menus still fly out. The choice is remembered.
- Fewer buttons: row actions sit in one **⋯** menu (delete at the bottom in red). Alerts live only in the bell (top right), not on the dashboard. Dashboards have a soft colour-gradient background.
- Flat, frame-free layout: sections and number tiles sit straight on the page (a thin coloured line marks each number), tables use light dividers, tabs are underlined, and inputs are soft filled fields. Only things that float (pop-ups, menus, the POS cart) have a white surface (`.panel`).
- Pie (donut) charts for shares, with the total in the middle; point at a slice and it grows out and shows its amount and %. Admin dashboard: buying vs selling, stock value by section, sales by section, sales by store, where the stock is (warehouse / stores / on the road). Section detail charts (grocery categories, raw imports/exports) live on their own section pages, not the dashboard. Donuts also on Grocery (value by category), Bright Idea (value by supplier), Raw Material (stock by category), Stock (value by warehouse), the store dashboard (how customers paid, stock by section) and the executive dashboard (top customers, money owed by age).
- **Sales trends** (admin and executive, `/trends`): pick 7 / 30 / 90 days or this month; every figure is compared with the period just before (this month compares the same days of last month). Shows sales, orders, average order and margin with ▲/▼ %, a day-by-day overlay, top selling items, rising and slipping items, sections, stores, customers, and months that dropped 20%+. If sales fall 25%+ behind, the bell shows "Sales down …%". The admin dashboard's "Sales this month" tile compares like-for-like days. (Top sellers is on Sales trends, not the dashboard.)

### Fewer clicks & ideas from GSoft ERP

- **Ctrl+K / search box** in the header: jump to any page, open any record (invoice, item, customer, store…) or start something new; recent pages first. **+ New** menu in the header, a **+** next to each document in the mega-menus (straight to a new one), and breadcrumbs.
- **Schemes & offers** (Selling › Items): % off, $ off per unit, buy X get Y free, bill slabs and happy hours, by section / item group / item, with dates. Applied automatically at every POS counter; a hand-typed discount wins.
- **Credit control** (`/credit`): limits and payment terms per customer; a sales invoice over the limit is blocked; dues, overdue days, ageing donut and one-tap WhatsApp reminders; bell alert for customers over their limit.
- **WhatsApp**: send POS receipts and submitted invoices; admin "Day summary" (sales by store, cash vs debit/card, returns, month so far).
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

## Tables: key columns, full view, professional headings

- Every table shows its key columns and first rows. The footer says how many records and columns are left and has **Open full view**, which opens the same page in a new tab (`?full=1`) without the sidebar, with every column and row.
- Record lists (`/app/<doctype>`) and reports also have a **Full view** button. Search, status and report filters carry over to the new tab.
- In full view, record lists show every field of the record, not just the list columns.
- Column headings use standard ERP terms (`lib/headings.ts`), e.g. Vendor, Posting Date, On-hand Qty, Reorder Point, Counterparty.
- Table colours are soft lavender headers, pink row hover and turquoise / pink / lavender status badges, with matching dark-mode styles.
- Sample products have catalogue-style names (e.g. "Basmati Rice, Premium Long Grain – 5 kg"). Use Settings → Reset sample data to see them on a browser that already has data.

## Currency and locale

- Money is shown in dollars ($), with Canadian number and date formats (`en-CA`): $1,234 · $12.50 · $245.3K · $1.25M.
- `fmtMoney` in `lib/utils.ts` and `moneyShort` / `compact` in `components/charts.tsx` do all the formatting.
- The sample data is priced in dollars. The older amounts were in rupees and are converted with `usd()` / `usdR()` (about ₹60 = $1).
- The eight stores are in Canada: Downtown Toronto, Vancouver Kitsilano, Montreal Plateau, Calgary Beltline, Ottawa ByWard Market, Edmonton Whyte Ave, Winnipeg Exchange and Halifax Waterfront.
- The grocery range is an international mix: basmati rice and toor dal, canola and olive oil, bagels, sourdough, ramen, maple syrup and so on.
- The browser data key is now `erp-data-v7`, so every browser starts again from this new sample data.

## Cash flow forecast (executive and admin)

- `/executive/cash-forecast` (also `/admin/cash-forecast`, in the sidebar and under Accounting → Financial statements) shows how much cash will come in and go out **this week, this month, the next 30 days and the next 90 days**.
- Firm amounts:
  - open customer invoices and supplier bills by due date. Legacy entries use the party's credit days; overdue items count as due today and are flagged.
  - purchase orders not yet delivered, paid after the supplier's credit days.
- Estimates, from the recent run rate:
  - counter and cash sales (last 4 weeks)
  - running costs without depreciation (last 90 days)
  - new stock purchases (last 90 days), counted from day 31
- Also shows cash today by account, a 13-week in/out chart, the expected balance week by week, a warning when cash would go negative, and lists of who pays and whom we pay.
- The executive dashboard has a "Cash flow forecast" card with this week and this month. Logic: `lib/erp/cashflow.ts`.

## Trends up to 3 years

- Sales trends have Last 6 months, Last 12 months, Last 2 years and Last 3 years, each compared with the same stretch before it.
- Long periods are shown month by month. There is also a Year-over-year chart and yearly totals for the last 3 calendar years.
- Months before the live data come from `salesHistory`, a monthly history by section in `lib/erp/history.ts`. In a real roll-out it is imported from the old system; the demo builds 6 years of it. `monthBook()` in `lib/erp/trends.ts` joins the live months and the history.

## Loyalty & rewards (Reelo-style) — "Maple Points"

- **Loyalty** is in the sidebar for admin, reps and store managers. Executives can view it but not change anything.
- **Members:** client name, contact no., email, birthday, anniversary, notes and consent to messages. Search by name, phone or email, filter by tier, export to CSV, and open a full view.
- **Member page:**
  - points balance and its dollar value
  - total spend, visits, average bill and tier progress
  - points history and bills
  - Edit, Adjust points (admin), and a WhatsApp message with the balance
- **At the till:** find a member by phone or name (Enter picks the first match), or add a new one with "+".
  - Points earned: `points per $1 × tier multiplier` on what was paid in money.
  - Points can be used as a **Points** payment, up to the member's balance and the "most of a bill" %.
  - The receipt and WhatsApp bill show points used, earned and the balance.
  - Returns take back the share of points earned.
- **Birthdays & anniversaries:** today, the next 7 days or the next 30 days. "WhatsApp wish" and "Email" open a ready-made message and add the bonus points once a year. The sidebar badge counts today's wishes not yet sent.
- **Programme rules** (admin):
  - points per $1 and the value of a point
  - points needed to redeem and the most of a bill points can pay
  - welcome, birthday and anniversary bonuses
  - tiers by 12-month spend, each with a multiplier

  Defaults: 1 pt per $1, 1 pt = $0.05, redeem from 100 pts, up to 50% of a bill; Silver / Gold $500+ ×1.25 / Platinum $1,500+ ×1.5; welcome 50, birthday 200, anniversary 150.
- **Accounting:**
  - Earning points posts nothing.
  - Using points is a "Points" payment posted to **Loyalty Rewards** (expense 5265), so sales stay at full value and the reward shows as a cost.
  - "Points outstanding" on the loyalty page shows what unused points are worth.
- Code: `lib/erp/loyalty.ts`, `app/[portal]/loyalty`, `components/pos/MemberPicker.tsx` and `components/loyalty/MemberForm.tsx`. The sample data has 48 members; older saved data gets them on load.
- The points are called **Maple Points**. The name is a setting: Loyalty → Programme rules → "Name of the points". It shows at the till, on receipts, in WhatsApp bills and wishes, and on the loyalty pages.

## Soft colour theme

- The whole ERP uses soft pastels: lavender, pink, mint, peach and sky.
  - **Sidebar:** light lavender-to-mint in light mode; soft plum in dark mode.
  - **Buttons:** lavender primary buttons.
  - **Page:** a lavender-white background with faint pink, mint and peach light.
  - **KPI tiles:** pastel.
  - **Sections:** mint (Grocery), lavender (Bright Idea) and sky (Raw Material).
- Where it lives:
  - `tailwind.config.ts` (ink = soft plum, section colours)
  - `app/globals.css` (page, buttons, inputs, `.soft-side` sidebar skin)
  - `components/ui.tsx` (KPI tile tones)
  - `components/charts.tsx` (`SOFT` palette; `brand()` maps every older chart colour to a pastel)
  - `components/Gauge.tsx`
  - `lib/erp/reports.ts` (report chart colours)
- Run `npm run theme:dark` after changing colour classes, so dark mode follows.

## Layout clean-up

- **Pie and donut charts** show only the ring. Point at a slice to see its name, value and share in the middle; click a slice to drill down.
- **Grocery** has two tabs, Overview and Inventory. Inside Inventory, filter chips switch between:
  - All items
  - On the shelf
  - Expiring
  - To order
  - Backlog
  - Suspicious activity (admin)

  The old links (`/grocery/expiry` and so on) still open the right filter.
- **Horizontal bar charts** keep long names on one line ("Extra Virgin Olive Oil"), with the full name on hover.
- **No inner scrollbars:** tables grow with the page, and the footer opens the full view for the rest. Scrollbars elsewhere are slim and soft.
- **Tab strips** (hub tabs, page tabs) have no visible scrollbar. They fade at the edges, show small arrow buttons when there is more to see, and bring the active tab into view.
- **Sales trends and the dashboard** show charts instead of written lists:
  - by section, by store and top customers: this period against before
  - top sellers
  - rising fast / slipping: gain or drop
- **Long lists** (cash by account, months that dropped) show the first 5. "Full report" opens the full list in a new tab (`ShortList` in `components/FullView.tsx`).
- Clicking a tab no longer leaves a black outline. Keyboard focus shows a soft lavender ring.

## Naming and small fixes

- Product names are in plain English, for example "Split Pigeon Pea Lentils – 1 kg", "Cottage Cheese, Fresh – 200 g", "Mixed Spice Blend", "Chickpeas, Small Brown", "Mung Beans, Whole" and "Red Lentils, Whole".
- Suppliers and banks:
  - Prairie Agro Co-op, Northern Grains Ltd and Omni Agencies
  - RBC / TD business chequing accounts, with a transit number instead of IFSC
- "To-do" is now **Action Centre**.
- Sales trends → Top selling items shows the top 5; **Full report** opens every item in a new tab.
- Birthday and anniversary cards are proper rounded cards, with a soft pink highlight for today.

## Short tables everywhere

- Every table shows about **7 rows**. "Open full view / Open full report" opens the same page in a new tab with every row and column, and the search, filters, tabs (and ticked items on Buy stock) carried over.
  - This covers record lists, reports, Grocery inventory, Bright Idea, the raw-material stock balance, loyalty and **Buy stock**.
  - On Buy stock, ticked items further down still count towards the order.
- The "Slipping" charts (trends and dashboard) and the dues pie on Credit control were removed.
- The grocery range includes international and non-veg items:
  - chicken breast, Atlantic salmon, smoked bacon and shrimp (new Meat and Seafood categories, perishable)
  - feta, flour tortillas, soy sauce and Italian seasoning

## Purchase orders and pie hover

- **Purchase orders** lists every order (7 rows, then the full report). The status filter (Open, Draft, Ordered, Part delivered, Delivered, Cancelled, All) is only in the full report, which opens in a new tab. Links with `?tab=received` and similar still open on that status, with a "Show all orders" link.
- **Pie charts no longer shake on hover.** The hovered slice used to slide out from under the pointer, which counted as leaving it, so it slid back and forth. Now hover only switches when you reach another slice and clears when you leave the chart. The slide-out is also smaller.

## Executive view in the admin portal

Admins get everything the executive portal has, under a new **Executive** group in the sidebar:

- **Executive overview** (`/admin/executive`): the executive dashboard, with headline KPIs, cash flow forecast, targets vs actual, P&L trend, and the report index.
- **Financial statements**, **Sales & purchasing**, **Stock & tax**: the same report flyouts the executive sees.

Sales trends, Credit control, Cash forecast, Stock ageing, Stores and Loyalty were already in the admin Operations group. When a report appears in both the Executive menu and an ERP module, only the ERP module is highlighted in the sidebar.

## Everything in dollars and Canadian tax

- All amounts are in Canadian dollars. Currency choices are CAD and USD.
- Sales tax is Canadian: **GST 5 %** (federal) on basic goods, and **HST 13 %** (5 % federal + 8 % provincial) on everything else. Tax templates are Output/Input GST 5 %, Output/Input HST 13 % and Zero Rated. The two parts post to *GST Payable (federal)* and *HST Payable (provincial)*, with the matching Input Tax Credit accounts.
- The **GST/HST Summary** report shows output tax, input tax credits (ITC) and the net to remit to the CRA.
- Payment modes are Cash, **Debit** (Interac), Card and Maple Points. Supplier payments can be by Interac e-Transfer.
- Suppliers have a **GST/HST No.** (business number); shelf price replaces MRP on POS bills.
- Stored data moved to `erp-data-v8`, so the sample data rebuilds once with the new tax and payment modes.

## Infographic cards

A row of four infographic cards sits near the top of the admin and executive dashboards. Each card has one big number, a small picture that explains it, and a one-line takeaway. Click a card to open the page behind it.

- **Admin dashboard** (the cards follow the filter bar):
  - **Sales:** a sparkline for the period, the change against the period before, and the best day or month.
  - **Sales by section:** a split bar with each section's share and the section that brings in the most.
  - **Stock health:** a ring showing the % of Grocery and Bright Idea items above their re-order level, plus out of stock, running low and expiring soon. Opens Buy stock.
  - **Stock to stores:** open transfers at each step (Requested → Approved → Packed → On road), how many are urgent and the value on the road.
- **Executive dashboard:**
  - **Revenue:** the last full month against the month before, an 8-month sparkline, and the current month so far.
  - **Net profit:** a net-margin ring and how much of every $1 of revenue we keep.
  - **Cash cover:** cash and bank shown against what we owe suppliers and what customers owe us.
  - **Owed to us, by age:** money customers owe, split into 0–30, 31–60, 61–90 and 90+ days.
- Code: `components/InfographicCards.tsx` has the building blocks (`InfoCard`, `Spark`, `Ring`, `SplitBar`, `StepChain`, `VsBars`), and `components/DashInfographics.tsx` builds the two dashboard rows. Styles are the `.info-*` rules in `app/globals.css`, including dark mode. The animations are turned off when the system asks for reduced motion.

## Infographics instead of tables (analysis pages)

Where a table is mostly read rather than worked through, the page now shows an infographic. Under it, a **Full report** button opens the same page in a new tab with the full table (every row and column). The tab, search or period you picked carries over. Infographics are used on these pages:

- **Rep performance:** a scorecard per rep with a sales-vs-target ring, a tasks bar, stock moves, count accuracy and exceptions. Click a card for the rep's detail; **Targets** still works from the card.
- **Stock ageing:** the items holding the most money (top 8). Bar length shows value and colour shows age (0–30 / 31–60 / 61–90 / 90+ days). The status and the last sale date are shown on each item.
- **Credit control:** a card per customer (top 6, most owed first) with the amount owed, how much of the credit limit is used, what's overdue, and the WhatsApp reminder button.
- **Cash forecast:** money coming in and payments going out, shown as columns for when they're due (overdue, today, 1–7, 8–30, 31+ days) plus the biggest payers and payees.

Working lists keep their tables because people search, edit, approve or tick rows there. These include stock, purchase orders, approvals, ledgers, record lists, suppliers, users and loyalty members.

The wrapper is `InfoReport` in `components/FullView.tsx`: it shows the picture on the page and the table in full view (`?full=1`). The pictures are in `components/ReportGraphics.tsx`.

## Menus and dark mode fixes

- The **theme (sun/moon)**, **+ New** and **alerts (bell)** menus close when you click or tap anywhere else, as does the **Create** menu on a document. Before, they stayed open: the header's blur effect kept the invisible "click to close" layer inside the header, and the bell had no such layer at all. All four now use `useClickAway` (`lib/useClickAway.ts`). Esc still closes them too.
- **Dark mode gradients:** `npm run theme:dark` now also maps gradient colours (`from-` / `via-` / `to-`). Light pastel and white gradient stops become dark tints, while strong colours such as buttons stay as they are. This fixes light boxes in dark mode such as the "This week / This month" cash-flow boxes on the executive dashboard. Every page in the admin, executive, rep and store portals was checked in dark mode.
- The **Top sellers** chart was removed from the admin dashboard; it's still on Sales trends.
