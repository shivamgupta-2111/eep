"use client";

import { useEffect, useRef, useState } from "react";

const reduced = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** a number that runs up from zero (or from its last value) to where it should be */
export function useCountUp(target: number, ms = 900) {
  const [v, setV] = useState(reduced() ? target : 0);
  const from = useRef(0);
  useEffect(() => {
    if (reduced()) return setV(target);
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      const e = 1 - Math.pow(1 - p, 3); // ease-out
      setV(a + (target - a) * e);
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

/**
 * Counts up the number inside a piece of text and keeps everything around it,
 * so "₹2.33 L", "414", "18.9%" or "36 h" all animate without changing how they look.
 */
export function CountUpText({ text }: { text: string }) {
  const m = text.match(/-?[\d,]*\.?\d+/);
  const raw = m ? m[0] : "";
  const num = m ? Number(raw.replace(/,/g, "")) : NaN;
  const v = useCountUp(Number.isFinite(num) ? num : 0);
  if (!m || !Number.isFinite(num)) return <>{text}</>;
  const decimals = raw.includes(".") ? raw.split(".")[1].length : 0;
  const grouped = raw.includes(",");
  const shown = grouped
    ? v.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    : v.toFixed(decimals);
  return (
    <>
      {text.slice(0, m.index)}
      {shown}
      {text.slice((m.index ?? 0) + raw.length)}
    </>
  );
}
