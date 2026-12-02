"use client";

import { useStore } from "@/lib/store";
import { NoAccess } from "@/components/ui";
import ExecutiveDashboard from "@/components/erp/ExecutiveDashboard";

/** the executive portal's dashboard, opened from the admin portal */
export default function ExecutiveViewPage() {
  const { user } = useStore();
  if (user!.role !== "admin") return <NoAccess />;
  return <ExecutiveDashboard />;
}
