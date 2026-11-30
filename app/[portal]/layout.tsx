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
    return (
      <div className="grid min-h-screen place-items-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-slate-800" />
      </div>
    );
  }
  const rest = pathname.slice(portal.length + 1);
  const blocked =
    (user.role === "executive" && !executiveAllowed(rest)) ||
    (user.role === "store" && !storeAllowed(rest, user.storeId));
  return <Shell portal={user.role}>{blocked ? <NoAccess /> : children}</Shell>;
}
