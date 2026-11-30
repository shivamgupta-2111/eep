"use client";

import { useParams } from "next/navigation";
import { useStore } from "@/lib/store";
import { storeById } from "@/lib/erp/stores";
import StoreView from "@/components/stores/StoreView";

export default function StorePage() {
  const { id } = useParams<{ id: string }>();
  const { data } = useStore();
  const st = storeById(data, id);
  return st ? <StoreView st={st} /> : null;
}
