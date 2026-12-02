"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

/**
 * A row of tabs that can be wider than the screen: no scrollbar, soft fades at the edges and small
 * arrow buttons when there is more to see. The active tab is scrolled into view.
 */
export default function ScrollStrip({
  className = "",
  innerClassName = "",
  children,
}: {
  className?: string;
  innerClassName?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () =>
      setEdge({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
    // bring the active tab into view
    const on = el.querySelector<HTMLElement>(
      '[aria-current="page"], [aria-selected="true"], [data-on="true"]',
    );
    if (
      on &&
      (on.offsetLeft < el.scrollLeft || on.offsetLeft + on.offsetWidth > el.scrollLeft + el.clientWidth)
    )
      el.scrollLeft = on.offsetLeft - 24;
    check();
    el.addEventListener("scroll", check, { passive: true });
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", check);
      ro.disconnect();
    };
  }, [children]);
  const go = (dir: number) =>
    ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.6, behavior: "smooth" });
  return (
    <div className={`relative ${className}`}>
      <div
        ref={ref}
        className={`no-scrollbar flex items-center overflow-x-auto ${innerClassName} ${edge.left ? "fade-left" : ""} ${edge.right ? "fade-right" : ""}`}
      >
        {children}
      </div>
      {edge.left && (
        <button type="button" aria-label="Scroll left" className="strip-arrow left-1" onClick={() => go(-1)}>
          <ChevronLeft size={15} />
        </button>
      )}
      {edge.right && (
        <button type="button" aria-label="Scroll right" className="strip-arrow right-1" onClick={() => go(1)}>
          <ChevronRight size={15} />
        </button>
      )}
    </div>
  );
}
