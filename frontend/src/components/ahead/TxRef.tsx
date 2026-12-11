"use client";

import type { ReactNode } from "react";
import { shortHash } from "@/lib/format";
import { NETWORKS, txUrl } from "@/lib/networks";
import { useStore } from "@/lib/store";
import { CopyButton } from "./CopyButton";
import s from "./TxRef.module.css";

/**
 * A transaction, wherever one appears: the short hash, linked to the selected network's explorer, and a copy button.
 * `compact` shows the explorer link alone (↗), for a ledger's 24px column.
 */
export function TxRef({ hash, children, compact, className }: { hash: string; children?: ReactNode; compact?: boolean; className?: string }) {
  const { network } = useStore();
  const link = (
    <a className={s.link} href={txUrl(network, hash)} target="_blank" rel="noreferrer" title={`${hash} on ${NETWORKS[network].label}`} aria-label={`Open ${shortHash(hash)} on the explorer`}>
      {compact ? "↗" : shortHash(hash)}
    </a>
  );
  if (compact) return link;
  return (
    <span className={`${s.ref} ${className ?? ""}`}>
      {children && <span>{children} ·</span>}
      {link}
      <CopyButton value={hash} label="Copy transaction hash" />
    </span>
  );
}
