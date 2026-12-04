// Tax templates, tax accounts and tax lines were renamed to plain "tax" wording (no GST / HST).
// Data saved in a browser before the rename is updated once, on load (see lib/store.tsx).

export const TAX_RENAMES: Record<string, string> = {
  // tax templates (documents link to these by name)
  "Output GST 5%": "Sales Tax 5%",
  "Output HST 13%": "Sales Tax 13%",
  "Input GST 5%": "Purchase Tax 5%",
  "Input HST 13%": "Purchase Tax 13%",
  // tax accounts
  "GST Payable (federal)": "Tax Payable (federal)",
  "HST Payable (provincial)": "Tax Payable (provincial)",
  "Input Tax Credit GST (federal)": "Input Tax Credit (federal)",
  "Input Tax Credit HST (provincial)": "Input Tax Credit (provincial)",
  // tax lines on invoices and bills
  "GST 5% (federal)": "Tax 5% (federal)",
  "HST 8% (provincial)": "Tax 8% (provincial)",
};

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const PATTERN = new RegExp(
  Object.keys(TAX_RENAMES)
    .sort((a, b) => b.length - a.length)
    .map(esc)
    .join("|"),
  "g",
);

/** replaces every old tax name in a piece of text (or a JSON string of the whole data set) */
export const renameTaxes = (text: string) => text.replace(PATTERN, (m) => TAX_RENAMES[m] ?? m);

/** set once the saved data has been renamed */
export const TAX_NAMES_KEY = "erp-tax-names-v1";
