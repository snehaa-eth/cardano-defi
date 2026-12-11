"use client";

import Link from "next/link";
import btn from "@/components/ahead/Button.module.css";
import f from "@/components/form/Form.module.css";
import r from "@/components/region/Region.module.css";
import { Empty, Loading, Panel } from "@/components/region/Region";
import { StreamRow } from "@/components/streams/StreamList";
import s from "@/components/streams/Streams.module.css";
import { usd } from "@/lib/format";
import { NETWORKS } from "@/lib/networks";
import { useNow, useStore } from "@/lib/store";
import { finished, locked, state, streamed, withdrawable } from "@/lib/stream";

/**
 * Screen 1 · Dashboard. The page's one slab holds the protocol's figures on the selected network, read from every
 * stream UTxO at the script: what is locked, how many are live, what has accrued and can be withdrawn (ticking every
 * frame from the datums), and the fees the treasury holds. Under it, the streams you receive. Two actions only:
 * Create Stream and Batch Payroll.
 */
export function Dashboard() {
  const { ready, streams, protocol, network, me, openWallet } = useStore();
  const now = useNow(100);
  const all = (protocol?.streams ?? []).filter((x) => x.token !== "ADA");
  const t = now ?? 0;
  const sum = (fn: (x: (typeof all)[number]) => bigint) => all.reduce((a, x) => a + fn(x), 0n);
  const lockedNow = sum((x) => locked(x));
  const active = all.filter((x) => ["scheduled", "cliff", "streaming", "paused"].includes(state(x, t))).length;
  const accrued = sum((x) => {
    const owed = streamed(x, t) - x.withdrawn;
    return owed > 0n ? owed : 0n;
  });
  const free = sum((x) => withdrawable(x, t));
  const loading = protocol === null;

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
        <span className={f.slabLabel}>Locked in streams · {NETWORKS[network].label}</span>
        <span className={`${f.slabTotal} ah-display`}>{loading ? "···" : usd(lockedNow)}</span>
        <div className={f.slabPerf} aria-hidden="true" />
        <dl className={`${f.stats} ${f.stats4}`}>
          <div className={f.stat}>
            <dt className={f.slabLabel}>Active streams</dt>
            <dd className={f.statValue}>{loading ? "···" : active}</dd>
          </div>
          <div className={f.stat}>
            <dt className={f.slabLabel}>Accrued, unclaimed</dt>
            <dd className={f.statValue}>{loading ? "···" : usd(accrued, "ledger")}</dd>
          </div>
          <div className={f.stat}>
            <dt className={f.slabLabel}>Withdrawable now</dt>
            <dd className={f.statValue}>{loading ? "···" : usd(free, "ledger")}</dd>
          </div>
          <div className={f.stat}>
            <dt className={f.slabLabel}>Fees collected</dt>
            <dd className={f.statValue}>{loading ? "···" : usd(protocol.fees)}</dd>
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
