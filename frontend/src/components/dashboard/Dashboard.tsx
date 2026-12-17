"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Loading } from "@/components/region/Region";
import r from "@/components/region/Region.module.css";
import { NETWORKS } from "@/lib/networks";
import { TeamStrip } from "@/components/team/TeamStrip";
import { type LastTx, type Protocol, useNow, useStore } from "@/lib/store";
import { locked, ratePerDayRaw, type Stream, state, streamed } from "@/lib/stream";
import { bestMilestone, flowPerDay, historyFeed, pickLanes, ratio, sampleLanes } from "./dashMath";
import { PersonalTank, ProtocolTank, TankSkeleton } from "./Hero";
import { NetCard, ProtocolFlowCard } from "./NetCard";
import { SampleCard, StreamsCard } from "./StreamsCard";
import { StatTiles } from "./StatTiles";
import d from "./Dashboard.module.css";

const sumOf = (list: Stream[], fn: (x: Stream) => bigint) => list.reduce((a, x) => a + fn(x), 0n);

/** Lanes and history rows the card shows; See all goes to /streams. */
const MAX_ROWS = 5;
/** Read-only sample lanes without a wallet. */
const SAMPLE_ROWS = 3;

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

/** Screen 1 · Dashboard, at /dashboard: reads the store, then draws DashboardView. */
export function Dashboard() {
  const { ready, streams, protocol, network, me, openWallet, lastTx, faucet, faucetAmount } = useStore();
  const fct = useFaucet();
  const faucetButton: ReactNode = faucet ? (
    <button type="button" className={me ? d.faucetQuiet : d.faucet} onClick={fct.click} disabled={fct.phase === "sending"} aria-busy={fct.phase === "sending" || undefined}>
      <span className={d.faucetDrop} aria-hidden="true" />
      {fct.phase === "sending" || fct.phase === "want" ? (me ? "Sending…" : "Connect to claim…") : fct.phase === "sent" ? "Received ✓" : `Get ${faucetAmount} test stables`}
    </button>
  ) : null;
  return (
    <DashboardView
      ready={ready}
      streams={streams}
      protocol={protocol}
      networkLabel={NETWORKS[network].label}
      me={me}
      lastTx={lastTx}
      faucet={faucetButton}
      faucetError={fct.phase === "error" ? fct.message : null}
      openWallet={openWallet}
      top={<TeamStrip />}
    />
  );
}

/**
 * The dashboard itself, from plain data. With a wallet: what streams to you (the tank: claimable now, the water at the
 * share of your incoming deposits streamed, Claim on the surface) beside the net a day (the yellow card), then your
 * streams as live lanes, with a History tab. Without one: the protocol's tank with the two ways in, what it streams a
 * day, and a few of its real streams, read-only. Every number comes from the stream maths.
 */
export function DashboardView({
  ready,
  streams,
  protocol,
  networkLabel: net,
  me,
  lastTx,
  faucet,
  faucetError,
  openWallet,
  top,
}: {
  ready: boolean;
  streams: Stream[];
  protocol: Protocol | null;
  networkLabel: string;
  me: string | null;
  lastTx: LastTx | null;
  faucet: ReactNode;
  faucetError: string | null;
  openWallet: () => void;
  /** Something that can't wait, above the tank. */
  top?: ReactNode;
}) {
  // Money figures move once a second (their last digits roll); the lanes glide between those seconds.
  const sec = useNow(1000);
  const t = sec ?? 0;
  const loading = protocol === null || sec === null;

  // ----- the protocol, every stream at the script
  const all = (protocol?.streams ?? []).filter((x) => x.token !== "ADA");
  const live = all.filter((x) => !x.nft.burned);
  const lockedNow = sumOf(all, (x) => locked(x));
  const streamedNow = sumOf(live, (x) => streamed(x, t));
  const protoShare = ratio(streamedNow, sumOf(live, (x) => x.deposit));
  const perDay = sumOf(all, (x) => ratePerDayRaw(x, t));
  const active = all.filter((x) => ["scheduled", "cliff", "streaming", "paused"].includes(state(x, t))).length;

  // ----- the wallet
  const mine = streams.filter((x) => x.token !== "ADA");
  const personalReady = Boolean(me) && ready && sec !== null;

  let hero: ReactNode;
  let below: ReactNode;
  if (me) {
    if (personalReady) {
      const { lanes, total } = pickLanes(mine, me, t, MAX_ROWS);
      hero = (
        <>
          <PersonalTank streams={mine} me={me} now={t} networkLabel={net} lastTx={lastTx} faucet={faucet} milestone={bestMilestone(mine, me, t)} />
          <NetCard flow={flowPerDay(mine, me, t)} />
        </>
      );
      below = <StreamsCard lanes={lanes} total={total} history={historyFeed(mine, MAX_ROWS)} now={t} />;
    } else {
      hero = (
        <>
          <TankSkeleton networkLabel={net} />
          <NetCard flow={flowPerDay([], me, t)} />
        </>
      );
      below = (
        <section className={d.card} aria-label="Your streams" aria-busy="true">
          <Loading heights={[60, 60, 60]} />
        </section>
      );
    }
  } else {
    hero = (
      <>
        <ProtocolTank
          locked={lockedNow}
          streamed={streamedNow}
          share={protoShare}
          loading={loading}
          networkLabel={net}
          actions={
            <>
              <button type="button" className={d.connectCta} onClick={openWallet}>
                Connect wallet
              </button>
              {faucet}
            </>
          }
        />
        <ProtocolFlowCard perDay={perDay} active={active} loading={loading} />
      </>
    );
    below = loading ? (
      <section className={d.card} aria-label={`Live on ${net}`} aria-busy="true">
        <Loading heights={[60, 60, 60]} />
      </section>
    ) : (
      <SampleCard lanes={sampleLanes(live, t, SAMPLE_ROWS)} now={t} network={net} />
    );
  }

  return (
    <main className={`${r.page} ${d.root}`}>
      <h1 className={d.srOnly}>Dashboard</h1>
      {top}
      <div className={d.hero}>{hero}</div>
      {faucetError && (
        <p className={d.faucetError} role="alert">
          Faucet: {faucetError}
        </p>
      )}
      <StatTiles protocol={protocol} now={t} loading={loading} networkLabel={net} />
      {below}
    </main>
  );
}
