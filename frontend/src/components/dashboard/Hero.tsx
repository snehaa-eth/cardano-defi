"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { TokenIcon } from "@/components/ahead/TokenIcon";
import { useReducedMotion } from "@/components/motion/hooks";
import { Ticker, tokens } from "@/components/motion/Ticker";
import { Water } from "@/components/motion/Water";
import { claimSummary, nextUnlock } from "@/lib/claim";
import { amt, countdown } from "@/lib/format";
import type { LastTx } from "@/lib/store";
import { finished, type Stream } from "@/lib/stream";
import { incomingShare } from "./dashMath";
import h from "./Hero.module.css";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The water never quite empties or fills, so the waves always show and the text above stays on dark. */
const levelOf = (share01: number) => 14 + Math.min(1, Math.max(0, share01)) * 26;

/**
 * Bubbles that burst up through the tank once, when a withdraw this page watched goes from pending to confirmed.
 * Nothing on mount (a withdraw confirmed on another page has already been celebrated there), nothing with reduced motion.
 */
function useWithdrawBurst(lastTx: LastTx | null | undefined): string | null {
  const reduced = useReducedMotion();
  const prev = useRef<string | null>(null);
  const [burst, setBurst] = useState<string | null>(null);
  const sig = lastTx ? `${lastTx.hash}:${lastTx.state}` : null;
  useEffect(() => {
    const before = prev.current;
    prev.current = sig;
    if (!lastTx || reduced) return;
    const wasPending = before === `${lastTx.hash}:pending`;
    if (wasPending && lastTx.state === "confirmed" && lastTx.label.startsWith("Withdraw")) {
      setBurst(lastTx.hash);
      const t = setTimeout(() => setBurst(null), 2200);
      return () => clearTimeout(t);
    }
  }, [sig, lastTx, reduced]);
  return burst;
}

function Burst({ id }: { id: string }) {
  return (
    <div className={h.burst} aria-hidden="true" data-tx={id}>
      {Array.from({ length: 16 }, (_, i) => (
        <span
          key={i}
          style={{ "--x": `${(i * 37) % 100}%`, "--s": `${6 + ((i * 7) % 12)}px`, "--d": `${(i % 6) * 0.07}s`, "--dx": `${((i * 13) % 30) - 15}px` } as CSSProperties}
        />
      ))}
    </div>
  );
}

/** Where each milestone already cheered is kept, so the toast shows once per milestone per browser. */
const MILESTONE_KEY = "hf.dash.milestone";

/** 🎉 a round number streamed to you: a small toast inside the tank, shown once and gone after a few seconds. */
function MilestoneToast({ token, value }: { token: string; value: number }) {
  const sig = `${token}:${value}`;
  const [show, setShow] = useState(false);
  useEffect(() => {
    let seen: string | null = null;
    try {
      seen = localStorage.getItem(MILESTONE_KEY);
      localStorage.setItem(MILESTONE_KEY, sig);
    } catch {}
    if (seen === sig) return;
    setShow(true);
    const t = setTimeout(() => setShow(false), 5000);
    return () => clearTimeout(t);
  }, [sig]);
  if (!show) return null;
  return (
    <div className={h.toast} role="status">
      <span aria-hidden="true">🎉</span> {value.toLocaleString("en-US")} {token} streamed to you
    </div>
  );
}

/**
 * The connected wallet's tank: what it can withdraw right now across every stream it holds (ticking), the water at
 * the share of its incoming deposits already streamed, and a Claim pill floating on the surface.
 */
export function PersonalTank({
  streams,
  me,
  now,
  networkLabel,
  lastTx,
  faucet,
  milestone,
}: {
  streams: Stream[];
  me: string;
  /** Unix seconds (the dashboard's 1 s clock). */
  now: number;
  networkLabel: string;
  lastTx?: LastTx | null;
  /** The faucet CTA, shown when nothing streams to the wallet yet. */
  faucet?: ReactNode;
  /** The best round number streamed to the wallet so far: cheered once, as a toast inside the tank. */
  milestone?: { token: string; value: number } | null;
}) {
  const sum = claimSummary(streams, me, now);
  const total = sum.totals.reduce((a, x) => a + x.gross, 0n);
  const largest = [...sum.totals].sort((a, b) => (b.gross > a.gross ? 1 : b.gross < a.gross ? -1 : 0))[0];
  const share = incomingShare(streams, me, now);
  const level = levelOf(share);
  const paying = streams.filter((x) => x.sender === me && x.recipient !== me && !finished(x, now)).length;
  const next = total === 0n ? nextUnlock(streams, me, now) : null;
  const burst = useWithdrawBurst(lastTx);
  const empty = sum.received.length === 0;

  return (
    <section className={`${h.tank} ${h.personal}`} aria-label="Streaming to you" style={{ "--level": `${level}%` } as CSSProperties}>
      <div className={h.text}>
        <span className={h.kicker}>
          <span className={h.liveDot} aria-hidden="true" />
          Streaming to you · {networkLabel}
        </span>
        <span className={`${h.total} ah-display`}>
          <Ticker value={tokens(total)} decimals={6} roll={4} prefix="$" rollClassName={h.micro} />
        </span>
        {empty ? (
          <span className={h.note}>Nothing is streaming to this wallet yet. Send yourself a stream to watch it flow.</span>
        ) : total > 0n && largest ? (
          <span className={h.note}>
            ready to claim
            <span className={h.token}>
              <TokenIcon token={largest.token} size={18} />
              <b>{amt(largest.gross, "ledger")}</b> {largest.token}
            </span>
            {sum.totals.length > 1 && <span>+ {plural(sum.totals.length - 1, "more token")}</span>}
          </span>
        ) : (
          <span className={h.note}>
            {next ? (
              <>
                {next.kind === "cliff" ? "Cliff unlocks" : "Next stream starts"} in <b>{countdown(next.at - now)}</b>
              </>
            ) : (
              "Nothing to claim yet"
            )}
          </span>
        )}
        <span className={h.secondary}>
          {empty ? (
            faucet && <span className={h.ctas}>{faucet}</span>
          ) : (
            <>
              over {plural(sum.received.length, "stream")}
              {paying > 0 && (
                <>
                  {" "}
                  · <Link href="/streams">and {plural(paying, "stream")} you pay out</Link>
                </>
              )}
            </>
          )}
        </span>
      </div>

      {milestone && <MilestoneToast token={milestone.token} value={milestone.value} />}

      <Water level={level} />
      {burst && <Burst id={burst} />}

      {/* The pill rides the water's surface: a full-height layer translated like the water, the pill at its top. */}
      {total > 0n && (
        <div className={h.surface}>
          <Link href="/claim" className={h.claim}>
            Claim
            <span className={h.claimArrow} aria-hidden="true">
              <span className="ah-glyph">→</span>
            </span>
          </Link>
        </div>
      )}
    </section>
  );
}

/**
 * No wallet: the protocol's tank (everything locked at the script, the water at the share of all deposits streamed),
 * with the two ways in: connect a wallet, or get test stablecoins.
 */
export function ProtocolTank({
  locked,
  streamed,
  share,
  loading,
  networkLabel,
  actions,
}: {
  locked: bigint;
  streamed: bigint;
  /** 0–1 of all deposits streamed: the water's level (it shows the share; no number sticker). */
  share: number;
  loading: boolean;
  networkLabel: string;
  actions: ReactNode;
}) {
  const level = levelOf(share);
  return (
    <section className={h.tank} aria-label="Locked in streams">
      <div className={h.text}>
        <span className={h.kicker}>Locked in streams · {networkLabel}</span>
        <span className={`${h.total} ah-display`}>{loading ? "···" : <Ticker value={tokens(locked)} decimals={2} prefix="$" />}</span>
        <span className={h.pill}>
          <span className={h.liveDot} aria-hidden="true" />
          {loading ? "···" : <Ticker value={tokens(streamed)} decimals={6} prefix="$" />} streamed so far
        </span>
        <span className={h.ctas}>{actions}</span>
      </div>
      <Water level={level} />
    </section>
  );
}

/** The connected tank while the chain is read: the same box and kicker, the figure as dots, the water low. */
export function TankSkeleton({ networkLabel }: { networkLabel: string }) {
  return (
    <section className={`${h.tank} ${h.personal}`} aria-label="Streaming to you" aria-busy="true">
      <div className={h.text}>
        <span className={h.kicker}>Streaming to you · {networkLabel}</span>
        <span className={`${h.total} ah-display`}>···</span>
        <span className={h.note}>Reading the chain</span>
      </div>
      <Water level={14} />
    </section>
  );
}
