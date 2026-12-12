"use client";

import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import btn from "@/components/ahead/Button.module.css";
import { TokenIcon } from "@/components/ahead/TokenIcon";
import { WithdrawReminder } from "@/components/claim/WithdrawReminder";
import f from "@/components/form/Form.module.css";
import { Empty, Loading, Panel } from "@/components/region/Region";
import r from "@/components/region/Region.module.css";
import { StreamRow } from "@/components/streams/StreamList";
import s from "@/components/streams/Streams.module.css";
import { amt, usd } from "@/lib/format";
import { NETWORKS } from "@/lib/networks";
import { useNow, useStore } from "@/lib/store";
import { finished, locked, ratePerDayRaw, type Stream, state, streamed, withdrawable } from "@/lib/stream";
import { STREAM_TOKENS, type StreamToken } from "@/lib/tokens";
import d from "./Dashboard.module.css";

/** Each stablecoin's colour in the token mix: the landing page's palette. */
const MIX_COLOR: Record<StreamToken, string> = { USDM: "#9DC4F5", USDCx: "#FBE74E", DJED: "#05C92F", iUSD: "#FFCADC" };

const sumOf = (list: Stream[], fn: (x: Stream) => bigint) => list.reduce((a, x) => a + fn(x), 0n);
/** part / whole as a 0–100 number, for widths and the water level. */
const share = (part: bigint, whole: bigint) => (whole > 0n ? Number((part * 10_000n) / whole) / 100 : 0);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function greeting(hour: number) {
  return hour < 5 ? "Working late" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

const I = (p: ReactNode) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {p}
  </svg>
);
const ICON = {
  active: I(<><path d="M3 9c3-3 6 3 9 0s6 3 9 0" /><path d="M3 15c3-3 6 3 9 0s6 3 9 0" /></>),
  accrued: I(<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>),
  free: I(<><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" /></>),
  fees: I(<><path d="M4 7h16v12H4z" /><path d="M4 7l3-4h10l3 4" /><path d="M10 12h4" /></>),
};

/**
 * Screen 1 · Dashboard. Protocol figures for the selected network, read from every stream UTxO at the script and
 * ticking with the clock: what is locked (the water in the hero rises as deposits stream out), how fast money is
 * moving, the four headline figures, how the locked value splits across stablecoins, then the connected wallet's own
 * side: what is coming in and going out, and the streams themselves (the same rows as the Streams page).
 */
export function Dashboard() {
  const { ready, streams, protocol, network, me, openWallet } = useStore();
  const now = useNow(100);
  const t = now ?? 0;
  const loading = protocol === null;
  const all = (protocol?.streams ?? []).filter((x) => x.token !== "ADA");
  const live = all.filter((x) => !x.nft.burned);

  const lockedNow = sumOf(all, (x) => locked(x));
  const deposits = sumOf(live, (x) => x.deposit);
  const streamedNow = sumOf(live, (x) => streamed(x, t));
  const pct = share(streamedNow, deposits);
  const perDay = sumOf(all, (x) => ratePerDayRaw(x, t));
  const active = all.filter((x) => ["scheduled", "cliff", "streaming", "paused"].includes(state(x, t))).length;
  const accrued = sumOf(all, (x) => {
    const owed = streamed(x, t) - x.withdrawn;
    return owed > 0n ? owed : 0n;
  });
  const free = sumOf(all, (x) => withdrawable(x, t));
  const mix = STREAM_TOKENS.map((tk) => ({ token: tk, value: sumOf(all, (x) => (x.token === tk ? locked(x) : 0n)) }));

  const mine = streams.filter((x) => now !== null && !finished(x, now));
  const received = mine.filter((x) => x.recipient === me);
  const sent = mine.filter((x) => x.sender === me);
  const inFree = sumOf(received, (x) => withdrawable(x, t));
  const inPerDay = sumOf(received, (x) => ratePerDayRaw(x, t));
  const outLocked = sumOf(sent, (x) => locked(x));
  const outPerDay = sumOf(sent, (x) => ratePerDayRaw(x, t));

  const dash = (v: string) => (loading ? "···" : v);
  // The water: never quite empty or full, so the waves always show.
  const level = 16 + Math.min(100, pct) * 0.5;

  return (
    <main className={`${r.page} ${d.page}`}>
      <WithdrawReminder />
      <header className={`${r.head} ${d.head}`}>
        <div className={r.headText}>
          <span className={d.hello}>
            <span className={d.liveDot} aria-hidden="true" />
            {now === null ? "Live" : greeting(new Date().getHours())} · Cardano {NETWORKS[network].label}
          </span>
          <h1 className={`${r.title} ah-display`}>Dashboard</h1>
          <p className={d.sub}>Every figure is read from the stream contract and moves with the clock.</p>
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

      {/* ----- Hero: locked value, with water that rises as the deposits stream out ----- */}
      <div className={d.heroRow}>
        <section className={d.tank} aria-label="Locked in streams" style={{ "--level": `${level}%` } as CSSProperties}>
          <div className={d.tankText}>
            <span className={d.kicker}>Locked in streams · {NETWORKS[network].label}</span>
            <span className={`${d.tankTotal} ah-display`}>{dash(usd(lockedNow))}</span>
            <span className={d.tankLive}>
              <span className={d.liveDot} aria-hidden="true" />
              {dash(usd(streamedNow, "exact"))} streamed so far
            </span>
          </div>
          <div className={d.tankBadge}>
            <b>{loading ? "··" : `${pct.toFixed(1)}%`}</b>
            <span>of all deposits streamed</span>
          </div>
          <div className={d.water} aria-hidden="true">
            <span className={d.waveBack} />
            <span className={d.waveFront} />
            <span className={`${d.bubble} ${d.b1}`} />
            <span className={`${d.bubble} ${d.b2}`} />
            <span className={`${d.bubble} ${d.b3}`} />
          </div>
        </section>

        <section className={d.flow} aria-label="Flow">
          <span className={d.kickerDark}>Flowing right now</span>
          <span className={`${d.flowBig} ah-display`}>{dash(usd(perDay))}</span>
          <span className={d.flowUnit}>a day, across {loading ? "··" : plural(active, "live stream")}</span>
          <div className={d.flowPipe} aria-hidden="true">
            <span />
          </div>
          <span className={d.flowSec}>{dash(`$${amt(perDay / 86_400n, "exact")}`)} every second</span>
        </section>
      </div>

      {/* ----- The four figures, as the landing page's pastel cards ----- */}
      <dl className={d.tiles}>
        <Tile color="#9DC4F5" icon={ICON.active} label="Active streams" value={dash(String(active))} note="scheduled, in a cliff, streaming or paused" />
        <Tile color="#C8EBCF" icon={ICON.accrued} label="Accrued, unclaimed" value={dash(usd(accrued, "ledger"))} note="earned by recipients, not yet withdrawn" />
        <Tile color="#FFCADC" icon={ICON.free} label="Withdrawable now" value={dash(usd(free, "ledger"))} note="past the cliff, ready to take" href="/claim" />
        <Tile color="#FFD0C9" icon={ICON.fees} label="Fees collected" value={dash(protocol ? usd(protocol.fees) : "")} note="1% of each withdrawal, in the treasury" />
      </dl>

      {/* ----- Token mix and the wallet's own position ----- */}
      <div className={d.split}>
        <section className={d.card} aria-label="Token mix">
          <div className={d.cardHead}>
            <h2 className={d.cardTitle}>Token mix</h2>
            <span className={d.cardMeta}>locked, by stablecoin</span>
          </div>
          <div className={d.mixBar} role="img" aria-label={mix.map((m) => `${m.token} ${share(m.value, lockedNow).toFixed(0)}%`).join(", ")}>
            {mix
              .filter((m) => m.value > 0n)
              .map((m, i) => (
                <span key={m.token} style={{ width: `${share(m.value, lockedNow)}%`, background: MIX_COLOR[m.token], animationDelay: `${i * 0.08}s` }} />
              ))}
          </div>
          <ul className={d.mixList}>
            {mix.map((m) => (
              <li key={m.token}>
                <span className={d.mixSwatch} style={{ background: MIX_COLOR[m.token] }} />
                <TokenIcon token={m.token} size={22} />
                <span className={d.mixName}>{m.token}</span>
                <span className={d.mixValue}>{dash(usd(m.value))}</span>
                <span className={d.mixPct}>{loading ? "" : `${share(m.value, lockedNow).toFixed(0)}%`}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className={d.card} aria-label="Your position">
          <div className={d.cardHead}>
            <h2 className={d.cardTitle}>Your position</h2>
            <span className={d.cardMeta}>{me ? "this wallet" : "no wallet connected"}</span>
          </div>
          {!me ? (
            <div className={d.connect}>
              <p>Connect a wallet to see what is streaming to you, and what you are streaming out.</p>
              <button type="button" className={btn.button} onClick={openWallet}>
                <span className={btn.label}>Connect wallet</span>
              </button>
            </div>
          ) : (
            <div className={d.sides}>
              <div className={d.side} style={{ background: "#C8EBCF" }}>
                <span className={d.sideLabel}>↓ Coming to you</span>
                <span className={`${d.sideValue} ah-display`}>{usd(inFree, "ledger")}</span>
                <span className={d.sideNote}>
                  ready now · +{usd(inPerDay)} a day over {plural(received.length, "stream")}
                </span>
                <Link href="/claim" className={`${btn.button} ${btn.small} ${s.linkButton}`}>
                  <span className={btn.label}>Claim</span>
                </Link>
              </div>
              <div className={d.side} style={{ background: "#9DC4F5" }}>
                <span className={d.sideLabel}>↑ Going out</span>
                <span className={`${d.sideValue} ah-display`}>{usd(outLocked)}</span>
                <span className={d.sideNote}>
                  still locked · {usd(outPerDay)} a day over {plural(sent.length, "stream")}
                </span>
                <Link href="/streams" className={`${btn.button} ${btn.small} ${btn.outline} ${s.linkButton} ${d.onPastel}`}>
                  <span className={btn.label}>Manage</span>
                </Link>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* ----- The streams themselves: the same rows as the Streams page ----- */}
      <Panel title="Streaming to you" right={me && received.length > 0 ? <Link href="/claim">Claim all →</Link> : undefined}>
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

      {me && now !== null && (
        <Panel title="Streaming from you" right={<Link href="/create">New stream →</Link>}>
          {sent.length === 0 ? (
            <Empty>You aren&apos;t streaming to anyone yet.</Empty>
          ) : (
            <div className={s.list}>
              {sent.map((x) => (
                <StreamRow key={x.id} stream={x} me={me} now={now} />
              ))}
            </div>
          )}
        </Panel>
      )}
    </main>
  );
}

function Tile({ color, icon, label, value, note, href }: { color: string; icon: ReactNode; label: string; value: string; note: string; href?: string }) {
  return (
    <div className={`${d.tile} ${href ? d.tileLink : ""}`} style={{ background: color }}>
      <div className={d.tileTop}>
        <dt className={d.tileLabel}>{label}</dt>
        <span className={d.tileIcon}>{icon}</span>
      </div>
      <dd className={`${d.tileValue} ah-display`}>{value}</dd>
      <span className={d.tileNote}>{note}</span>
      {href && (
        <Link href={href} className={d.tileGo}>
          Claim
          <span className={d.tileGoArrow} aria-hidden="true">
            <span className="ah-glyph">→</span>
          </span>
        </Link>
      )}
    </div>
  );
}
