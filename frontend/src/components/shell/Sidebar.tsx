"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useCallback, useLayoutEffect, useRef, useState } from "react";
import { HyperfluidMark } from "@/components/landing/HyperfluidMark";
import { LiquidWaves } from "@/components/landing/LiquidWaves";
import { BRAND } from "@/lib/brand";
import { NETWORKS } from "@/lib/networks";
import { useStore } from "@/lib/store";
import a from "./AppShell.module.css";
import { ChainStatus } from "./ChainStatus";

const I = (d: ReactNode) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);

/** The destinations, in two groups like the page flow: watch and act, then the operator's corner. */
const NAV: { href: string; label: string; icon: ReactNode }[][] = [
  [
    { href: "/dashboard", label: "Dashboard", icon: I(<><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9v11h14V9" /></>) },
    { href: "/streams", label: "Streams", icon: I(<><path d="M3 8c3-3 6 3 9 0s6 3 9 0" /><path d="M3 14c3-3 6 3 9 0s6 3 9 0" /></>) },
    { href: "/create", label: "Create", icon: I(<><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></>) },
    { href: "/payroll", label: "Payroll", icon: I(<><circle cx="9" cy="8" r="3" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" /><path d="M16 5.5a3 3 0 0 1 0 5.5M18 14c2 .8 3 3 3 6" /></>) },
  ],
  [{ href: "/admin", label: "Admin", icon: I(<><path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z" /><path d="m9 12 2 2 4-4" /></>) }],
];

type Pill = { x: number; y: number; w: number; h: number; on: boolean };

/**
 * The app's left sidebar: the liquid mark, the destinations with a pill that glides to whichever one the pointer is
 * on (the landing navbar's hover), and at the foot the network switch over a small pool of moving water.
 */
export function Sidebar() {
  const pathname = usePathname();
  const { network } = useStore();
  const navRef = useRef<HTMLElement | null>(null);
  const [pill, setPill] = useState<Pill>({ x: 0, y: 0, w: 0, h: 0, on: false });

  const moveTo = useCallback((el: HTMLElement | null) => {
    if (!el) return setPill((p) => ({ ...p, on: false }));
    setPill({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight, on: true });
  }, []);
  const toActive = useCallback(() => moveTo(navRef.current?.querySelector<HTMLElement>('[aria-current="page"]') ?? null), [moveTo]);
  useLayoutEffect(toActive, [pathname, toActive]);

  return (
    <aside className={a.side}>
      <Link href="/" className={a.brand}>
        <HyperfluidMark size={36} animated />
        <span>{BRAND}</span>
      </Link>

      <nav aria-label="Main" className={a.nav} ref={navRef} onMouseLeave={toActive}>
        <span
          className={a.navPill}
          aria-hidden="true"
          style={{ transform: `translate3d(${pill.x}px, ${pill.y}px, 0)`, width: pill.w, height: pill.h, opacity: pill.on ? 1 : 0 }}
        />
        {NAV.map((group, g) => (
          <div key={g} className={a.navGroup}>
            {group.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                className={a.navLink}
                aria-current={pathname.startsWith(n.href) ? "page" : undefined}
                onMouseEnter={(e) => moveTo(e.currentTarget)}
              >
                {n.icon}
                <span>{n.label}</span>
              </Link>
            ))}
          </div>
        ))}
      </nav>

      <div className={a.sideFoot}>
        <LiquidWaves variant="side" />
        <ChainStatus compact />
        <div className={a.netNote}>
          <span className={a.netNoteDot} aria-hidden="true" />
          <span>
            <b>Cardano {NETWORKS[network].label}</b>
            <small>Test funds only</small>
          </span>
        </div>
      </div>
    </aside>
  );
}
