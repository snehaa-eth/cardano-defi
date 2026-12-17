"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Mark } from "@/components/public/Mark";
import a from "@/components/shell/AppShell.module.css";
import { ConnectControl } from "@/components/shell/ConnectControl";
import s from "./Team.module.css";

export function LinkFrame({ children }: { children: ReactNode }) {
  return (
    <div className={a.skin}>
      <header className={s.linkTop}>
        <Link href="/" className={s.brand}>
          <Mark size={32} />
          Hyperfluid
        </Link>
        <ConnectControl />
      </header>
      <main className={s.linkMain}>
        <div className={s.linkCol}>{children}</div>
      </main>
    </div>
  );
}
