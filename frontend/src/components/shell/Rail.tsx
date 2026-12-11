"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BRAND } from "@/lib/brand";
import { ChainStatus } from "./ChainStatus";
import { StatusBar } from "./StatusBar";
import { ConnectControl } from "./ConnectControl";
import { FaucetButton } from "./FaucetButton";
import s from "./Shell.module.css";
import { ThemeSwitch } from "./ThemeSwitch";

const NAV = [
  { href: "/", label: "Dashboard" },
  { href: "/streams", label: "Streams" },
  { href: "/create", label: "Create" },
  { href: "/payroll", label: "Payroll" },
  { href: "/admin", label: "Admin" },
] as const;

const active = (path: string, href: string) => (href === "/" ? path === "/" : path.startsWith(href));

/** The app's top navbar: wordmark, destinations, network, theme, test-USDC faucet, wallet; under it the status bar. Under 720px the links move to a second row. */
export function Rail() {
  const pathname = usePathname();
  return (
    <header className={s.top}>
      <div className={s.topInner}>
        <Link href="/" className={s.topWordmark}>
          <span className={s.topMark} aria-hidden="true" />
          {BRAND}
        </Link>
        <nav aria-label="Main" className={s.topNav}>
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className={s.topLink} aria-current={active(pathname, n.href) ? "page" : undefined}>
              {n.label}
            </Link>
          ))}
        </nav>
        <div className={s.topEnd}>
          <ChainStatus />
          <ThemeSwitch className={s.topTheme} />
          <FaucetButton />
          <ConnectControl />
        </div>
      </div>
      <StatusBar />
    </header>
  );
}
