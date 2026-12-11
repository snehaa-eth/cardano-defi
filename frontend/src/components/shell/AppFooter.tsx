"use client";

import { BRAND } from "@/lib/brand";
import { NETWORKS } from "@/lib/networks";
import { useStore } from "@/lib/store";
import a from "./AppShell.module.css";

/** One quiet line under every page: what this is and where it runs. */
export function AppFooter() {
  const { network } = useStore();
  return (
    <footer className={a.foot}>
      <span>
        {BRAND} · Cardano {NETWORKS[network].label}
      </span>
      <span>Streams settle per second, on-chain · MIT</span>
    </footer>
  );
}
