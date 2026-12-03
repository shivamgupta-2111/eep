"use client";

import { useEffect, useRef } from "react";

/**
 * Closes a pop-up menu when you click or tap anywhere outside it.
 * Put the returned ref on the element that wraps both the button and the menu,
 * so clicking the button itself still toggles it.
 *
 * (A full-screen invisible layer doesn't work inside the header: its backdrop-blur
 * makes "fixed" children stay inside the header, so clicks on the page never reached it.)
 */
export function useClickAway<T extends HTMLElement = HTMLDivElement>(open: boolean, close: () => void) {
  const ref = useRef<T>(null);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) closeRef.current();
    };
    // the click that opened the menu has already finished, so it won't close it again
    document.addEventListener("pointerdown", down);
    return () => document.removeEventListener("pointerdown", down);
  }, [open]);
  return ref;
}
