import type { ReactNode } from "react";
import a from "@/components/shell/AppShell.module.css";
import { AppFooter } from "@/components/shell/AppFooter";
import { Sidebar } from "@/components/shell/Sidebar";
import { StatusBar } from "@/components/shell/StatusBar";
import { Topbar } from "@/components/shell/Topbar";
import { TxToasts } from "@/components/shell/TxToasts";
import { Providers } from "./providers";

/**
 * The app behind "Get started": a left sidebar, then a column with the breadcrumb bar, any status lines, the page and
 * a footer line; transaction toasts sit bottom right. The landing page at / sits outside it. Pages render unchanged inside .content.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Providers>
      <div className={a.frame}>
        <Sidebar />
        <div className={a.column}>
          <Topbar />
          <StatusBar />
          <main className={a.content}>{children}</main>
          <AppFooter />
        </div>
      </div>
      <TxToasts />
    </Providers>
  );
}
