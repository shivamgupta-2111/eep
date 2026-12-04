"use client";

// Names the browser tab after the page on screen, e.g. "Grocery – Full report" for a full report
// opened in a new tab, or "Cash Flow – Sharma Warehousing Pvt Ltd" for a normal page.
// The name comes from the page's main heading, so every page is covered without extra code.

import { useEffect } from "react";
import { usePathname } from "next/navigation";

const GREETING = /^(good (morning|afternoon|evening)|welcome back)\b/i;

export default function TabTitle({ full, firm }: { full: boolean; firm: string }) {
  const pathname = usePathname();

  useEffect(() => {
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        let page = document.querySelector("main h1")?.textContent?.replace(/\s+/g, " ").trim() ?? "";
        if (!page || GREETING.test(page))
          page = pathname.endsWith("/executive") ? "Executive overview" : "Dashboard";
        const next = full ? `${page} – Full report` : `${page} – ${firm}`;
        if (document.title !== next) document.title = next;
      });
    };
    update();
    // pages fill in after their data loads, and some headings change with tabs / filters;
    // Next.js also puts back its default <title> after navigating, so watch the head too
    const mo = new MutationObserver(update);
    mo.observe(document.body, { subtree: true, childList: true, characterData: true });
    mo.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => {
      mo.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [pathname, full, firm]);

  return null;
}
