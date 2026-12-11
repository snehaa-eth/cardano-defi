"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import btn from "@/components/ahead/Button.module.css";
import f from "@/components/form/Form.module.css";
import r from "@/components/region/Region.module.css";
import { Empty, Loading, Panel } from "@/components/region/Region";
import { StreamRow } from "@/components/streams/StreamList";
import s from "@/components/streams/Streams.module.css";
import { usd } from "@/lib/format";
import { PROTOCOL } from "@/lib/mock";
import { useNow, useStore } from "@/lib/store";
import { finished } from "@/lib/stream";

/**
 * Screen 1 · Dashboard. The page's one slab holds the protocol's figures (demo data), with accrued and withdrawable
 * ticking at the protocol's combined rate. Under it, the streams you receive and what you can withdraw now. Two
 * actions only: Create Stream and Batch Payroll.
 */
export function Dashboard() {
  const { ready, streams, me, feesPaid, openWallet } = useStore();
  const now = useNow(100);
  const [opened, setOpened] = useState<number | null>(null);
  useEffect(() => setOpened(Date.now() / 1000), []);
  const grown = now !== null && opened !== null ? (PROTOCOL.ratePerSecond * BigInt(Math.floor((now - opened) * 1000))) / 1000n : 0n;

  const received = streams.filter((x) => x.recipient === me && now !== null && !finished(x, now));

  return (
    <main className={r.page}>
      <header className={r.head}>
        <div className={r.headText}>
          <h1 className={`${r.title} ah-display`}>Dashboard</h1>
        </div>
        <div className={s.headEnd}>
          <Link href="/payroll" className={`${btn.button} ${btn.outline} ${s.linkButton}`}>
            <span className={btn.label}>Batch Payroll</span>
          </Link>
          <Link href="/create" className={`${btn.button} ${s.linkButton}`}>
            <span className={btn.stub} aria-hidden="true">
              <span className="ah-glyph">+</span>
            </span>
            <span className={btn.label}>Create Stream</span>
          </Link>
        </div>
      </header>

      <section className={f.slab} aria-label="Protocol">
        <span className={f.slabLabel}>Streamed this month</span>
        <span className={`${f.slabTotal} ah-display`}>{usd(PROTOCOL.streamedThisMonth + grown)}</span>
        <div className={f.slabPerf} aria-hidden="true" />
        <dl className={`${f.stats} ${f.stats4}`}>
          <div className={f.stat}>
            <dt className={f.slabLabel}>Active streams</dt>
            <dd className={f.statValue}>{PROTOCOL.activeStreams}</dd>
          </div>
          <div className={f.stat}>
            <dt className={f.slabLabel}>Live accrued</dt>
            <dd className={f.statValue}>{usd(PROTOCOL.accrued + grown)}</dd>
          </div>
          <div className={f.stat}>
            <dt className={f.slabLabel}>Withdrawable now</dt>
            <dd className={f.statValue}>{usd(PROTOCOL.withdrawable + grown)}</dd>
          </div>
          <div className={f.stat}>
            <dt className={f.slabLabel}>Fees collected</dt>
            <dd className={f.statValue}>{usd(PROTOCOL.fees + feesPaid.USDM + feesPaid.USDCx)}</dd>
          </div>
        </dl>
      </section>

      <Panel index="01" title="Streaming to you" right={me ? <Link href="/streams">Withdraw all →</Link> : undefined}>
        {!ready || now === null ? (
          <Loading heights={[64, 64, 64]} />
        ) : !me ? (
          <Empty
            action={
              <button type="button" className={f.textAction} onClick={openWallet}>
                Connect wallet
              </button>
            }
          >
            Connect a wallet to see your streams.
          </Empty>
        ) : received.length === 0 ? (
          <Empty>Nothing streaming to you yet.</Empty>
        ) : (
          <div className={s.list}>
            {received.map((x) => (
              <StreamRow key={x.id} stream={x} me={me} now={now} />
            ))}
          </div>
        )}
      </Panel>
    </main>
  );
}
