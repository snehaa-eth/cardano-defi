"use client";

import Link from "next/link";
import type { CSSProperties } from "react";
import { StreamMeter, type MeterMode } from "@/components/ahead/StreamMeter";
import { TokenIcon } from "@/components/ahead/TokenIcon";
import { Ticker, tokens } from "@/components/motion/Ticker";
import { contactName } from "@/lib/contacts";
import { countdown, ratePerDay, shortAddress } from "@/lib/format";
import { streamed } from "@/lib/stream";
import type { Lane } from "./dashMath";
import l from "./Lanes.module.css";

const who = (a: string) => (a ? (contactName(a) ?? shortAddress(a)) : "·");

const METER: Record<Lane["state"], MeterMode> = { scheduled: "draft", cliff: "cliff", streaming: "streaming", paused: "paused", done: "done", cancelled: "cancelled" };

const STATE_LABEL: Partial<Record<Lane["state"], string>> = { paused: "Paused", cliff: "In cliff", scheduled: "Scheduled", done: "Done · unclaimed" };

/**
 * One horizontal lane per live stream of the wallet, with the single stream page's cell meter in one slim row: the
 * cells fill green with the clock (yellow behind a cliff, pink while paused). The whole lane links to the stream.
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

        <span className={l.mid}>
          {/* The single stream page's cell meter, one slim row: green streamed, yellow behind a cliff, pink frozen. */}
          <span className={l.meter} aria-hidden="true">
            <StreamMeter compact deposit={s.deposit} streamed={streamed(s, now)} token={s.token} mode={METER[lane.state]} />
          </span>
          <span className={l.meta} aria-hidden="true">
            <span>{lane.state === "scheduled" ? `Starts in ${countdown(s.start - now)}` : `Day ${lane.day} of ${lane.days}`}</span>
            <span>
              {ratePerDay(lane.nominalPerDay)} {s.token}/day
            </span>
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
