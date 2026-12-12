"use client";

import Link from "next/link";
import { StreamMeter, type MeterMode } from "@/components/ahead/StreamMeter";
import { TokenIcon } from "@/components/ahead/TokenIcon";
import { Ticker, tokens } from "@/components/motion/Ticker";
import { contactName } from "@/lib/contacts";
import { countdown, ratePerDay, shortAddress } from "@/lib/format";
import { streamed } from "@/lib/stream";
import type { Lane } from "./dashMath";
import l from "./Lanes.module.css";

const METER: Record<Lane["state"], MeterMode> = { scheduled: "draft", cliff: "cliff", streaming: "streaming", paused: "paused", done: "done", cancelled: "cancelled" };

const who = (a: string) => (a ? (contactName(a) ?? shortAddress(a)) : "·");

const STATE_LABEL: Partial<Record<Lane["state"], string>> = { paused: "Paused", cliff: "In cliff", scheduled: "Scheduled", done: "Done · unclaimed" };

/**
 * One horizontal lane per stream: a slim track (the cliff hatched), a glowing dot at the share streamed right now,
 * moving with the clock. Paused lanes freeze and turn pink; finished ones fill mint. The whole lane links to the
 * stream. Read-only sample lanes (no wallet) name both ends by address.
 */
export function LaneList({ lanes, now }: { lanes: Lane[]; now: number }) {
  return (
    <ul className={l.list}>
      {lanes.map((lane) => (
        <LaneRow key={lane.stream.id} lane={lane} now={now} />
      ))}
    </ul>
  );
}

function LaneRow({ lane, now }: { lane: Lane; now: number }) {
  const s = lane.stream;
  const view = lane.direction === "view";
  const from = view || lane.direction === "in" ? who(s.sender) : "You";
  const to = view || lane.direction === "out" ? who(s.recipient) : "You";
  const tip =
    lane.state === "scheduled"
      ? `Starts in ${countdown(s.start - now)} · ${ratePerDay(lane.nominalPerDay)}/day`
      : `Day ${lane.day} of ${lane.days} · ${ratePerDay(lane.nominalPerDay)}/day`;
  const label = STATE_LABEL[lane.state];
  return (
    <li>
      <Link
        href={`/streams/${s.id}`}
        className={l.lane}
        data-state={lane.state}
        data-dir={lane.direction}
        aria-label={`${s.name}, ${from}${s.recipient || !view ? ` to ${to}` : ""}, ${(lane.share * 100).toFixed(1)}% streamed. ${tip}`}
      >
        <span className={l.label}>
          <TokenIcon token={s.token} size={28} />
          <span className={l.names}>
            <span className={l.name}>{s.name}</span>
            <span className={l.route}>
              <span className={from === "You" ? l.you : undefined}>{from}</span>
              {s.recipient || !view ? (
                <>
                  <span className={l.arrow} aria-hidden="true">
                    →
                  </span>
                  <span className={to === "You" ? l.you : undefined}>{to}</span>
                </>
              ) : null}
              {label && <span className={l.state}>{label}</span>}
            </span>
          </span>
        </span>

        {/* Neeraj's cell meter from the single stream page, one slim row: green streamed, yellow behind a cliff, pink frozen. */}
        <span className={`${l.track} ${l.meterWrap}`} aria-hidden="true" title={tip}>
          <span className={l.meter}>
            <StreamMeter compact deposit={s.deposit} streamed={streamed(s, now)} token={s.token} mode={METER[lane.state]} />
          </span>
          <span className={l.meta}>{tip}</span>
        </span>

        <span className={l.amount}>
          <Ticker value={tokens(streamed(s, now))} decimals={4} roll={3} unit={s.token} />
          <span className={l.pct}>{(lane.share * 100).toFixed(1)}%</span>
        </span>
      </Link>
    </li>
  );
}
