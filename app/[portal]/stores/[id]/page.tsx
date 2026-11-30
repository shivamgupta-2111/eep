"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useStore } from "@/lib/store";
import { storeById } from "@/lib/erp/stores";
import { NoAccess } from "@/components/ui";
import StoreView from "@/components/stores/StoreView";

export default function StorePage() {
  const { id } = useParams<{ id: string }>();
  const { data, user } = useStore();
  const st = storeById(data, id);
  if (!st) return <p className="text-sm text-slate-500">Store not found.</p>;
  if (user!.role === "store" && user!.storeId !== st.id) return <NoAccess />;
  return (
    <div className="space-y-4">
      {user!.role !== "store" && (
        <Link
          href={`/${user!.role}/stores`}
          className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"
        >
          <ArrowLeft size={16} /> All stores
        </Link>
      )}
      <StoreView st={st} />
    </div>
  );
}
