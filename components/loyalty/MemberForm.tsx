"use client";

import { useState } from "react";
import type { LoyaltyMember } from "@/lib/erp/loyalty";

export type MemberInput = Pick<
  LoyaltyMember,
  "name" | "phone" | "email" | "birthday" | "anniversary" | "notes" | "optIn"
> & { id?: string };

export const blankMember = (phone = ""): MemberInput => ({
  name: "",
  phone,
  email: "",
  birthday: "",
  anniversary: "",
  notes: "",
  optIn: true,
});

/** client name, contact number, email, birthday and anniversary */
export default function MemberForm({
  initial,
  onSave,
  onCancel,
  error,
  saveLabel = "Save member",
}: {
  initial: MemberInput;
  onSave: (m: MemberInput) => void;
  onCancel?: () => void;
  error?: string | null;
  saveLabel?: string;
}) {
  const [f, setF] = useState<MemberInput>(initial);
  const set = <K extends keyof MemberInput>(k: K, v: MemberInput[K]) => setF((x) => ({ ...x, [k]: v }));
  const today = new Date().toISOString().slice(0, 10);
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(f);
      }}
    >
      <label className="sm:col-span-2">
        <span className="label">Client name *</span>
        <input className="input" autoFocus value={f.name} onChange={(e) => set("name", e.target.value)} />
      </label>
      <label>
        <span className="label">Contact no. *</span>
        <input
          className="input"
          inputMode="tel"
          placeholder="(416) 555-0123"
          value={f.phone}
          onChange={(e) => set("phone", e.target.value)}
        />
      </label>
      <label>
        <span className="label">Email</span>
        <input
          className="input"
          type="email"
          placeholder="name@example.com"
          value={f.email}
          onChange={(e) => set("email", e.target.value)}
        />
      </label>
      <label>
        <span className="label">Birthday</span>
        <input
          className="input"
          type="date"
          max={today}
          value={f.birthday}
          onChange={(e) => set("birthday", e.target.value)}
        />
      </label>
      <label>
        <span className="label">Anniversary</span>
        <input
          className="input"
          type="date"
          max={today}
          value={f.anniversary}
          onChange={(e) => set("anniversary", e.target.value)}
        />
      </label>
      <label className="sm:col-span-2">
        <span className="label">Notes</span>
        <input
          className="input"
          placeholder="Likes, allergies, preferred store…"
          value={f.notes}
          onChange={(e) => set("notes", e.target.value)}
        />
      </label>
      <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
        <input type="checkbox" checked={f.optIn} onChange={(e) => set("optIn", e.target.checked)} />
        Happy to get offers and wishes on WhatsApp and email
      </label>
      {error && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 sm:col-span-2">{error}</p>
      )}
      <div className="flex justify-end gap-2 sm:col-span-2">
        {onCancel && (
          <button type="button" className="btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button className="btn-primary">{saveLabel}</button>
      </div>
    </form>
  );
}
