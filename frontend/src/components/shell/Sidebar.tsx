"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { HyperfluidMark } from "@/components/landing/HyperfluidMark";
import { LiquidWaves } from "@/components/landing/LiquidWaves";
import { BRAND } from "@/lib/brand";
import { NETWORKS } from "@/lib/networks";
import { useStore } from "@/lib/store";
import { useNeedsYou } from "@/components/orgs/useNeedsYou";
import a from "./AppShell.module.css";
import { ChainStatus } from "./ChainStatus";

const I = (d: ReactNode) => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {d}
  </svg>
);

/**
 * The destinations, in the order people use them: watch, take what is yours, start a stream, pay a team, manage. Pages
 * without their own entry light up the entry they belong to (`also`): templates start a stream, the calendar is a view
 * of the streams, and admin's batch pause / resume is reached from the Sent streams. Team Streams are shared multisig
 * treasuries: their pages act for the org, every action a proposal its admins sign.
 */
const NAV: {
  href: string;
  label: string;
  short?: string;
  /** Not in the phone's tab bar: reached from New stream there. */ wide?: boolean;
  also?: string[];
  icon: ReactNode;
}[][] = [
  [
    {
      href: "/dashboard",
      label: "Dashboard",
      short: "Home",
      icon: I(
        <>
          <path d="M3 10.5 12 3l9 7.5" />
          <path d="M5 9v11h14V9" />
        </>,
      ),
    },
    {
      href: "/claim",
      label: "Withdraw",
      icon: I(
        <>
          <path d="M12 3v12" />
          <path d="m7 10 5 5 5-5" />
          <path d="M5 21h14" />
        </>,
      ),
    },
    {
      href: "/create",
      label: "New stream",
      short: "Create",
      also: ["/templates"],
      icon: I(
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v8M8 12h8" />
        </>,
      ),
    },
    {
      href: "/split",
      label: "Split payment",
      short: "Split",
      wide: true,
      icon: I(
        <>
          <path d="M4 12h6" />
          <path d="M10 12c3 0 4-6 8-6h2" />
          <path d="M10 12c3 0 4 6 8 6h2" />
          <path d="M10 12h10" />
        </>,
      ),
    },
    {
      href: "/payroll",
      label: "Payroll",
      wide: true,
      icon: I(
        <>
          <circle cx="9" cy="8" r="3" />
          <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
          <path d="M16 5.5a3 3 0 0 1 0 5.5M18 14c2 .8 3 3 3 6" />
        </>,
      ),
    },
    {
      href: "/streams",
      label: "Streams",
      also: ["/calendar", "/admin"],
      icon: I(
        <>
          <path d="M3 8c3-3 6 3 9 0s6 3 9 0" />
          <path d="M3 14c3-3 6 3 9 0s6 3 9 0" />
        </>,
      ),
    },
    {
      href: "/teams",
      label: "Teams",
      short: "Teams",
      icon: I(
        <>
          <rect x="4" y="9" width="16" height="11" rx="2" />
          <path d="M9 9V6a3 3 0 0 1 6 0v3" />
          <path d="m9.5 14.5 2 2 3.5-3.5" />
        </>,
      ),
    },
  ],
];

/** Whether `path` is `base` or below it (so /streams matches /streams/abc but /create does not match /created). */
const under = (path: string, base: string) => path === base || path.startsWith(base + "/");

type Pill = { x: number; y: number; w: number; h: number; on: boolean };

/** Where the collapsed choice is kept, so the sidebar opens the way it was left. */
const COLLAPSED_KEY = "hf.sidebar.collapsed";

const CHEVRON = I(<path d="m15 6-6 6 6 6" />);
const LOGOUT = I(
  <>
    <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" />
    <path d="M10 17l-5-5 5-5" />
    <path d="M5 12h11" />
  </>,
);

/**
 * The app's left sidebar: the liquid mark, the destinations with a pill that glides to whichever one the pointer is
 * on (the landing navbar's hover), and at the foot the network switch over a small pool of moving water and a log out.
 * The chevron slides it to a rail of icons alone (labels become tooltips); log out disconnects the wallet and goes home.
 */
export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { network, wallet, disconnect } = useStore();
  const waiting = useNeedsYou();
  const [collapsed, setCollapsed] = useState(false);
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

  useEffect(() => {
    try {
      if (localStorage.getItem(COLLAPSED_KEY) === "1") setCollapsed(true);
    } catch {}
  }, []);
  const toggle = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSED_KEY, c ? "0" : "1");
      } catch {}
      return !c;
    });
  // The links change width as the sidebar slides, so the pill follows them while it moves.
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const ro = new ResizeObserver(() => toActive());
    ro.observe(nav);
    return () => ro.disconnect();
  }, [toActive]);

  const logOut = () => {
    // Always, even with no wallet connected now: a Teams sign-in can outlive the wallet connection.
    disconnect();
    router.push("/");
  };

  return (
    <aside className={a.side} data-collapsed={collapsed || undefined}>
      <div className={a.sideHead}>
        <Link href="/" className={a.brand} aria-label={`${BRAND} home`}>
          <HyperfluidMark size={36} animated />
          <span className={a.label}>{BRAND}</span>
        </Link>
        <button
          type="button"
          className={a.collapse}
          onClick={toggle}
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand" : "Collapse"}
        >
          {CHEVRON}
        </button>
      </div>

      <nav aria-label="Main" className={a.nav} ref={navRef} onMouseLeave={toActive}>
        <span
          className={a.navPill}
          aria-hidden="true"
          style={{ transform: `translate3d(${pill.x}px, ${pill.y}px, 0)`, width: pill.w, height: pill.h, opacity: pill.on ? 1 : 0 }}
        />
        {NAV.map((group, g) => (
          <div key={g} className={a.navGroup}>
            {group
              .filter((n) => n.href !== "/teams" || network !== "mainnet")
              .map((n) => (
                <Link
                  key={n.href}
                  href={n.href}
                  className={`${a.navLink} ${n.wide ? a.navWide : ""}`}
                  aria-current={[n.href, ...(n.also ?? [])].some((h) => under(pathname, h)) ? "page" : undefined}
                  aria-label={collapsed ? n.label : undefined}
                  title={collapsed ? n.label : undefined}
                  onMouseEnter={(e) => moveTo(e.currentTarget)}
                >
                  {n.icon}
                  <span className={`${a.navText} ${a.label}`}>
                    {n.short ? (
                      <>
                        <span className={a.navLong}>{n.label}</span>
                        <span className={a.navShort}>{n.short}</span>
                      </>
                    ) : (
                      n.label
                    )}
                  </span>
                  {n.href === "/teams" && waiting.length > 0 && (
                    <span className={a.badge}>
                      {waiting.length}
                      <span className="ah-sr"> waiting for you</span>
                    </span>
                  )}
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
            <small>{network === "mainnet" ? "Real funds · beta" : "Test funds only"}</small>
          </span>
        </div>
        <button
          type="button"
          className={a.logout}
          onClick={logOut}
          aria-label={wallet ? "Log out: disconnect the wallet and go home" : "Log out: go home"}
          title={collapsed ? "Log out" : undefined}
        >
          {LOGOUT}
          <span className={a.label}>Log out</span>
        </button>
      </div>
    </aside>
  );
}
