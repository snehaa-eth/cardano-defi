"use client";

import type { CSSProperties } from "react";
import { usd } from "@/lib/format";
import type { Flow } from "./dashMath";
import w from "./Seesaw.module.css";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Money in vs out, per day: a balance beam on the landing's yellow. Each pan carries the wallet's real streaming rate
 * (in: streams it holds, out: streams it sent; paused and finished streams weigh nothing), and the beam tilts toward
 * the heavier side, at most ±8°, gliding when a rate changes.
 */
export function Seesaw({ flow }: { flow: Flow }) {
  const { inPerDay, outPerDay, net, tilt } = flow;
  const idle = inPerDay === 0n && outPerDay === 0n;
  const sign = net > 0n ? "+" : net < 0n ? "−" : "±";
  const abs = net < 0n ? -net : net;
  return (
    <section className={w.card} aria-label="Money in vs out">
      <div className={w.head}>
        <span className={w.kicker}>Money in vs out</span>
        <span className={w.meta}>per day, right now</span>
      </div>

      <div className={w.net}>
        <span className={`${w.netValue} ah-display`}>
          {sign}
          {usd(abs)}
        </span>
        <span className={w.netLabel}>{idle ? "nothing flowing yet" : net >= 0n ? "net a day, coming in" : "net a day, going out"}</span>
      </div>

      <div className={w.stage} role="img" aria-label={`In ${usd(inPerDay)} a day, out ${usd(outPerDay)} a day`}>
        <div className={w.beam} style={{ "--tilt": `${tilt}deg`, "--counter": `${-tilt}deg` } as CSSProperties}>
          <span className={w.bar} />
          <span className={`${w.pan} ${w.panIn}`}>
            <span className={w.hang} />
            <span className={w.weight}>
              <b>+{usd(inPerDay)}</b>
              <small>/day in</small>
            </span>
          </span>
          <span className={`${w.pan} ${w.panOut}`}>
            <span className={w.hang} />
            <span className={w.weight}>
              <b>−{usd(outPerDay)}</b>
              <small>/day out</small>
            </span>
          </span>
        </div>
        <span className={w.fulcrum} />
      </div>

      <div className={w.foot}>
        <span>from {plural(flow.inCount, "stream")}</span>
        <span>to {plural(flow.outCount, "stream")}</span>
      </div>
    </section>
  );
}
