"use client";

import type { ReactNode } from "react";
import { shortHash } from "@/lib/format";
import { CopyButton } from "./CopyButton";
import s from "./TxRef.module.css";

/**
 * A transaction, wherever one appears: the short hash and a copy button. This overview is mocked, so there is no
 * explorer link; the full hash is in the tooltip. `compact` shows the copy button alone, for a ledger's 24px column.
 */
export function TxRef({ hash, children, compact, className }: { hash: string; children?: ReactNode; compact?: boolean; className?: string }) {
  if (compact) return <CopyButton value={hash} label={`Copy mock transaction hash ${shortHash(hash)}`} />;
  return (
    <span className={`${s.ref} ${className ?? ""}`} title={`${hash} (mock)`}>
      {children && <span>{children} ·</span>}
      <span>{shortHash(hash)}</span>
      <CopyButton value={hash} label="Copy mock transaction hash" />
    </span>
  );
}
