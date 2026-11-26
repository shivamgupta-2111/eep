// passes a pre-filled draft from one screen to the "new document" screen
import type { Rec } from "./types";

let pending: { doctype: string; data: Partial<Rec> } | null = null;

export function setDraft(doctype: string, data: Partial<Rec>) {
  pending = { doctype, data };
}

export function takeDraft(doctype: string): Partial<Rec> | null {
  if (!pending || pending.doctype !== doctype) return null;
  const d = pending.data;
  pending = null;
  return d;
}
