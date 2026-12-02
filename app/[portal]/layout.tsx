"use client";

import { useEffect } from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import { executiveAllowed, storeAllowed } from "@/lib/erp/modules";
import { NoAccess } from "@/components/ui";
import { useStore } from "@/lib/store";
import Shell from "@/components/Shell";

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  const { portal } = useParams<{ portal: string }>();
  const { ready, user } = useStore();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!ready) return;
    if (!user) router.replace("/login");
    else if (user.role !== portal) router.replace(`/${user.role}`);
  }, [ready, user, portal, router]);

  if (!ready || !user || user.role !== portal) {
    // a skeleton of the app while it loads, instead of a blank page
    return (
      <div className="min-h-screen" aria-busy="true" aria-label="Loading">
        <div className="fixed inset-y-0 left-0 hidden w-64 bg-gradient-to-b from-ink-900 to-[#06122a] p-4 lg:block">
          <div className="skel-dark mb-6 h-9 w-40 rounded-xl" />
          {Array.from({ length: 9 }, (_, i) => (
            <div key={i} className="skel-dark mb-3 h-6 rounded-lg" style={{ width: `${60 + ((i * 37) % 35)}%` }} />
          ))}
        </div>
        <div className="lg:pl-64">
          <div className="flex h-14 items-center gap-3 border-b border-slate-200 px-4 lg:px-8">
            <div className="skel h-5 w-40 rounded" />
            <div className="skel ml-auto h-9 w-72 rounded-lg" />
            <div className="skel h-9 w-20 rounded-lg" />
          </div>
          <div className="mx-auto max-w-7xl space-y-6 p-4 lg:p-8">
            <div className="skel h-8 w-72 rounded-lg" />
            <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
              {Array.from({ length: 4 }, (_, i) => (
                <div key={i} className="skel h-24 rounded-2xl" />
              ))}
            </div>
            <div className="skel h-72 rounded-2xl" />
            <div className="grid gap-6 lg:grid-cols-3">
              {Array.from({ length: 3 }, (_, i) => (
                <div key={i} className="skel h-56 rounded-2xl" />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }
  const rest = pathname.slice(portal.length + 1);
  const blocked =
    (user.role === "executive" && !executiveAllowed(rest)) ||
    (user.role === "store" && !storeAllowed(rest, user.storeId));
  return <Shell portal={user.role}>{blocked ? <NoAccess /> : children}</Shell>;
}
