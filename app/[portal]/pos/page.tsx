"use client";

import Link from "next/link";
import { useState } from "react";
import { FileText } from "lucide-react";
import { useStore } from "@/lib/store";
import { openShiftOf } from "@/lib/erp/pos";
import { recs } from "@/lib/erp/ledger";
import { NoAccess, PageHeader } from "@/components/ui";
import OpenShift from "@/components/pos/OpenShift";
import Terminal from "@/components/pos/Terminal";
import { ZReportModal } from "@/components/pos/CloseShiftModal";

export default function PosPage() {
  const { data, user } = useStore();
  const [closed, setClosed] = useState<string | null>(null);
  if (!user || user.role === "executive") return <NoAccess />;
  const shift = openShiftOf(data, user);
  const zBill = closed ? recs(data, "pos-closing-entry").find((x) => x.name === closed) : null;
  const base = `/${user.role}`;

  return (
    <>
      {shift ? (
        <Terminal key={shift.id} shift={shift} onClosed={setClosed} />
      ) : (
        <>
          <PageHeader
            title="Point of Sale"
            subtitle="Ring up counter sales. Bills take stock off the counter's shelf and post to the ledger as you go."
            actions={
              <>
                {user.role !== "store" && (
                  <Link href={`${base}/app/pos-invoice`} className="btn-ghost">
                    <FileText size={16} /> POS bills
                  </Link>
                )}
                {user.role === "admin" && (
                  <Link href={`${base}/report/pos-register`} className="btn-ghost">
                    POS register
                  </Link>
                )}
              </>
            }
          />
          <OpenShift />
        </>
      )}
      {zBill && <ZReportModal d={data} closing={zBill} onDone={() => setClosed(null)} />}
    </>
  );
}
