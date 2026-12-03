-- =====================================================================
-- Warehouse ERP — PostgreSQL schema
-- Generated from the app's data model (lib/types.ts, lib/erp/types.ts,
-- lib/erp/doctypes.ts, lib/erp/loyalty.ts). Tested by loading the full
-- demo data set into PostgreSQL with every foreign key checked.
--
-- Conventions
--   * ids are TEXT, because the app makes its own ids (e.g. "store-s01").
--   * ERP documents have a unique "name" (document number: SINV-0007,
--     GR-1001, WH-GS…). Links between documents use that name, the same
--     way the app does. Accounts and cost centres are linked by id.
--   * docstatus: 0 = draft, 1 = submitted, 2 = cancelled.
--   * Child tables (invoice lines, taxes…) have parent_id + idx (row order).
--   * Foreign keys are added at the end, so tables can be created in any order.
--   * users.password_hash: store a bcrypt / argon2 hash, never the password.
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- Settings & users
-- ---------------------------------------------------------------------

-- Firm-wide settings (one row)
CREATE TABLE app_settings (
  id                           SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  firm_name                    TEXT NOT NULL,
  owner_name                   TEXT NOT NULL,
  currency                     TEXT NOT NULL DEFAULT '$',
  expiry_warning_days          INTEGER NOT NULL DEFAULT 15,
  approval_threshold           NUMERIC(14,2) NOT NULL DEFAULT 0,
  approve_write_offs           BOOLEAN NOT NULL DEFAULT TRUE,
  approve_exports              BOOLEAN NOT NULL DEFAULT TRUE,
  sales_target                 NUMERIC(14,2),
  margin_target                NUMERIC(6,2),
  stock_turn_target            NUMERIC(8,2),
  demo_top_up                  BOOLEAN NOT NULL DEFAULT TRUE
);

-- Logins: admin, rep (floor staff), executive (view only), store (store manager)
CREATE TABLE users (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  email                        TEXT NOT NULL UNIQUE,
  password_hash                TEXT NOT NULL,
  role                         TEXT NOT NULL CHECK (role IN ('admin','rep','executive','store')),
  active                       BOOLEAN NOT NULL DEFAULT TRUE,
  monthly_sales_target         NUMERIC(14,2) NOT NULL DEFAULT 0,
  weekly_task_target           INTEGER NOT NULL DEFAULT 0,
  store_id                     TEXT
);

-- Warehouse sections each user may work in
CREATE TABLE user_sections (
  user_id                      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  section                      TEXT NOT NULL CHECK (section IN ('grocery','bright-idea','raw-material')),
  PRIMARY KEY (user_id, section)
);

-- ---------------------------------------------------------------------
-- Suppliers & purchase orders
-- ---------------------------------------------------------------------

-- Suppliers
CREATE TABLE suppliers (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  contact_person               TEXT,
  phone                        TEXT,
  email                        TEXT,
  address                      TEXT,
  gstin                        TEXT,
  payment_terms_days           INTEGER NOT NULL DEFAULT 0,
  notes                        TEXT
);

-- Sections a supplier serves
CREATE TABLE supplier_sections (
  supplier_id                  TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  section                      TEXT NOT NULL CHECK (section IN ('grocery','bright-idea','raw-material')),
  PRIMARY KEY (supplier_id, section)
);

-- Purchase orders to suppliers
CREATE TABLE purchase_orders (
  id                           TEXT PRIMARY KEY,
  po_no                        TEXT NOT NULL UNIQUE,
  supplier_id                  TEXT NOT NULL REFERENCES suppliers(id),
  section                      TEXT NOT NULL CHECK (section IN ('grocery','bright-idea','raw-material')),
  created_on                   DATE NOT NULL,
  created_by                   TEXT,
  expected_on                  DATE,
  received_on                  DATE,
  status                       TEXT NOT NULL CHECK (status IN ('draft','sent','partial','received','cancelled')),
  rating                       SMALLINT CHECK (rating BETWEEN 1 AND 5),
  notes                        TEXT
);

CREATE INDEX ON purchase_orders (status, expected_on);

-- Lines of a purchase order
CREATE TABLE purchase_order_lines (
  id                           BIGSERIAL PRIMARY KEY,
  po_id                        TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  ref_id                       TEXT NOT NULL,
  name                         TEXT NOT NULL,
  qty                          NUMERIC(14,3) NOT NULL,
  unit_price                   NUMERIC(14,4) NOT NULL,
  received_qty                 NUMERIC(14,3) NOT NULL DEFAULT 0
);

-- ---------------------------------------------------------------------
-- Warehouse: Grocery
-- ---------------------------------------------------------------------

-- Grocery section stock (store room + shelf)
CREATE TABLE grocery_items (
  id                           TEXT PRIMARY KEY,
  sku                          TEXT NOT NULL UNIQUE,
  name                         TEXT NOT NULL,
  category                     TEXT,
  supplier                     TEXT,
  store_qty                    NUMERIC(14,3) NOT NULL DEFAULT 0,
  shelf_qty                    NUMERIC(14,3) NOT NULL DEFAULT 0,
  reorder_level                NUMERIC(14,3) NOT NULL DEFAULT 0,
  unit                         TEXT,
  cost_price                   NUMERIC(14,2) NOT NULL DEFAULT 0,
  sell_price                   NUMERIC(14,2) NOT NULL DEFAULT 0,
  expiry_date                  DATE,
  added_on                     DATE,
  barcode                      TEXT
);

CREATE INDEX ON grocery_items (expiry_date);

-- Grocery backlog tasks per item
CREATE TABLE grocery_backlog (
  id                           TEXT PRIMARY KEY,
  item_id                      TEXT NOT NULL REFERENCES grocery_items(id) ON DELETE CASCADE,
  task                         TEXT NOT NULL,
  qty                          NUMERIC(14,3) NOT NULL DEFAULT 0,
  created_on                   DATE NOT NULL,
  due_on                       DATE,
  status                       TEXT NOT NULL CHECK (status IN ('pending','in-progress','delayed','done'))
);

-- Stock movements by staff, with suspicious-activity flags
CREATE TABLE activity_log (
  id                           TEXT PRIMARY KEY,
  at                           TIMESTAMPTZ NOT NULL,
  user_name                    TEXT NOT NULL,
  section                      TEXT NOT NULL CHECK (section IN ('grocery','bright-idea','raw-material')),
  action                       TEXT NOT NULL,
  item_name                    TEXT NOT NULL,
  delta                        NUMERIC(14,3) NOT NULL,
  suspicious                   BOOLEAN NOT NULL DEFAULT FALSE,
  reason                       TEXT,
  reviewed                     BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX ON activity_log (at);

-- Shelf / store-room stock counts (warehouse)
CREATE TABLE stock_counts (
  id                           TEXT PRIMARY KEY,
  at                           TIMESTAMPTZ NOT NULL,
  counted_by                   TEXT NOT NULL,
  section                      TEXT NOT NULL CHECK (section IN ('grocery','bright-idea')),
  location                     TEXT,
  posted                       BOOLEAN NOT NULL DEFAULT FALSE
);

-- Lines of a stock count
CREATE TABLE stock_count_lines (
  id                           BIGSERIAL PRIMARY KEY,
  count_id                     TEXT NOT NULL REFERENCES stock_counts(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  ref_id                       TEXT NOT NULL,
  name                         TEXT NOT NULL,
  expected                     NUMERIC(14,3) NOT NULL,
  counted                      NUMERIC(14,3) NOT NULL
);

-- ---------------------------------------------------------------------
-- Warehouse: Bright Idea
-- ---------------------------------------------------------------------

-- Bright Idea section products
CREATE TABLE bright_products (
  id                           TEXT PRIMARY KEY,
  product_name                 TEXT NOT NULL,
  supplier_name                TEXT,
  region                       TEXT,
  quantity                     NUMERIC(14,3) NOT NULL DEFAULT 0,
  min_quantity                 NUMERIC(14,3) NOT NULL DEFAULT 0,
  unit_price                   NUMERIC(14,2) NOT NULL DEFAULT 0,
  barcode                      TEXT
);

-- ---------------------------------------------------------------------
-- Warehouse: Raw Material
-- ---------------------------------------------------------------------

-- Raw Material arrivals (kg)
CREATE TABLE raw_imports (
  id                           TEXT PRIMARY KEY,
  product                      TEXT NOT NULL,
  category                     TEXT NOT NULL CHECK (category IN ('Grain','Pulse','Vegetable','Meat')),
  supplier                     TEXT,
  origin                       TEXT,
  arrival_date                 DATE NOT NULL,
  shelf_life_days              INTEGER,
  quantity_kg                  NUMERIC(14,3) NOT NULL,
  cost_per_kg                  NUMERIC(14,4) NOT NULL DEFAULT 0
);

-- Raw Material shipments out (kg)
CREATE TABLE raw_exports (
  id                           TEXT PRIMARY KEY,
  shipment_no                  TEXT NOT NULL,
  product                      TEXT NOT NULL,
  category                     TEXT NOT NULL CHECK (category IN ('Grain','Pulse','Vegetable','Meat')),
  quantity_kg                  NUMERIC(14,3) NOT NULL,
  destination                  TEXT,
  buyer                        TEXT,
  carrier                      TEXT,
  vehicle_no                   TEXT,
  export_date                  DATE NOT NULL,
  price_per_kg                 NUMERIC(14,4) NOT NULL DEFAULT 0,
  status                       TEXT NOT NULL CHECK (status IN ('preparing','shipped','delivered'))
);

CREATE INDEX ON raw_exports (shipment_no);

-- ---------------------------------------------------------------------
-- Day-to-day book, approvals, team
-- ---------------------------------------------------------------------

-- Simple buying / selling / expense book used by Reports
CREATE TABLE transactions (
  id                           TEXT PRIMARY KEY,
  date                         DATE NOT NULL,
  type                         TEXT NOT NULL CHECK (type IN ('buying','selling','expense')),
  section                      TEXT NOT NULL CHECK (section IN ('grocery','bright-idea','raw-material','general')),
  description                  TEXT,
  party                        TEXT,
  amount                       NUMERIC(14,2) NOT NULL,
  paid                         BOOLEAN NOT NULL DEFAULT FALSE,
  archived                     BOOLEAN NOT NULL DEFAULT FALSE,
  created_by                   TEXT,
  from_doc                     BOOLEAN NOT NULL DEFAULT FALSE,
  doc_ref                      TEXT,
  paid_voucher_no              TEXT,
  paid_date                    DATE,
  paid_account                 TEXT
);

CREATE INDEX ON transactions (date, type);

-- Big adjustments / write-offs / exports waiting for admin
CREATE TABLE approvals (
  id                           TEXT PRIMARY KEY,
  at                           TIMESTAMPTZ NOT NULL,
  requested_by                 TEXT NOT NULL,
  section                      TEXT NOT NULL CHECK (section IN ('grocery','bright-idea','raw-material')),
  kind                         TEXT NOT NULL CHECK (kind IN ('Adjustment','Write-off','Export')),
  summary                      TEXT NOT NULL,
  value                        NUMERIC(14,2) NOT NULL DEFAULT 0,
  action                       JSONB NOT NULL,
  status                       TEXT NOT NULL CHECK (status IN ('pending','approved','rejected')),
  decided_by                   TEXT,
  decided_at                   TIMESTAMPTZ,
  note                         TEXT,
  seen_by_requester            BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX ON approvals (status);

-- Team tasks
CREATE TABLE tasks (
  id                           TEXT PRIMARY KEY,
  title                        TEXT NOT NULL,
  kind                         TEXT NOT NULL CHECK (kind IN ('restock','receive','ship','count','other')),
  assigned_to                  TEXT,
  created_by                   TEXT,
  due_on                       DATE,
  done                         BOOLEAN NOT NULL DEFAULT FALSE,
  done_by                      TEXT,
  done_at                      TIMESTAMPTZ
);

-- Shift handover notes
CREATE TABLE handover_notes (
  id                           TEXT PRIMARY KEY,
  at                           TIMESTAMPTZ NOT NULL,
  author                       TEXT NOT NULL,
  shift                        TEXT NOT NULL CHECK (shift IN ('Morning','Evening','Night')),
  priority                     TEXT NOT NULL CHECK (priority IN ('normal','urgent')),
  section                      TEXT NOT NULL CHECK (section IN ('grocery','bright-idea','raw-material','general')),
  text                         TEXT NOT NULL
);

-- Who has read each handover note
CREATE TABLE handover_acknowledgements (
  note_id                      TEXT NOT NULL REFERENCES handover_notes(id) ON DELETE CASCADE,
  user_name                    TEXT NOT NULL,
  PRIMARY KEY (note_id, user_name)
);

-- Monthly sales imported from the older system
CREATE TABLE sales_history (
  month                        CHAR(7) NOT NULL,
  section                      TEXT NOT NULL CHECK (section IN ('grocery','bright-idea','raw-material')),
  sales                        NUMERIC(14,2) NOT NULL,
  cost                         NUMERIC(14,2) NOT NULL,
  orders                       INTEGER NOT NULL,
  PRIMARY KEY (month, section)
);

-- ---------------------------------------------------------------------
-- Loyalty programme
-- ---------------------------------------------------------------------

-- Loyalty programme settings (one row)
CREATE TABLE loyalty_settings (
  id                           SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled                      BOOLEAN NOT NULL DEFAULT TRUE,
  points_name                  TEXT,
  earn_per_dollar              NUMERIC(10,4) NOT NULL,
  point_value                  NUMERIC(10,4) NOT NULL,
  min_redeem                   INTEGER NOT NULL,
  max_redeem_pct               NUMERIC(5,2) NOT NULL,
  welcome_bonus                INTEGER NOT NULL DEFAULT 0,
  birthday_bonus               INTEGER NOT NULL DEFAULT 0,
  anniversary_bonus            INTEGER NOT NULL DEFAULT 0
);

-- Loyalty tiers by 12-month spend
CREATE TABLE loyalty_tiers (
  name                         TEXT PRIMARY KEY,
  min_spend                    NUMERIC(14,2) NOT NULL,
  multiplier                   NUMERIC(6,3) NOT NULL
);

-- Loyalty members
CREATE TABLE loyalty_members (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL,
  phone                        TEXT,
  email                        TEXT,
  birthday                     DATE,
  anniversary                  DATE,
  joined_on                    DATE NOT NULL,
  store_id                     TEXT,
  notes                        TEXT,
  opt_in                       BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX ON loyalty_members (phone);

-- Points earned / redeemed
CREATE TABLE loyalty_points (
  id                           TEXT PRIMARY KEY,
  member_id                    TEXT NOT NULL REFERENCES loyalty_members(id) ON DELETE CASCADE,
  date                         DATE NOT NULL,
  kind                         TEXT NOT NULL CHECK (kind IN ('earn','redeem','welcome','birthday','anniversary','adjust','reverse')),
  points                       INTEGER NOT NULL,
  bill_no                      TEXT,
  note                         TEXT,
  created_by                   TEXT
);

CREATE INDEX ON loyalty_points (member_id, date);

-- Birthday / anniversary wishes sent
CREATE TABLE loyalty_wishes (
  member_id                    TEXT NOT NULL REFERENCES loyalty_members(id) ON DELETE CASCADE,
  kind                         TEXT NOT NULL CHECK (kind IN ('birthday','anniversary')),
  year                         SMALLINT NOT NULL,
  at                           DATE NOT NULL,
  channel                      TEXT NOT NULL CHECK (channel IN ('WhatsApp','Email')),
  bonus                        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (member_id, kind, year)
);

-- ---------------------------------------------------------------------
-- Accounting & stock ledgers
-- ---------------------------------------------------------------------

-- Chart of accounts (tree)
CREATE TABLE accounts (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL,
  number                       TEXT,
  parent_id                    TEXT REFERENCES accounts(id),
  is_group                     BOOLEAN NOT NULL DEFAULT FALSE,
  root_type                    TEXT NOT NULL CHECK (root_type IN ('Asset','Liability','Equity','Income','Expense')),
  account_type                 TEXT NOT NULL DEFAULT ''
);

-- General ledger: every debit / credit posted by a voucher
CREATE TABLE gl_entries (
  id                           TEXT PRIMARY KEY,
  posting_date                 DATE NOT NULL,
  account_id                   TEXT NOT NULL REFERENCES accounts(id),
  debit                        NUMERIC(14,2) NOT NULL DEFAULT 0,
  credit                       NUMERIC(14,2) NOT NULL DEFAULT 0,
  party_type                   TEXT CHECK (party_type IN ('Customer','Supplier')),
  party                        TEXT,
  voucher_type                 TEXT NOT NULL,
  voucher_no                   TEXT NOT NULL,
  against_voucher              TEXT,
  cost_center                  TEXT NOT NULL,
  remarks                      TEXT
);

CREATE INDEX ON gl_entries (account_id, posting_date);
CREATE INDEX ON gl_entries (voucher_type, voucher_no);
CREATE INDEX ON gl_entries (party_type, party);

-- Stock ledger: every quantity in / out per item and warehouse
CREATE TABLE stock_ledger_entries (
  id                           TEXT PRIMARY KEY,
  posting_date                 DATE NOT NULL,
  item_code                    TEXT NOT NULL,
  warehouse                    TEXT NOT NULL,
  qty                          NUMERIC(14,3) NOT NULL,
  valuation_rate               NUMERIC(14,4) NOT NULL DEFAULT 0,
  voucher_type                 TEXT NOT NULL,
  voucher_no                   TEXT NOT NULL,
  serial_nos                   TEXT[],
  batch_no                     TEXT
);

CREATE INDEX ON stock_ledger_entries (item_code, warehouse, posting_date);
CREATE INDEX ON stock_ledger_entries (voucher_type, voucher_no);

-- Bank reconciliation: when a voucher cleared the bank
CREATE TABLE bank_clearances (
  voucher_no                   TEXT PRIMARY KEY,
  clearance_date               DATE NOT NULL
);

-- Next number for each document prefix (JV, SINV, PO…)
CREATE TABLE naming_series (
  prefix                       TEXT PRIMARY KEY,
  current_value                INTEGER NOT NULL DEFAULT 0
);

-- Stock on store shelves and in transit, per item and warehouse
CREATE TABLE store_bins (
  item_code                    TEXT NOT NULL,
  warehouse                    TEXT NOT NULL,
  qty                          NUMERIC(14,3) NOT NULL DEFAULT 0,
  PRIMARY KEY (item_code, warehouse)
);

-- ---------------------------------------------------------------------
-- ERP documents and masters (Accounting, Stock, Buying, Selling, POS, Stores)
-- ---------------------------------------------------------------------

-- Bank Account (master)
CREATE TABLE bank_accounts (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  bank                         TEXT,
  account_no                   TEXT,
  ifsc                         TEXT,
  account                      TEXT,
  is_default                   BOOLEAN NOT NULL DEFAULT FALSE
);

-- Bank Transaction (master)
CREATE TABLE bank_transactions (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  bank_account                 TEXT,
  date                         DATE,
  description                  TEXT,
  deposit                      NUMERIC(14,2),
  withdrawal                   NUMERIC(14,2),
  reference                    TEXT,
  matched_voucher              TEXT
);

-- Batch (master)
CREATE TABLE batches (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  item_code                    TEXT,
  mfg_date                     DATE,
  expiry_date                  DATE,
  supplier                     TEXT
);

-- Budget (master)
CREATE TABLE budgets (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  cost_center                  TEXT,
  fiscal_year                  TEXT,
  action                       TEXT,
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2)),
  total                        NUMERIC(14,2),
  modified                     TIMESTAMPTZ
);

-- Budget: rows rows
CREATE TABLE budget_accounts (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES budgets(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  account                      TEXT,
  amount                       NUMERIC(14,2)
);

CREATE INDEX ON budget_accounts (parent_id);

-- Cost Center (master)
CREATE TABLE cost_centers (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  cost_center_name             TEXT,
  parent                       TEXT,
  is_group                     BOOLEAN NOT NULL DEFAULT FALSE
);

-- Customer (master)
CREATE TABLE customers (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  customer_group               TEXT,
  territory                    TEXT,
  gstin                        TEXT,
  phone                        TEXT,
  email                        TEXT,
  credit_limit                 NUMERIC(14,2),
  payment_terms_days           INTEGER
);

-- Delivery Note (submittable document)
CREATE TABLE delivery_notes (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  customer                     TEXT NOT NULL,
  posting_date                 DATE NOT NULL,
  price_list                   TEXT,
  tax_template                 TEXT,
  vehicle_no                   TEXT,
  driver                       TEXT,
  remarks                      TEXT,
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2)),
  created_by                   TEXT,
  from_quotation               TEXT,
  net_total                    NUMERIC(14,2),
  total_taxes                  NUMERIC(14,2),
  grand_total                  NUMERIC(14,2),
  total_qty                    NUMERIC(14,3),
  modified                     TIMESTAMPTZ,
  submitted_by                 TEXT,
  submitted_at                 TIMESTAMPTZ,
  billed_by                    TEXT
);

CREATE INDEX ON delivery_notes (posting_date);

-- Delivery Note: rows rows
CREATE TABLE delivery_note_items (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES delivery_notes(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  item_code                    TEXT,
  item_name                    TEXT,
  qty                          NUMERIC(14,3),
  uom                          TEXT,
  rate                         NUMERIC(14,4),
  amount                       NUMERIC(14,2),
  warehouse                    TEXT,
  batch_no                     TEXT,
  serial_nos                   TEXT,
  cost_rate                    NUMERIC(14,4)
);

CREATE INDEX ON delivery_note_items (parent_id);

-- Delivery Note: taxes rows
CREATE TABLE delivery_note_taxes (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES delivery_notes(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  account                      TEXT,
  description                  TEXT,
  rate                         NUMERIC(14,4),
  amount                       NUMERIC(14,2)
);

CREATE INDEX ON delivery_note_taxes (parent_id);

-- Item Group (master)
CREATE TABLE item_groups (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL,
  parent                       TEXT,
  is_group                     BOOLEAN NOT NULL DEFAULT FALSE,
  tax_rate                     NUMERIC(14,4)
);

CREATE UNIQUE INDEX ON item_groups (parent, name);  -- names are unique within a parent

-- Item (master)
CREATE TABLE items (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  item_name                    TEXT NOT NULL,
  item_group                   TEXT NOT NULL,
  section                      TEXT NOT NULL,
  uom                          TEXT,
  default_warehouse            TEXT,
  standard_rate                NUMERIC(14,4),
  valuation_rate               NUMERIC(14,4),
  reorder_level                NUMERIC(14,2),
  shelf_life_days              INTEGER,
  barcode                      TEXT,
  has_batch                    BOOLEAN NOT NULL DEFAULT FALSE,
  has_serial                   BOOLEAN NOT NULL DEFAULT FALSE,
  disabled                     BOOLEAN NOT NULL DEFAULT FALSE,
  description                  TEXT,
  ref_id                       TEXT
);

-- Journal Entry (submittable document)
CREATE TABLE journal_entries (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  entry_type                   TEXT,
  posting_date                 DATE NOT NULL,
  cheque_no                    TEXT,
  remark                       TEXT,
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2)),
  created_by                   TEXT,
  total_debit                  NUMERIC(14,2),
  total_credit                 NUMERIC(14,2),
  difference                   NUMERIC(14,2),
  modified                     TIMESTAMPTZ,
  submitted_by                 TEXT,
  submitted_at                 TIMESTAMPTZ
);

CREATE INDEX ON journal_entries (posting_date);

-- Journal Entry: rows rows
CREATE TABLE journal_entry_accounts (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  account                      TEXT,
  party                        TEXT,
  cost_center                  TEXT,
  debit                        NUMERIC(14,2),
  credit                       NUMERIC(14,2)
);

CREATE INDEX ON journal_entry_accounts (parent_id);

-- Landed Cost Voucher (submittable document)
CREATE TABLE landed_cost_vouchers (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  posting_date                 DATE NOT NULL,
  distribute_by                TEXT,
  transporter                  TEXT,
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2)),
  created_by                   TEXT,
  total_charges                NUMERIC(14,2),
  receipt_names                TEXT,
  modified                     TIMESTAMPTZ,
  submitted_by                 TEXT,
  submitted_at                 TIMESTAMPTZ
);

CREATE INDEX ON landed_cost_vouchers (posting_date);

-- Landed Cost Voucher: receipts rows
CREATE TABLE landed_cost_voucher_receipts (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES landed_cost_vouchers(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  purchase_receipt             TEXT,
  supplier                     TEXT,
  grand_total                  NUMERIC(14,2)
);

CREATE INDEX ON landed_cost_voucher_receipts (parent_id);

-- Landed Cost Voucher: charges rows
CREATE TABLE landed_cost_voucher_charges (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES landed_cost_vouchers(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  description                  TEXT,
  account                      TEXT,
  amount                       NUMERIC(14,2)
);

CREATE INDEX ON landed_cost_voucher_charges (parent_id);

-- Landed Cost Voucher: applied rows
CREATE TABLE landed_cost_allocations (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES landed_cost_vouchers(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  item_code                    TEXT,
  share                        NUMERIC(14,2),
  per_unit                     NUMERIC(14,2)
);

CREATE INDEX ON landed_cost_allocations (parent_id);

-- Material Request (submittable document)
CREATE TABLE material_requests (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  request_type                 TEXT,
  posting_date                 DATE,
  schedule_date                DATE NOT NULL,
  reason                       TEXT,
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2)),
  created_by                   TEXT,
  total_qty                    NUMERIC(14,3),
  modified                     TIMESTAMPTZ,
  status                       TEXT,
  submitted_by                 TEXT,
  submitted_at                 TIMESTAMPTZ
);

CREATE INDEX ON material_requests (posting_date);

-- Material Request: rows rows
CREATE TABLE material_request_items (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES material_requests(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  item_code                    TEXT,
  item_name                    TEXT,
  qty                          NUMERIC(14,3),
  uom                          TEXT,
  warehouse                    TEXT
);

CREATE INDEX ON material_request_items (parent_id);

-- Packing Slip (submittable document)
CREATE TABLE packing_slips (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  delivery_note                TEXT NOT NULL,
  from_case                    INTEGER,
  to_case                      INTEGER,
  package_weight               NUMERIC(14,3),
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2)),
  created_by                   TEXT,
  cases                        INTEGER,
  net_weight                   NUMERIC(14,3),
  gross_weight                 NUMERIC(14,3),
  modified                     TIMESTAMPTZ
);

-- Packing Slip: rows rows
CREATE TABLE packing_slip_items (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES packing_slips(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  item_code                    TEXT,
  item_name                    TEXT,
  package_no                   INTEGER,
  qty                          NUMERIC(14,3),
  net_weight                   NUMERIC(14,3),
  total_weight                 NUMERIC(14,3),
  uom                          TEXT
);

CREATE INDEX ON packing_slip_items (parent_id);

-- Payment Entry (submittable document)
CREATE TABLE payment_entries (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  payment_type                 TEXT NOT NULL,
  posting_date                 DATE NOT NULL,
  party                        TEXT,
  account                      TEXT NOT NULL,
  to_account                   TEXT,
  amount                       NUMERIC(14,2) NOT NULL,
  mode                         TEXT,
  reference_no                 TEXT,
  remarks                      TEXT,
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2)),
  created_by                   TEXT,
  allocated_total              NUMERIC(14,2),
  party_type                   TEXT,
  modified                     TIMESTAMPTZ,
  submitted_by                 TEXT,
  submitted_at                 TIMESTAMPTZ
);

CREATE INDEX ON payment_entries (posting_date);

-- Payment Entry: rows rows
CREATE TABLE payment_entry_references (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES payment_entries(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  voucher_no                   TEXT,
  voucher_type                 TEXT,
  date                         DATE,
  outstanding                  NUMERIC(14,2),
  allocated                    NUMERIC(14,2)
);

CREATE INDEX ON payment_entry_references (parent_id);

-- Pick List (submittable document)
CREATE TABLE pick_lists (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  purpose                      TEXT,
  against                      TEXT,
  assigned_to                  TEXT,
  posting_date                 DATE,
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2)),
  created_by                   TEXT,
  modified                     TIMESTAMPTZ
);

CREATE INDEX ON pick_lists (posting_date);

-- Pick List: rows rows
CREATE TABLE pick_list_items (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES pick_lists(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  item_code                    TEXT,
  item_name                    TEXT,
  warehouse                    TEXT,
  location                     TEXT,
  qty                          NUMERIC(14,3),
  picked_qty                   NUMERIC(14,3),
  uom                          TEXT
);

CREATE INDEX ON pick_list_items (parent_id);

-- POS Closing Entry (submittable document)
CREATE TABLE pos_closing_entries (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  opening_entry                TEXT NOT NULL,
  pos_profile                  TEXT,
  cashier                      TEXT,
  posting_date                 DATE,
  period_start                 DATE,
  period_end                   DATE,
  invoice_count                INTEGER,
  return_count                 INTEGER,
  grand_total                  NUMERIC(14,2),
  remarks                      TEXT,
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2)),
  net_total                    NUMERIC(14,2),
  total_taxes                  NUMERIC(14,2),
  modified                     TIMESTAMPTZ,
  submitted_by                 TEXT,
  submitted_at                 TIMESTAMPTZ
);

CREATE INDEX ON pos_closing_entries (posting_date);

-- POS Closing Entry: payments rows
CREATE TABLE pos_closing_entry_payments (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES pos_closing_entries(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  mode                         TEXT,
  opening                      NUMERIC(14,2),
  expected                     NUMERIC(14,2),
  counted                      NUMERIC(14,2),
  difference                   NUMERIC(14,2),
  account                      TEXT
);

CREATE INDEX ON pos_closing_entry_payments (parent_id);

-- POS Invoice (submittable document)
CREATE TABLE pos_invoices (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  customer                     TEXT NOT NULL,
  pos_profile                  TEXT NOT NULL,
  posting_date                 DATE NOT NULL,
  posting_time                 TEXT,
  cashier                      TEXT,
  opening_entry                TEXT,
  additional_discount_pct      NUMERIC(14,4),
  return_against               TEXT,
  loyalty_member_name          TEXT,
  points_earned                INTEGER,
  points_redeemed              INTEGER,
  remarks                      TEXT,
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2)),
  price_list                   TEXT,
  is_return                    BOOLEAN NOT NULL DEFAULT FALSE,
  total_qty                    NUMERIC(14,3),
  gross_total                  NUMERIC(14,2),
  net_total                    NUMERIC(14,2),
  total_taxes                  NUMERIC(14,2),
  grand_total                  NUMERIC(14,2),
  discount_amount              NUMERIC(14,2),
  rounded_total                NUMERIC(14,2),
  rounding_adjustment          NUMERIC(14,2),
  paid_amount                  NUMERIC(14,2),
  change_amount                NUMERIC(14,2),
  outstanding_amount           NUMERIC(14,2),
  modified                     TIMESTAMPTZ,
  submitted_by                 TEXT,
  submitted_at                 TIMESTAMPTZ,
  loyalty_member               TEXT,
  points_balance               INTEGER
);

CREATE INDEX ON pos_invoices (posting_date);

-- POS Invoice: rows rows
CREATE TABLE pos_invoice_items (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES pos_invoices(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  item_code                    TEXT,
  item_name                    TEXT,
  qty                          NUMERIC(14,3),
  rate                         NUMERIC(14,4),
  discount_pct                 NUMERIC(14,4),
  amount                       NUMERIC(14,2),
  gst_rate                     NUMERIC(14,4),
  warehouse                    TEXT,
  serial_nos                   TEXT,
  uom                          TEXT,
  net_amount                   NUMERIC(14,2),
  tax_amount                   NUMERIC(14,2),
  cost_rate                    NUMERIC(14,4)
);

CREATE INDEX ON pos_invoice_items (parent_id);

-- POS Invoice: payments rows
CREATE TABLE pos_invoice_payments (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES pos_invoices(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  mode                         TEXT,
  account                      TEXT,
  amount                       NUMERIC(14,2),
  reference                    TEXT
);

CREATE INDEX ON pos_invoice_payments (parent_id);

-- POS Invoice: taxes rows
CREATE TABLE pos_invoice_taxes (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES pos_invoices(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  account                      TEXT,
  description                  TEXT,
  rate                         NUMERIC(14,4),
  amount                       NUMERIC(14,2)
);

CREATE INDEX ON pos_invoice_taxes (parent_id);

-- POS Opening Entry (submittable document)
CREATE TABLE pos_opening_entries (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  pos_profile                  TEXT NOT NULL,
  cashier                      TEXT,
  posting_date                 DATE NOT NULL,
  period_start                 DATE,
  status                       TEXT,
  closing_entry                TEXT,
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2)),
  modified                     TIMESTAMPTZ,
  submitted_by                 TEXT,
  submitted_at                 TIMESTAMPTZ
);

CREATE INDEX ON pos_opening_entries (posting_date);

-- POS Opening Entry: balances rows
CREATE TABLE pos_opening_entry_balances (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES pos_opening_entries(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  mode                         TEXT,
  opening_amount               NUMERIC(14,2)
);

CREATE INDEX ON pos_opening_entry_balances (parent_id);

-- POS Profile (master)
CREATE TABLE pos_profiles (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  section                      TEXT NOT NULL,
  warehouse                    TEXT NOT NULL,
  price_list                   TEXT,
  customer                     TEXT,
  max_discount                 NUMERIC(14,2),
  allow_credit                 BOOLEAN NOT NULL DEFAULT FALSE,
  disabled                     BOOLEAN NOT NULL DEFAULT FALSE,
  store_id                     TEXT
);

-- POS Profile: payments rows
CREATE TABLE pos_profile_payments (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES pos_profiles(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  mode                         TEXT,
  account                      TEXT,
  is_default                   BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX ON pos_profile_payments (parent_id);

-- Price List (master)
CREATE TABLE price_lists (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  price_list_type              TEXT,
  currency                     TEXT,
  enabled                      BOOLEAN NOT NULL DEFAULT FALSE
);

-- Price List: rows rows
CREATE TABLE item_prices (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES price_lists(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  item_code                    TEXT,
  item_name                    TEXT,
  rate                         NUMERIC(14,4)
);

CREATE INDEX ON item_prices (parent_id);

-- Purchase Receipt (submittable document)
CREATE TABLE purchase_receipts (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  supplier                     TEXT NOT NULL,
  posting_date                 DATE NOT NULL,
  purchase_order               TEXT,
  supplier_invoice_no          TEXT,
  tax_template                 TEXT,
  remarks                      TEXT,
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2)),
  created_by                   TEXT,
  net_total                    NUMERIC(14,2),
  total_taxes                  NUMERIC(14,2),
  grand_total                  NUMERIC(14,2),
  total_qty                    NUMERIC(14,3),
  modified                     TIMESTAMPTZ,
  submitted_by                 TEXT,
  submitted_at                 TIMESTAMPTZ
);

CREATE INDEX ON purchase_receipts (posting_date);

-- Purchase Receipt: rows rows
CREATE TABLE purchase_receipt_items (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES purchase_receipts(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  item_code                    TEXT,
  item_name                    TEXT,
  qty                          NUMERIC(14,3),
  uom                          TEXT,
  rate                         NUMERIC(14,4),
  amount                       NUMERIC(14,2),
  warehouse                    TEXT,
  batch_no                     TEXT,
  serial_nos                   TEXT
);

CREATE INDEX ON purchase_receipt_items (parent_id);

-- Purchase Receipt: taxes rows
CREATE TABLE purchase_receipt_taxes (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES purchase_receipts(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  account                      TEXT,
  description                  TEXT,
  rate                         NUMERIC(14,4),
  amount                       NUMERIC(14,2)
);

CREATE INDEX ON purchase_receipt_taxes (parent_id);

-- Quotation (submittable document)
CREATE TABLE quotations (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  customer                     TEXT NOT NULL,
  posting_date                 DATE,
  valid_till                   DATE,
  price_list                   TEXT,
  tax_template                 TEXT,
  terms                        TEXT,
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2)),
  created_by                   TEXT,
  net_total                    NUMERIC(14,2),
  total_taxes                  NUMERIC(14,2),
  grand_total                  NUMERIC(14,2),
  total_qty                    NUMERIC(14,3),
  modified                     TIMESTAMPTZ,
  status                       TEXT,
  submitted_by                 TEXT,
  submitted_at                 TIMESTAMPTZ
);

CREATE INDEX ON quotations (posting_date);

-- Quotation: rows rows
CREATE TABLE quotation_items (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  item_code                    TEXT,
  item_name                    TEXT,
  qty                          NUMERIC(14,3),
  uom                          TEXT,
  rate                         NUMERIC(14,4),
  amount                       NUMERIC(14,2),
  warehouse                    TEXT
);

CREATE INDEX ON quotation_items (parent_id);

-- Quotation: taxes rows
CREATE TABLE quotation_taxes (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  account                      TEXT,
  description                  TEXT,
  rate                         NUMERIC(14,4),
  amount                       NUMERIC(14,2)
);

CREATE INDEX ON quotation_taxes (parent_id);

-- Sales Invoice (submittable document)
CREATE TABLE sales_invoices (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  customer                     TEXT NOT NULL,
  posting_date                 DATE NOT NULL,
  due_date                     DATE,
  price_list                   TEXT,
  tax_template                 TEXT,
  update_stock                 BOOLEAN NOT NULL DEFAULT FALSE,
  delivery_note                TEXT,
  remarks                      TEXT,
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2)),
  created_by                   TEXT,
  net_total                    NUMERIC(14,2),
  total_taxes                  NUMERIC(14,2),
  grand_total                  NUMERIC(14,2),
  total_qty                    NUMERIC(14,3),
  modified                     TIMESTAMPTZ,
  submitted_by                 TEXT,
  submitted_at                 TIMESTAMPTZ
);

CREATE INDEX ON sales_invoices (posting_date);

-- Sales Invoice: rows rows
CREATE TABLE sales_invoice_items (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  item_code                    TEXT,
  item_name                    TEXT,
  qty                          NUMERIC(14,3),
  uom                          TEXT,
  rate                         NUMERIC(14,4),
  amount                       NUMERIC(14,2),
  warehouse                    TEXT,
  batch_no                     TEXT,
  serial_nos                   TEXT,
  cost_rate                    NUMERIC(14,4)
);

CREATE INDEX ON sales_invoice_items (parent_id);

-- Sales Invoice: taxes rows
CREATE TABLE sales_invoice_taxes (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  account                      TEXT,
  description                  TEXT,
  rate                         NUMERIC(14,4),
  amount                       NUMERIC(14,2)
);

CREATE INDEX ON sales_invoice_taxes (parent_id);

-- Scheme (master)
CREATE TABLE schemes (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  active                       BOOLEAN NOT NULL DEFAULT FALSE,
  kind                         TEXT,
  applies_to                   TEXT,
  section                      TEXT,
  item_group                   TEXT,
  item                         TEXT,
  value                        NUMERIC(14,4),
  buy_qty                      INTEGER,
  free_qty                     INTEGER,
  min_bill                     NUMERIC(14,2),
  valid_from                   DATE,
  valid_to                     DATE,
  from_time                    TEXT,
  to_time                      TEXT,
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2))
);

-- Serial No (master)
CREATE TABLE serial_nos (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  item_code                    TEXT,
  status                       TEXT,
  warehouse                    TEXT,
  purchase_doc                 TEXT,
  purchase_date                DATE,
  supplier                     TEXT,
  delivery_doc                 TEXT,
  customer                     TEXT,
  warranty_expiry              DATE
);

-- Stock Entry (submittable document)
CREATE TABLE stock_entries (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  purpose                      TEXT NOT NULL,
  posting_date                 DATE NOT NULL,
  material_request             TEXT,
  remarks                      TEXT,
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2)),
  created_by                   TEXT,
  total_qty                    NUMERIC(14,3),
  total_value                  NUMERIC(14,2),
  modified                     TIMESTAMPTZ,
  submitted_by                 TEXT,
  submitted_at                 TIMESTAMPTZ
);

CREATE INDEX ON stock_entries (posting_date);

-- Stock Entry: rows rows
CREATE TABLE stock_entry_items (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES stock_entries(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  item_code                    TEXT,
  item_name                    TEXT,
  qty                          NUMERIC(14,3),
  s_warehouse                  TEXT,
  t_warehouse                  TEXT,
  basic_rate                   NUMERIC(14,4),
  amount                       NUMERIC(14,2),
  batch_no                     TEXT,
  serial_nos                   TEXT,
  uom                          TEXT
);

CREATE INDEX ON stock_entry_items (parent_id);

-- Stock Reconciliation (submittable document)
CREATE TABLE stock_reconciliations (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  purpose                      TEXT,
  posting_date                 DATE NOT NULL,
  remarks                      TEXT,
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2)),
  created_by                   TEXT,
  rows_count                   INTEGER,
  total_diff                   NUMERIC(14,2),
  modified                     TIMESTAMPTZ,
  submitted_by                 TEXT,
  submitted_at                 TIMESTAMPTZ
);

CREATE INDEX ON stock_reconciliations (posting_date);

-- Stock Reconciliation: rows rows
CREATE TABLE stock_reconciliation_items (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES stock_reconciliations(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  item_code                    TEXT,
  item_name                    TEXT,
  warehouse                    TEXT,
  current_qty                  NUMERIC(14,3),
  qty                          NUMERIC(14,3),
  valuation_rate               NUMERIC(14,4),
  diff_qty                     NUMERIC(14,3),
  diff_amount                  NUMERIC(14,2),
  uom                          TEXT
);

CREATE INDEX ON stock_reconciliation_items (parent_id);

-- Store Cash Entry (submittable document)
CREATE TABLE store_cash_entries (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  store_name                   TEXT,
  posting_date                 DATE,
  kind                         TEXT,
  category                     TEXT,
  amount                       NUMERIC(14,2),
  reference                    TEXT,
  by                           TEXT,
  note                         TEXT,
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2)),
  store_id                     TEXT,
  store                        TEXT,
  account                      TEXT,
  at                           TIMESTAMPTZ
);

CREATE INDEX ON store_cash_entries (posting_date);

-- Store Stock Count (submittable document)
CREATE TABLE store_counts (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  store_name                   TEXT,
  posting_date                 DATE,
  counted_by                   TEXT,
  mismatches                   INTEGER,
  gain_value                   NUMERIC(14,2),
  loss_value                   NUMERIC(14,2),
  note                         TEXT,
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2)),
  store_id                     TEXT,
  store                        TEXT,
  counted_at                   TIMESTAMPTZ,
  items                        INTEGER
);

CREATE INDEX ON store_counts (posting_date);

-- Store Stock Count: rows rows
CREATE TABLE store_count_items (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES store_counts(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  item_name                    TEXT,
  system_qty                   NUMERIC(14,3),
  counted_qty                  NUMERIC(14,3),
  diff                         NUMERIC(14,2),
  value                        NUMERIC(14,4),
  item_code                    TEXT,
  uom                          TEXT,
  rate                         NUMERIC(14,4)
);

CREATE INDEX ON store_count_items (parent_id);

-- Store Return (submittable document)
CREATE TABLE store_returns (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  store_name                   TEXT,
  posting_date                 DATE,
  reason                       TEXT,
  stage                        TEXT,
  sent_by                      TEXT,
  received_by                  TEXT,
  note                         TEXT,
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2)),
  store_id                     TEXT,
  store                        TEXT,
  vehicle_no                   TEXT,
  sent_at                      TIMESTAMPTZ,
  total_value                  NUMERIC(14,2),
  received_at                  TIMESTAMPTZ
);

CREATE INDEX ON store_returns (posting_date);

-- Store Return: rows rows
CREATE TABLE store_return_items (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES store_returns(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  item_name                    TEXT,
  qty                          NUMERIC(14,3),
  to_warehouse                 TEXT,
  value                        NUMERIC(14,4),
  item_code                    TEXT,
  uom                          TEXT,
  rate                         NUMERIC(14,4)
);

CREATE INDEX ON store_return_items (parent_id);

-- Store Transfer (submittable document)
CREATE TABLE store_transfers (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  store                        TEXT NOT NULL,
  posting_date                 DATE NOT NULL,
  required_by                  DATE,
  priority                     TEXT,
  stage                        TEXT,
  requested_by                 TEXT,
  vehicle_no                   TEXT,
  driver                       TEXT,
  notes                        TEXT,
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2)),
  store_id                     TEXT,
  store_name                   TEXT,
  to_warehouse                 TEXT,
  total_qty                    NUMERIC(14,3),
  total_value                  NUMERIC(14,2),
  modified                     TIMESTAMPTZ,
  requested_at                 TIMESTAMPTZ,
  submitted_by                 TEXT,
  submitted_at                 TIMESTAMPTZ,
  approved_by                  TEXT,
  approved_at                  TIMESTAMPTZ,
  packages                     INTEGER,
  seal_no                      TEXT,
  packed_by                    TEXT,
  packed_at                    TIMESTAMPTZ,
  driver_phone                 TEXT,
  dispatched_by                TEXT,
  dispatched_at                TIMESTAMPTZ,
  eta                          DATE,
  loss_value                   NUMERIC(14,2),
  received_by                  TEXT,
  received_at                  TIMESTAMPTZ,
  reject_reason                TEXT
);

CREATE INDEX ON store_transfers (posting_date);

-- Store Transfer: rows rows
CREATE TABLE store_transfer_items (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES store_transfers(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  item_code                    TEXT,
  item_name                    TEXT,
  requested_qty                NUMERIC(14,3),
  approved_qty                 NUMERIC(14,3),
  picked_qty                   NUMERIC(14,3),
  received_qty                 NUMERIC(14,3),
  damaged_qty                  NUMERIC(14,3),
  uom                          TEXT,
  from_warehouse               TEXT,
  section                      TEXT,
  rate                         NUMERIC(14,4),
  value                        NUMERIC(14,4),
  short_qty                    NUMERIC(14,3)
);

CREATE INDEX ON store_transfer_items (parent_id);

-- Store Transfer: log rows
CREATE TABLE store_transfer_log (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES store_transfers(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  stage                        TEXT,
  at                           TIMESTAMPTZ,
  by                           TEXT,
  note                         TEXT
);

CREATE INDEX ON store_transfer_log (parent_id);

-- Store Write-off (submittable document)
CREATE TABLE store_writeoffs (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  store_name                   TEXT,
  posting_date                 DATE,
  reason                       TEXT,
  by                           TEXT,
  total_value                  NUMERIC(14,2),
  note                         TEXT,
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2)),
  store_id                     TEXT,
  store                        TEXT,
  at                           TIMESTAMPTZ
);

CREATE INDEX ON store_writeoffs (posting_date);

-- Store Write-off: rows rows
CREATE TABLE store_writeoff_items (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES store_writeoffs(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  item_name                    TEXT,
  qty                          NUMERIC(14,3),
  rate                         NUMERIC(14,4),
  value                        NUMERIC(14,4),
  item_code                    TEXT,
  uom                          TEXT
);

CREATE INDEX ON store_writeoff_items (parent_id);

-- Store (master)
CREATE TABLE stores (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  store_name                   TEXT NOT NULL,
  city                         TEXT,
  address                      TEXT,
  phone                        TEXT,
  manager                      TEXT,
  warehouse                    TEXT,
  delivery_days                INTEGER,
  disabled                     BOOLEAN NOT NULL DEFAULT FALSE
);

-- Supplier Quotation (submittable document)
CREATE TABLE supplier_quotations (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  supplier                     TEXT NOT NULL,
  posting_date                 DATE,
  valid_till                   DATE,
  tax_template                 TEXT,
  material_request             TEXT,
  terms                        TEXT,
  docstatus                    SMALLINT NOT NULL DEFAULT 0 CHECK (docstatus IN (0,1,2)),
  created_by                   TEXT,
  net_total                    NUMERIC(14,2),
  total_taxes                  NUMERIC(14,2),
  grand_total                  NUMERIC(14,2),
  total_qty                    NUMERIC(14,3),
  modified                     TIMESTAMPTZ,
  status                       TEXT,
  submitted_by                 TEXT,
  submitted_at                 TIMESTAMPTZ
);

CREATE INDEX ON supplier_quotations (posting_date);

-- Supplier Quotation: rows rows
CREATE TABLE supplier_quotation_items (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES supplier_quotations(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  item_code                    TEXT,
  item_name                    TEXT,
  qty                          NUMERIC(14,3),
  uom                          TEXT,
  rate                         NUMERIC(14,4),
  amount                       NUMERIC(14,2),
  warehouse                    TEXT
);

CREATE INDEX ON supplier_quotation_items (parent_id);

-- Supplier Quotation: taxes rows
CREATE TABLE supplier_quotation_taxes (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES supplier_quotations(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  account                      TEXT,
  description                  TEXT,
  rate                         NUMERIC(14,4),
  amount                       NUMERIC(14,2)
);

CREATE INDEX ON supplier_quotation_taxes (parent_id);

-- Tax Template (master)
CREATE TABLE tax_templates (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  template_type                TEXT
);

-- Tax Template: rows rows
CREATE TABLE tax_template_rows (
  id                           BIGSERIAL PRIMARY KEY,
  parent_id                    TEXT NOT NULL REFERENCES tax_templates(id) ON DELETE CASCADE,
  idx                          INTEGER NOT NULL,
  account                      TEXT,
  description                  TEXT,
  rate                         NUMERIC(14,4)
);

CREATE INDEX ON tax_template_rows (parent_id);

-- Warehouse (master)
CREATE TABLE warehouses (
  id                           TEXT PRIMARY KEY,
  name                         TEXT NOT NULL UNIQUE,
  warehouse_name               TEXT NOT NULL,
  section                      TEXT,
  address                      TEXT
);

-- ---------------------------------------------------------------------
-- Links between tables
-- ---------------------------------------------------------------------

ALTER TABLE users ADD FOREIGN KEY (store_id) REFERENCES stores(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE transactions ADD FOREIGN KEY (paid_account) REFERENCES accounts(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE loyalty_members ADD FOREIGN KEY (store_id) REFERENCES stores(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE gl_entries ADD FOREIGN KEY (cost_center) REFERENCES cost_centers(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE stock_ledger_entries ADD FOREIGN KEY (item_code) REFERENCES items(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE stock_ledger_entries ADD FOREIGN KEY (warehouse) REFERENCES warehouses(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE store_bins ADD FOREIGN KEY (item_code) REFERENCES items(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE store_bins ADD FOREIGN KEY (warehouse) REFERENCES warehouses(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE bank_accounts ADD FOREIGN KEY (account) REFERENCES accounts(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE bank_transactions ADD FOREIGN KEY (bank_account) REFERENCES bank_accounts(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE batches ADD FOREIGN KEY (item_code) REFERENCES items(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE budgets ADD FOREIGN KEY (cost_center) REFERENCES cost_centers(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE budget_accounts ADD FOREIGN KEY (account) REFERENCES accounts(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE delivery_notes ADD FOREIGN KEY (customer) REFERENCES customers(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE delivery_notes ADD FOREIGN KEY (price_list) REFERENCES price_lists(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE delivery_notes ADD FOREIGN KEY (tax_template) REFERENCES tax_templates(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE delivery_note_items ADD FOREIGN KEY (item_code) REFERENCES items(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE delivery_note_items ADD FOREIGN KEY (warehouse) REFERENCES warehouses(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE items ADD FOREIGN KEY (default_warehouse) REFERENCES warehouses(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE journal_entry_accounts ADD FOREIGN KEY (account) REFERENCES accounts(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE journal_entry_accounts ADD FOREIGN KEY (cost_center) REFERENCES cost_centers(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE landed_cost_vouchers ADD FOREIGN KEY (transporter) REFERENCES suppliers(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE landed_cost_voucher_receipts ADD FOREIGN KEY (purchase_receipt) REFERENCES purchase_receipts(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE landed_cost_voucher_charges ADD FOREIGN KEY (account) REFERENCES accounts(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE material_request_items ADD FOREIGN KEY (item_code) REFERENCES items(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE material_request_items ADD FOREIGN KEY (warehouse) REFERENCES warehouses(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE packing_slips ADD FOREIGN KEY (delivery_note) REFERENCES delivery_notes(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE packing_slip_items ADD FOREIGN KEY (item_code) REFERENCES items(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE payment_entries ADD FOREIGN KEY (account) REFERENCES accounts(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE payment_entries ADD FOREIGN KEY (to_account) REFERENCES accounts(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pick_list_items ADD FOREIGN KEY (item_code) REFERENCES items(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pick_list_items ADD FOREIGN KEY (warehouse) REFERENCES warehouses(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pos_closing_entries ADD FOREIGN KEY (opening_entry) REFERENCES pos_opening_entries(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pos_invoices ADD FOREIGN KEY (customer) REFERENCES customers(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pos_invoices ADD FOREIGN KEY (pos_profile) REFERENCES pos_profiles(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pos_invoices ADD FOREIGN KEY (opening_entry) REFERENCES pos_opening_entries(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pos_invoices ADD FOREIGN KEY (loyalty_member) REFERENCES loyalty_members(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pos_invoice_items ADD FOREIGN KEY (item_code) REFERENCES items(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pos_invoice_items ADD FOREIGN KEY (warehouse) REFERENCES warehouses(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pos_invoice_payments ADD FOREIGN KEY (account) REFERENCES accounts(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pos_opening_entries ADD FOREIGN KEY (pos_profile) REFERENCES pos_profiles(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pos_profiles ADD FOREIGN KEY (warehouse) REFERENCES warehouses(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pos_profiles ADD FOREIGN KEY (price_list) REFERENCES price_lists(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pos_profiles ADD FOREIGN KEY (customer) REFERENCES customers(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pos_profiles ADD FOREIGN KEY (store_id) REFERENCES stores(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pos_profile_payments ADD FOREIGN KEY (account) REFERENCES accounts(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE item_prices ADD FOREIGN KEY (item_code) REFERENCES items(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE purchase_receipts ADD FOREIGN KEY (supplier) REFERENCES suppliers(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE purchase_receipts ADD FOREIGN KEY (tax_template) REFERENCES tax_templates(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE purchase_receipt_items ADD FOREIGN KEY (item_code) REFERENCES items(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE purchase_receipt_items ADD FOREIGN KEY (warehouse) REFERENCES warehouses(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE quotations ADD FOREIGN KEY (customer) REFERENCES customers(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE quotations ADD FOREIGN KEY (price_list) REFERENCES price_lists(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE quotations ADD FOREIGN KEY (tax_template) REFERENCES tax_templates(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE quotation_items ADD FOREIGN KEY (item_code) REFERENCES items(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE sales_invoices ADD FOREIGN KEY (customer) REFERENCES customers(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE sales_invoices ADD FOREIGN KEY (price_list) REFERENCES price_lists(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE sales_invoices ADD FOREIGN KEY (tax_template) REFERENCES tax_templates(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE sales_invoice_items ADD FOREIGN KEY (item_code) REFERENCES items(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE sales_invoice_items ADD FOREIGN KEY (warehouse) REFERENCES warehouses(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE schemes ADD FOREIGN KEY (item) REFERENCES items(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE serial_nos ADD FOREIGN KEY (item_code) REFERENCES items(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE serial_nos ADD FOREIGN KEY (warehouse) REFERENCES warehouses(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE stock_entry_items ADD FOREIGN KEY (item_code) REFERENCES items(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE stock_entry_items ADD FOREIGN KEY (s_warehouse) REFERENCES warehouses(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE stock_entry_items ADD FOREIGN KEY (t_warehouse) REFERENCES warehouses(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE stock_reconciliation_items ADD FOREIGN KEY (item_code) REFERENCES items(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE stock_reconciliation_items ADD FOREIGN KEY (warehouse) REFERENCES warehouses(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE store_cash_entries ADD FOREIGN KEY (store_id) REFERENCES stores(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE store_counts ADD FOREIGN KEY (store_id) REFERENCES stores(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE store_returns ADD FOREIGN KEY (store_id) REFERENCES stores(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE store_return_items ADD FOREIGN KEY (to_warehouse) REFERENCES warehouses(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE store_transfers ADD FOREIGN KEY (store) REFERENCES stores(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE store_transfers ADD FOREIGN KEY (store_id) REFERENCES stores(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE store_transfers ADD FOREIGN KEY (to_warehouse) REFERENCES warehouses(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE store_transfer_items ADD FOREIGN KEY (item_code) REFERENCES items(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE store_transfer_items ADD FOREIGN KEY (from_warehouse) REFERENCES warehouses(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE store_writeoffs ADD FOREIGN KEY (store_id) REFERENCES stores(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE supplier_quotations ADD FOREIGN KEY (supplier) REFERENCES suppliers(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE supplier_quotations ADD FOREIGN KEY (tax_template) REFERENCES tax_templates(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE supplier_quotation_items ADD FOREIGN KEY (item_code) REFERENCES items(name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE tax_template_rows ADD FOREIGN KEY (account) REFERENCES accounts(id) DEFERRABLE INITIALLY DEFERRED;

COMMIT;

-- 102 tables