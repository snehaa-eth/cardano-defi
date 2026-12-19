"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import btn from "@/components/ahead/Button.module.css";
import { claimSummary, worthReminding } from "@/lib/claim";
import { toRaw } from "@/lib/format";
import { useNow, useStore } from "@/lib/store";
import { totalsText } from "./ClaimView";
import c from "./Claim.module.css";

/** Below one whole token in every asset, the reminder stays quiet. */
const THRESHOLD = toRaw("1");
const KEY = "hyperfluid:withdraw-reminder:dismissed:";

/**
 * A banner for the dashboard: the connected wallet has accrued amounts waiting, with a link to /claim. Dismissed per
 * wallet for this browser session (sessionStorage). Hidden with no wallet, while the chain is read, and below the
 * threshold.
 */
export function WithdrawReminder() {
  const { ready, streams, me } = useStore();
  const now = useNow(1000);
  // null until read from sessionStorage, so the server render and the first paint agree (nothing shown).
  const [dismissed, setDismissed] = useState<boolean | null>(null);

  useEffect(() => {
    if (!me) return setDismissed(null);
    try {
      setDismissed(sessionStorage.getItem(KEY + me) === "1");
    } catch {
      setDismissed(false);
    }
  }, [me]);

  if (!me || !ready || now === null || dismissed !== false) return null;
  const sum = claimSummary(streams, me, now);
  if (!worthReminding(sum.totals, THRESHOLD)) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(KEY + me, "1");
    } catch {
      // Storage blocked: hidden for this page view only.
    }
  };
  const n = sum.claimable.length;

  return (
    <div className={c.reminder} role="status">
      <p className={c.reminderText}>
        You have <b>{totalsText(sum.totals)}</b> ready to withdraw from {n} {n === 1 ? "stream" : "streams"}.
      </p>
      <span className={c.reminderActions}>
        <Link href="/claim" className={`${btn.button} ${btn.small} ${c.linkButton}`}>
          <span className={btn.label}>Withdraw all →</span>
        </Link>
        <button type="button" className={c.dismiss} onClick={dismiss} aria-label="Dismiss for this session">
          ×
        </button>
      </span>
    </div>
  );
}
