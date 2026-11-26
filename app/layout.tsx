import type { Metadata } from "next";
import "./globals.css";
import { StoreProvider } from "@/lib/store";
import AutoLabels from "@/components/AutoLabels";

export const metadata: Metadata = {
  title: "Warehouse ERP",
  description: "Grocery, Bright Idea & Raw Material warehouse management",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <StoreProvider>{children}</StoreProvider>
        <AutoLabels />
      </body>
    </html>
  );
}
