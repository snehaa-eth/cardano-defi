"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { TokenIcon } from "@/components/ahead/TokenIcon";
import { Ticker, tokens } from "@/components/motion/Ticker";
import { Loading } from "@/components/region/Region";
import r from "@/components/region/Region.module.css";
import { calendarEvents, upcoming } from "@/lib/calendar";
import { usd } from "@/lib/format";
import { NETWORKS } from "@/lib/networks";
import { useNow, useStore } from "@/lib/store";
import { locked, ratePerDayRaw, type Stream, state, streamed, withdrawable } from "@/lib/stream";
import { STREAM_TOKENS, type StreamToken } from "@/lib/tokens";
import { Activity, ACTIVITY_ROWS } from "./Activity";
import { activityFeed, bestMilestone, flowPerDay, greeting, pickLanes, ratio } from "./dashMath";
import { Dock } from "./Dock";
import { PersonalTank, ProtocolTank, TankSkeleton } from "./Hero";
import { Lanes } from "./Lanes";
import { Seesaw } from "./Seesaw";
import { Tile, TILE_ICON } from "./Tile";
import d from "./Dashboard.module.css";

/** Each stablecoin's colour in the token mix: the landing page's palette. */
const MIX_COLOR: Record<StreamToken, string> = { USDM: "#9DC4F5", USDCx: "#FBE74E", DJED: "#05C92F", iUSD: "#FFCADC" };

const sumOf = (list: Stream[], fn: (x: Stream) => bigint) => list.reduce((a, x) => a + fn(x), 0n);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

type FaucetPhase = "idle" | "want" | "sending" | "sent" | "error";

/**
 * The faucet CTA's handler: the store's own requestTokens. Without a wallet the click opens the wallet picker first
 * and the request goes out once a wallet connects (dropped if the picker closes without one).
 */
function useFaucet() {
  const { me, openWallet, requestTokens, walletOpen, busy } = useStore();
  const [phase, setPhase] = useState<FaucetPhase>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const run = useCallback(async () => {
    setPhase("sending");
    setMessage(null);
    try {
      await requestTokens();
      setPhase("sent");
    } catch (e) {
      setPhase("error");
      setMessage(e instanceof Error ? e.message : String(e));
    }
  }, [requestTokens]);
  useEffect(() => {
    if (phase === "want" && me) void run();
    else if (phase === "want" && !walletOpen) setPhase("idle");
  }, [phase, me, walletOpen, run]);
  useEffect(() => {
    if (phase !== "sent" && phase !== "error") return;
    const t = setTimeout(() => setPhase("idle"), phase === "sent" ? 6_000 : 8_000);
    return () => clearTimeout(t);
  }, [phase]);
  const click = () => {
    if (!me) {
      setPhase("want");
      openWallet();
    } else void run();
  };
  return { phase: busy === "faucet" ? ("sending" as const) : phase, message, click };
}

/**
 * Screen 1 · Dashboard. With a wallet it is personal: what is streaming to you (the tank, its water the share of your
 * incoming deposits streamed, a Claim pill on the surface), money in vs out a day (the seesaw), every live stream as a
 * moving lane, and what happened on chain. Without one it shows the protocol on this network and the two ways in.
 * The protocol's own figures follow: four tiles across, then the token mix (beside the activity with a wallet). Every number comes from the stream maths.
 */
export function Dashboard() {
  const { ready, streams, protocol, network, me, openWallet, lastTx, faucet, faucetAmount } = useStore();
  // Money figures move once a second (their last digits roll); the lanes glide between those seconds.
  const sec = useNow(1000);
  const t = sec ?? 0;
  const loading = protocol === null;
  const net = NETWORKS[network].label;
  const fct = useFaucet();

  // ----- the protocol, every stream at the script
  const all = (protocol?.streams ?? []).filter((x) => x.token !== "ADA");
  const live = all.filter((x) => !x.nft.burned);
  const lockedNow = sumOf(all, (x) => locked(x));
  const streamedNow = sumOf(live, (x) => streamed(x, t));
  const protoShare = ratio(streamedNow, sumOf(live, (x) => x.deposit));
  const perDay = sumOf(all, (x) => ratePerDayRaw(x, t));
  const active = all.filter((x) => ["scheduled", "cliff", "streaming", "paused"].includes(state(x, t))).length;
  const accrued = sumOf(all, (x) => {
    const owed = streamed(x, t) - x.withdrawn;
    return owed > 0n ? owed : 0n;
  });
  const free = sumOf(all, (x) => withdrawable(x, t));
  const mix = STREAM_TOKENS.map((tk) => ({ token: tk, value: sumOf(all, (x) => (x.token === tk ? locked(x) : 0n)) }));

  // ----- the wallet
  const mine = streams.filter((x) => x.token !== "ADA");
  const flow = flowPerDay(mine, me, t);
  const { lanes, total: laneTotal } = pickLanes(mine, me, t, 6);
  const feed = activityFeed(mine, ACTIVITY_ROWS);
  const next = sec === null ? [] : upcoming(calendarEvents(mine, me), t, ACTIVITY_ROWS);
  const milestone = sec === null ? null : bestMilestone(mine, me, t);
  const personalReady = Boolean(me) && ready && sec !== null;

  const dash = (v: string) => (loading ? "···" : v);
  const tick = (raw: bigint, decimals: number, roll = 4) => (loading || sec === null ? "···" : <Ticker value={tokens(raw)} decimals={decimals} roll={roll} prefix="$" />);

  const faucetButton: ReactNode = faucet ? (
    <button type="button" className={d.faucet} onClick={fct.click} disabled={fct.phase === "sending"} aria-busy={fct.phase === "sending" || undefined}>
      <span className={d.faucetDrop} aria-hidden="true" />
      {fct.phase === "sending" || fct.phase === "want" ? (me ? "Sending…" : "Connect to claim…") : fct.phase === "sent" ? "Received ✓" : `Get ${faucetAmount} test stables`}
    </button>
  ) : null;

  const tilesBlock = (
    <section className={d.protocol} aria-label={`Across ${net}`}>
      <h2 className={d.sectionTitle}>
        Across the protocol <span>· Cardano {net}</span>
      </h2>
      <dl className={d.tiles}>
        <Tile color="#9DC4F5" icon={TILE_ICON.active} label="Active streams" value={dash(String(active))} note="scheduled, in a cliff, streaming or paused" />
        <Tile color="#C8EBCF" icon={TILE_ICON.accrued} label="Accrued, unclaimed" value={tick(accrued, 4)} note="earned by recipients, not yet withdrawn" />
        <Tile color="#FFCADC" icon={TILE_ICON.free} label="Withdrawable now" value={tick(free, 4)} note="past the cliff, ready to take" />
        <Tile color="#FFD0C9" icon={TILE_ICON.fees} label="Fees collected" value={dash(protocol ? usd(protocol.fees) : "")} note="1% of each withdrawal, in the treasury" />
      </dl>
    </section>
  );
  const mixCard = (
      <section className={`${d.card} ${d.mix} ${me ? "" : d.mixWide}`} aria-label="Token mix">
        <div className={d.cardHead}>
          <h2 className={d.cardTitle}>Token mix</h2>
          <span className={d.cardMeta}>locked, by stablecoin</span>
        </div>
        <div className={d.mixBar} role="img" aria-label={mix.map((m) => `${m.token} ${(ratio(m.value, lockedNow) * 100).toFixed(0)}%`).join(", ")}>
          {mix
            .filter((m) => m.value > 0n)
            .map((m, i) => (
              <span key={m.token} style={{ width: `${ratio(m.value, lockedNow) * 100}%`, background: MIX_COLOR[m.token], animationDelay: `${i * 0.08}s` }} />
            ))}
        </div>
        <ul className={d.mixList}>
          {mix.map((m) => (
            <li key={m.token}>
              <span className={d.mixSwatch} style={{ background: MIX_COLOR[m.token] }} />
              <TokenIcon token={m.token} size={22} />
              <span className={d.mixName}>{m.token}</span>
              <span className={d.mixValue}>{dash(usd(m.value))}</span>
              <span className={d.mixPct}>{loading ? "" : `${(ratio(m.value, lockedNow) * 100).toFixed(0)}%`}</span>
            </li>
          ))}
        </ul>
      </section>
  );

  return (
    <main className={`${r.page} ${d.page}`}>
      <header className={d.head}>
        <div className={d.headRow}>
          <span className={d.hello}>
            <span className={d.liveDot} aria-hidden="true" />
            {sec === null ? "Live" : greeting(new Date().getHours())} · Cardano {net}
          </span>
          {milestone && (
            <span className={d.milestone} key={`${milestone.token}:${milestone.value}`} title="Everything streamed to this wallet so far, in one token">
              🎉 {milestone.value.toLocaleString("en-US")} {milestone.token} streamed to you
            </span>
          )}
        </div>
        <h1 className={`${r.title} ah-display`}>Dashboard</h1>
        <p className={d.sub}>{me ? "Your money, moving by the second. Every figure is read from the stream contract." : "Every figure is read from the stream contract and moves with the clock."}</p>
      </header>

      <Dock />

      {/* ----- Hero: your tank and the seesaw, or the protocol's tank and its flow ----- */}
      <div className={d.heroRow}>
        {me ? (
          personalReady ? (
            <PersonalTank streams={mine} me={me} now={t} networkLabel={net} lastTx={lastTx} faucet={faucetButton} />
          ) : (
            <TankSkeleton networkLabel={net} />
          )
        ) : (
          <ProtocolTank
            locked={lockedNow}
            streamed={streamedNow}
            share={protoShare}
            loading={loading || sec === null}
            networkLabel={net}
            actions={
              <>
                <button type="button" className={d.connectCta} onClick={openWallet}>
                  Connect wallet
                </button>
                {faucetButton}
              </>
            }
          />
        )}

        {me ? (
          <Seesaw flow={flow} />
        ) : (
          <section className={d.flow} aria-label="Flow">
            <span className={d.kickerDark}>Flowing right now</span>
            <span className={`${d.flowBig} ah-display`}>{dash(usd(perDay))}</span>
            <span className={d.flowUnit}>a day, across {loading ? "··" : plural(active, "live stream")}</span>
            <div className={d.flowPipe} aria-hidden="true">
              <span />
            </div>
            <span className={d.flowSec}>{tick(perDay / 86_400n, 6)} every second</span>
          </section>
        )}
      </div>
      {fct.phase === "error" && fct.message && (
        <p className={d.faucetError} role="alert">
          Faucet: {fct.message}
        </p>
      )}

      {/* ----- Live lanes: every stream the wallet sends or holds ----- */}
      {me && !personalReady && (
        <section className={d.card} aria-label="Your live streams">
          <Loading heights={[60, 60, 60]} />
        </section>
      )}
      {personalReady && laneTotal > 0 && <Lanes lanes={lanes} total={laneTotal} now={t} />}

      {/* ----- The protocol in four figures, then activity (wallet) beside the token mix, rows of equal height ----- */}
      {tilesBlock}
      {me ? (
        <div className={d.split}>
          {personalReady ? (
            <Activity items={feed} next={next} now={t} />
          ) : (
            <section className={d.card} aria-label="Activity">
              <Loading heights={[52, 52, 52, 52]} />
            </section>
          )}
          {mixCard}
        </div>
      ) : (
        mixCard
      )}
    </main>
  );
}
