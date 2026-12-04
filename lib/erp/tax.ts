import { round2 } from "./ledger";

/**
 * Sales tax. Up to 5 % is the federal part only; anything higher adds a provincial part
 * (8 % in Ontario, so 13 % in all). The ledger keeps the two parts in separate accounts.
 * Everything on screen just says "tax".
 */
export const FEDERAL_RATE = 5;

export function taxSplit(rate: number) {
  const fed = Math.min(rate, FEDERAL_RATE);
  const prov = round2(rate - fed);
  const parts = [{ out: "out-cgst", in: "in-cgst", label: `Tax ${fed}% (federal)`, rate: fed }];
  if (prov > 0)
    parts.push({ out: "out-sgst", in: "in-sgst", label: `Tax ${prov}% (provincial)`, rate: prov });
  return parts.filter((p) => p.rate > 0);
}

/** split a tax amount worked out at `rate` into its federal and provincial lines */
export function splitTaxAmount(rate: number, amount: number) {
  const parts = taxSplit(rate);
  let left = amount;
  return parts.map((p, i) => {
    const amt = i === parts.length - 1 ? round2(left) : round2((amount * p.rate) / rate);
    left -= amt;
    return { account: p.out, description: p.label, rate: p.rate, amount: amt };
  });
}
