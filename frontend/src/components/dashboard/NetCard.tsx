"use client";

import { Ticker, tokens } from "@/components/motion/Ticker";
import { usd } from "@/lib/format";
import { ratio, type Flow } from "./dashMath";
import n from "./NetCard.module.css";

const plural = (k: number, word: string) => `${k} ${word}${k === 1 ? "" : "s"}`;
const abs = (x: bigint) => (x < 0n ? -x : x);

/** A per-second rate as a ticker: four places once it is worth a tenth of a cent a second, six below that. */
function PerSecond({ perDay, sign }: { perDay: bigint; sign: string }) {
  const perSec = abs(perDay) / 86_400n;
  return <Ticker value={tokens(perSec)} decimals={perSec >= 1_000n ? 4 : 6} roll={2} prefix={`${sign}$`} />;
}

/**
 * The one yellow card. With a wallet: the net a day (in − out, from each stream's real rate right now), the two sides
 * on slim bars scaled to the larger, and the net per second. Without one: what the whole protocol streams a day, per
 * second, across how many streams. Same layout, so the page doesn't jump when a wallet connects.
 */
export function NetCard({ flow }: { flow: Flow }) {
  const { inPerDay, outPerDay, net } = flow;
  const big = inPerDay > outPerDay ? inPerDay : outPerDay;
  const sign = net > 0n ? "+" : net < 0n ? "−" : "";
  const idle = big === 0n;
  return (
    <section className={n.card} aria-label="Net flow per day">
      <span className={n.kicker}>Net flow</span>
      <div className={n.main}>
        <span className={`${n.big} ah-display`}>
          {sign}
          {usd(abs(net))}
        </span>
        <span className={n.unit}>
          /day<span className={n.netWord}>{idle ? " · nothing flowing yet" : " net"}</span>
        </span>
      </div>
      <div className={n.sides}>
        <Side label="in" value={`+${usd(inPerDay)}`} share={ratio(inPerDay, big)} tone="in" note={plural(flow.inCount, "stream")} />
        <Side label="out" value={`−${usd(outPerDay)}`} share={ratio(outPerDay, big)} tone="out" note={plural(flow.outCount, "stream")} />
      </div>
      <span className={n.sec}>{idle ? "Start or receive a stream to see it here." : <><PerSecond perDay={net} sign={sign} /> every second</>}</span>
    </section>
  );
}

function Side({ label, value, share, tone, note }: { label: string; value: string; share: number; tone: "in" | "out"; note: string }) {
  return (
    <div className={n.side} data-tone={tone}>
      <span className={n.sideHead}>
        <span className={n.sideLabel}>{label}</span>
        <b>{value}</b>
        <span className={n.sideNote}>{note}</span>
      </span>
      <span className={n.bar} aria-hidden="true">
        <span style={{ transform: `scaleX(${share})` }} />
      </span>
    </div>
  );
}

/** No wallet: the protocol flowing right now, in the same card. */
export function ProtocolFlowCard({ perDay, active, loading }: { perDay: bigint; active: number; loading: boolean }) {
  return (
    <section className={n.card} aria-label="Flowing right now">
      <span className={n.kicker}>
        <span className={n.liveDot} aria-hidden="true" />
        Flowing right now
      </span>
      <div className={n.main}>
        <span className={`${n.big} ah-display`}>{loading ? "···" : usd(perDay)}</span>
        <span className={n.unit}>/day</span>
      </div>
      <span className={n.across}>across {loading ? "··" : plural(active, "stream")} on chain</span>
      <span className={n.sec}>{loading ? "···" : <PerSecond perDay={perDay} sign="" />} every second</span>
    </section>
  );
}
