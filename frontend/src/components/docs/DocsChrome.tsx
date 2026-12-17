"use client";

import Link from "next/link";
import { HyperfluidMark } from "@/components/landing/HyperfluidMark";
import { ChainStatus } from "@/components/shell/ChainStatus";
import { BRAND } from "@/lib/brand";
import s from "./DocsChrome.module.css";

const REPO = "https://github.com/snehaa-eth/cardano-defi";

/** The docs' header: the brand with a "Docs" tag, the network the live panel reads, and the way home or into the app. */
export function DocsHeader() {
  return (
    <header className={s.bar}>
      <div className={s.barInner}>
        <Link href="/" className={s.brand} aria-label={`${BRAND} home`}>
          <HyperfluidMark size={34} animated />
          <span className={s.brandName}>{BRAND}</span>
          <span className={s.brandTag}>Docs</span>
        </Link>
        <div className={s.barEnd}>
          <div className={s.barNet}>
            <ChainStatus compact />
          </div>
          <Link href="/" className={s.barLink}>
            Home
          </Link>
          <Link href="/dashboard" className={s.barCta}>
            Open app →
          </Link>
        </div>
      </div>
    </header>
  );
}

export function DocsFooter() {
  return (
    <footer className={s.foot}>
      <span>
        {BRAND} SDK · MIT licensed · not audited
      </span>
      <span className={s.footLinks}>
        <a href={`${REPO}/tree/main/off-chain`} target="_blank" rel="noreferrer">
          Source
        </a>
        <a href={`${REPO}/blob/main/spec/stream.md`} target="_blank" rel="noreferrer">
          Specification
        </a>
        <Link href="/">Home</Link>
      </span>
    </footer>
  );
}
