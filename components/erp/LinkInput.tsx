"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

export type Opt = { value: string; label: string; hint?: string };

/** searchable dropdown for picking a customer, item, account and so on */
export default function LinkInput({
  value,
  options,
  onChange,
  placeholder,
  disabled,
  compact,
}: {
  value: string;
  options: Opt[];
  onChange: (v: string) => void;
  placeholder?: string;
  disabled?: boolean;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const current = options.find((o) => o.value === value);

  const shown = useMemo(() => {
    const t = q.toLowerCase();
    return options
      .filter((o) => (o.label + " " + o.value + " " + (o.hint ?? "")).toLowerCase().includes(t))
      .slice(0, 60);
  }, [options, q]);

  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);

  const pick = (o: Opt) => {
    onChange(o.value);
    setOpen(false);
    setQ("");
  };

  if (disabled)
    return (
      <div className={`${compact ? "px-2 py-1.5" : "px-3 py-2"} truncate text-sm text-slate-700`}>
        {current?.label ?? value ?? ""}
      </div>
    );

  return (
    <div ref={box} className="relative">
      <div className="relative">
        <input
          className={`input pr-8 ${compact ? "py-1.5" : ""}`}
          value={open ? q : (current?.label ?? value ?? "")}
          placeholder={placeholder ?? "Select…"}
          onFocus={() => {
            setOpen(true);
            setQ("");
            setHi(0);
          }}
          onChange={(e) => {
            setQ(e.target.value);
            setHi(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setHi((h) => Math.min(shown.length - 1, h + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setHi((h) => Math.max(0, h - 1));
            } else if (e.key === "Enter" && open && shown[hi]) {
              e.preventDefault();
              pick(shown[hi]);
            } else if (e.key === "Escape") setOpen(false);
          }}
        />
        <ChevronDown
          size={14}
          className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
        />
      </div>
      {open && (
        <ul className="absolute z-40 mt-1 max-h-64 w-full min-w-[240px] overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-xl">
          {shown.map((o, i) => (
            <li key={o.value}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o)}
                onMouseEnter={() => setHi(i)}
                className={`flex w-full items-baseline gap-2 px-3 py-1.5 text-left text-sm ${i === hi ? "bg-slate-100" : ""}`}
              >
                <span className="truncate text-slate-800">{o.label}</span>
                {o.hint && o.hint !== o.label && (
                  <span className="ml-auto shrink-0 text-xs text-slate-400">{o.hint}</span>
                )}
              </button>
            </li>
          ))}
          {!shown.length && <li className="px-3 py-2 text-sm text-slate-500">No matches</li>}
        </ul>
      )}
    </div>
  );
}
