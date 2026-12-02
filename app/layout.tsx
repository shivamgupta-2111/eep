import type { Metadata } from "next";
import "./globals.css";
import "./theme-dark.css";
import { StoreProvider } from "@/lib/store";
import AutoLabels from "@/components/AutoLabels";

export const metadata: Metadata = {
  title: "Warehouse ERP",
  description: "Grocery, Bright Idea & Raw Material warehouse management",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* theme and row density before first paint, so there's no flash */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var d=JSON.parse(localStorage.getItem("erp-display-v1")||"{}");var c=document.documentElement.classList;if(d.theme==="dark")c.add("dark");if(d.density==="compact")c.add("density-compact")}catch(e){}`,
          }}
        />
      </head>
      <body>
        <StoreProvider>{children}</StoreProvider>
        <AutoLabels />
      </body>
    </html>
  );
}
