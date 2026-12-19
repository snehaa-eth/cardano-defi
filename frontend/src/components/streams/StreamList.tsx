"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import dash from "@/components/dashboard/Dashboard.module.css";
import tank from "@/components/motion/Tank.module.css";
import { Ticker } from "@/components/motion/Ticker";
import { Chip, type ChipVariant, TokenChip } from "@/components/ahead/Chip";
import { ChevronGlyph } from "@/components/ahead/glyphs";
import { amt, countdown, shortAddress } from "@/lib/format";
import { contactName } from "@/lib/contacts";
import { dayOf, state, streamed, withdrawable, type Stream, type StreamState } from "@/lib/stream";
import s from "./Streams.module.css";

/** The page frame from the dashboard; the tank, water and flow card from the shared motion styles. */
const d: Record<string, string> = { ...dash, ...tank };

export const STATE_CHIP: Record<StreamState, [ChipVariant, string]> = {
  scheduled: ["owed", "Not started"],
  cliff: ["pending", "Before cliff"],
  streaming: ["resting", "Streaming"],
  paused: ["blocked", "Paused"],
  done: ["repaid", "Finished"],
  cancelled: ["blocked", "Cancelled"],
};

/** The thin bar: streamed share of the deposit, in the meter's states. */
export function StreamBar({ stream, now }: { stream: Stream; now: number }) {
  const st = state(stream, now);
  const done = streamed(stream, now);
  const share = stream.deposit > 0n ? Number((done * 10_000n) / stream.deposit) / 100 : 0;
  return (
    <div className={s.bar} aria-hidden="true">
      {share > 0 && <span className={s.barFill} data-mode={st} style={{ width: `${share}%` }} />}
      <span className={s.barRest} data-mode={st} />
    </div>
  );
}

/** The status column: the stream's state when it isn't simply running, otherwise where it stands against its cliff. */
export function CliffStatus({ stream: m, now }: { stream: Stream; now: number }) {
  const st = state(m, now);
  if (st === "cliff") return <Chip variant="pending">Cliff in {countdown(m.cliff - now)}</Chip>;
  if (st !== "streaming") {
    const [v, l] = STATE_CHIP[st];
    return <Chip variant={v}>{l}</Chip>;
  }
  return m.cliff > m.start ? <Chip>Cliff passed</Chip> : <Chip>No cliff</Chip>;
}

/** One stream as a ledger row: name and counterparty, amount, Day X of Y with its bar, claimable now, cliff status. */
/**
 * Who sent a stream, as a badge: "You", "Team · name" for a team the wallet is an admin of, "Multisig" for another
 * script sender. Null for someone else's key.
 */
export function Origin({ stream: m, me }: { stream: Stream; me: string | null }) {
  if (m.team) return <span className={`${s.origin} ${s.originTeam}`}>Team · {m.team.name}</span>;
  if (m.senderScript) return <span className={`${s.origin} ${s.originTeam}`}>Team wallet</span>;
  if (me && m.sender === me) return <span className={s.origin}>You</span>;
  return null;
}

export function StreamRow({ stream: m, me, now, origin }: { stream: Stream; me: string | null; now: number; origin?: boolean }) {
  const outgoing = m.sender === me || Boolean(m.team);
  const other = outgoing ? m.recipient : m.sender;
  const { day, total } = dayOf(m, now);
  const claim = withdrawable(m, now);
  return (
    <Link href={`/streams/${m.id}`} className={s.row}>
      <span className={s.rowName}>
        <span className={s.rowTitle}>
          {m.name}
          {origin && <Origin stream={m} me={me} />}
        </span>
        <span className={s.rowWho}>
          {outgoing ? "To" : "From"} {!outgoing && m.team ? m.team.name : other ? (contactName(other) ?? shortAddress(other)) : "·"}
        </span>
      </span>
      <span className={s.rowToken}>
        <span className={s.rowAmount}>{amt(m.deposit, "headline")}</span>
        <TokenChip token={m.token} />
      </span>
      <span className={s.rowDay}>
        <span className="ah-label">{day === 0 ? "Not started" : `Day ${day}/${total}`}</span>
        <StreamBar stream={m} now={now} />
      </span>
      <span className={s.rowAmount}>
        {amt(claim, "headline")}
        <span className={s.rowOf}>to withdraw</span>
      </span>
      <span className={s.rowState}>
        <CliffStatus stream={m} now={now} />
      </span>
      <span className={s.rowChevron} aria-hidden="true">
        <ChevronGlyph />
      </span>
    </Link>
  );
}

/**
 * An empty list, in the dashboard's language: a small dark tank with a little water, a ghost "$0.000000 / s" where the
 * live rate would tick, one line saying why it's empty, and the one thing to do about it.
 */
export function EmptyTank({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className={s.emptyTank}>
      <div className={s.emptyText}>
        <span className={`${s.emptyGhost} ah-display`} aria-hidden="true">
          <Ticker value={0} decimals={6} roll={0} prefix="$" />
          <span className={s.emptyGhostUnit}>/ s</span>
        </span>
        <p className={s.emptyLine}>{children}</p>
        {action && <div className={s.emptyAction}>{action}</div>}
      </div>
      <div className={`${d.water} ${s.emptyWater}`} aria-hidden="true">
        <span className={`${d.waveBack} ${s.still}`} />
        <span className={`${d.waveFront} ${s.still}`} />
      </div>
    </div>
  );
}
