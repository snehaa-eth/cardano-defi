"use client";

import Link from "next/link";
import type { CSSProperties } from "react";
import { TokenIcon } from "@/components/ahead/TokenIcon";
import { Ticker, tokens } from "@/components/motion/Ticker";
import { contactName } from "@/lib/contacts";
import { countdown, ratePerDay, shortAddress } from "@/lib/format";
import { streamed } from "@/lib/stream";
import type { Lane } from "./dashMath";
import l from "./Lanes.module.css";

const who = (a: string) => (a ? (contactName(a) ?? shortAddress(a)) : "·");

const STATE_LABEL: Partial<Record<Lane["state"], string>> = { paused: "Paused", cliff: "In cliff", scheduled: "Scheduled", done: "Done · unclaimed" };

/**
 * One horizontal lane per live stream of the wallet: a slim track (the cliff hatched), a glowing dot at the share
 * streamed right now, moving with the clock. Paused lanes freeze and turn pink; finished ones fill mint. The whole lane
 * links to the stream.
 */
export function Lanes({ lanes, total, now }: { lanes: Lane[]; total: number; now: number }) {
  return (
    <section className={l.card} aria-label="Your live streams">
      <div className={l.head}>
        <h2 className={l.title}>
          Live lanes <span className={l.count}>{total}</span>
        </h2>
        <Link href="/streams" className={l.all}>
          See all →
        </Link>
      </div>
      <ul className={l.list}>
        {lanes.map((lane, i) => (
          <LaneRow key={lane.stream.id} lane={lane} now={now} index={i} />
        ))}
      </ul>
    </section>
  );
}

function LaneRow({ lane, now, index }: { lane: Lane; now: number; index: number }) {
  const s = lane.stream;
  const from = lane.direction === "in" ? who(s.sender) : "You";
  const to = lane.direction === "out" ? who(s.recipient) : "You";
  const tip =
    lane.state === "scheduled"
      ? `Starts in ${countdown(s.start - now)} · ${ratePerDay(lane.nominalPerDay)}/day`
      : `Day ${lane.day} of ${lane.days} · ${ratePerDay(lane.nominalPerDay)}/day`;
  const label = STATE_LABEL[lane.state];
  return (
    <li className={l.item} style={{ "--i": index } as CSSProperties}>
      <Link
        href={`/streams/${s.id}`}
        className={l.lane}
        data-state={lane.state}
        data-dir={lane.direction}
        aria-label={`${s.name}, ${from} to ${to}, ${(lane.share * 100).toFixed(1)}% streamed. ${tip}`}
      >
        <span className={l.label}>
          <TokenIcon token={s.token} size={28} />
          <span className={l.names}>
            <span className={l.name}>{s.name}</span>
            <span className={l.route}>
              <span className={lane.direction === "out" ? l.you : undefined}>{from}</span>
              <span className={l.arrow} aria-hidden="true">
                →
              </span>
              <span className={lane.direction !== "out" ? l.you : undefined}>{to}</span>
              {label && <span className={l.state}>{label}</span>}
            </span>
          </span>
        </span>

        <span className={l.track} aria-hidden="true">
          {lane.cliff > 0 && <span className={l.cliff} style={{ width: `${lane.cliff * 100}%` }} />}
          <span className={l.fill} style={{ transform: `scaleX(${lane.share})` }} />
          <span className={l.runner} style={{ transform: `translate3d(${lane.share * 100}%, 0, 0)` }}>
            <span className={l.dot} />
            <span className={l.tip}>{tip}</span>
          </span>
        </span>

        <span className={l.amount}>
          <Ticker value={tokens(streamed(s, now))} decimals={4} roll={3} unit={s.token} />
          <span className={l.pct}>{(lane.share * 100).toFixed(1)}%</span>
        </span>
      </Link>
    </li>
  );
}
