"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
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

/**
 * The destinations, in the order people use them: watch, take what is yours, start a stream, pay a team, manage. Pages
 * without their own entry light up the entry they belong to (`also`): templates start a stream, the calendar is a view
 * of the streams, and admin's batch pause / resume is reached from the Sent streams.
 */
const NAV: { href: string; label: string; also?: string[]; icon: ReactNode }[][] = [
  [
    { href: "/dashboard", label: "Dashboard", icon: I(<><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9v11h14V9" /></>) },
    { href: "/claim", label: "Claim", icon: I(<><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" /></>) },
    { href: "/create", label: "New stream", also: ["/templates"], icon: I(<><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></>) },
    { href: "/payroll", label: "Payroll", icon: I(<><circle cx="9" cy="8" r="3" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" /><path d="M16 5.5a3 3 0 0 1 0 5.5M18 14c2 .8 3 3 3 6" /></>) },
    { href: "/streams", label: "Streams", also: ["/calendar", "/admin"], icon: I(<><path d="M3 8c3-3 6 3 9 0s6 3 9 0" /><path d="M3 14c3-3 6 3 9 0s6 3 9 0" /></>) },
  ],
];

/** Whether `path` is `base` or below it (so /streams matches /streams/abc but /create does not match /created). */
const under = (path: string, base: string) => path === base || path.startsWith(base + "/");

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
  // The nav changes shape at the breakpoints (column, row, bottom bar): put the pill back on the current page.
  useEffect(() => {
    window.addEventListener("resize", toActive);
    return () => window.removeEventListener("resize", toActive);
  }, [toActive]);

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
                aria-current={[n.href, ...(n.also ?? [])].some((h) => under(pathname, h)) ? "page" : undefined}
                onMouseEnter={(e) => moveTo(e.currentTarget)}
              >
                {n.icon}
                <span className={a.navText}>{n.label}</span>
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
