"use client";

import Link from "next/link";
import { ArrowRight, BarChart3, FileText, LayoutList } from "lucide-react";
import type { ModGroup } from "@/lib/erp/modules";

/** a workspace's (or module's) screens in groups; combined entries list what's inside as one-click chips */
export default function LinkGroups({ groups, portal }: { groups: ModGroup[]; portal: string }) {
  return (
    <div className="grid gap-8 md:grid-cols-2 xl:grid-cols-3">
      {groups.map((g) => (
        <section
          key={g.title}
          id={g.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}
          className="card scroll-mt-20 target:rounded-2xl target:bg-violet-400/[0.06]"
        >
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">{g.title}</h3>
          <ul className="space-y-0.5">
            {g.links.map((l) => {
              const Icon =
                l.kind === "report"
                  ? BarChart3
                  : l.kind === "doc" || l.kind === "hub"
                    ? LayoutList
                    : FileText;
              return (
                <li key={l.href} className={l.tabs ? "py-1" : ""}>
                  <Link
                    href={`/${portal}/${l.href}`}
                    className={`group flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50 ${
                      l.tabs ? "font-medium text-slate-800" : "text-slate-700 hover:text-slate-900"
                    }`}
                  >
                    <Icon size={15} className="text-slate-400" />
                    {l.label}
                    <ArrowRight size={14} className="ml-auto opacity-0 transition group-hover:opacity-100" />
                  </Link>
                  {l.tabs && (
                    <div className="mt-1 flex flex-wrap gap-1 pl-8">
                      {l.tabs.map((t) => (
                        <Link
                          key={t.href}
                          href={`/${portal}/${t.href}`}
                          className="rounded-md bg-slate-900/[0.04] px-2 py-0.5 text-xs text-slate-600 hover:bg-violet-500 hover:text-white"
                        >
                          {t.label}
                        </Link>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
