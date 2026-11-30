// shared shapes for the accounting / stock / buying / selling modules

export type RootType = "Asset" | "Liability" | "Equity" | "Income" | "Expense";

export type AccountType =
  | "Bank"
  | "Cash"
  | "Receivable"
  | "Payable"
  | "Stock"
  | "Tax"
  | "Fixed Asset"
  | "Cost of Goods Sold"
  | "Stock Adjustment"
  | "Expenses Included In Valuation"
  | "Income Account"
  | "Expense Account"
  | "Round Off"
  | "Equity"
  | "Loan"
  | "";

export interface Account {
  id: string;
  name: string;
  number: string;
  parent: string | null;
  isGroup: boolean;
  rootType: RootType;
  accountType: AccountType;
}

export interface GLEntry {
  id: string;
  date: string;
  account: string; // account id
  debit: number;
  credit: number;
  partyType?: "Customer" | "Supplier";
  party?: string;
  voucherType: string;
  voucherNo: string;
  againstVoucher?: string; // invoice this entry settles (for outstanding)
  costCenter: string;
  remarks?: string;
}

export interface SLE {
  id: string;
  date: string;
  itemCode: string;
  warehouse: string;
  qty: number; // + in, - out
  rate: number; // valuation rate at the time
  voucherType: string;
  voucherNo: string;
  serialNos?: string[];
  batchNo?: string;
}

// any document or master record. rows = child table
export type Row = Record<string, any>;
export interface Rec {
  id: string;
  name: string;
  docstatus?: 0 | 1 | 2; // draft, submitted, cancelled
  status?: string;
  rows?: Row[];
  [key: string]: any;
}

export interface ErpCore {
  accounts: Account[];
  gl: GLEntry[];
  sle: SLE[];
  // everything else (items, customers, invoices...) lives here by doctype key
  records: Record<string, Rec[]>;
  // bank reconciliation: voucherNo -> clearance date
  clearance: Record<string, string>;
  counters: Record<string, number>;
  // stock on store shelves and in transit: "itemCode|warehouse" -> qty
  bins?: Record<string, number>;
}
