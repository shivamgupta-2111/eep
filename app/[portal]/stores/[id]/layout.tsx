"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useStore } from "@/lib/store";
import { storeById } from "@/lib/erp/stores";
import { NoAccess, TabLinks } from "@/components/ui";

export default function StoreLayout({ children }: { children: React.ReactNode }) {
  const { id } = useParams<{ id: string }>();
  const pathname = usePathname();
  const { data, user } = useStore();
  const st = storeById(data, id);
  if (!st) return <p className="text-sm text-slate-500">Store not found.</p>;
  if (user!.role === "store" && user!.storeId !== st.id) return <NoAccess />;
  const base = `/${user!.role}/stores/${st.id}`;
  return (
    <div>
      {user!.role !== "store" && (
        <Link
          href={`/${user!.role}/stores`}
          className="no-print mb-3 flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"
        >
          <ArrowLeft size={16} /> All stores
        </Link>
      )}
      <p className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">
        {st.storeName} · {st.name}
      </p>
      <TabLinks
        active={pathname}
        tabs={[
          { href: base, label: "Overview" },
          { href: `${base}/sales`, label: "Sales" },
          { href: `${base}/stock`, label: "Stock" },
          { href: `${base}/count`, label: "Stock count" },
          { href: `${base}/accounts`, label: "Accounts" },
        ]}
      />
      {children}
    </div>
  );
}
