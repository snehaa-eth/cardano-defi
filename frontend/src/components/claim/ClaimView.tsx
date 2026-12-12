"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ahead/Button";
import { Chip, TokenChip } from "@/components/ahead/Chip";
import { TokenIcon } from "@/components/ahead/TokenIcon";
import { TxRef } from "@/components/ahead/TxRef";
import r from "@/components/region/Region.module.css";
import { Loading, Notice } from "@/components/region/Region";
import { PageHead } from "@/components/region/PageHead";
import { STATE_CHIP } from "@/components/streams/StreamList";
import { claimSummary, nextUnlock, WITHDRAW_MAX, type TokenTotal } from "@/lib/claim";
import { amt, clock, countdown, exact, weekdayDayMonth, withUnit } from "@/lib/format";
import { NETWORKS } from "@/lib/networks";
import { useNow, useStore } from "@/lib/store";
import { state, withdrawable, type Stream } from "@/lib/stream";
import { testTicker } from "@/lib/tokens";
import c from "./Claim.module.css";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** `312.44` big, then the remaining micro-units small, so the second-by-second accrual is visible. */
export function Ticker({ raw }: { raw: bigint }) {
  const full = exact(raw);
  const dot = full.indexOf(".");
  return (
    <>
      {full.slice(0, dot + 3)}
      <span className={c.tickTail}>{full.slice(dot + 3)}</span>
    </>
  );
}

/** Per-token sentence for the reminder and headings: `412.10 tUSDM + 20.00 tUSDCx`. */
export const totalsText = (totals: TokenTotal[]) => totals.map((t) => withUnit(amt(t.gross, "headline"), testTicker(t.token))).join(" + ");

/**
 * /claim · the recipient's one-button page. Everything every held stream has accrued, ticking each second from the
 * stream maths (./lib/stream via ./lib/claim), the 1% fee and the net per token, and one Withdraw that runs the store's
 * withdrawAll: up to 5 streams in one transaction, largest first.
 */
export function ClaimView() {
  const { ready, streams, me, busy, withdrawAll, openWallet, lastTx, network, wallet, walletNetwork } = useStore();
  const now = useNow(1000);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const head = (
    <PageHead
      kicker={`Live · Cardano ${NETWORKS[network].label}`}
      title="Claim"
      sub="Everything your streams have earned so far, withdrawn in one transaction."
      actions={
        <Link href="/streams" className={c.headLink}>
          My streams →
        </Link>
      }
    />
  );

  if (!me) {
    return (
      <main className={`${r.page} ${c.page}`}>
        {head}
        <section className={c.connect} aria-label="Connect a wallet">
          <span className={c.kicker}>Withdrawable now</span>
          <p className={c.connectText}>Connect the wallet that holds your Stream NFTs to see what you can claim.</p>
          <Button glyph="→" onClick={openWallet} className={c.bigButton}>
            Connect wallet
          </Button>
        </section>
      </main>
    );
  }

  if (!ready || now === null) {
    return (
      <main className={`${r.page} ${c.page}`}>
        {head}
        <Loading heights={[260, 120]} />
      </main>
    );
  }

  const sum = claimSummary(streams, me, now);
  const unlock = sum.claimable.length === 0 ? nextUnlock(streams, me, now) : null;
  const wrongNet = wallet !== null && walletNetwork !== null && walletNetwork !== network;
  const isBusy = busy === "all";
  const inBatch = new Set(sum.batch);
  const myTx = submitted && lastTx && /^Withdraw/.test(lastTx.label) ? lastTx : null;

  const label = isBusy
    ? "Withdrawing…"
    : sum.claimable.length === 0
      ? "Nothing to withdraw yet"
      : sum.batch.length === 0
        ? "Ready in under a minute"
        : sum.more > 0
          ? `Withdraw ${sum.batch.length} now (${sum.more} more after)`
          : sum.batch.length === 1
            ? "Withdraw"
            : `Withdraw all ${sum.batch.length}`;

  const go = () => {
    setError(null);
    setSubmitted(true);
    withdrawAll(sum.batch).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  };

  return (
    <main className={`${r.page} ${c.page}`}>
      {head}

      <div className={c.heroRow}>
        <section className={c.hero} aria-label="Withdrawable now" aria-live="off">
          <span className={c.kicker}>
            Withdrawable now · {sum.claimable.length === 0 ? "nothing yet" : `from ${plural(sum.claimable.length, "stream")}`}
          </span>
          {sum.totals.length === 0 ? (
            <div className={c.line}>
              <span className={`${c.big} ah-display`}>0.00</span>
            </div>
          ) : (
            sum.totals.map((t, i) => (
              <div key={t.token} className={`${c.line} ${i > 0 ? c.lineSmall : ""}`} title={`${exact(t.gross)} ${testTicker(t.token)}`}>
                <TokenIcon token={t.token} size={i === 0 ? 34 : 24} />
                <span className={`${i === 0 ? c.big : c.mid} ah-display`}>
                  <Ticker raw={t.gross} />
                </span>
                <span className={c.unit}>{testTicker(t.token)}</span>
              </div>
            ))
          )}
          <span className={c.heroNote}>
            <span className={c.liveDot} aria-hidden="true" />
            Accrued by {clock(now)} UTC, from the streams&apos; schedules · refreshed every second
          </span>
        </section>

        <section className={c.side} aria-label="Withdraw">
          {sum.totals.length > 0 ? (
            <dl className={c.sum}>
              {sum.totals.map((t) => (
                <div key={t.token} className={c.sumBlock}>
                  <div className={c.sumRow}>
                    <dt>Accrued · {testTicker(t.token)}</dt>
                    <dd>{amt(t.gross, "ledger")}</dd>
                  </div>
                  <div className={c.sumRow}>
                    <dt>Fee · 1% to treasury</dt>
                    <dd>− {amt(t.fee, "ledger")}</dd>
                  </div>
                  <div className={`${c.sumRow} ${c.sumTotal}`}>
                    <dt>You receive</dt>
                    <dd>{withUnit(amt(t.net, "ledger"), testTicker(t.token))}</dd>
                  </div>
                </div>
              ))}
            </dl>
          ) : (
            <p className={c.sideText}>
              {sum.received.length === 0 ? (
                <>No streams are paying this wallet yet. When someone streams to you, what accrues shows up here.</>
              ) : unlock ? (
                <>
                  {unlock.kind === "cliff" ? (
                    <>
                      <b>{withUnit(amt(unlock.amount, "headline"), testTicker(unlock.stream.token))}</b> unlocks at the cliff of{" "}
                    </>
                  ) : (
                    <>Next to start streaming: </>
                  )}
                  <Link href={`/streams/${unlock.stream.id}`}>{unlock.stream.name}</Link> on <b>{weekdayDayMonth(unlock.at)}</b> at {clock(unlock.at)} UTC,
                  in {countdown(unlock.at - now)}.
                </>
              ) : sum.paused.length > 0 ? (
                <>Your streams are paused by their sender and nothing is waiting. Accrual restarts when the sender resumes.</>
              ) : (
                <>Nothing has accrued since your last withdrawal. Check back in a moment.</>
              )}
            </p>
          )}

          <Button glyph="→" className={c.bigButton} busy={isBusy} disabled={sum.batch.length === 0 || busy !== null || wrongNet} onClick={go}>
            {label}
          </Button>

          {sum.batch.length > 0 && (
            <p className={c.fine}>
              {sum.more > 0 && (
                <>
                  One transaction takes up to {WITHDRAW_MAX} streams. This one takes the {sum.batch.length} largest ({totalsText(sum.batchTotals)} before the fee); withdraw again for the
                  other {sum.more}.{" "}
                </>
              )}
              The validator pays what had accrued a minute before signing (the transaction&apos;s earliest valid moment), so the payout is about a minute&apos;s accrual below
              the ticker. Your wallet also pays the Cardano network fee in tADA.
            </p>
          )}
          {wrongNet && walletNetwork && (
            <p className={c.fine}>
              Your wallet is on {NETWORKS[walletNetwork].label}, the app on {NETWORKS[network].label}: switch one (see the banner above) to withdraw.
            </p>
          )}
        </section>
      </div>

      {error && (
        <div className={c.card}>
          <Notice>{error}</Notice>
        </div>
      )}

      {myTx && (
        <div className={c.card} data-tone={myTx.state === "confirmed" ? "ok" : "info"} role="status">
          <span className={c.doneTitle}>
            {myTx.state === "pending"
              ? "Submitted · waiting for a block…"
              : myTx.state === "confirmed"
                ? "Withdrawn · confirmed on chain"
                : "Submitted · not seen on chain yet, it may still land"}
          </span>
          <TxRef hash={myTx.hash}>{myTx.label}</TxRef>
        </div>
      )}

      {sum.paused.length > 0 && (
        <div className={c.card} aria-label="Paused streams">
          <span className={c.pausedSwatch} aria-hidden="true" />
          <p>
            {plural(sum.paused.length, "stream")} {sum.paused.length === 1 ? "is" : "are"} paused by the sender: accrual is frozen until they resume. Whatever accrued before
            the pause is still yours and is included above.
          </p>
        </div>
      )}

      {sum.received.length > 0 && (
        <section className={c.card} aria-label="Where it comes from">
          <div className={c.cardHead}>
            <h2 className={c.cardTitle}>Where it comes from</h2>
            <span className={c.cardMeta}>{plural(sum.received.length, "stream")} paying this wallet</span>
          </div>
          <ul className={c.rows}>
            {[...sum.claimable, ...sum.received.filter((x) => !sum.claimable.includes(x))].map((x) => (
              <SourceRow key={x.id} stream={x} now={now} inBatch={inBatch.has(x.id)} />
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

function SourceRow({ stream: m, now, inBatch }: { stream: Stream; now: number; inBatch: boolean }) {
  const free = withdrawable(m, now);
  const st = state(m, now);
  const [variant, text] = STATE_CHIP[st];
  return (
    <li>
      <Link href={`/streams/${m.id}`} className={c.row}>
        <span className={c.rowName}>{m.name}</span>
        <span className={c.rowChips}>
          <TokenChip token={m.token} />
          {st === "cliff" ? <Chip variant="pending">Cliff in {countdown(m.cliff - now)}</Chip> : st !== "streaming" && <Chip variant={variant}>{text}</Chip>}
          {inBatch && <Chip variant="repaid">This tx</Chip>}
        </span>
        <span className={c.rowAmount}>
          {amt(free, "ledger")}
          <span className={c.rowOf}>withdrawable</span>
        </span>
      </Link>
    </li>
  );
}
