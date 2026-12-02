--@module Users and settings
--@table users | Everyone who signs in: admins, reps, executives and store managers.
CREATE TABLE users (
  id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  full_name             VARCHAR(120) NOT NULL,
  email                 VARCHAR(160) NOT NULL UNIQUE,
  password_hash         VARCHAR(255) NOT NULL,
  role                  VARCHAR(12)  NOT NULL CHECK (role IN ('admin', 'rep', 'executive', 'store')),
  is_active             BOOLEAN      NOT NULL DEFAULT TRUE,
  monthly_sales_target  NUMERIC(14,2) NOT NULL DEFAULT 0,
  weekly_task_target    INTEGER      NOT NULL DEFAULT 0,
  created_at            TIMESTAMPTZ  NOT NULL DEFAULT now()
);

--@table user_sections | Which warehouse sections a user can work in.
CREATE TABLE user_sections (
  user_id  BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  section  VARCHAR(20) NOT NULL CHECK (section IN ('grocery', 'bright-idea', 'raw-material')),
  PRIMARY KEY (user_id, section)
);

--@table company_settings | One row: company name, owner, currency, approval limits and the board's targets.
CREATE TABLE company_settings (
  id                   SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  firm_name            VARCHAR(160) NOT NULL,
  owner_name           VARCHAR(120),
  currency             CHAR(3)      NOT NULL DEFAULT 'INR',
  fiscal_year_start    DATE         NOT NULL,
  expiry_warning_days  INTEGER      NOT NULL DEFAULT 30,
  approval_threshold   NUMERIC(14,2) NOT NULL DEFAULT 0,
  approve_write_offs   BOOLEAN      NOT NULL DEFAULT TRUE,
  approve_exports      BOOLEAN      NOT NULL DEFAULT TRUE,
  sales_target         NUMERIC(14,2) NOT NULL DEFAULT 1500000,  -- ₹ per month, for the dashboard gauge
  margin_target        NUMERIC(5,2)  NOT NULL DEFAULT 22,       -- gross margin %
  stock_turn_target    NUMERIC(5,2)  NOT NULL DEFAULT 6,        -- times a year
  demo_top_up          BOOLEAN       NOT NULL DEFAULT FALSE     -- sample data only; off in a live system
);

--@table naming_series | Next number for each document prefix (SINV-0001, POS-0042 and so on).
CREATE TABLE naming_series (
  prefix       VARCHAR(10) PRIMARY KEY,
  current_no   INTEGER     NOT NULL DEFAULT 0
);

--@module Masters
--@table item_groups | Item categories as a tree; holds the GST rate for items in the group.
CREATE TABLE item_groups (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name       VARCHAR(120) NOT NULL UNIQUE,
  parent_id  BIGINT REFERENCES item_groups(id),
  is_group   BOOLEAN      NOT NULL DEFAULT FALSE,
  gst_rate   NUMERIC(5,2)
);

--@table warehouses | Grocery store room, grocery shelf, Bright Idea, Raw Material, goods in transit and one per store (WH-S01 to WH-S08).
CREATE TABLE warehouses (
  id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code      VARCHAR(20)  NOT NULL UNIQUE,
  name      VARCHAR(120) NOT NULL,
  kind      VARCHAR(10)  NOT NULL DEFAULT 'main' CHECK (kind IN ('main', 'transit', 'store')),
  section   VARCHAR(20)  CHECK (section IN ('grocery', 'bright-idea', 'raw-material')),  -- empty for transit and store warehouses (they hold all sections)
  address   VARCHAR(255)
);

--@table suppliers | Supplier master used by buying, purchase orders and raw material imports.
CREATE TABLE suppliers (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name                VARCHAR(160) NOT NULL UNIQUE,
  contact_person      VARCHAR(120),
  phone               VARCHAR(30),
  email               VARCHAR(160),
  address             TEXT,
  gstin               VARCHAR(15),
  payment_terms_days  INTEGER      NOT NULL DEFAULT 30,
  notes               TEXT
);

--@table supplier_sections | Which sections a supplier delivers to.
CREATE TABLE supplier_sections (
  supplier_id  BIGINT      NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  section      VARCHAR(20) NOT NULL CHECK (section IN ('grocery', 'bright-idea', 'raw-material')),
  PRIMARY KEY (supplier_id, section)
);

--@table items | Every product: grocery SKUs, Bright Idea products and raw materials. Stock quantities live in stock_bins.
CREATE TABLE items (
  id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_code             VARCHAR(40)  NOT NULL UNIQUE,
  item_name             VARCHAR(160) NOT NULL,
  item_group_id         BIGINT       NOT NULL REFERENCES item_groups(id),
  section               VARCHAR(20)  NOT NULL CHECK (section IN ('grocery', 'bright-idea', 'raw-material')),
  uom                   VARCHAR(20)  NOT NULL,
  barcode               VARCHAR(40)  UNIQUE,
  default_warehouse_id  BIGINT REFERENCES warehouses(id),
  default_supplier_id   BIGINT REFERENCES suppliers(id),
  region                VARCHAR(80),
  valuation_rate        NUMERIC(14,2) NOT NULL DEFAULT 0,
  standard_rate         NUMERIC(14,2) NOT NULL DEFAULT 0,
  reorder_level         NUMERIC(14,3) NOT NULL DEFAULT 0,
  shelf_life_days       INTEGER,
  has_serial_no         BOOLEAN      NOT NULL DEFAULT FALSE,
  has_batch_no          BOOLEAN      NOT NULL DEFAULT FALSE,
  is_disabled           BOOLEAN      NOT NULL DEFAULT FALSE,
  description           TEXT,
  created_at            TIMESTAMPTZ  NOT NULL DEFAULT now()
);

--@table price_lists | Standard Selling, Wholesale and Standard Buying.
CREATE TABLE price_lists (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name             VARCHAR(80) NOT NULL UNIQUE,
  price_list_type  VARCHAR(10) NOT NULL CHECK (price_list_type IN ('selling', 'buying')),
  currency         CHAR(3)     NOT NULL DEFAULT 'INR',
  is_enabled       BOOLEAN     NOT NULL DEFAULT TRUE
);

--@table item_prices | The price of an item in a price list.
CREATE TABLE item_prices (
  price_list_id  BIGINT        NOT NULL REFERENCES price_lists(id) ON DELETE CASCADE,
  item_id        BIGINT        NOT NULL REFERENCES items(id),
  rate           NUMERIC(14,2) NOT NULL,
  PRIMARY KEY (price_list_id, item_id)
);

--@table customers | Customer master, including the Walk-in Customer used at the counter.
CREATE TABLE customers (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name                VARCHAR(160) NOT NULL UNIQUE,
  customer_group      VARCHAR(40)  NOT NULL,
  territory           VARCHAR(60),
  gstin               VARCHAR(15),
  phone               VARCHAR(30),
  email               VARCHAR(160),
  credit_limit        NUMERIC(14,2) NOT NULL DEFAULT 0,
  payment_terms_days  INTEGER      NOT NULL DEFAULT 0
);

--@module Accounting
--@table accounts | Chart of accounts as a tree (groups and ledgers).
CREATE TABLE accounts (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_no    VARCHAR(10)  NOT NULL UNIQUE,
  name          VARCHAR(120) NOT NULL,
  parent_id     BIGINT REFERENCES accounts(id),
  is_group      BOOLEAN      NOT NULL DEFAULT FALSE,
  root_type     VARCHAR(10)  NOT NULL CHECK (root_type IN ('Asset', 'Liability', 'Equity', 'Income', 'Expense')),
  account_type  VARCHAR(40)
);

--@table cost_centers | Main company plus one per section; profit is reported by cost centre.
CREATE TABLE cost_centers (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name       VARCHAR(80) NOT NULL UNIQUE,
  parent_id  BIGINT REFERENCES cost_centers(id),
  is_group   BOOLEAN     NOT NULL DEFAULT FALSE
);

--@table gl_entries | The general ledger. Every submitted document writes balanced debit/credit lines here.
CREATE TABLE gl_entries (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  posting_date      DATE          NOT NULL,
  account_id        BIGINT        NOT NULL REFERENCES accounts(id),
  debit             NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit            NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  party_type        VARCHAR(10) CHECK (party_type IN ('Customer', 'Supplier')),
  party_id          BIGINT,
  voucher_type      VARCHAR(40)   NOT NULL,
  voucher_no        VARCHAR(20)   NOT NULL,
  against_voucher   VARCHAR(20),
  cost_center_id    BIGINT        NOT NULL REFERENCES cost_centers(id),
  remarks           VARCHAR(255),
  is_cancelled      BOOLEAN       NOT NULL DEFAULT FALSE,
  created_at        TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX gl_account_date ON gl_entries (account_id, posting_date);
CREATE INDEX gl_voucher      ON gl_entries (voucher_no);
CREATE INDEX gl_party        ON gl_entries (party_type, party_id, against_voucher);

--@table journal_entries | Manual journal (general) entries.
CREATE TABLE journal_entries (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          VARCHAR(20)   NOT NULL UNIQUE,
  entry_type    VARCHAR(30)   NOT NULL,
  posting_date  DATE          NOT NULL,
  cheque_no     VARCHAR(40),
  remark        TEXT,
  total_debit   NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_credit  NUMERIC(14,2) NOT NULL DEFAULT 0,
  docstatus     SMALLINT      NOT NULL DEFAULT 0 CHECK (docstatus IN (0, 1, 2)),
  created_by    BIGINT REFERENCES users(id),
  submitted_by  BIGINT REFERENCES users(id),
  submitted_at  TIMESTAMPTZ,
  modified_at   TIMESTAMPTZ   NOT NULL DEFAULT now()
);

--@table journal_entry_lines | Debit and credit lines of a journal entry.
CREATE TABLE journal_entry_lines (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  journal_entry_id  BIGINT        NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  account_id        BIGINT        NOT NULL REFERENCES accounts(id),
  cost_center_id    BIGINT REFERENCES cost_centers(id),
  party_type        VARCHAR(10),
  party_id          BIGINT,
  debit             NUMERIC(14,2) NOT NULL DEFAULT 0,
  credit            NUMERIC(14,2) NOT NULL DEFAULT 0
);

--@table payment_entries | Money received from customers, paid to suppliers, or moved between bank and cash.
CREATE TABLE payment_entries (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name              VARCHAR(20)   NOT NULL UNIQUE,
  payment_type      VARCHAR(10)   NOT NULL CHECK (payment_type IN ('Receive', 'Pay', 'Internal Transfer')),
  posting_date      DATE          NOT NULL,
  party_type        VARCHAR(10) CHECK (party_type IN ('Customer', 'Supplier')),
  party_id          BIGINT,
  account_id        BIGINT        NOT NULL REFERENCES accounts(id),
  to_account_id     BIGINT REFERENCES accounts(id),
  mode              VARCHAR(20),
  amount            NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  allocated_total   NUMERIC(14,2) NOT NULL DEFAULT 0,
  reference_no      VARCHAR(60),
  remarks           TEXT,
  docstatus         SMALLINT      NOT NULL DEFAULT 0 CHECK (docstatus IN (0, 1, 2)),
  created_by        BIGINT REFERENCES users(id),
  submitted_by      BIGINT REFERENCES users(id),
  submitted_at      TIMESTAMPTZ,
  modified_at       TIMESTAMPTZ   NOT NULL DEFAULT now()
);

--@table payment_entry_references | Which invoices a payment settles, and how much of each.
CREATE TABLE payment_entry_references (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  payment_entry_id  BIGINT        NOT NULL REFERENCES payment_entries(id) ON DELETE CASCADE,
  voucher_type      VARCHAR(40)   NOT NULL,
  voucher_no        VARCHAR(20)   NOT NULL,
  allocated_amount  NUMERIC(14,2) NOT NULL
);

--@table tax_templates | GST templates (5 / 12 / 18 %, nil rated) for sales and purchases.
CREATE TABLE tax_templates (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name           VARCHAR(80) NOT NULL UNIQUE,
  template_type  VARCHAR(10) NOT NULL CHECK (template_type IN ('sales', 'purchase'))
);

--@table tax_template_lines | The tax accounts and rates in a template (for example CGST 9 % + SGST 9 %).
CREATE TABLE tax_template_lines (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tax_template_id  BIGINT       NOT NULL REFERENCES tax_templates(id) ON DELETE CASCADE,
  account_id       BIGINT       NOT NULL REFERENCES accounts(id),
  description      VARCHAR(80)  NOT NULL,
  rate             NUMERIC(5,2) NOT NULL
);

--@table document_taxes | Tax lines on any sales or buying document (quotation, invoice, delivery note, receipt, POS bill).
CREATE TABLE document_taxes (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  doc_type      VARCHAR(40)   NOT NULL,
  doc_id        BIGINT        NOT NULL,
  account_id    BIGINT        NOT NULL REFERENCES accounts(id),
  description   VARCHAR(80)   NOT NULL,
  rate          NUMERIC(5,2)  NOT NULL,
  amount        NUMERIC(14,2) NOT NULL
);
CREATE INDEX document_taxes_doc ON document_taxes (doc_type, doc_id);

--@table bank_accounts | Company bank accounts linked to their ledger account.
CREATE TABLE bank_accounts (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        VARCHAR(80) NOT NULL UNIQUE,
  account_id  BIGINT      NOT NULL REFERENCES accounts(id),
  bank        VARCHAR(80) NOT NULL,
  account_no  VARCHAR(30) NOT NULL,
  ifsc        VARCHAR(11),
  is_default  BOOLEAN     NOT NULL DEFAULT FALSE
);

--@table bank_transactions | Lines imported from the bank statement, matched to vouchers during reconciliation.
CREATE TABLE bank_transactions (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bank_account_id   BIGINT        NOT NULL REFERENCES bank_accounts(id),
  txn_date          DATE          NOT NULL,
  description       VARCHAR(255),
  deposit           NUMERIC(14,2) NOT NULL DEFAULT 0,
  withdrawal        NUMERIC(14,2) NOT NULL DEFAULT 0,
  reference         VARCHAR(60),
  matched_voucher   VARCHAR(20)
);

--@table bank_clearances | The date the bank cleared each voucher (bank reconciliation).
CREATE TABLE bank_clearances (
  voucher_no      VARCHAR(20) PRIMARY KEY,
  clearance_date  DATE        NOT NULL
);

--@table budgets | Yearly budget per cost centre; warns or stops entries that go over.
CREATE TABLE budgets (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name            VARCHAR(80)   NOT NULL UNIQUE,
  fiscal_year     VARCHAR(9)    NOT NULL,
  cost_center_id  BIGINT        NOT NULL REFERENCES cost_centers(id),
  action          VARCHAR(5)    NOT NULL CHECK (action IN ('Warn', 'Stop')),
  total           NUMERIC(14,2) NOT NULL DEFAULT 0,
  UNIQUE (fiscal_year, cost_center_id)
);

--@table budget_lines | Budgeted amount per expense account.
CREATE TABLE budget_lines (
  budget_id   BIGINT        NOT NULL REFERENCES budgets(id) ON DELETE CASCADE,
  account_id  BIGINT        NOT NULL REFERENCES accounts(id),
  amount      NUMERIC(14,2) NOT NULL,
  PRIMARY KEY (budget_id, account_id)
);

--@module Stock
--@table stock_ledger_entries | Every stock movement in or out, with the valuation rate at the time.
CREATE TABLE stock_ledger_entries (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  posting_date   DATE          NOT NULL,
  item_id        BIGINT        NOT NULL REFERENCES items(id),
  warehouse_id   BIGINT        NOT NULL REFERENCES warehouses(id),
  qty            NUMERIC(14,3) NOT NULL,
  valuation_rate NUMERIC(14,2) NOT NULL,
  voucher_type   VARCHAR(40)   NOT NULL,
  voucher_no     VARCHAR(20)   NOT NULL,
  batch_id       BIGINT,
  serial_nos     TEXT,
  is_cancelled   BOOLEAN       NOT NULL DEFAULT FALSE,
  created_at     TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX sle_item_wh ON stock_ledger_entries (item_id, warehouse_id, posting_date);
CREATE INDEX sle_voucher ON stock_ledger_entries (voucher_no);

--@table stock_bins | Current quantity and value of each item in each warehouse (kept in step with the stock ledger).
CREATE TABLE stock_bins (
  item_id         BIGINT        NOT NULL REFERENCES items(id),
  warehouse_id    BIGINT        NOT NULL REFERENCES warehouses(id),
  actual_qty      NUMERIC(14,3) NOT NULL DEFAULT 0,
  valuation_rate  NUMERIC(14,2) NOT NULL DEFAULT 0,
  stock_value     NUMERIC(14,2) NOT NULL DEFAULT 0,
  PRIMARY KEY (item_id, warehouse_id)
);

--@table batches | Batches with manufacturing and expiry dates (perishable grocery).
CREATE TABLE batches (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  batch_no     VARCHAR(40)  NOT NULL UNIQUE,
  item_id      BIGINT       NOT NULL REFERENCES items(id),
  mfg_date     DATE,
  expiry_date  DATE,
  supplier_id  BIGINT REFERENCES suppliers(id)
);
ALTER TABLE stock_ledger_entries ADD FOREIGN KEY (batch_id) REFERENCES batches(id);

--@table serial_nos | One row per serialised unit (Bright Idea appliances), with where it is now.
CREATE TABLE serial_nos (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  serial_no          VARCHAR(40) NOT NULL UNIQUE,
  item_id            BIGINT      NOT NULL REFERENCES items(id),
  warehouse_id       BIGINT REFERENCES warehouses(id),
  status             VARCHAR(12) NOT NULL CHECK (status IN ('Active', 'Delivered', 'Inactive')),
  purchase_doc       VARCHAR(20),
  purchase_date      DATE,
  supplier_id        BIGINT REFERENCES suppliers(id),
  warranty_expiry    DATE,
  delivery_doc       VARCHAR(20),
  customer_id        BIGINT REFERENCES customers(id)
);

--@table stock_entries | Material receipt, issue and transfer between warehouses.
CREATE TABLE stock_entries (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name                 VARCHAR(20)   NOT NULL UNIQUE,
  purpose              VARCHAR(30)   NOT NULL,
  posting_date         DATE          NOT NULL,
  material_request_id  BIGINT,
  total_qty            NUMERIC(14,3) NOT NULL DEFAULT 0,
  total_value          NUMERIC(14,2) NOT NULL DEFAULT 0,
  remarks              TEXT,
  docstatus            SMALLINT      NOT NULL DEFAULT 0 CHECK (docstatus IN (0, 1, 2)),
  created_by           BIGINT REFERENCES users(id),
  submitted_by         BIGINT REFERENCES users(id),
  submitted_at         TIMESTAMPTZ,
  modified_at          TIMESTAMPTZ   NOT NULL DEFAULT now()
);

--@table stock_entry_items | Items moved by a stock entry.
CREATE TABLE stock_entry_items (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  stock_entry_id      BIGINT        NOT NULL REFERENCES stock_entries(id) ON DELETE CASCADE,
  item_id             BIGINT        NOT NULL REFERENCES items(id),
  source_warehouse_id BIGINT REFERENCES warehouses(id),
  target_warehouse_id BIGINT REFERENCES warehouses(id),
  qty                 NUMERIC(14,3) NOT NULL CHECK (qty > 0),
  uom                 VARCHAR(20),
  basic_rate          NUMERIC(14,2) NOT NULL DEFAULT 0,
  amount              NUMERIC(14,2) NOT NULL DEFAULT 0,
  batch_id            BIGINT REFERENCES batches(id),
  serial_nos          TEXT
);

--@table stock_reconciliations | Opening stock and stock-take corrections.
CREATE TABLE stock_reconciliations (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          VARCHAR(20)   NOT NULL UNIQUE,
  purpose       VARCHAR(30)   NOT NULL,
  posting_date  DATE          NOT NULL,
  total_diff    NUMERIC(14,2) NOT NULL DEFAULT 0,
  remarks       TEXT,
  docstatus     SMALLINT      NOT NULL DEFAULT 0 CHECK (docstatus IN (0, 1, 2)),
  created_by    BIGINT REFERENCES users(id),
  submitted_by  BIGINT REFERENCES users(id),
  submitted_at  TIMESTAMPTZ,
  modified_at   TIMESTAMPTZ   NOT NULL DEFAULT now()
);

--@table stock_reconciliation_items | Counted quantity against what the system had, per item and warehouse.
CREATE TABLE stock_reconciliation_items (
  id                       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  stock_reconciliation_id  BIGINT        NOT NULL REFERENCES stock_reconciliations(id) ON DELETE CASCADE,
  item_id                  BIGINT        NOT NULL REFERENCES items(id),
  warehouse_id             BIGINT        NOT NULL REFERENCES warehouses(id),
  qty                      NUMERIC(14,3) NOT NULL,
  valuation_rate           NUMERIC(14,2) NOT NULL,
  current_qty              NUMERIC(14,3) NOT NULL,
  diff_qty                 NUMERIC(14,3) NOT NULL,
  diff_amount              NUMERIC(14,2) NOT NULL
);

--@table material_requests | Requests to buy or move stock; turned into POs, quotations or stock entries.
CREATE TABLE material_requests (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name           VARCHAR(20)   NOT NULL UNIQUE,
  request_type   VARCHAR(20)   NOT NULL,
  posting_date   DATE          NOT NULL,
  schedule_date  DATE,
  reason         TEXT,
  total_qty      NUMERIC(14,3) NOT NULL DEFAULT 0,
  status         VARCHAR(20),
  docstatus      SMALLINT      NOT NULL DEFAULT 0 CHECK (docstatus IN (0, 1, 2)),
  created_by     BIGINT REFERENCES users(id),
  submitted_by   BIGINT REFERENCES users(id),
  submitted_at   TIMESTAMPTZ,
  modified_at    TIMESTAMPTZ   NOT NULL DEFAULT now()
);
ALTER TABLE stock_entries ADD FOREIGN KEY (material_request_id) REFERENCES material_requests(id);

--@table material_request_items | Items asked for.
CREATE TABLE material_request_items (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  material_request_id  BIGINT        NOT NULL REFERENCES material_requests(id) ON DELETE CASCADE,
  item_id              BIGINT        NOT NULL REFERENCES items(id),
  warehouse_id         BIGINT REFERENCES warehouses(id),
  qty                  NUMERIC(14,3) NOT NULL CHECK (qty > 0),
  uom                  VARCHAR(20)
);

--@module Selling
--@table quotations | Price offers to customers.
CREATE TABLE quotations (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name             VARCHAR(20)   NOT NULL UNIQUE,
  customer_id      BIGINT        NOT NULL REFERENCES customers(id),
  posting_date     DATE          NOT NULL,
  valid_till       DATE,
  price_list_id    BIGINT REFERENCES price_lists(id),
  tax_template_id  BIGINT REFERENCES tax_templates(id),
  terms            TEXT,
  total_qty        NUMERIC(14,3) NOT NULL DEFAULT 0,
  net_total        NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_taxes      NUMERIC(14,2) NOT NULL DEFAULT 0,
  grand_total      NUMERIC(14,2) NOT NULL DEFAULT 0,
  status           VARCHAR(20),
  docstatus        SMALLINT      NOT NULL DEFAULT 0 CHECK (docstatus IN (0, 1, 2)),
  created_by       BIGINT REFERENCES users(id),
  submitted_by     BIGINT REFERENCES users(id),
  submitted_at     TIMESTAMPTZ,
  modified_at      TIMESTAMPTZ   NOT NULL DEFAULT now()
);

--@table quotation_items | Items and rates offered.
CREATE TABLE quotation_items (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  quotation_id  BIGINT        NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
  item_id       BIGINT        NOT NULL REFERENCES items(id),
  warehouse_id  BIGINT REFERENCES warehouses(id),
  qty           NUMERIC(14,3) NOT NULL CHECK (qty > 0),
  uom           VARCHAR(20),
  rate          NUMERIC(14,2) NOT NULL,
  amount        NUMERIC(14,2) NOT NULL
);

--@table delivery_notes | Goods sent to a customer; takes stock out.
CREATE TABLE delivery_notes (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name             VARCHAR(20)   NOT NULL UNIQUE,
  customer_id      BIGINT        NOT NULL REFERENCES customers(id),
  posting_date     DATE          NOT NULL,
  quotation_id     BIGINT REFERENCES quotations(id),
  price_list_id    BIGINT REFERENCES price_lists(id),
  tax_template_id  BIGINT REFERENCES tax_templates(id),
  vehicle_no       VARCHAR(20),
  driver           VARCHAR(80),
  total_qty        NUMERIC(14,3) NOT NULL DEFAULT 0,
  net_total        NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_taxes      NUMERIC(14,2) NOT NULL DEFAULT 0,
  grand_total      NUMERIC(14,2) NOT NULL DEFAULT 0,
  remarks          TEXT,
  docstatus        SMALLINT      NOT NULL DEFAULT 0 CHECK (docstatus IN (0, 1, 2)),
  created_by       BIGINT REFERENCES users(id),
  submitted_by     BIGINT REFERENCES users(id),
  submitted_at     TIMESTAMPTZ,
  modified_at      TIMESTAMPTZ   NOT NULL DEFAULT now()
);

--@table delivery_note_items | Items delivered, with the cost used for COGS.
CREATE TABLE delivery_note_items (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  delivery_note_id  BIGINT        NOT NULL REFERENCES delivery_notes(id) ON DELETE CASCADE,
  item_id           BIGINT        NOT NULL REFERENCES items(id),
  warehouse_id      BIGINT        NOT NULL REFERENCES warehouses(id),
  qty               NUMERIC(14,3) NOT NULL CHECK (qty > 0),
  uom               VARCHAR(20),
  rate              NUMERIC(14,2) NOT NULL,
  amount            NUMERIC(14,2) NOT NULL,
  cost_rate         NUMERIC(14,2),
  batch_id          BIGINT REFERENCES batches(id),
  serial_nos        TEXT
);

--@table sales_invoices | Customer invoices with GST; can also update stock directly.
CREATE TABLE sales_invoices (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name              VARCHAR(20)   NOT NULL UNIQUE,
  customer_id       BIGINT        NOT NULL REFERENCES customers(id),
  posting_date      DATE          NOT NULL,
  due_date          DATE,
  delivery_note_id  BIGINT REFERENCES delivery_notes(id),
  price_list_id     BIGINT REFERENCES price_lists(id),
  tax_template_id   BIGINT REFERENCES tax_templates(id),
  update_stock      BOOLEAN       NOT NULL DEFAULT FALSE,
  total_qty         NUMERIC(14,3) NOT NULL DEFAULT 0,
  net_total         NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_taxes       NUMERIC(14,2) NOT NULL DEFAULT 0,
  grand_total       NUMERIC(14,2) NOT NULL DEFAULT 0,
  remarks           TEXT,
  docstatus         SMALLINT      NOT NULL DEFAULT 0 CHECK (docstatus IN (0, 1, 2)),
  created_by        BIGINT REFERENCES users(id),
  submitted_by      BIGINT REFERENCES users(id),
  submitted_at      TIMESTAMPTZ,
  modified_at       TIMESTAMPTZ   NOT NULL DEFAULT now()
);

--@table sales_invoice_items | Items billed.
CREATE TABLE sales_invoice_items (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sales_invoice_id  BIGINT        NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE,
  item_id           BIGINT        NOT NULL REFERENCES items(id),
  warehouse_id      BIGINT REFERENCES warehouses(id),
  qty               NUMERIC(14,3) NOT NULL CHECK (qty > 0),
  uom               VARCHAR(20),
  rate              NUMERIC(14,2) NOT NULL,
  amount            NUMERIC(14,2) NOT NULL,
  cost_rate         NUMERIC(14,2),
  batch_id          BIGINT REFERENCES batches(id),
  serial_nos        TEXT
);

--@table pick_lists | What to pick from which shelf for a delivery.
CREATE TABLE pick_lists (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          VARCHAR(20) NOT NULL UNIQUE,
  purpose       VARCHAR(30) NOT NULL,
  posting_date  DATE        NOT NULL,
  against_doc   VARCHAR(20),
  assigned_to   BIGINT REFERENCES users(id),
  docstatus     SMALLINT    NOT NULL DEFAULT 0 CHECK (docstatus IN (0, 1, 2)),
  created_by    BIGINT REFERENCES users(id),
  modified_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

--@table pick_list_items | Items to pick and how many were picked.
CREATE TABLE pick_list_items (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pick_list_id  BIGINT        NOT NULL REFERENCES pick_lists(id) ON DELETE CASCADE,
  item_id       BIGINT        NOT NULL REFERENCES items(id),
  warehouse_id  BIGINT        NOT NULL REFERENCES warehouses(id),
  location      VARCHAR(40),
  qty           NUMERIC(14,3) NOT NULL,
  picked_qty    NUMERIC(14,3) NOT NULL DEFAULT 0,
  uom           VARCHAR(20)
);

--@table packing_slips | How a delivery is packed into cases, with weights.
CREATE TABLE packing_slips (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name              VARCHAR(20)  NOT NULL UNIQUE,
  delivery_note_id  BIGINT       NOT NULL REFERENCES delivery_notes(id),
  from_case         INTEGER      NOT NULL,
  to_case           INTEGER      NOT NULL,
  package_weight    NUMERIC(10,3),
  net_weight        NUMERIC(10,3),
  gross_weight      NUMERIC(10,3),
  docstatus         SMALLINT     NOT NULL DEFAULT 0 CHECK (docstatus IN (0, 1, 2)),
  created_by        BIGINT REFERENCES users(id),
  modified_at       TIMESTAMPTZ  NOT NULL DEFAULT now()
);

--@table packing_slip_items | Items per case.
CREATE TABLE packing_slip_items (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  packing_slip_id  BIGINT        NOT NULL REFERENCES packing_slips(id) ON DELETE CASCADE,
  item_id          BIGINT        NOT NULL REFERENCES items(id),
  qty              NUMERIC(14,3) NOT NULL,
  uom              VARCHAR(20),
  net_weight       NUMERIC(10,3),
  package_no       INTEGER
);

--@table schemes | Offers the POS applies by itself: % off, ₹ off per unit, buy X get Y free, % off bills above an amount, happy hours.
CREATE TABLE schemes (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  scheme_name    VARCHAR(140)  NOT NULL UNIQUE,
  is_active      BOOLEAN       NOT NULL DEFAULT TRUE,
  kind           VARCHAR(25)   NOT NULL CHECK (kind IN ('% off', '₹ off per unit', 'Buy X get Y free', '% off the bill above')),
  applies_to     VARCHAR(15)   NOT NULL DEFAULT 'All items' CHECK (applies_to IN ('All items', 'Section', 'Item group', 'Item')),
  section        VARCHAR(20)   CHECK (section IN ('grocery', 'bright-idea', 'raw-material')),
  item_group_id  BIGINT REFERENCES item_groups(id),
  item_id        BIGINT REFERENCES items(id),
  value          NUMERIC(14,2),                       -- % or ₹, depending on kind
  buy_qty        NUMERIC(14,3),                       -- X, for buy X get Y free
  free_qty       NUMERIC(14,3),                       -- Y
  min_bill       NUMERIC(14,2),                       -- for % off the bill above
  valid_from     DATE,
  valid_to       DATE,
  from_time      TIME,                                -- happy hours (optional)
  to_time        TIME,
  CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from)
);

--@module Point of sale
--@table pos_profiles | A counter setup: warehouse or store, price list, default customer, discount limit.
CREATE TABLE pos_profiles (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name                 VARCHAR(80)  NOT NULL UNIQUE,
  section              VARCHAR(20)  NOT NULL CHECK (section IN ('grocery', 'bright-idea', 'all')),  -- store counters sell everything ('all')
  warehouse_id         BIGINT       NOT NULL REFERENCES warehouses(id),
  price_list_id        BIGINT       NOT NULL REFERENCES price_lists(id),
  default_customer_id  BIGINT REFERENCES customers(id),
  max_discount_pct     NUMERIC(5,2) NOT NULL DEFAULT 0,
  allow_credit         BOOLEAN      NOT NULL DEFAULT FALSE,
  is_disabled          BOOLEAN      NOT NULL DEFAULT FALSE
);

--@table pos_profile_payment_modes | Cash, UPI, Card and the account each one goes to.
CREATE TABLE pos_profile_payment_modes (
  pos_profile_id  BIGINT      NOT NULL REFERENCES pos_profiles(id) ON DELETE CASCADE,
  mode            VARCHAR(10) NOT NULL CHECK (mode IN ('Cash', 'UPI', 'Card')),
  account_id      BIGINT      NOT NULL REFERENCES accounts(id),
  is_default      BOOLEAN     NOT NULL DEFAULT FALSE,
  PRIMARY KEY (pos_profile_id, mode)
);

--@table pos_opening_entries | A cashier's shift at a counter.
CREATE TABLE pos_opening_entries (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name              VARCHAR(20) NOT NULL UNIQUE,
  pos_profile_id    BIGINT      NOT NULL REFERENCES pos_profiles(id),
  cashier_id        BIGINT      NOT NULL REFERENCES users(id),
  posting_date      DATE        NOT NULL,
  period_start      TIMESTAMPTZ NOT NULL,
  status            VARCHAR(10) NOT NULL CHECK (status IN ('Draft', 'Open', 'Closed', 'Cancelled')),
  docstatus         SMALLINT    NOT NULL DEFAULT 0 CHECK (docstatus IN (0, 1, 2)),
  submitted_at      TIMESTAMPTZ,
  modified_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- a cashier can only have one open shift at a time
CREATE UNIQUE INDEX one_open_shift_per_cashier ON pos_opening_entries (cashier_id) WHERE status = 'Open';

--@table pos_opening_balances | Cash (and other modes) in the drawer when the shift opened.
CREATE TABLE pos_opening_balances (
  pos_opening_entry_id  BIGINT        NOT NULL REFERENCES pos_opening_entries(id) ON DELETE CASCADE,
  mode                  VARCHAR(10)   NOT NULL,
  opening_amount        NUMERIC(14,2) NOT NULL DEFAULT 0,
  PRIMARY KEY (pos_opening_entry_id, mode)
);

--@table pos_invoices | Counter bills and returns. Prices include GST. A held bill is a draft (docstatus 0).
CREATE TABLE pos_invoices (
  id                       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name                     VARCHAR(20)   NOT NULL UNIQUE,
  pos_profile_id           BIGINT        NOT NULL REFERENCES pos_profiles(id),
  pos_opening_entry_id     BIGINT REFERENCES pos_opening_entries(id),
  cashier_id               BIGINT        NOT NULL REFERENCES users(id),
  customer_id              BIGINT REFERENCES customers(id),
  customer_name            VARCHAR(160)  NOT NULL,
  posting_date             DATE          NOT NULL,
  posting_time             TIME          NOT NULL,
  is_return                BOOLEAN       NOT NULL DEFAULT FALSE,
  return_against_id        BIGINT REFERENCES pos_invoices(id),
  additional_discount_pct  NUMERIC(5,2)  NOT NULL DEFAULT 0,
  total_qty                NUMERIC(14,3) NOT NULL DEFAULT 0,
  gross_total              NUMERIC(14,2) NOT NULL DEFAULT 0,
  discount_amount          NUMERIC(14,2) NOT NULL DEFAULT 0,
  net_total                NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_taxes              NUMERIC(14,2) NOT NULL DEFAULT 0,
  grand_total              NUMERIC(14,2) NOT NULL DEFAULT 0,
  rounding_adjustment      NUMERIC(6,2)  NOT NULL DEFAULT 0,
  rounded_total            NUMERIC(14,2) NOT NULL DEFAULT 0,
  paid_amount              NUMERIC(14,2) NOT NULL DEFAULT 0,
  change_amount            NUMERIC(14,2) NOT NULL DEFAULT 0,
  outstanding_amount       NUMERIC(14,2) NOT NULL DEFAULT 0,
  held_at                  TIMESTAMPTZ,
  bill_scheme_id           BIGINT REFERENCES schemes(id),  -- a bill-value offer behind the extra discount
  remarks                  TEXT,
  docstatus                SMALLINT      NOT NULL DEFAULT 0 CHECK (docstatus IN (0, 1, 2)),
  submitted_at             TIMESTAMPTZ,
  modified_at              TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX pos_invoices_shift ON pos_invoices (pos_opening_entry_id);
CREATE INDEX pos_invoices_date  ON pos_invoices (posting_date);

--@table pos_invoice_items | Items on a bill, with the GST worked out of the MRP.
CREATE TABLE pos_invoice_items (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pos_invoice_id  BIGINT        NOT NULL REFERENCES pos_invoices(id) ON DELETE CASCADE,
  item_id         BIGINT        NOT NULL REFERENCES items(id),
  warehouse_id    BIGINT        NOT NULL REFERENCES warehouses(id),
  qty             NUMERIC(14,3) NOT NULL CHECK (qty > 0),
  uom             VARCHAR(20),
  rate            NUMERIC(14,2) NOT NULL,
  discount_pct    NUMERIC(5,2)  NOT NULL DEFAULT 0,
  amount          NUMERIC(14,2) NOT NULL,
  gst_rate        NUMERIC(5,2)  NOT NULL DEFAULT 0,
  net_amount      NUMERIC(14,2) NOT NULL,
  tax_amount      NUMERIC(14,2) NOT NULL,
  cost_rate       NUMERIC(14,2),
  serial_nos      TEXT,
  scheme_id       BIGINT REFERENCES schemes(id)        -- the offer that set discount_pct, if any
);

--@table pos_invoice_payments | How a bill was paid (split payments allowed).
CREATE TABLE pos_invoice_payments (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pos_invoice_id  BIGINT        NOT NULL REFERENCES pos_invoices(id) ON DELETE CASCADE,
  mode            VARCHAR(10)   NOT NULL,
  account_id      BIGINT        NOT NULL REFERENCES accounts(id),
  amount          NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  reference       VARCHAR(60)
);

--@table pos_closing_entries | End of a shift: totals for the Z report.
CREATE TABLE pos_closing_entries (
  id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name                  VARCHAR(20)   NOT NULL UNIQUE,
  pos_opening_entry_id  BIGINT        NOT NULL UNIQUE REFERENCES pos_opening_entries(id),
  posting_date          DATE          NOT NULL,
  period_end            TIMESTAMPTZ,
  invoice_count         INTEGER       NOT NULL DEFAULT 0,
  return_count          INTEGER       NOT NULL DEFAULT 0,
  net_total             NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_taxes           NUMERIC(14,2) NOT NULL DEFAULT 0,
  grand_total           NUMERIC(14,2) NOT NULL DEFAULT 0,
  remarks               TEXT,
  docstatus             SMALLINT      NOT NULL DEFAULT 0 CHECK (docstatus IN (0, 1, 2)),
  created_by            BIGINT REFERENCES users(id),
  submitted_at          TIMESTAMPTZ,
  modified_at           TIMESTAMPTZ   NOT NULL DEFAULT now()
);

--@table pos_closing_payments | Drawer count per mode: expected against counted.
CREATE TABLE pos_closing_payments (
  pos_closing_entry_id  BIGINT        NOT NULL REFERENCES pos_closing_entries(id) ON DELETE CASCADE,
  mode                  VARCHAR(10)   NOT NULL,
  account_id            BIGINT        NOT NULL REFERENCES accounts(id),
  opening_amount        NUMERIC(14,2) NOT NULL DEFAULT 0,
  expected_amount       NUMERIC(14,2) NOT NULL,
  counted_amount        NUMERIC(14,2) NOT NULL,
  difference            NUMERIC(14,2) NOT NULL,
  PRIMARY KEY (pos_closing_entry_id, mode)
);

--@module Buying
--@table supplier_quotations | Prices offered by suppliers, compared side by side.
CREATE TABLE supplier_quotations (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name                 VARCHAR(20)   NOT NULL UNIQUE,
  supplier_id          BIGINT        NOT NULL REFERENCES suppliers(id),
  material_request_id  BIGINT REFERENCES material_requests(id),
  posting_date         DATE          NOT NULL,
  valid_till           DATE,
  tax_template_id      BIGINT REFERENCES tax_templates(id),
  terms                TEXT,
  total_qty            NUMERIC(14,3) NOT NULL DEFAULT 0,
  net_total            NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_taxes          NUMERIC(14,2) NOT NULL DEFAULT 0,
  grand_total          NUMERIC(14,2) NOT NULL DEFAULT 0,
  status               VARCHAR(20),
  docstatus            SMALLINT      NOT NULL DEFAULT 0 CHECK (docstatus IN (0, 1, 2)),
  created_by           BIGINT REFERENCES users(id),
  submitted_by         BIGINT REFERENCES users(id),
  submitted_at         TIMESTAMPTZ,
  modified_at          TIMESTAMPTZ   NOT NULL DEFAULT now()
);

--@table supplier_quotation_items | Items and quoted rates.
CREATE TABLE supplier_quotation_items (
  id                     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  supplier_quotation_id  BIGINT        NOT NULL REFERENCES supplier_quotations(id) ON DELETE CASCADE,
  item_id                BIGINT        NOT NULL REFERENCES items(id),
  warehouse_id           BIGINT REFERENCES warehouses(id),
  qty                    NUMERIC(14,3) NOT NULL CHECK (qty > 0),
  uom                    VARCHAR(20),
  rate                   NUMERIC(14,2) NOT NULL,
  amount                 NUMERIC(14,2) NOT NULL
);

--@table purchase_orders | Orders placed with suppliers. Status shown in the app: draft = Draft, sent = Ordered, partial = Part delivered, received = Delivered, cancelled = Cancelled.
CREATE TABLE purchase_orders (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  po_no         VARCHAR(20)  NOT NULL UNIQUE,
  supplier_id   BIGINT       NOT NULL REFERENCES suppliers(id),
  section       VARCHAR(20)  NOT NULL CHECK (section IN ('grocery', 'bright-idea', 'raw-material')),
  created_on    DATE         NOT NULL,
  expected_on   DATE,
  received_on   DATE,                -- the date it was delivered
  status        VARCHAR(10)  NOT NULL CHECK (status IN ('draft', 'sent', 'partial', 'received', 'cancelled')),
  rating        SMALLINT CHECK (rating BETWEEN 1 AND 5),
  notes         TEXT,
  created_by    BIGINT REFERENCES users(id)
);

--@table purchase_order_items | Items ordered and how many have arrived.
CREATE TABLE purchase_order_items (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  purchase_order_id  BIGINT        NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  item_id            BIGINT        NOT NULL REFERENCES items(id),
  qty                NUMERIC(14,3) NOT NULL CHECK (qty > 0),
  unit_price         NUMERIC(14,2) NOT NULL,
  received_qty       NUMERIC(14,3) NOT NULL DEFAULT 0
);

--@table purchase_receipts | Goods received from a supplier; puts stock in and books the payable.
CREATE TABLE purchase_receipts (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name                 VARCHAR(20)   NOT NULL UNIQUE,
  supplier_id          BIGINT        NOT NULL REFERENCES suppliers(id),
  purchase_order_id    BIGINT REFERENCES purchase_orders(id),
  supplier_invoice_no  VARCHAR(40),
  posting_date         DATE          NOT NULL,
  tax_template_id      BIGINT REFERENCES tax_templates(id),
  total_qty            NUMERIC(14,3) NOT NULL DEFAULT 0,
  net_total            NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_taxes          NUMERIC(14,2) NOT NULL DEFAULT 0,
  grand_total          NUMERIC(14,2) NOT NULL DEFAULT 0,
  remarks              TEXT,
  docstatus            SMALLINT      NOT NULL DEFAULT 0 CHECK (docstatus IN (0, 1, 2)),
  created_by           BIGINT REFERENCES users(id),
  submitted_by         BIGINT REFERENCES users(id),
  submitted_at         TIMESTAMPTZ,
  modified_at          TIMESTAMPTZ   NOT NULL DEFAULT now()
);

--@table purchase_receipt_items | Items received, with batch or serial numbers.
CREATE TABLE purchase_receipt_items (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  purchase_receipt_id  BIGINT        NOT NULL REFERENCES purchase_receipts(id) ON DELETE CASCADE,
  item_id              BIGINT        NOT NULL REFERENCES items(id),
  warehouse_id         BIGINT        NOT NULL REFERENCES warehouses(id),
  qty                  NUMERIC(14,3) NOT NULL CHECK (qty > 0),
  uom                  VARCHAR(20),
  rate                 NUMERIC(14,2) NOT NULL,
  amount               NUMERIC(14,2) NOT NULL,
  batch_id             BIGINT REFERENCES batches(id),
  serial_nos           TEXT
);

--@table landed_cost_vouchers | Freight and other charges added to the cost of received goods.
CREATE TABLE landed_cost_vouchers (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name           VARCHAR(20)   NOT NULL UNIQUE,
  posting_date   DATE          NOT NULL,
  distribute_by  VARCHAR(10)   NOT NULL CHECK (distribute_by IN ('Amount', 'Qty')),
  transporter_id BIGINT REFERENCES suppliers(id),
  total_charges  NUMERIC(14,2) NOT NULL DEFAULT 0,
  docstatus      SMALLINT      NOT NULL DEFAULT 0 CHECK (docstatus IN (0, 1, 2)),
  created_by     BIGINT REFERENCES users(id),
  submitted_by   BIGINT REFERENCES users(id),
  submitted_at   TIMESTAMPTZ,
  modified_at    TIMESTAMPTZ   NOT NULL DEFAULT now()
);

--@table landed_cost_receipts | The purchase receipts the charges are spread over.
CREATE TABLE landed_cost_receipts (
  landed_cost_voucher_id  BIGINT NOT NULL REFERENCES landed_cost_vouchers(id) ON DELETE CASCADE,
  purchase_receipt_id     BIGINT NOT NULL REFERENCES purchase_receipts(id),
  PRIMARY KEY (landed_cost_voucher_id, purchase_receipt_id)
);

--@table landed_cost_charges | Each charge and the account it is booked to.
CREATE TABLE landed_cost_charges (
  id                      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  landed_cost_voucher_id  BIGINT        NOT NULL REFERENCES landed_cost_vouchers(id) ON DELETE CASCADE,
  description             VARCHAR(120)  NOT NULL,
  account_id              BIGINT        NOT NULL REFERENCES accounts(id),
  amount                  NUMERIC(14,2) NOT NULL
);

--@module Warehouse sections
--@table raw_material_imports | Raw material arrivals: origin, arrival date, shelf life, kg and cost per kg.
CREATE TABLE raw_material_imports (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_id          BIGINT        NOT NULL REFERENCES items(id),
  supplier_id      BIGINT        NOT NULL REFERENCES suppliers(id),
  origin           VARCHAR(80),
  arrival_date     DATE          NOT NULL,
  shelf_life_days  INTEGER       NOT NULL,
  quantity_kg      NUMERIC(14,3) NOT NULL CHECK (quantity_kg > 0),
  cost_per_kg      NUMERIC(14,2) NOT NULL
);

--@table raw_material_exports | Export shipments: buyer, destination, carrier, vehicle and status.
CREATE TABLE raw_material_exports (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  shipment_no    VARCHAR(20)   NOT NULL UNIQUE,
  item_id        BIGINT        NOT NULL REFERENCES items(id),
  customer_id    BIGINT        NOT NULL REFERENCES customers(id),
  quantity_kg    NUMERIC(14,3) NOT NULL CHECK (quantity_kg > 0),
  destination    VARCHAR(120)  NOT NULL,
  carrier        VARCHAR(80),
  vehicle_no     VARCHAR(20),
  export_date    DATE          NOT NULL,
  price_per_kg   NUMERIC(14,2) NOT NULL,
  status         VARCHAR(10)   NOT NULL CHECK (status IN ('preparing', 'shipped', 'delivered'))
);

--@table grocery_backlog | Pending grocery jobs (restock, unpack, relabel) with due dates.
CREATE TABLE grocery_backlog (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_id     BIGINT        NOT NULL REFERENCES items(id),
  task        VARCHAR(160)  NOT NULL,
  qty         NUMERIC(14,3) NOT NULL,
  created_on  DATE          NOT NULL,
  due_on      DATE          NOT NULL,
  status      VARCHAR(12)   NOT NULL CHECK (status IN ('pending', 'in-progress', 'delayed', 'done'))
);

--@module Stores
--@table stores | The 8 shops in Delhi NCR. Each has its own warehouse, manager, POS counter and cash account.
CREATE TABLE stores (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code            VARCHAR(10)  NOT NULL UNIQUE,         -- S01 .. S08
  store_name      VARCHAR(120) NOT NULL,
  city            VARCHAR(80)  NOT NULL,
  address         VARCHAR(255),
  phone           VARCHAR(30),
  manager_id      BIGINT REFERENCES users(id),
  warehouse_id    BIGINT       NOT NULL UNIQUE REFERENCES warehouses(id),
  cash_account_id BIGINT REFERENCES accounts(id),       -- e.g. "Cash - Saket Store"
  delivery_days   SMALLINT     NOT NULL DEFAULT 2,      -- usual days from warehouse to store
  is_disabled     BOOLEAN      NOT NULL DEFAULT FALSE
);

-- a store manager signs in to one store; a store counter sells from one store
ALTER TABLE users        ADD COLUMN store_id BIGINT REFERENCES stores(id);
ALTER TABLE pos_profiles ADD COLUMN store_id BIGINT REFERENCES stores(id);
--@table store_transfers | A store's request for stock and its whole trip: Requested, Approved, Packed, In transit, Received (or Received with issues, Rejected, Cancelled).
CREATE TABLE store_transfers (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name             VARCHAR(20)  NOT NULL UNIQUE,        -- STR-0001
  store_id         BIGINT       NOT NULL REFERENCES stores(id),
  to_warehouse_id  BIGINT       NOT NULL REFERENCES warehouses(id),
  posting_date     DATE         NOT NULL,
  required_by      DATE,
  priority         VARCHAR(10)  NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Normal', 'Urgent')),
  stage            VARCHAR(25)  NOT NULL CHECK (stage IN ('Draft', 'Requested', 'Approved', 'Packed', 'In transit',
                     'Received', 'Received with issues', 'Rejected', 'Cancelled')),
  notes            TEXT,
  requested_by     BIGINT REFERENCES users(id),
  requested_at     TIMESTAMPTZ,
  approved_by      BIGINT REFERENCES users(id),
  approved_at      TIMESTAMPTZ,
  packages         SMALLINT,
  seal_no          VARCHAR(30),
  packed_by        BIGINT REFERENCES users(id),
  packed_at        TIMESTAMPTZ,
  vehicle_no       VARCHAR(20),
  driver_name      VARCHAR(80),
  driver_phone     VARCHAR(20),
  dispatched_by    BIGINT REFERENCES users(id),
  dispatched_at    TIMESTAMPTZ,
  eta              DATE,
  received_by      BIGINT REFERENCES users(id),
  received_at      TIMESTAMPTZ,
  total_qty        NUMERIC(14,3) NOT NULL DEFAULT 0,
  total_value      NUMERIC(14,2) NOT NULL DEFAULT 0,
  loss_value       NUMERIC(14,2) NOT NULL DEFAULT 0,    -- damaged + short, written off on receipt
  reject_reason    TEXT,
  docstatus        SMALLINT     NOT NULL DEFAULT 0 CHECK (docstatus IN (0, 1, 2)),
  modified_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX store_transfers_store_stage ON store_transfers (store_id, stage);
--@table store_transfer_items | Each item on a store request, with the quantity at every step.
CREATE TABLE store_transfer_items (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  store_transfer_id  BIGINT        NOT NULL REFERENCES store_transfers(id) ON DELETE CASCADE,
  item_id            BIGINT        NOT NULL REFERENCES items(id),
  from_warehouse_id  BIGINT        NOT NULL REFERENCES warehouses(id),  -- grocery store room, Bright Idea or Raw Material
  requested_qty      NUMERIC(14,3) NOT NULL CHECK (requested_qty > 0),
  approved_qty       NUMERIC(14,3) NOT NULL DEFAULT 0,
  picked_qty         NUMERIC(14,3) NOT NULL DEFAULT 0,
  received_qty       NUMERIC(14,3) NOT NULL DEFAULT 0,  -- arrived in good condition
  damaged_qty        NUMERIC(14,3) NOT NULL DEFAULT 0,
  short_qty          NUMERIC(14,3) NOT NULL DEFAULT 0,  -- sent but never arrived
  rate               NUMERIC(14,2) NOT NULL DEFAULT 0,  -- cost at the time it was sent
  value              NUMERIC(14,2) NOT NULL DEFAULT 0
);
--@table store_transfer_log | Who moved a store request to each stage, and when.
CREATE TABLE store_transfer_log (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  store_transfer_id  BIGINT       NOT NULL REFERENCES store_transfers(id) ON DELETE CASCADE,
  stage              VARCHAR(25)  NOT NULL,
  done_at            TIMESTAMPTZ  NOT NULL DEFAULT now(),
  done_by            BIGINT REFERENCES users(id),
  note               TEXT
);
--@table store_stock_counts | A store manager's shelf count. Posting it sets the store's stock to what was counted.
CREATE TABLE store_stock_counts (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          VARCHAR(20)   NOT NULL UNIQUE,          -- SCNT-0001
  store_id      BIGINT        NOT NULL REFERENCES stores(id),
  posting_date  DATE          NOT NULL,
  counted_by    BIGINT REFERENCES users(id),
  counted_at    TIMESTAMPTZ,
  note          TEXT,
  items         INTEGER       NOT NULL DEFAULT 0,
  mismatches    INTEGER       NOT NULL DEFAULT 0,
  gain_value    NUMERIC(14,2) NOT NULL DEFAULT 0,
  loss_value    NUMERIC(14,2) NOT NULL DEFAULT 0,
  docstatus     SMALLINT      NOT NULL DEFAULT 0 CHECK (docstatus IN (0, 1, 2))
);
--@table store_stock_count_lines | Each item counted: what the system said, what was found, and the difference.
CREATE TABLE store_stock_count_lines (
  id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  store_stock_count_id  BIGINT        NOT NULL REFERENCES store_stock_counts(id) ON DELETE CASCADE,
  item_id               BIGINT        NOT NULL REFERENCES items(id),
  system_qty            NUMERIC(14,3) NOT NULL,
  counted_qty           NUMERIC(14,3) NOT NULL CHECK (counted_qty >= 0),
  diff_qty              NUMERIC(14,3) NOT NULL,         -- counted - system
  rate                  NUMERIC(14,2) NOT NULL DEFAULT 0,
  value                 NUMERIC(14,2) NOT NULL DEFAULT 0
);
--@table store_write_offs | Stock thrown away at a store: damaged, expired, or stolen / missing.
CREATE TABLE store_write_offs (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          VARCHAR(20)   NOT NULL UNIQUE,          -- SWO-0001
  store_id      BIGINT        NOT NULL REFERENCES stores(id),
  posting_date  DATE          NOT NULL,
  reason        VARCHAR(20)   NOT NULL CHECK (reason IN ('Damaged', 'Expired', 'Theft / missing', 'Other')),
  note          TEXT,
  done_by       BIGINT REFERENCES users(id),
  done_at       TIMESTAMPTZ,
  total_value   NUMERIC(14,2) NOT NULL DEFAULT 0,
  docstatus     SMALLINT      NOT NULL DEFAULT 0 CHECK (docstatus IN (0, 1, 2))
);
--@table store_write_off_items | The items and quantities written off.
CREATE TABLE store_write_off_items (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  store_write_off_id  BIGINT        NOT NULL REFERENCES store_write_offs(id) ON DELETE CASCADE,
  item_id             BIGINT        NOT NULL REFERENCES items(id),
  qty                 NUMERIC(14,3) NOT NULL CHECK (qty > 0),
  rate                NUMERIC(14,2) NOT NULL DEFAULT 0,
  value               NUMERIC(14,2) NOT NULL DEFAULT 0
);
--@table store_returns | Stock a store sends back to the warehouse (On the way back, then Back in warehouse).
CREATE TABLE store_returns (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          VARCHAR(20)   NOT NULL UNIQUE,          -- SRET-0001
  store_id      BIGINT        NOT NULL REFERENCES stores(id),
  posting_date  DATE          NOT NULL,
  reason        VARCHAR(120)  NOT NULL,
  vehicle_no    VARCHAR(20),
  note          TEXT,
  stage         VARCHAR(20)   NOT NULL CHECK (stage IN ('On the way back', 'Back in warehouse', 'Cancelled')),
  sent_by       BIGINT REFERENCES users(id),
  sent_at       TIMESTAMPTZ,
  received_by   BIGINT REFERENCES users(id),
  received_at   TIMESTAMPTZ,
  total_value   NUMERIC(14,2) NOT NULL DEFAULT 0,
  docstatus     SMALLINT      NOT NULL DEFAULT 0 CHECK (docstatus IN (0, 1, 2))
);
--@table store_return_items | The items sent back and the warehouse each one goes into.
CREATE TABLE store_return_items (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  store_return_id  BIGINT        NOT NULL REFERENCES store_returns(id) ON DELETE CASCADE,
  item_id          BIGINT        NOT NULL REFERENCES items(id),
  qty              NUMERIC(14,3) NOT NULL CHECK (qty > 0),
  to_warehouse_id  BIGINT        NOT NULL REFERENCES warehouses(id),
  rate             NUMERIC(14,2) NOT NULL DEFAULT 0,
  value            NUMERIC(14,2) NOT NULL DEFAULT 0
);
--@table store_cash_entries | The store's cash book: expenses paid from the till and cash taken to the bank. Cash sales come from pos_invoice_payments.
CREATE TABLE store_cash_entries (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          VARCHAR(20)   NOT NULL UNIQUE,          -- SCE-0001
  store_id      BIGINT        NOT NULL REFERENCES stores(id),
  posting_date  DATE          NOT NULL,
  kind          VARCHAR(10)   NOT NULL CHECK (kind IN ('Expense', 'Deposit')),
  category      VARCHAR(60),                            -- e.g. Tea & staff welfare, Electricity
  account_id    BIGINT        NOT NULL REFERENCES accounts(id),  -- expense or bank account on the other side
  amount        NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  reference     VARCHAR(60),
  note          TEXT,
  done_by       BIGINT REFERENCES users(id),
  done_at       TIMESTAMPTZ,
  docstatus     SMALLINT      NOT NULL DEFAULT 0 CHECK (docstatus IN (0, 1, 2))
);
--@module Team and control
--@table approval_requests | Big adjustments, write-offs and exports by reps, waiting for an admin.
CREATE TABLE approval_requests (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  requested_at        TIMESTAMPTZ   NOT NULL DEFAULT now(),
  requested_by        BIGINT        NOT NULL REFERENCES users(id),
  section             VARCHAR(20)   NOT NULL,
  kind                VARCHAR(12)   NOT NULL CHECK (kind IN ('Adjustment', 'Write-off', 'Export')),
  summary             VARCHAR(255)  NOT NULL,
  value               NUMERIC(14,2) NOT NULL,
  action_payload      JSONB         NOT NULL,
  status              VARCHAR(10)   NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by          BIGINT REFERENCES users(id),
  decided_at          TIMESTAMPTZ,
  note                TEXT,
  seen_by_requester   BOOLEAN       NOT NULL DEFAULT FALSE
);

--@table activity_logs | Who changed which stock and by how much; suspicious changes are flagged for review.
CREATE TABLE activity_logs (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at           TIMESTAMPTZ   NOT NULL DEFAULT now(),
  user_id      BIGINT REFERENCES users(id),
  section      VARCHAR(20)   NOT NULL,
  action       VARCHAR(80)   NOT NULL,
  item_id      BIGINT REFERENCES items(id),
  delta        NUMERIC(14,3) NOT NULL,
  is_suspicious BOOLEAN      NOT NULL DEFAULT FALSE,
  reason       VARCHAR(255),
  is_reviewed  BOOLEAN       NOT NULL DEFAULT FALSE
);
CREATE INDEX activity_logs_at ON activity_logs (at DESC);

--@table tasks | Daily tasks given to reps (restock, receive, ship, count).
CREATE TABLE tasks (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title        VARCHAR(160) NOT NULL,
  kind         VARCHAR(10)  NOT NULL CHECK (kind IN ('restock', 'receive', 'ship', 'count', 'other')),
  assigned_to  BIGINT REFERENCES users(id),
  created_by   BIGINT       NOT NULL REFERENCES users(id),
  due_on       DATE         NOT NULL,
  is_done      BOOLEAN      NOT NULL DEFAULT FALSE,
  done_by      BIGINT REFERENCES users(id),
  done_at      TIMESTAMPTZ
);

--@table handover_notes | Notes from one shift to the next.
CREATE TABLE handover_notes (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  author_id  BIGINT      NOT NULL REFERENCES users(id),
  shift      VARCHAR(8)  NOT NULL CHECK (shift IN ('Morning', 'Evening', 'Night')),
  priority   VARCHAR(6)  NOT NULL CHECK (priority IN ('normal', 'urgent')),
  section    VARCHAR(20) NOT NULL,
  body       TEXT        NOT NULL
);

--@table handover_acknowledgements | Who has read each handover note.
CREATE TABLE handover_acknowledgements (
  handover_note_id  BIGINT      NOT NULL REFERENCES handover_notes(id) ON DELETE CASCADE,
  user_id           BIGINT      NOT NULL REFERENCES users(id),
  acknowledged_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (handover_note_id, user_id)
);

--@table stock_counts | Shelf or store counts done by reps on the floor.
CREATE TABLE stock_counts (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  counted_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  counted_by  BIGINT      NOT NULL REFERENCES users(id),
  section     VARCHAR(20) NOT NULL CHECK (section IN ('grocery', 'bright-idea')),
  location    VARCHAR(40) NOT NULL,
  is_posted   BOOLEAN     NOT NULL DEFAULT FALSE
);

--@table stock_count_lines | Expected against counted, per item.
CREATE TABLE stock_count_lines (
  stock_count_id  BIGINT        NOT NULL REFERENCES stock_counts(id) ON DELETE CASCADE,
  item_id         BIGINT        NOT NULL REFERENCES items(id),
  expected_qty    NUMERIC(14,3) NOT NULL,
  counted_qty     NUMERIC(14,3) NOT NULL,
  PRIMARY KEY (stock_count_id, item_id)
);
