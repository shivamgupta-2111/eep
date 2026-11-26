"use client";

import { useEffect } from "react";

/** copies each column heading onto its cells, so phone layouts can show "Label: value" */
export default function AutoLabels() {
  useEffect(() => {
    let frame = 0;
    const label = () => {
      frame = 0;
      document.querySelectorAll<HTMLTableElement>("table.rtable").forEach((t) => {
        const heads = [...t.querySelectorAll("thead tr:first-child th")].map((th) =>
          (th.textContent ?? "").trim(),
        );
        if (!heads.length) return;
        t.querySelectorAll<HTMLTableRowElement>("tbody tr").forEach((tr) => {
          [...tr.children].forEach((td, i) => {
            const want = (td as HTMLTableCellElement).colSpan > 1 ? "" : (heads[i] ?? "");
            if ((td as HTMLElement).dataset.label !== want) (td as HTMLElement).dataset.label = want;
          });
        });
      });
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(label);
    };
    label();
    const mo = new MutationObserver(schedule);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return null;
}
