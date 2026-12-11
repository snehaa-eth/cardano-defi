import type { ReactNode } from "react";
import a from "@/components/shell/AppShell.module.css";

/** A template remounts on every navigation, so each page rises in the way the landing page's sections do. */
export default function AppTemplate({ children }: { children: ReactNode }) {
  return <div className={a.enter}>{children}</div>;
}
