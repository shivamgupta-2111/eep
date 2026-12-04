"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useClickAway } from "@/lib/useClickAway";
import {
  Briefcase,
  AppWindow,
  PackagePlus,
  BarChart3,
  Bell,
  BookOpen,
  Boxes,
  CheckSquare,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  FileText,
  Gauge,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Menu,
  MessageSquareText,
  MoreHorizontal,
  PenLine,
  Receipt,
  ScanLine,
  Settings,
  ShieldCheck,
  ShoppingBasket,
  ShoppingCart,
  Store,
  Truck,
  Users,
  Wallet,
  Warehouse,
  Wheat,
  X,
  Printer,
  Gift,
  TrendingUp,
  Sun,
  Moon,
  CreditCard,
  Hourglass,
  Search,
  Plus,
  ArrowRight,
  Inbox,
} from "lucide-react";
import { salesDrop } from "@/lib/erp/trends";
import { poOverdue } from "@/lib/perf";
import { WORKSPACES, workspaceGroups } from "@/lib/erp/workspaces";
import { todoItems } from "@/lib/erp/todo";
import { EXECUTIVE_LINKS, MODULES, visibleGroups, type ModGroup } from "@/lib/erp/modules";
import { useStore } from "@/lib/store";
import { modalOpen } from "@/components/ui";
import { FullViewContext, isFullUrl } from "@/components/FullView";
import ScrollStrip from "@/components/ScrollStrip";
import { isOpen, storeOfUser, storeSummary, transfers } from "@/lib/erp/stores";
import { reorderRows } from "@/lib/erp/reorder";
import type { Role } from "@/lib/types";
import type { Section } from "@/lib/types";
import { SECTION_META, daysUntil, fmtMoney, isLow } from "@/lib/utils";
import { DOCTYPES } from "@/lib/erp/doctypes";
import { creditRows } from "@/lib/erp/credit";
import { celebrations } from "@/lib/erp/loyalty";
import CommandPalette, { rememberVisit, type Jump } from "@/components/CommandPalette";
import AiAssistant from "@/components/AiAssistant";
import BrandIcon from "@/components/BrandIcon";
import TabTitle from "@/components/TabTitle";

const SECTION_ICON: Record<Section, React.ElementType> = {
  grocery: ShoppingBasket,
  "bright-idea": Lightbulb,
  "raw-material": Wheat,
};

const SECTION_LINKS: Record<Section, { label: string; href: string }[]> = {
  grocery: [
    { label: "Overview & graphs", href: "overview" },
    { label: "Inventory (shelf, expiry, to order, backlog…)", href: "inventory" },
  ],
  "bright-idea": [
    { label: "Products", href: "" },
    { label: "Low quantity alerts", href: "?filter=low" },
  ],
  "raw-material": [
    { label: "Overview & graphs", href: "overview" },
    { label: "Import (arrivals)", href: "import" },
    { label: "Export (shipments)", href: "export" },
  ],
};

export function useAlerts() {
  const { data, user } = useStore();
  return useMemo(() => {
    if (user?.role === "store") {
      const st = storeOfUser(data, user);
      const out: { text: string; href: string; tone: "danger" | "warn" }[] = [];
      if (!st) return out;
      const s = storeSummary(data, st);
      if (s.inTransit.length)
        out.push({
          text: `${s.inTransit.length} delivery${s.inTransit.length > 1 ? "ies are" : " is"} on the way. Receive it when it arrives`,
          href: "stores/transfers",
          tone: "warn",
        });
      if (s.low)
        out.push({ text: `${s.low} items running low in the store`, href: `stores/${st.id}`, tone: "warn" });
      return out;
    }
    const warn = data.settings.expiryWarningDays;
    const allowed = new Set(user?.sections ?? []);
    const list: { text: string; href: string; tone: "danger" | "warn" }[] = [];
    if (allowed.has("grocery")) {
      const low = data.grocery.filter(isLow).length;
      const expired = data.grocery.filter((g) => daysUntil(g.expiryDate) < 0).length;
      const soon = data.grocery.filter((g) => {
        const d = daysUntil(g.expiryDate);
        return d >= 0 && d <= warn;
      }).length;
      const susp = data.activity.filter((a) => a.suspicious && !a.reviewed).length;
      if (expired)
        list.push({
          text: `${expired} grocery items have expired`,
          href: "warehouse/grocery/expiry",
          tone: "danger",
        });
      if (susp && user?.role === "admin")
        list.push({
          text: `${susp} suspicious activities to review`,
          href: "warehouse/grocery/suspicious",
          tone: "danger",
        });
      if (low)
        list.push({
          text: `${low} grocery items need re-ordering`,
          href: "warehouse/grocery/to-order",
          tone: "warn",
        });
      if (soon)
        list.push({
          text: `${soon} grocery items expire within ${warn} days`,
          href: "warehouse/grocery/expiry",
          tone: "warn",
        });
    }
    const me = user?.name ?? "";
    const urgentNotes = data.handover.filter(
      (n) => n.priority === "urgent" && n.author !== me && !n.acknowledgedBy.includes(me),
    ).length;
    if (urgentNotes)
      list.unshift({
        text: `${urgentNotes} urgent handover note${urgentNotes > 1 ? "s" : ""}`,
        href: "handover",
        tone: "danger",
      });
    if (user?.role === "admin" || user?.role === "executive") {
      const drop = salesDrop(data);
      if (drop)
        list.unshift({
          text: `Sales down ${Math.abs(drop.sales.change ?? 0)}%: ${fmtMoney(drop.sales.cur)} vs ${fmtMoney(drop.sales.prev)} in ${drop.range.vs}`,
          href: "trends",
          tone: "danger",
        });
    }
    if (user?.role === "admin") {
      const over = creditRows(data).filter((r) => r.status === "Over limit");
      if (over.length)
        list.push({
          text: `${over.length} customer${over.length > 1 ? "s are" : " is"} over the credit limit${over.length <= 2 ? `: ${over.map((r) => r.name).join(", ")}` : ""}`,
          href: "credit",
          tone: "warn",
        });
      const rr = reorderRows(data);
      const outRows = rr.filter((r) => r.status === "Out");
      const out = outRows.length;
      const short = rr.filter((r) => r.status === "Short for stores").length;
      const lowCount = rr.filter((r) => r.status === "Low").length;
      const coming = rr.filter((r) => r.empty && r.status === "On order");
      if (coming.length)
        list.push({
          text:
            (coming.length <= 2 ? coming.map((r) => r.name).join(", ") : `${coming.length} items`) +
            " ran out. Already on order, check the purchase order",
          href: "purchase-orders",
          tone: "warn",
        });
      if (lowCount)
        list.push({
          text: `${lowCount} item${lowCount > 1 ? "s are" : " is"} running low. Buy stock`,
          href: "reorder",
          tone: "warn",
        });
      if (out || short)
        list.unshift({
          text:
            [
              out &&
                (out <= 3
                  ? outRows.map((r) => r.name).join(", ") + " out of stock"
                  : outRows
                      .slice(0, 2)
                      .map((r) => r.name)
                      .join(", ") + ` and ${out - 2} more out of stock`),
              short && `${short} short for store requests`,
            ]
              .filter(Boolean)
              .join(", ") + ". Buy from suppliers",
          href: out
            ? "reorder?items=" +
              outRows.map((r) => `${r.code}:${r.suggest || r.reorderLevel * 2 || 1}`).join(",")
            : "reorder",
          tone: "danger",
        });
      const pend = data.approvals.filter((a) => a.status === "pending").length;
      if (pend)
        list.unshift({
          text: `${pend} request${pend > 1 ? "s" : ""} waiting for your approval`,
          href: "approvals",
          tone: "danger",
        });
      const late = data.purchaseOrders.filter(poOverdue).length;
      if (late)
        list.push({
          text: `${late} purchase order${late > 1 ? "s are" : " is"} overdue`,
          href: "purchase-orders",
          tone: "warn",
        });
    } else {
      const decided = data.approvals.filter((a) => a.requestedBy === me && !a.seenByRequester).length;
      if (decided)
        list.unshift({
          text: `${decided} of your requests ${decided > 1 ? "were" : "was"} decided`,
          href: "quick",
          tone: "warn",
        });
    }
    if (allowed.has("bright-idea")) {
      const low = data.bright.filter((b) => b.quantity < b.minQuantity).length;
      if (low)
        list.push({
          text: `${low} Bright Idea products are low in quantity`,
          href: "warehouse/bright-idea?filter=low",
          tone: "warn",
        });
    }
    return list;
  }, [data, user]);
}

function WarehouseFlyout({
  portal,
  sections,
  onNavigate,
}: {
  portal: string;
  sections: Section[];
  onNavigate: () => void;
}) {
  const { data } = useStore();
  const stat: Record<Section, string> = {
    grocery: `${data.grocery.length} items · ${data.grocery.filter(isLow).length} low`,
    "bright-idea": `${data.bright.length} products · ${data.bright.filter((b) => b.quantity < b.minQuantity).length} alerts`,
    "raw-material": `${data.imports.length} imports · ${data.exports.length} exports`,
  };
  return (
    <div className="flyout-panel w-[min(92vw,640px)] rounded-2xl border border-slate-200 bg-white p-3 text-slate-900 shadow-2xl">
      <div className="flex items-center justify-between px-2 pb-2 pt-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Warehouse</p>
        <Link
          href={`/${portal}/warehouse`}
          onClick={onNavigate}
          className="text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          View all →
        </Link>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        {sections.map((s) => {
          const m = SECTION_META[s];
          const Icon = SECTION_ICON[s];
          const base = `/${portal}/warehouse/${m.href}`;
          return (
            <div
              key={s}
              className="group rounded-xl border border-slate-100 p-3 transition hover:border-slate-200 hover:bg-slate-50"
            >
              <Link href={base} onClick={onNavigate} className="block">
                <span className="mb-2 inline-flex rounded-lg p-2 text-white" style={{ background: m.color }}>
                  <Icon size={18} />
                </span>
                <p className="font-semibold">{m.label}</p>
                <p className="mt-0.5 text-xs text-slate-500">{stat[s]}</p>
              </Link>
              <ul className="mt-2 space-y-0.5 border-t border-slate-100 pt-2">
                {SECTION_LINKS[s].map((l) => (
                  <li key={l.label}>
                    <Link
                      href={l.href.startsWith("?") || l.href === "" ? base + l.href : `${base}/${l.href}`}
                      onClick={onNavigate}
                      className="block rounded px-1.5 py-1 text-xs text-slate-600 hover:bg-white hover:text-slate-900"
                    >
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MenuFlyout({
  title,
  groups,
  portal,
  onNavigate,
  home,
}: {
  title: string;
  groups: ModGroup[];
  portal: string;
  onNavigate: () => void;
  home?: string;
}) {
  return (
    <div
      className="flyout-panel rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-2xl"
      style={{
        width: `min(calc(100vw - 280px), ${Math.max(1, groups.length) * 215 + 40}px)`,
        maxHeight: "calc(100vh - 24px)",
        overflowY: "auto",
      }}
    >
      <div className="flex items-center justify-between px-1 pb-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{title}</p>
        {home && (
          <Link
            href={`/${portal}/${home}`}
            onClick={onNavigate}
            className="text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            Dashboard →
          </Link>
        )}
      </div>
      <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(175px, 1fr))" }}>
        {groups.map((g) => (
          <div key={g.title}>
            {groups.length > 1 && (
              <p className="mb-1.5 px-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {g.title}
              </p>
            )}
            <ul className="space-y-0.5">
              {g.links.map((l) => {
                const dt = l.kind === "doc" ? DOCTYPES[l.href.replace("app/", "")] : undefined;
                const canNew = dt?.edit.includes(portal as Role);
                return (
                  <li key={l.href} className="group/item flex items-center rounded-md hover:bg-slate-100">
                    <Link
                      href={`/${portal}/${l.href}`}
                      onClick={onNavigate}
                      className="min-w-0 flex-1 px-1.5 py-1 text-[13px] text-slate-700 group-hover/item:text-slate-900"
                    >
                      <span className="block truncate">{l.label}</span>
                      {l.tabs && (
                        // what's inside, so one entry can stand for several screens
                        <span className="block truncate text-[11px] leading-4 text-slate-400">
                          {l.tabs.map((t) => t.label).join(" · ")}
                        </span>
                      )}
                    </Link>
                    {canNew && (
                      // straight to a new one: no list in between
                      <Link
                        href={`/${portal}/${l.href}/new`}
                        onClick={onNavigate}
                        title={`New ${dt!.label}`}
                        aria-label={`New ${dt!.label}`}
                        className="mr-1 grid h-5 w-5 place-items-center rounded text-slate-400 opacity-0 transition hover:bg-violet-500 hover:text-white group-hover/item:opacity-100"
                      >
                        <Plus size={13} />
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

type NavItem = {
  label: string;
  href: string;
  icon: React.ElementType;
  menu?: "warehouse" | ModGroup[];
  badge?: number;
};

/** warehouse section pages and their tabs, for search and breadcrumbs */
const WAREHOUSE_TABS: Record<Section, [string, string][]> = {
  grocery: [
    ["", "Overview"],
    ["inventory", "Inventory"],
    ["shelf", "Inventory · On the shelf"],
    ["expiry", "Inventory · Expiring"],
    ["to-order", "Inventory · To order"],
    ["backlog", "Inventory · Backlog"],
    ["suspicious", "Inventory · Suspicious activity"],
  ],
  "bright-idea": [["", "Products"]],
  "raw-material": [
    ["", "Overview"],
    ["import", "Import"],
    ["export", "Export"],
  ],
};

const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-");

const ROLE_LABEL = { admin: "Admin", rep: "Rep", executive: "Executive", store: "Store" } as const;

export default function Shell({ portal, children }: { portal: Role; children: React.ReactNode }) {
  const { data, user, logout } = useStore();
  const pathname = usePathname();
  const [palette, setPalette] = useState(false);
  const fullView = useMemo(() => isFullUrl(), [pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  // (8, 10) display: light / dark theme and comfortable / compact rows, remembered on this computer
  const [display, setDisplay] = useState<{ theme: "light" | "dark"; density: "comfortable" | "compact" }>({
    theme: "light",
    density: "comfortable",
  });
  const [displayOpen, setDisplayOpen] = useState(false);
  useEffect(() => {
    try {
      const d = JSON.parse(localStorage.getItem("erp-display-v1") ?? "{}");
      setDisplay({
        theme: d.theme === "dark" ? "dark" : "light",
        density: d.density === "compact" ? "compact" : "comfortable",
      });
    } catch {}
  }, []);
  const setDisp = (patch: Partial<typeof display>) =>
    setDisplay((cur) => {
      const next = { ...cur, ...patch };
      const c = document.documentElement.classList;
      c.toggle("dark", next.theme === "dark");
      c.toggle("density-compact", next.density === "compact");
      try {
        localStorage.setItem("erp-display-v1", JSON.stringify(next));
      } catch {}
      return next;
    });
  const [newOpen, setNewOpen] = useState(false);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((v) => !v);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  useEffect(() => {
    rememberVisit(pathname);
    setNewOpen(false);
  }, [pathname]);
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  // folded sidebar (icons only) on big screens; remembered on this computer
  const [mini, setMini] = useState(false);
  const [tip, setTip] = useState<{ label: string; top: number } | null>(null);
  useEffect(() => {
    try {
      setMini(localStorage.getItem("erp-sidebar-mini") === "1");
    } catch {}
  }, []);
  const toggleMini = () =>
    setMini((m) => {
      try {
        localStorage.setItem("erp-sidebar-mini", m ? "0" : "1");
      } catch {}
      setTip(null);
      setFly(null);
      return !m;
    });
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b" && window.innerWidth >= 1024) {
        e.preventDefault();
        toggleMini();
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  const [fly, setFly] = useState<string | null>(null);
  const [bellOpen, setBellOpen] = useState(false);
  // header menus close when you click anywhere else
  const newRef = useClickAway(newOpen, () => setNewOpen(false));
  const displayRef = useClickAway(displayOpen, () => setDisplayOpen(false));
  const bellRef = useClickAway(bellOpen, () => setBellOpen(false));
  const [flyTop, setFlyTop] = useState(120);
  const [flyAnchor, setFlyAnchor] = useState(120);
  const flyRef = useRef<HTMLDivElement>(null);
  // open the flyout level with the item; only move it up if it would run off the bottom
  useLayoutEffect(() => {
    const h = flyRef.current?.offsetHeight ?? 0;
    setFlyTop(Math.max(8, Math.min(flyAnchor - 12, window.innerHeight - h - 8)));
  }, [fly, flyAnchor]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alerts = useAlerts();

  useEffect(() => {
    setMobileOpen(false);
    setFly(null);
    setBellOpen(false);
  }, [pathname]);

  // Esc closes whatever is popped open: alerts, the mobile menu, a sub-menu
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || modalOpen()) return;
      setBellOpen(false);
      setMobileOpen(false);
      setFly(null);
      setNewOpen(false);
      setDisplayOpen(false);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  if (!user) return null;
  const role = user.role;
  const sections = user.sections;
  const isAdmin = role === "admin";
  const isRep = role === "rep";
  const base = `/${portal}`;

  const pendingApprovals = data.approvals.filter((a) => a.status === "pending").length;
  const unreadNotes = data.handover.filter(
    (n) => n.author !== user.name && !n.acknowledgedBy.includes(user.name),
  ).length;
  const myOpenTasks = data.tasks.filter(
    (t) => !t.done && t.createdBy !== "System" && (t.assignedTo === user.name || t.assignedTo === null),
  ).length;

  const MOD_ICON: Record<string, React.ElementType> = {
    accounting: BookOpen,
    stock: Boxes,
    buying: ShoppingCart,
    selling: Receipt,
  };
  const moduleItems: NavItem[] = MODULES.map((m) => ({
    label: m.label,
    href: `${base}/m/${m.key}`,
    icon: MOD_ICON[m.key],
    menu: visibleGroups(m, role),
  })).filter((x) => (x.menu as ModGroup[]).length);

  const myStore = role === "store" ? storeOfUser(data, user) : undefined;
  const incoming = myStore ? storeSummary(data, myStore).inTransit.length : 0;
  const openTransfers = transfers(data).filter(isOpen).length;
  const overLimit = isAdmin ? creditRows(data).filter((r) => r.status === "Over limit").length : 0;
  const mustBuy = isAdmin
    ? reorderRows(data).filter((r) => r.status === "Out" || r.status === "Short for stores").length
    : 0;
  const todoCount = isAdmin ? todoItems(data).length : 0;
  // birthdays and anniversaries today that haven't been wished yet
  const wishesToday = role === "executive" ? 0 : celebrations(data, 0).filter((c) => !c.wished).length;
  const WS_ICON: Record<string, React.ElementType> = {
    sell: Receipt,
    buy: ShoppingCart,
    stock: Boxes,
    money: Wallet,
    team: Users,
  };
  const groups: { title?: string; items: NavItem[] }[] =
    role === "store"
      ? [
          { items: [{ label: "Dashboard", href: base, icon: LayoutDashboard }] },
          {
            title: "Selling",
            items: [
              { label: "Point of Sale", href: `${base}/pos`, icon: Store },
              { label: "Sales & bills", href: `${base}/stores/${myStore?.id ?? ""}/sales`, icon: Receipt },
              { label: "Loyalty", href: `${base}/loyalty`, icon: Gift, badge: wishesToday },
            ],
          },
          {
            title: "Buying",
            items: [
              { label: "Request stock", href: `${base}/stores/new`, icon: PackagePlus },
              { label: "Deliveries", href: `${base}/stores/transfers`, icon: Truck, badge: incoming },
            ],
          },
          {
            title: "Stock",
            items: [
              { label: "Store stock", href: `${base}/stores/${myStore?.id ?? ""}/stock`, icon: Boxes },
              {
                label: "Stock count",
                href: `${base}/stores/${myStore?.id ?? ""}/count`,
                icon: ClipboardCheck,
              },
            ],
          },
          {
            title: "Accounting",
            items: [
              {
                label: "Cash, expenses & P&L",
                href: `${base}/stores/${myStore?.id ?? ""}/accounts`,
                icon: BookOpen,
              },
            ],
          },
        ]
      : role === "executive"
        ? [
            { items: [{ label: "Dashboard", href: base, icon: LayoutDashboard }] },
            {
              title: "Cash",
              items: [{ label: "Cash flow forecast", href: `${base}/cash-forecast`, icon: Wallet }],
            },
            {
              title: "Stores",
              items: [{ label: "Stores & deliveries", href: `${base}/stores`, icon: Truck }],
            },
            {
              title: "Sales",
              items: [
                { label: "Sales trends", href: `${base}/trends`, icon: TrendingUp },
                { label: "Credit control", href: `${base}/credit`, icon: CreditCard },
                { label: "Loyalty", href: `${base}/loyalty`, icon: Gift },
                { label: "Stock ageing", href: `${base}/stock-ageing`, icon: Hourglass },
              ],
            },
            {
              title: "Reports",
              items: EXECUTIVE_LINKS.map((g, i) => ({
                label: g.title,
                href: `${base}/${g.links[0].href}`,
                icon: [Wallet, BarChart3, Boxes][i] ?? FileText,
                menu: [g],
              })),
            },
          ]
        : isAdmin
          ? [
              {
                items: [
                  { label: "Dashboard", href: base, icon: LayoutDashboard },
                  { label: "Action Centre", href: `${base}/todo`, icon: Inbox, badge: todoCount },
                  { label: "Warehouse", href: `${base}/warehouse`, icon: Warehouse, menu: "warehouse" },
                ],
              },
              {
                title: "Executive",
                items: [
                  { label: "Executive overview", href: `${base}/executive`, icon: Briefcase },
                  { label: "Cash flow forecast", href: `${base}/cash-forecast`, icon: Wallet },
                  { label: "Sales trends", href: `${base}/trends`, icon: TrendingUp },
                  ...EXECUTIVE_LINKS.map((g, i) => ({
                    label: g.title,
                    href: `${base}/${g.links[0].href}`,
                    icon: [Wallet, BarChart3, Boxes][i] ?? FileText,
                    menu: [g],
                  })),
                ],
              },
              { title: "ERP", items: moduleItems },
              {
                title: "Operations",
                items: [
                  { label: "Credit control", href: `${base}/credit`, icon: CreditCard, badge: overLimit },
                  { label: "Stock ageing", href: `${base}/stock-ageing`, icon: Hourglass },
                  { label: "Stores & dispatch", href: `${base}/stores`, icon: Truck, badge: openTransfers },
                  { label: "Buy stock", href: `${base}/reorder`, icon: ShoppingCart, badge: mustBuy },
                  { label: "Point of Sale", href: `${base}/pos`, icon: Store },
                  { label: "Loyalty", href: `${base}/loyalty`, icon: Gift, badge: wishesToday },
                  {
                    label: "Approvals",
                    href: `${base}/approvals`,
                    icon: ShieldCheck,
                    badge: pendingApprovals,
                  },
                  { label: "Stock counts", href: `${base}/count`, icon: ClipboardCheck },
                  { label: "Scan & labels", href: `${base}/labels`, icon: ScanLine },
                ],
              },
              {
                title: "Team",
                items: [
                  { label: "Rep performance", href: `${base}/performance`, icon: Gauge },
                  { label: "Daily tasks", href: `${base}/tasks`, icon: CheckSquare },
                  {
                    label: "Shift handover",
                    href: `${base}/handover`,
                    icon: MessageSquareText,
                    badge: unreadNotes,
                  },
                ],
              },
            ]
          : [
              {
                items: [
                  { label: "Dashboard", href: base, icon: LayoutDashboard },
                  { label: "My tasks", href: `${base}/tasks`, icon: CheckSquare, badge: myOpenTasks },
                ],
              },
              {
                title: "On the floor",
                items: [
                  { label: "Store dispatch", href: `${base}/stores`, icon: Truck },
                  { label: "Point of Sale", href: `${base}/pos`, icon: Store },
                  { label: "Loyalty", href: `${base}/loyalty`, icon: Gift, badge: wishesToday },
                  { label: "Scan", href: `${base}/scan`, icon: ScanLine },
                  { label: "Quick entry", href: `${base}/quick`, icon: PenLine },
                  { label: "Stock count", href: `${base}/count`, icon: ClipboardCheck },
                  { label: "Warehouse", href: `${base}/warehouse`, icon: Warehouse, menu: "warehouse" },
                ],
              },
              { title: "ERP", items: moduleItems },
              {
                title: "Me & team",
                items: [
                  {
                    label: "Shift handover",
                    href: `${base}/handover`,
                    icon: MessageSquareText,
                    badge: unreadNotes,
                  },
                  { label: "My performance", href: `${base}/performance`, icon: Gauge },
                  { label: "Reports", href: `${base}/reports`, icon: FileText },
                ],
              },
            ];

  // every page in the menu, flattened, for Ctrl+K and the breadcrumbs
  const jumps: Jump[] = [];
  const hubs: { label: string; tabs: { label: string; href: string }[] }[] = [];
  for (const g of groups)
    for (const n of g.items) {
      if (n.menu === "warehouse") {
        jumps.push({
          label: n.label,
          href: n.href,
          group: g.title ?? "Home",
          kind: "page",
          trail: [{ label: n.label, href: n.href }],
        });
        for (const sec of sections) {
          const secHref = `${base}/warehouse/${SECTION_META[sec].href}`;
          for (const [tab, tl] of WAREHOUSE_TABS[sec])
            jumps.push({
              label: tab ? `${SECTION_META[sec].label} · ${tl}` : SECTION_META[sec].label,
              href: `${secHref}${tab ? "/" + tab : ""}`,
              group: "Warehouse",
              kind: "page",
              trail: [
                { label: "Warehouse", href: n.href },
                { label: SECTION_META[sec].label, href: secHref },
                ...(tab ? [{ label: tl, href: `${secHref}/${tab}` }] : []),
              ],
            });
        }
      } else if (Array.isArray(n.menu)) {
        jumps.push({
          label: n.label,
          href: n.href,
          group: g.title ?? "Home",
          kind: "page",
          hint: `${n.label} overview`,
          trail: [{ label: n.label, href: n.href }],
        });
        if (n.href === `${base}/w/stock`)
          for (const sec of sections) {
            const secHref = `${base}/warehouse/${SECTION_META[sec].href}`;
            for (const [tab, tl] of WAREHOUSE_TABS[sec])
              if (tab)
                jumps.push({
                  label: `${SECTION_META[sec].label} · ${tl}`,
                  href: `${secHref}/${tab}`,
                  group: "Stock › Warehouse",
                  kind: "page",
                  trail: [
                    { label: "Stock", href: n.href },
                    { label: "Warehouse", href: `${n.href}#warehouse` },
                    { label: SECTION_META[sec].label, href: secHref },
                    { label: tl, href: `${secHref}/${tab}` },
                  ],
                });
          }
        for (const mg of n.menu) {
          // executive report groups live on the dashboard; module groups on the module page
          const exec = role === "executive";
          const execGroup = EXECUTIVE_LINKS.includes(mg);
          const groupCrumb = {
            label: mg.title,
            href: exec
              ? `${base}#${slug(mg.title)}`
              : execGroup
                ? `${base}/executive#${slug(mg.title)}`
                : `${n.href}#${slug(mg.title)}`,
          };
          const head = exec || execGroup ? [groupCrumb] : [{ label: n.label, href: n.href }, groupCrumb];
          for (const l of mg.links) {
            if (l.tabs) {
              const hubTabs = l.tabs.map((t) => ({ label: t.label, href: `${base}/${t.href}` }));
              hubs.push({ label: l.label, tabs: hubTabs });
              for (const t of l.tabs)
                jumps.push({
                  label: t.label,
                  href: `${base}/${t.href}`,
                  group: `${n.label} › ${l.label}`,
                  kind: "page",
                  trail: [
                    ...head,
                    { label: l.label, href: `${base}/${l.href}` },
                    { label: t.label, href: `${base}/${t.href}` },
                  ],
                });
            } else
              jumps.push({
                label: l.label,
                href: `${base}/${l.href}`,
                group: `${n.label} › ${mg.title}`,
                kind: "page",
                trail: [...head, { label: l.label, href: `${base}/${l.href}` }],
              });
          }
        }
      } else
        jumps.push({
          label: n.label,
          href: n.href,
          group: g.title ?? "Home",
          kind: "page",
          trail: [{ label: n.label, href: n.href }],
        });
    }

  // one-click "new" for everything this person may create
  const quick: Jump[] = [];
  if (role !== "executive") {
    if (isAdmin) {
      quick.push(
        { label: "Send stock to a store", href: `${base}/stores/new`, group: "Stores", kind: "action" },
        {
          label: "New purchase order",
          href: `${base}/purchase-orders?new=1`,
          group: "Buying",
          kind: "new",
          keywords: "po",
        },
        { label: "Buy stock (what's running out)", href: `${base}/reorder`, group: "Buying", kind: "action" },
      );
    }
    if (role === "store")
      quick.push({ label: "Request stock", href: `${base}/stores/new`, group: "Buying", kind: "action" });
    quick.push({
      label: "Open the POS",
      href: `${base}/pos`,
      group: "Selling",
      kind: "action",
      keywords: "bill billing counter",
    });
    for (const dt of Object.values(DOCTYPES))
      if (dt.edit.includes(role) && role !== "store")
        quick.push({
          label: `New ${dt.label}`,
          href: `${base}/app/${dt.key}/new`,
          group: dt.module,
          kind: "new",
          keywords: dt.prefix ?? "",
        });
  }

  // breadcrumbs: the menu page this screen belongs to
  const here = [...jumps]
    .filter((j) => j.href !== base && (pathname === j.href || pathname.startsWith(j.href + "/")))
    .sort((a, b) => b.href.length - a.href.length)[0];
  // each crumb is a link: module → its group on the module page → hub → this page
  const crumbs: { label: string; href?: string }[] = here
    ? (here.trail ?? [
        ...(here.group !== "Home" ? [{ label: here.group }] : []),
        { label: here.label.split(" · ").pop()!, href: here.href },
      ])
    : pathname === base
      ? [{ label: "Dashboard" }]
      : [];
  const deeper = here && pathname !== here.href;
  // the related screens of this page's hub, shown as tabs across the top
  const hubHere = hubs.find((h) => h.tabs.some((t) => t.href === pathname));

  // bottom tabs on mobile (reps and store managers)
  const hasBottom = isRep || role === "store";
  const bottom: NavItem[] =
    role === "store"
      ? [
          { label: "Home", href: base, icon: LayoutDashboard },
          { label: "POS", href: `${base}/pos`, icon: Store },
          { label: "Request", href: `${base}/stores/new`, icon: PackagePlus },
          { label: "Deliveries", href: `${base}/stores/transfers`, icon: Truck, badge: incoming },
          { label: "Stock", href: `${base}/stores/${myStore?.id ?? ""}/stock`, icon: Boxes },
        ]
      : [
          { label: "Tasks", href: `${base}/tasks`, icon: CheckSquare, badge: myOpenTasks },
          { label: "POS", href: `${base}/pos`, icon: Store },
          { label: "Scan", href: `${base}/scan`, icon: ScanLine },
          { label: "Entry", href: `${base}/quick`, icon: PenLine },
          { label: "Count", href: `${base}/count`, icon: ClipboardCheck },
        ];

  const open = (label: string) => {
    if (timer.current) clearTimeout(timer.current);
    setFly(label);
  };
  const close = () => {
    timer.current = setTimeout(() => setFly(null), 160);
  };
  const matches = (n: NavItem) => {
    if (n.href === base) return pathname === base;
    if (pathname.startsWith(n.href)) return true;
    if (Array.isArray(n.menu))
      return n.menu.some((g) =>
        g.links.some((l) => (l.tabs ?? [l]).some((t) => pathname.startsWith(`${base}/${t.href}`))),
      );
    return false;
  };
  // one highlighted item: a report in both the Executive menu and an ERP module lights up the module
  const isExecItem = (n: NavItem) => Array.isArray(n.menu) && n.menu.some((g) => EXECUTIVE_LINKS.includes(g));
  const allItems = groups.flatMap((g) => g.items);
  const activeItem =
    role === "executive"
      ? allItems.find(matches)
      : (allItems.find((n) => !isExecItem(n) && matches(n)) ?? allItems.find(matches));
  const isActive = (n: NavItem) => n === activeItem;

  // the name that pops out beside an icon when the sidebar is folded
  const showTip = (label: string, el: HTMLElement) =>
    setTip({ label, top: el.getBoundingClientRect().top + el.offsetHeight / 2 });

  const renderSidebar = (mini: boolean) => (
    <nav className="flex h-full flex-col">
      <div
        className={`flex items-center gap-2.5 py-4 ${mini ? "justify-center px-2" : "pl-5 pr-10 lg:pr-5"}`}
      >
        <span className="soft-logo grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white">
          <BrandIcon size={18} />
        </span>
        {!mini && (
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{data.settings.firmName}</p>
            <p className="text-xs text-slate-400">{ROLE_LABEL[role]} portal</p>
          </div>
        )}
      </div>
      <div
        className={`sidebar-scroll flex-1 overflow-y-auto pb-4 ${mini ? "space-y-2 px-2" : "space-y-3 pl-3 pr-2"}`}
        onScroll={() => setTip(null)}
      >
        {groups.map((g, gi) => (
          <ul key={gi} className="space-y-0.5">
            {g.title &&
              (mini ? (
                gi > 0 && <li aria-hidden className="mx-3 mb-2 border-t border-white/10" />
              ) : (
                <li className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {g.title}
                </li>
              ))}
            {g.items.map((n) => {
              const Icon = n.icon;
              const cls = `relative flex w-full items-center rounded-lg text-sm font-medium outline-none transition focus-visible:ring-2 focus-visible:ring-white/40 ${
                mini ? "h-10 justify-center" : "gap-3 px-3 py-[7px]"
              } ${
                isActive(n)
                  ? "bg-gradient-to-r from-white/15 to-white/5 text-white shadow-inner shadow-white/5"
                  : "text-slate-300 hover:bg-white/5 hover:text-white"
              }`;
              const dot = !!n.badge && mini && (
                <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-ink-900" />
              );
              if (n.menu) {
                const on = fly === n.label;
                return (
                  <li
                    key={n.label}
                    className="relative"
                    onMouseEnter={(e) => {
                      setFlyAnchor(e.currentTarget.getBoundingClientRect().top);
                      open(n.label);
                    }}
                    onMouseLeave={close}
                  >
                    <button
                      className={cls}
                      onClick={() =>
                        window.innerWidth >= 1024 ? router.push(n.href) : setFly(on ? null : n.label)
                      }
                      aria-expanded={on}
                      aria-label={n.label}
                    >
                      <Icon size={18} />
                      {!mini && n.label}
                      {!mini && (
                        <ChevronRight
                          size={16}
                          className={`ml-auto transition ${on ? "rotate-90 lg:rotate-0" : ""}`}
                        />
                      )}
                    </button>
                    {on && (
                      <div
                        className={`fixed z-50 hidden pl-3 lg:block ${mini ? "left-[76px]" : "left-64"}`}
                        ref={flyRef}
                        style={{ top: flyTop }}
                        onMouseEnter={() => open(n.label)}
                        onMouseLeave={close}
                      >
                        {n.menu === "warehouse" ? (
                          <WarehouseFlyout
                            portal={portal}
                            sections={sections}
                            onNavigate={() => setFly(null)}
                          />
                        ) : (
                          <MenuFlyout
                            title={n.label}
                            groups={n.menu}
                            portal={portal}
                            onNavigate={() => setFly(null)}
                            home={n.href.startsWith(`${base}/m/`) ? n.href.slice(base.length + 1) : undefined}
                          />
                        )}
                      </div>
                    )}
                    {on && !mini && (
                      <ul className="mt-1 space-y-0.5 pl-9 lg:hidden">
                        {n.menu === "warehouse"
                          ? sections.map((s) => (
                              <li key={s}>
                                <Link
                                  href={`${base}/warehouse/${SECTION_META[s].href}`}
                                  className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-slate-300 hover:text-white"
                                >
                                  <span
                                    className="h-2 w-2 rounded-full"
                                    style={{ background: SECTION_META[s].color }}
                                  />
                                  {SECTION_META[s].label}
                                </Link>
                              </li>
                            ))
                          : [
                              ...(n.href.startsWith(`${base}/m/`)
                                ? [{ label: "Dashboard", href: n.href.slice(base.length + 1) }]
                                : []),
                              ...n.menu.flatMap((g) => g.links),
                            ]
                              .filter((l, i, all) => all.findIndex((x) => x.href === l.href) === i)
                              .map((l) => (
                                <li key={l.href}>
                                  <Link
                                    href={`${base}/${l.href}`}
                                    className="block rounded-md px-2 py-1.5 text-sm text-slate-300 hover:text-white"
                                  >
                                    {l.label}
                                  </Link>
                                </li>
                              ))}
                      </ul>
                    )}
                  </li>
                );
              }
              return (
                <li
                  key={n.label}
                  onMouseEnter={
                    mini
                      ? (e) => showTip(n.label + (n.badge ? ` (${n.badge})` : ""), e.currentTarget)
                      : undefined
                  }
                  onMouseLeave={mini ? () => setTip(null) : undefined}
                >
                  <Link href={n.href} className={cls} aria-label={n.label}>
                    <Icon size={18} />
                    {dot}
                    {!mini && n.label}
                    {!!n.badge && !mini && (
                      <span className="ml-auto rounded-full bg-red-600 px-1.5 text-[11px] font-semibold text-white">
                        {n.badge}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        ))}
      </div>
      <div className="border-t border-white/10 p-3">
        <div className={`flex items-center rounded-lg py-2 ${mini ? "flex-col gap-2 px-0" : "gap-3 px-2"}`}>
          <span className="grid h-8 w-8 place-items-center rounded-full bg-white/15 text-xs font-semibold">
            {user.name
              .split(" ")
              .map((p) => p[0])
              .join("")
              .slice(0, 2)}
          </span>
          {!mini && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{user.name}</p>
              <p className="truncate text-xs text-slate-400">{user.email}</p>
            </div>
          )}
          <button
            hidden={mini}
            onClick={() => window.open("/login", "_blank")}
            className="rounded p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
            title="Sign in as someone else in a new tab"
            aria-label="Sign in as someone else in a new tab"
          >
            <AppWindow size={16} />
          </button>
          <button
            onClick={() => {
              logout();
              router.replace("/login");
            }}
            className="rounded p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
            title="Log out"
          >
            <LogOut size={16} />
          </button>
        </div>
      </div>
    </nav>
  );

  // full view (opened in a new tab from a table): no sidebar or top bar, every column and row
  if (fullView)
    return (
      <FullViewContext.Provider value={true}>
        <TabTitle full firm={data.settings.firmName} />
        <div className="full-view min-h-screen">
          <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur lg:px-8">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-rose-400 via-violet-500 to-teal-400 text-white shadow">
              <BrandIcon size={16} />
            </span>
            <p className="truncate text-sm font-semibold text-slate-900">{data.settings.firmName}</p>
            <span className="rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-medium text-violet-700 ring-1 ring-violet-200">
              Full report
            </span>
            <div className="ml-auto flex items-center gap-2">
              <button className="btn-ghost" onClick={() => window.print()}>
                <Printer size={16} /> <span className="hidden sm:inline">Print</span>
              </button>
              <button
                className="btn-ghost"
                onClick={() => {
                  window.close();
                  // a tab the browser won't let a page close: go back to the normal screen instead
                  setTimeout(() => router.push(pathname), 150);
                }}
              >
                <X size={16} /> <span className="hidden sm:inline">Close</span>
              </button>
            </div>
          </header>
          <main className="px-4 py-5 lg:px-8">
            <div key={pathname} className="page-in">
              {children}
            </div>
          </main>
        </div>
      </FullViewContext.Provider>
    );

  return (
    <div className="min-h-screen">
      <aside
        className={`soft-side on-dark fixed inset-y-0 left-0 z-40 hidden bg-gradient-to-b from-ink-900 to-[#06122a] text-white transition-[width] duration-300 ease-out lg:block ${mini ? "w-[76px]" : "w-64"}`}
      >
        {renderSidebar(mini)}
      </aside>
      <CommandPalette
        open={palette}
        onClose={() => setPalette(false)}
        pages={jumps}
        actions={quick}
        base={base}
      />
      <AiAssistant base={base} />
      <TabTitle full={false} firm={data.settings.firmName} />
      {mini && tip && (
        <div
          className="pointer-events-none fixed left-[84px] z-50 hidden -translate-y-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white shadow-lg lg:block"
          style={{ top: tip.top }}
        >
          {tip.label}
        </div>
      )}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setMobileOpen(false)} />
          <aside className="soft-side on-dark absolute inset-y-0 left-0 w-72 bg-ink-900 text-white">
            <button
              className="absolute right-3 top-5 p-1 text-slate-300"
              onClick={() => setMobileOpen(false)}
            >
              <X size={20} />
            </button>
            {renderSidebar(false)}
          </aside>
        </div>
      )}

      <div className={`transition-[padding] duration-300 ease-out ${mini ? "lg:pl-[76px]" : "lg:pl-64"}`}>
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur lg:px-8">
          <button
            className="-ml-1 rounded-lg p-2 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
            onClick={() => (window.innerWidth >= 1024 ? toggleMini() : setMobileOpen(true))}
            aria-label="Menu"
            aria-expanded={!mini}
            title={`${mini ? "Expand" : "Collapse"} menu (Ctrl+B)`}
          >
            <Menu size={20} />
          </button>
          {/* where am I: section › page */}
          <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1 text-sm md:flex">
            {crumbs.map((c, k) => {
              const last = k === crumbs.length - 1 && !deeper;
              return (
                <span key={k} className="flex min-w-0 items-center gap-1">
                  {k > 0 && <ChevronRight size={14} className="shrink-0 text-slate-300" />}
                  {c.href && !last ? (
                    <Link
                      href={c.href}
                      className="truncate rounded-md px-1.5 py-1 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                    >
                      {c.label}
                    </Link>
                  ) : (
                    <span
                      className={`truncate px-1.5 py-1 ${last ? "font-medium text-slate-900" : "text-slate-500"}`}
                    >
                      {c.label}
                    </span>
                  )}
                </span>
              );
            })}
            {deeper && (
              <>
                <ChevronRight size={14} className="shrink-0 text-slate-300" />
                <span className="px-1.5 py-1 font-medium text-slate-900">Details</span>
              </>
            )}
          </nav>

          {/* search anything */}
          <button
            onClick={() => setPalette(true)}
            className="ml-auto flex h-9 items-center gap-2 rounded-lg bg-slate-900/[0.04] px-3 text-sm text-slate-500 transition hover:bg-slate-900/[0.07] md:w-72"
            aria-label="Search"
          >
            <Search size={16} />
            <span className="hidden flex-1 text-left md:inline">Search or jump to…</span>
            <kbd className="hidden rounded bg-white px-1.5 py-0.5 text-[11px] font-medium text-slate-500 shadow-sm md:inline">
              Ctrl K
            </kbd>
          </button>

          {quick.length > 0 && (
            <div className="relative" ref={newRef}>
              <button
                onClick={() => setNewOpen((v) => !v)}
                className="btn-primary h-9 px-3"
                aria-haspopup="menu"
                aria-expanded={newOpen}
              >
                <Plus size={16} />
                <span className="hidden sm:inline">New</span>
              </button>
              {newOpen && (
                <>
                  <div className="menu-pop absolute right-0 z-50 mt-2 max-h-[70vh] w-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                    {quick.slice(0, 12).map((qa) => (
                      <Link
                        key={qa.href}
                        href={qa.href}
                        onClick={() => setNewOpen(false)}
                        className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-slate-700 hover:bg-slate-100"
                      >
                        <span className="grid h-6 w-6 place-items-center rounded-md bg-violet-50 text-violet-600">
                          {qa.kind === "new" ? <Plus size={13} /> : <ArrowRight size={13} />}
                        </span>
                        <span className="flex-1">{qa.label}</span>
                        <span className="text-[11px] text-slate-400">{qa.group}</span>
                      </Link>
                    ))}
                    {quick.length > 12 && (
                      <button
                        onClick={() => {
                          setNewOpen(false);
                          setPalette(true);
                        }}
                        className="w-full rounded-lg px-2.5 py-2 text-left text-xs font-medium text-violet-700 hover:bg-violet-50"
                      >
                        {quick.length - 12} more: press Ctrl K and type “new”
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          <div className="relative" ref={displayRef}>
            <button
              onClick={() => setDisplayOpen((v) => !v)}
              className="rounded-lg p-2 text-slate-600 transition hover:bg-slate-100"
              aria-label="Display settings"
              title="Theme and row density"
            >
              {display.theme === "dark" ? <Moon size={18} /> : <Sun size={18} />}
            </button>
            {displayOpen && (
              <>
                <div className="menu-pop absolute right-0 z-50 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-3 shadow-xl">
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Theme
                  </p>
                  <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-900/[0.05] p-1">
                    {(["light", "dark"] as const).map((t) => (
                      <button
                        key={t}
                        onClick={() => setDisp({ theme: t })}
                        className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-sm font-medium ${
                          display.theme === t ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
                        }`}
                      >
                        {t === "light" ? <Sun size={14} /> : <Moon size={14} />}
                        {t === "light" ? "Light" : "Dark"}
                      </button>
                    ))}
                  </div>
                  <p className="mb-1.5 mt-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Table rows
                  </p>
                  <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-900/[0.05] p-1">
                    {(["comfortable", "compact"] as const).map((d) => (
                      <button
                        key={d}
                        onClick={() => setDisp({ density: d })}
                        className={`rounded-md py-1.5 text-sm font-medium capitalize ${
                          display.density === d ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>

          {
            <div className="relative" ref={bellRef}>
              <button
                onClick={() => setBellOpen((v) => !v)}
                className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100"
                aria-label="Alerts"
              >
                <Bell size={18} />
                {alerts.length > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white">
                    {alerts.length}
                  </span>
                )}
              </button>
              {bellOpen && (
                <div className="menu-pop absolute right-0 z-50 mt-2 max-h-[70vh] w-80 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
                  <p className="px-2 py-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Alerts
                  </p>
                  {alerts.length === 0 && <p className="px-2 py-3 text-sm text-slate-500">All clear 🎉</p>}
                  {alerts.map((a) => (
                    <Link
                      key={a.text}
                      href={`${base}/${a.href}`}
                      onClick={() => setBellOpen(false)}
                      className="flex items-start gap-2 rounded-lg px-2 py-2 text-sm hover:bg-slate-50"
                    >
                      <span
                        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${a.tone === "danger" ? "bg-red-600" : "bg-amber-500"}`}
                      />
                      <span className="text-slate-700">{a.text}</span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          }
        </header>
        {/* bottom space so the last buttons on a page can scroll clear of the round Ask AI button */}
        <main className={`mx-auto max-w-7xl p-4 lg:p-8 ${hasBottom ? "pb-32 lg:pb-24" : "pb-24 lg:pb-24"}`}>
          {hubHere && (
            // related screens one click apart, instead of going back to the menu
            <ScrollStrip
              className="no-print -mt-2 mb-6 rounded-xl bg-slate-900/[0.04] lg:-mt-4"
              innerClassName="gap-1 p-1"
            >
              <span className="shrink-0 px-2.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                {hubHere.label}
              </span>
              {hubHere.tabs.map((t) => (
                <Link
                  key={t.href}
                  href={t.href}
                  aria-current={t.href === pathname ? "page" : undefined}
                  className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                    t.href === pathname
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-500 hover:bg-white/60 hover:text-slate-900"
                  }`}
                >
                  {t.label}
                </Link>
              ))}
            </ScrollStrip>
          )}
          {/* each page fades and slides in gently */}
          <div key={pathname} className="page-in">
            {children}
          </div>
        </main>
      </div>

      {hasBottom && (
        <nav className="no-print fixed inset-x-0 bottom-0 z-40 grid grid-cols-6 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
          {bottom.map((b) => {
            const on = b.href === base ? pathname === base : pathname.startsWith(b.href);
            return (
              <Link
                key={b.href}
                href={b.href}
                className={`relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${on ? "text-slate-900" : "text-slate-500"}`}
              >
                <b.icon size={22} strokeWidth={on ? 2.4 : 1.8} />
                {b.label}
                {!!b.badge && <span className="absolute right-[22%] top-1 h-2 w-2 rounded-full bg-red-600" />}
              </Link>
            );
          })}
          <button
            onClick={() => setMobileOpen(true)}
            className="flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium text-slate-500"
          >
            <MoreHorizontal size={22} />
            More
          </button>
        </nav>
      )}
    </div>
  );
}
