"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ErpAction, ErpData, Role, Section, User } from "./types";
import { buildSeed } from "./seed";
import { ensureLoyalty } from "./erp/loyalty";
import { seedSchemes } from "./erp/schemes";
import { keepDemoFresh } from "./erp/demoTopUp";
import { performAction, pushActivity, submitInDraft } from "./actions";
import { PARTNER_NAMES_KEY, renamePartners } from "./partnerNames";
import { TAX_NAMES_KEY, renameTaxes } from "./taxNames";

const DATA_KEY = "erp-data-v8"; // v8: sales tax, debit instead of UPI (v7: dollars, Canadian stores)
// each browser tab keeps its own login (sessionStorage), so admin, rep and executive
// can be open side by side. The last login per role is remembered for new tabs.
const SESSION_KEY = "erp-session-v1";
const LAST_KEY = "erp-last-login-v1";

type LastLogins = Partial<Record<Role | "last", string>>;
const readLast = (): LastLogins => {
  try {
    return JSON.parse(localStorage.getItem(LAST_KEY) ?? "{}");
  } catch {
    return {};
  }
};
const writeLast = (v: LastLogins) => {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify(v));
  } catch {}
};

interface Store {
  ready: boolean;
  data: ErpData;
  user: User | null;
  update: (fn: (draft: ErpData) => void) => void;
  login: (email: string, password: string) => User | null;
  logout: () => void;
  switchTo: (userId: string) => void;
  remembered: User[];
  resetDemo: () => void;
  logActivity: (e: { section: Section; action: string; itemName: string; delta: number }) => void;
  submit: (a: ErpAction) => { status: "applied" | "pending" | "error"; message: string };
  decide: (approvalId: string, approve: boolean, note?: string) => string | null;
  run: (fn: (draft: ErpData) => string | null | void) => string | null;
}

const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<ErpData>(() => buildSeed());
  const [userId, setUserId] = useState<string | null>(null);

  const [last, setLast] = useState<LastLogins>({});
  const saved = useRef("");

  useEffect(() => {
    try {
      let raw = localStorage.getItem(DATA_KEY);
      // suppliers and customers now have formal company names: rename them once in saved data
      if (raw && !localStorage.getItem(PARTNER_NAMES_KEY)) {
        raw = renamePartners(raw);
        localStorage.setItem(DATA_KEY, raw); // saved straight away, so a second load sees the new names
      }
      localStorage.setItem(PARTNER_NAMES_KEY, "1");
      // tax templates and accounts now say "tax" (no GST / HST): rename them once in saved data
      if (raw && !localStorage.getItem(TAX_NAMES_KEY)) {
        raw = renameTaxes(raw);
        localStorage.setItem(DATA_KEY, raw);
      }
      localStorage.setItem(TAX_NAMES_KEY, "1");
      if (raw) {
        const d: ErpData = JSON.parse(raw);
        // the executive was renamed; fix data saved before that
        for (const u of d.users) if (u.name === "Rajesh Sharma") u.name = "Vikram Mehta";
        if (d.settings.ownerName === "Rajesh Sharma") d.settings.ownerName = "Vikram Mehta";
        // offers came later: give older saved data the starter schemes
        if (!d.erp.records.scheme) seedSchemes(d);
        // demo data: trade the days since it was last opened, so "this month" is never empty
        keepDemoFresh(d);
        ensureLoyalty(d);
        setData(d);
      }
      const remembered = readLast();
      setLast(remembered);
      let id = sessionStorage.getItem(SESSION_KEY);
      if (!id) {
        // a fresh tab: /admin, /rep or /executive picks up the last login for that role
        const seg = window.location.pathname.split("/")[1] as Role | "login" | "";
        id = seg === "login" ? null : ((seg && remembered[seg as Role]) ?? remembered.last ?? null);
        if (id) sessionStorage.setItem(SESSION_KEY, id);
      }
      setUserId(id);
      localStorage.removeItem(SESSION_KEY); // the old shared session
    } catch {
      // storage blocked, just use seed data
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      const raw = JSON.stringify(data);
      if (raw === saved.current) return;
      saved.current = raw;
      localStorage.setItem(DATA_KEY, raw);
    } catch {}
  }, [data, ready]);

  // keep tabs in step: a change saved in one tab shows up in the others
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === DATA_KEY && e.newValue && e.newValue !== saved.current) {
        saved.current = e.newValue;
        try {
          setData(JSON.parse(e.newValue));
        } catch {}
      }
      if (e.key === LAST_KEY) setLast(readLast());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const update = useCallback((fn: (draft: ErpData) => void) => {
    setData((prev) => {
      const next = structuredClone(prev);
      fn(next);
      return next;
    });
  }, []);

  const user = useMemo(
    () => data.users.find((u) => u.id === userId && u.active) ?? null,
    [data.users, userId],
  );

  const login = useCallback(
    (email: string, password: string) => {
      const u = data.users.find(
        (x) => x.email.toLowerCase() === email.trim().toLowerCase() && x.password === password && x.active,
      );
      if (u) {
        setUserId(u.id);
        try {
          sessionStorage.setItem(SESSION_KEY, u.id);
        } catch {}
        const next = { ...readLast(), [u.role]: u.id, last: u.id };
        writeLast(next);
        setLast(next);
      }
      return u ?? null;
    },
    [data.users],
  );

  const logout = useCallback(() => {
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {}
    if (userId) {
      const next = readLast();
      for (const k of Object.keys(next) as (keyof LastLogins)[]) if (next[k] === userId) delete next[k];
      writeLast(next);
      setLast(next);
    }
    setUserId(null);
  }, [userId]);

  /** this tab only: switch to a remembered login without typing the password again */
  const switchTo = useCallback((id: string) => {
    try {
      sessionStorage.setItem(SESSION_KEY, id);
    } catch {}
    setUserId(id);
  }, []);

  const remembered = useMemo(() => {
    const ids = [
      ...new Set((["admin", "rep", "store", "executive"] as Role[]).map((r) => last[r]).filter(Boolean)),
    ];
    return ids.map((id) => data.users.find((u) => u.id === id && u.active)).filter((u): u is User => !!u);
  }, [last, data.users]);

  const resetDemo = useCallback(() => setData(buildSeed()), []);

  const logActivity = useCallback<Store["logActivity"]>(
    (e) => update((d) => pushActivity(d, { ...e, userName: user?.name ?? "System" })),
    [update, user?.name],
  );

  const submit = useCallback<Store["submit"]>(
    (a) => {
      if (!user) return { status: "error", message: "Not signed in" };
      const next = structuredClone(data);
      const r = submitInDraft(next, user, a);
      if (r.status !== "error") setData(next);
      return r;
    },
    [data, user],
  );

  const run = useCallback<Store["run"]>(
    (fn) => {
      const next = structuredClone(data);
      const err = fn(next);
      if (err) return err;
      setData(next);
      return null;
    },
    [data],
  );

  const decide = useCallback<Store["decide"]>(
    (id, approve, note) => {
      const next = structuredClone(data);
      const req = next.approvals.find((r) => r.id === id);
      if (!req || req.status !== "pending") return "Request not found";
      if (approve) {
        const err = performAction(next, req.action, req.requestedBy);
        if (err) return err;
      }
      req.status = approve ? "approved" : "rejected";
      req.decidedBy = user?.name;
      req.decidedAt = new Date().toISOString();
      req.note = note;
      req.seenByRequester = false;
      setData(next);
      return null;
    },
    [data, user?.name],
  );

  return (
    <Ctx.Provider
      value={{
        ready,
        data,
        user,
        update,
        login,
        logout,
        switchTo,
        remembered,
        resetDemo,
        logActivity,
        submit,
        decide,
        run,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore must be used inside <StoreProvider>");
  return s;
}
