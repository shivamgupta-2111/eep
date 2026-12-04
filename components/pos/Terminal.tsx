"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  ChevronUp,
  Minus,
  Pause,
  Percent,
  Plus,
  Printer,
  Receipt as ReceiptIcon,
  RotateCcw,
  Search,
  ShoppingCart,
  Trash2,
  LogOut,
  X,
  Tag,
  MessageCircle,
} from "lucide-react";
import type { Rec } from "@/lib/erp/types";
import { useStore } from "@/lib/store";
import { getRec, recs } from "@/lib/erp/ledger";
import { listForLink } from "@/lib/erp/doctypes";
import {
  cartFromHeld,
  cartTotals,
  closeShift,
  completeSale,
  dropHeld,
  emptyCart,
  heldBills,
  holdCart,
  openShiftOf,
  posItems,
  returnableLines,
  type Cart,
  type Payment,
  type PosItem,
} from "@/lib/erp/pos";
import { SECTION_META, fmtDateTime } from "@/lib/utils";
import { Modal, modalOpen } from "@/components/ui";
import { withSchemes } from "@/lib/erp/schemes";
import { billText, waLink } from "@/lib/erp/credit";
import LinkInput from "@/components/erp/LinkInput";
import Scanner from "@/components/Scanner";
import Receipt, { printReceipt, rs } from "./Receipt";
import PayModal from "./PayModal";
import MemberPicker from "./MemberPicker";
import { loyaltySettings, member, pointsLabel, redeemLimit } from "@/lib/erp/loyalty";
import BillsModal from "./BillsModal";
import CloseShiftModal from "./CloseShiftModal";

const OTHER = "__other__";

export default function Terminal({
  shift,
  onClosed,
}: {
  shift: Rec;
  onClosed: (closingName: string) => void;
}) {
  const { data, user, run } = useStore();
  const prof = getRec(data, "pos-profile", shift.posProfile)!;
  const isAdmin = user!.role === "admin";
  const maxDisc = isAdmin ? 100 : Number(prof.maxDiscount) || 0;
  const meta = SECTION_META[prof.section as "grocery" | "bright-idea"] ?? {
    color: "#f4a979",
    label: "Store",
  };

  const [cart, setCart] = useState<Cart>(() => emptyCart(prof.customer));
  const [returnMax, setReturnMax] = useState<Record<string, number>>({});
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("All");
  const [editing, setEditing] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [payErr, setPayErr] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [bills, setBills] = useState<null | "shift" | "held" | "find">(null);
  const [closing, setClosing] = useState(false);
  const [closeErr, setCloseErr] = useState<string | null>(null);
  const [scan, setScan] = useState(false);
  const [sheet, setSheet] = useState(false);
  const sheetRef = useRef(false);
  sheetRef.current = sheet;
  const [holdNote, setHoldNote] = useState<string | null>(null);
  const search = useRef<HTMLInputElement>(null);

  const items = useMemo(() => posItems(data, prof), [data, prof]);
  const groups = useMemo(
    () =>
      ["All", ...new Set(items.map((i) => i.group))].sort((a, b) =>
        a === "All" ? -1 : b === "All" ? 1 : a.localeCompare(b),
      ),
    [items],
  );
  const inCart = useMemo(() => new Map(cart.lines.map((l) => [l.itemCode, l.qty])), [cart.lines]);
  // offers apply by themselves; a discount typed by hand always wins
  const priced = useMemo(() => withSchemes(data, cart), [data, cart]);
  const totals = useMemo(() => cartTotals(data, priced.cart), [data, priced]);
  const customers = useMemo(() => listForLink(data, "customer"), [data]);
  const customerOpts = useMemo(
    () => [...customers, { value: OTHER, label: "Others", hint: "Type a name" }],
    [customers],
  );
  const known = (name: string) => customers.some((o) => o.value === name);
  const held = heldBills(data, shift);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return items
      .filter((i) => group === "All" || i.group === group)
      .filter((i) => !t || `${i.name} ${i.code} ${i.barcode}`.toLowerCase().includes(t))
      .sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0) || a.name.localeCompare(b.name));
  }, [items, q, group]);

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 2600);
    return () => clearTimeout(t);
  }, [flash]);

  const say = (text: string, tone: "ok" | "err" = "err") => setFlash({ text, tone });

  const add = useCallback(
    (it: PosItem, n = 1) => {
      if (cart.isReturn) return say("Finish or clear the return before adding new items");
      if (!it.price) return say(`${it.name} has no price in ${prof.priceList}`);
      const have = inCart.get(it.code) ?? 0;
      if (have + n > it.stock)
        return say(
          it.stock <= 0 ? `${it.name} is out of stock here` : `Only ${it.stock} ${it.name} in stock`,
        );
      setCart((c) => {
        const ex = c.lines.find((l) => l.itemCode === it.code);
        const lines = ex
          ? c.lines.map((l) => (l.itemCode === it.code ? { ...l, qty: l.qty + n } : l))
          : [
              ...c.lines,
              {
                itemCode: it.code,
                itemName: it.name,
                qty: n,
                rate: it.price,
                discountPct: 0,
                gstRate: it.gst,
                uom: it.uom,
              },
            ];
        return { ...c, lines };
      });
    },
    [cart.isReturn, inCart, prof.priceList],
  );

  const setQty = (code: string, qty: number) => {
    const max = cart.isReturn ? (returnMax[code] ?? 0) : (items.find((i) => i.code === code)?.stock ?? 0);
    if (qty > max) return say(cart.isReturn ? `Only ${max} can be returned` : `Only ${max} in stock`);
    setCart((c) => ({
      ...c,
      lines:
        qty <= 0
          ? c.lines.filter((l) => l.itemCode !== code)
          : c.lines.map((l) => (l.itemCode === code ? { ...l, qty } : l)),
    }));
  };
  const setLine = (code: string, patch: Partial<Cart["lines"][number]>) =>
    setCart((c) => ({ ...c, lines: c.lines.map((l) => (l.itemCode === code ? { ...l, ...patch } : l)) }));

  const onCode = (raw: string) => {
    const code = raw.trim().toLowerCase();
    if (!code) return false;
    const hit = items.find((i) => i.barcode.toLowerCase() === code || i.code.toLowerCase() === code);
    if (hit) {
      add(hit);
      return true;
    }
    return false;
  };

  const reset = () => {
    setCart(emptyCart(prof.customer));
    setReturnMax({});
    setEditing(null);
    setSheet(false);
  };

  const clear = () => {
    if (cart.holdId) run((d) => dropHeld(d, cart.holdId!));
    reset();
  };

  const pay = (payments: Payment[]) => {
    let name = "";
    const e = run((d) => {
      const s = openShiftOf(d, user!);
      if (!s) return "Your shift is closed";
      const r = completeSale(d, user!, s, withSchemes(d, cart).cart, payments);
      if ("error" in r) return r.error;
      name = r.name;
    });
    if (e) return setPayErr(e);
    setPayOpen(false);
    reset();
    setReceipt(name);
  };

  const hold = (note: string) => {
    const e = run((d) => holdCart(d, user!, openShiftOf(d, user!)!, cart, note));
    if (e) return say(e);
    setHoldNote(null);
    reset();
    say("Bill put on hold", "ok");
  };

  const startReturn = (name: string) => {
    const lines = returnableLines(data, name);
    if (!lines.length) return say("Nothing left to return on that bill");
    const bill = recs(data, "pos-invoice").find((x) => x.name === name)!;
    setReturnMax(Object.fromEntries(lines.map((l) => [l.itemCode, l.qty])));
    setCart({
      customer: bill.customer,
      otherCustomer: !known(bill.customer),
      billDiscountPct: 0,
      lines,
      isReturn: true,
      returnAgainst: name,
    });
    setBills(null);
    say(`Returning from ${name}. Lower the quantities to what's coming back.`, "ok");
  };

  const close = (counted: Record<string, number>, remarks: string) => {
    let name = "";
    const e = run((d) => {
      const s = openShiftOf(d, user!);
      if (!s) return "No open shift";
      const r = closeShift(d, user!, s, counted, remarks);
      if ("error" in r) return r.error;
      name = r.name;
    });
    if (e) return setCloseErr(e);
    setClosing(false);
    onClosed(name);
  };

  // keyboard: F2 or / to search, F9 to pay
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest("input,textarea,select");
      if (modalOpen() || e.defaultPrevented) return;
      if (e.key === "Escape") {
        if (sheetRef.current) setSheet(false);
        else if (e.target === search.current) {
          setQ("");
          search.current?.blur();
        }
        return;
      }
      if (e.key === "F2" || (e.key === "/" && !typing)) {
        e.preventDefault();
        search.current?.focus();
      }
      if (e.key === "F9" && cart.lines.length && !payOpen) {
        e.preventDefault();
        setPayErr(null);
        setPayOpen(true);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [cart.lines.length, payOpen]);

  const receiptBill = receipt ? recs(data, "pos-invoice").find((x) => x.name === receipt) : null;
  const count = cart.lines.reduce((s, l) => s + l.qty, 0);

  const cartPanel = (
    <div className="flex h-full min-h-0 flex-col">
      {cart.isReturn && (
        <div className="flex items-center justify-between gap-2 border-b border-red-100 bg-red-50 px-4 py-2.5 text-sm text-red-800">
          <span className="flex items-center gap-2 font-medium">
            <RotateCcw size={16} /> Return against {cart.returnAgainst}
          </span>
          <button className="text-xs font-medium underline" onClick={clear}>
            Cancel
          </button>
        </div>
      )}
      <div className="border-b border-slate-100 p-3">
        <LinkInput
          value={cart.otherCustomer ? OTHER : cart.customer}
          options={customerOpts}
          disabled={cart.isReturn}
          onChange={(v) =>
            setCart((c) =>
              v === OTHER
                ? { ...c, customer: "", otherCustomer: true }
                : { ...c, customer: v || prof.customer, otherCustomer: false },
            )
          }
          placeholder="Customer"
        />
        {cart.otherCustomer && (
          <input
            autoFocus={!cart.isReturn}
            disabled={cart.isReturn}
            aria-label="Customer name"
            className="input mt-2"
            placeholder="Customer name or phone"
            value={cart.customer}
            onChange={(e) => setCart((c) => ({ ...c, customer: e.target.value }))}
          />
        )}
        <MemberPicker
          value={cart.member}
          disabled={cart.isReturn}
          storeId={prof.storeId}
          onChange={(id) => setCart((c) => ({ ...c, member: id }))}
        />
      </div>
      <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto">
        {priced.cart.lines.map((l) => {
          const lt = totals.rows!.find((r) => r.itemCode === l.itemCode);
          const open = editing === l.itemCode;
          return (
            <li key={l.itemCode} className="px-3 py-2.5">
              <div className="flex items-start gap-2">
                <button
                  className="min-w-0 flex-1 text-left"
                  onClick={() => setEditing(open ? null : l.itemCode)}
                >
                  <p className="truncate text-sm font-medium">{l.itemName}</p>
                  <p className="text-xs text-slate-500">
                    {rs(l.rate)}
                    {l.discountPct ? (
                      <span className="text-emerald-700"> · -{+l.discountPct.toFixed(1)}%</span>
                    ) : null}
                    {l.scheme && (
                      <span className="mt-0.5 flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                        <Tag size={11} /> {l.scheme}
                      </span>
                    )}
                    {l.gstRate ? ` · GST ${l.gstRate}%` : ""}
                  </p>
                </button>
                <div className="flex items-center rounded-lg bg-slate-900/[0.035]">
                  <button
                    className="grid h-8 w-8 place-items-center text-slate-600 hover:bg-slate-50"
                    aria-label={`Less ${l.itemName}`}
                    onClick={() => setQty(l.itemCode, l.qty - 1)}
                  >
                    <Minus size={14} />
                  </button>
                  <input
                    aria-label={`Qty ${l.itemName}`}
                    className="h-8 w-10 border-x border-slate-200 text-center text-sm tabular-nums outline-none"
                    inputMode="numeric"
                    value={l.qty}
                    onChange={(e) => setQty(l.itemCode, Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                  />
                  <button
                    className="grid h-8 w-8 place-items-center text-slate-600 hover:bg-slate-50"
                    aria-label={`More ${l.itemName}`}
                    onClick={() => setQty(l.itemCode, l.qty + 1)}
                  >
                    <Plus size={14} />
                  </button>
                </div>
                <p className="w-20 text-right text-sm font-semibold tabular-nums">{rs(lt?.amount ?? 0)}</p>
              </div>
              {open && (
                <div className="mt-2 flex flex-wrap items-end gap-2 rounded-lg bg-slate-50 p-2">
                  {!cart.isReturn && (
                    <label className="block">
                      <span className="mb-0.5 block text-[11px] text-slate-500">
                        Discount % (max {maxDisc})
                      </span>
                      <input
                        className="input w-24 py-1.5"
                        inputMode="decimal"
                        value={l.discountPct || ""}
                        placeholder="0"
                        onChange={(e) => {
                          const v = Number(e.target.value) || 0;
                          if (v > maxDisc) return say(`You can give up to ${maxDisc}% off`);
                          setLine(l.itemCode, { discountPct: v });
                        }}
                      />
                    </label>
                  )}
                  {items.find((i) => i.code === l.itemCode)?.serial && (
                    <label className="block min-w-0 flex-1">
                      <span className="mb-0.5 block text-[11px] text-slate-500">
                        Serial nos (blank = oldest)
                      </span>
                      <input
                        className="input py-1.5"
                        value={l.serialNos ?? ""}
                        onChange={(e) => setLine(l.itemCode, { serialNos: e.target.value })}
                      />
                    </label>
                  )}
                  <button
                    className="btn-ghost ml-auto px-2.5 py-1.5 text-xs text-red-700"
                    onClick={() => setQty(l.itemCode, 0)}
                  >
                    <Trash2 size={14} /> Remove
                  </button>
                </div>
              )}
            </li>
          );
        })}
        {!cart.lines.length && (
          <li className="grid h-full min-h-40 place-items-center p-6 text-center text-sm text-slate-400">
            <span>
              <ShoppingCart size={28} className="mx-auto mb-2 opacity-60" />
              Tap an item or scan a barcode to start a bill
            </span>
          </li>
        )}
      </ul>

      <div className="border-t border-slate-200 p-3">
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between text-slate-600">
            <dt>
              {count} item{count === 1 ? "" : "s"} at shelf price
            </dt>
            <dd className="tabular-nums">{rs(totals.grossTotal)}</dd>
          </div>
          {!cart.isReturn && (
            <div className="flex items-center justify-between text-slate-600">
              <dt className="flex items-center gap-1.5">
                <Percent size={13} /> Bill discount
                <input
                  aria-label="Bill discount percent"
                  className="w-14 rounded border border-slate-200 px-1.5 py-0.5 text-right text-xs tabular-nums"
                  inputMode="decimal"
                  value={priced.cart.billDiscountPct || ""}
                  placeholder="0"
                  onChange={(e) => {
                    const v = Number(e.target.value) || 0;
                    if (v > maxDisc) return say(`You can give up to ${maxDisc}% off`);
                    setCart((c) => ({ ...c, billDiscountPct: v, billScheme: undefined }));
                  }}
                />
                %
              </dt>
              <dd className="tabular-nums text-emerald-700">
                {totals.discountAmount > 0 ? "-" + rs(totals.discountAmount) : rs(0)}
              </dd>
            </div>
          )}
          {priced.cart.billScheme && (
            <p className="flex items-center gap-1 text-[11px] font-medium text-emerald-700">
              <Tag size={11} /> {priced.cart.billScheme}
            </p>
          )}
          <div className="flex justify-between text-xs text-slate-500">
            <dt>Tax included</dt>
            <dd className="tabular-nums">{rs(totals.totalTaxes)}</dd>
          </div>
          {!!totals.roundingAdjustment && (
            <div className="flex justify-between text-xs text-slate-500">
              <dt>Round off</dt>
              <dd className="tabular-nums">{rs(totals.roundingAdjustment)}</dd>
            </div>
          )}
        </dl>
        <div className="mt-3 flex gap-2">
          {!cart.isReturn && (
            <button
              className="btn-ghost px-3"
              title="Hold this bill"
              aria-label="Hold"
              disabled={!cart.lines.length}
              onClick={() => setHoldNote("")}
            >
              <Pause size={18} />
            </button>
          )}
          <button
            className="btn-ghost px-3"
            title="Clear"
            aria-label="Clear cart"
            disabled={!cart.lines.length}
            onClick={clear}
          >
            <Trash2 size={18} />
          </button>
          <button
            className={`btn flex-1 justify-between py-3 text-base text-white ${
              cart.isReturn ? "bg-red-600 hover:bg-red-700" : "bg-emerald-600 hover:bg-emerald-700"
            }`}
            disabled={!cart.lines.length}
            onClick={() => {
              setPayErr(null);
              setPayOpen(true);
            }}
          >
            <span>{cart.isReturn ? "Refund" : "Pay"}</span>
            <span className="tabular-nums">{rs(totals.roundedTotal)}</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* counter bar */}
      <div className="card flex flex-wrap items-center gap-3 px-4 py-3">
        <span className="h-9 w-1.5 rounded-full" style={{ background: meta.color }} />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{prof.name}</p>
          <p className="truncate text-xs text-slate-500">
            {shift.name} · {shift.cashier} · since {shift.periodStart ? fmtDateTime(shift.periodStart) : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost px-3 py-1.5" onClick={() => setBills("shift")}>
            <ReceiptIcon size={16} /> Bills
          </button>
          <button className="btn-ghost relative px-3 py-1.5" onClick={() => setBills("held")}>
            <Pause size={16} /> Held
            {held.length > 0 && (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-amber-500 px-1 text-[11px] font-semibold text-white">
                {held.length}
              </span>
            )}
          </button>
          <button className="btn-ghost px-3 py-1.5" onClick={() => setBills("find")}>
            <RotateCcw size={16} /> Return
          </button>
          <button
            className="btn-ghost px-3 py-1.5"
            onClick={() => {
              setCloseErr(null);
              setClosing(true);
            }}
          >
            <LogOut size={16} /> Close shift
          </button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* items */}
        <div className="min-w-0 space-y-3">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search size={16} className="absolute left-3 top-3 text-slate-400" />
              <input
                ref={search}
                autoFocus
                className="input py-2.5 pl-9"
                placeholder="Search or scan barcode  (F2)"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  if (onCode(q)) setQ("");
                  else if (shown.length === 1) {
                    add(shown[0]);
                    setQ("");
                  } else if (q.trim()) say(`No item with code “${q.trim()}”`);
                }}
              />
            </div>
            <button className="btn-ghost px-3" onClick={() => setScan(true)} aria-label="Scan with camera">
              <Camera size={18} />
            </button>
          </div>
          <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            {groups.map((g) => (
              <button
                key={g}
                onClick={() => setGroup(g)}
                className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition ${
                  group === g
                    ? "bg-ink-900 text-white"
                    : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
                }`}
              >
                {g}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {shown.map((i) => {
              const n = inCart.get(i.code) ?? 0;
              const left = i.stock - n;
              const out = i.stock <= 0;
              return (
                <button
                  key={i.code}
                  onClick={() => add(i)}
                  disabled={out || cart.isReturn}
                  className={`relative flex min-h-[104px] flex-col rounded-xl border bg-white p-3 text-left transition ${
                    n
                      ? "border-emerald-500 ring-2 ring-emerald-100"
                      : "border-slate-200 hover:border-slate-300 hover:shadow-sm"
                  } disabled:cursor-not-allowed disabled:opacity-50`}
                >
                  {n > 0 && (
                    <span className="absolute right-2 top-2 grid h-6 min-w-6 place-items-center rounded-full bg-emerald-600 px-1.5 text-xs font-semibold text-white">
                      {n}
                    </span>
                  )}
                  <span
                    className="line-clamp-3 break-words pr-6 text-sm font-medium leading-snug"
                    title={i.name}
                  >
                    {i.name}
                  </span>
                  <span className="mt-0.5 text-[11px] text-slate-400">{i.code}</span>
                  <span className="mt-auto flex items-end justify-between gap-2 pt-2">
                    <span className="font-semibold tabular-nums">{rs(i.price)}</span>
                    <span
                      className={`text-[11px] ${out ? "font-medium text-red-600" : left <= 5 ? "text-amber-700" : "text-slate-500"}`}
                    >
                      {out ? "Out" : `${left} ${i.uom}`}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          {!shown.length && <p className="py-10 text-center text-sm text-slate-500">No items match.</p>}
        </div>

        {/* cart (tablet and up) */}
        <div className="panel sticky top-[72px] hidden h-[calc(100vh-180px)] min-h-[460px] overflow-hidden md:block">
          {cartPanel}
        </div>
      </div>

      {/* phone: cart bar + sheet */}
      <button
        className={`no-print fixed inset-x-3 z-30 flex items-center justify-between rounded-xl px-4 py-3 text-white shadow-lg md:hidden ${
          user!.role === "rep" ? "bottom-[76px]" : "bottom-3"
        } ${cart.isReturn ? "bg-red-600" : "bg-ink-900"}`}
        onClick={() => setSheet(true)}
      >
        <span className="flex items-center gap-2 text-sm font-medium">
          <ShoppingCart size={18} /> {count} item{count === 1 ? "" : "s"}
          <ChevronUp size={16} className="opacity-70" />
        </span>
        <span className="font-semibold tabular-nums">{rs(totals.roundedTotal)}</span>
      </button>
      <div className="h-16 md:hidden" />
      {sheet && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setSheet(false)} />
          <div className="absolute inset-x-0 bottom-0 flex h-[88vh] flex-col rounded-t-2xl bg-white">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <p className="font-semibold">{cart.isReturn ? "Return" : "Current bill"}</p>
              <button
                className="rounded p-1 text-slate-500"
                onClick={() => setSheet(false)}
                aria-label="Close cart"
              >
                <X size={20} />
              </button>
            </div>
            <div className="min-h-0 flex-1">{cartPanel}</div>
          </div>
        </div>
      )}

      {flash && (
        <div
          className={`fixed left-1/2 top-16 z-[60] -translate-x-1/2 rounded-lg px-4 py-2 text-sm font-medium shadow-lg ${
            flash.tone === "ok" ? "bg-ink-900 text-white" : "bg-red-600 text-white"
          }`}
          role="status"
        >
          {flash.text}
        </div>
      )}

      <PayModal
        open={payOpen}
        onClose={() => setPayOpen(false)}
        total={totals.roundedTotal}
        modes={prof.payments}
        isReturn={cart.isReturn}
        allowCredit={
          !!prof.allowCredit &&
          !cart.otherCustomer &&
          known(cart.customer) &&
          cart.customer !== "Walk-in Customer"
        }
        onPay={pay}
        error={payErr}
        points={
          cart.member && !cart.isReturn
            ? {
                ...redeemLimit(data, cart.member, totals.roundedTotal),
                pointValue: loyaltySettings(data).pointValue,
                name: pointsLabel(data),
              }
            : undefined
        }
      />

      <Modal
        open={!!receiptBill}
        onClose={() => setReceipt(null)}
        title={receiptBill?.isReturn ? "Refund done" : "Sale complete"}
      >
        {receiptBill && (
          <>
            {receiptBill.changeAmount > 0 && (
              <div className="mb-4 rounded-xl bg-emerald-50 p-4 text-center">
                <p className="text-sm text-emerald-800">Give back change</p>
                <p className="text-3xl font-semibold tabular-nums text-emerald-700">
                  {rs(receiptBill.changeAmount)}
                </p>
              </div>
            )}
            <div className="max-h-[50vh] overflow-y-auto rounded-lg bg-slate-900/[0.035] p-3">
              <Receipt d={data} bill={receiptBill} />
            </div>
            <div className="mt-4 flex gap-2">
              <button className="btn-ghost flex-1" onClick={printReceipt}>
                <Printer size={16} /> Print
              </button>
              <a
                className="btn flex-1 bg-emerald-500 text-white hover:bg-emerald-600"
                target="_blank"
                rel="noreferrer"
                href={waLink(
                  String(
                    member(data, receiptBill.loyaltyMember)?.phone ??
                      getRec(data, "customer", receiptBill.customer)?.phone ??
                      "",
                  ),
                  billText(data.settings.firmName, receiptBill, pointsLabel(data)),
                )}
              >
                <MessageCircle size={16} /> WhatsApp
              </a>
              <button
                className="btn-primary flex-1"
                autoFocus
                onClick={() => {
                  setReceipt(null);
                  setTimeout(() => search.current?.focus(), 50);
                }}
              >
                New sale
              </button>
            </div>
          </>
        )}
      </Modal>

      <Modal open={holdNote !== null} onClose={() => setHoldNote(null)} title="Put bill on hold">
        <p className="text-sm text-slate-500">
          Serve the next customer and pick this one up again from Held.
        </p>
        <input
          className="input mt-3"
          autoFocus
          placeholder="Note, e.g. “lady in blue, getting rice”"
          value={holdNote ?? ""}
          onChange={(e) => setHoldNote(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && hold(holdNote ?? "")}
        />
        <button className="btn-primary mt-3 w-full" onClick={() => hold(holdNote ?? "")}>
          <Pause size={16} /> Hold
        </button>
      </Modal>

      <BillsModal
        open={!!bills}
        startTab={bills ?? "shift"}
        onClose={() => setBills(null)}
        d={data}
        shift={shift}
        onReprint={(n) => {
          setBills(null);
          setReceipt(n);
        }}
        onReturn={startReturn}
        onResume={(h) => {
          if (cart.lines.length) return say("Finish, hold or clear the current bill first");
          const c = cartFromHeld(h);
          setCart({ ...c, otherCustomer: !known(c.customer) });
          setBills(null);
        }}
        onDropHeld={(id) => run((d) => dropHeld(d, id))}
      />

      <CloseShiftModal
        open={closing}
        onClose={() => setClosing(false)}
        d={data}
        shift={shift}
        onConfirm={close}
        error={closeErr}
      />

      <Modal open={scan} onClose={() => setScan(false)} title="Scan items">
        {scan && (
          <Scanner
            onResult={(code) => {
              if (!onCode(code)) say(`No item with code “${code}” at this counter`);
              else say("Added", "ok");
            }}
          />
        )}
      </Modal>
    </div>
  );
}
