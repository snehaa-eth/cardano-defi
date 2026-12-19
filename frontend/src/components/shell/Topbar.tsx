"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment } from "react";
import a from "./AppShell.module.css";
import { NotificationBell } from "@/components/orgs/NotificationBell";
import { ConnectControl } from "./ConnectControl";
import { FaucetButton } from "./FaucetButton";
import { WorkspaceSwitch } from "@/components/orgs/WorkspaceSwitch";

const LABEL: Record<string, string> = { dashboard: "Dashboard", streams: "Streams", create: "New stream", templates: "Templates", payroll: "Payroll", split: "Split payment", admin: "Pause or resume", claim: "Withdraw", calendar: "Calendar", nft: "NFT", teams: "Teams", new: "New", join: "Join" };

const under = (path: string, base: string) => path === base || path.startsWith(base + "/");

/** Home › Streams › Stream c339…, from the path. Segments that aren't a known page are stream ids. */
function crumbs(path: string): { href: string; label: string }[] {
  const parts = path.split("/").filter(Boolean);
  return parts.map((p, i) => ({
    href: "/" + parts.slice(0, i + 1).join("/"),
    label: LABEL[p] ?? (parts[0] === "teams" ? "Team" : null) ?? `Stream ${decodeURIComponent(p).length > 12 ? decodeURIComponent(p).slice(0, 8) + "…" : decodeURIComponent(p)}`,
  }));
}

/**
 * Above every page: breadcrumbs on the left; the test-stablecoin faucet and the wallet on the right. The dashboard
 * carries its own faucet inside the tank, so the topbar's is left out there.
 */
export function Topbar() {
  const pathname = usePathname();
  const trail = crumbs(pathname);
  return (
    <header className={a.topbar}>
      <nav aria-label="Breadcrumb" className={a.crumbs}>
        <Link href="/">Home</Link>
        {trail.map((c, i) => (
          <Fragment key={c.href}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="m9 6 6 6-6 6" />
            </svg>
            {i === trail.length - 1 ? (
              <span aria-current="page">{c.label}</span>
            ) : (
              <Link href={c.href}>{c.label}</Link>
            )}
          </Fragment>
        ))}
      </nav>
      <div className={a.topActions}>
        <WorkspaceSwitch />
        {!under(pathname, "/dashboard") && <FaucetButton />}
        <NotificationBell />
        <ConnectControl />
      </div>
    </header>
  );
}
