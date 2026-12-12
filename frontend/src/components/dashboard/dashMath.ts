/**
 * The dashboard's own sums, as pure functions over ../../lib/stream's maths so they can be tested with `node --test`:
 * the wallet's money in vs out per day (the seesaw), the geometry of each live lane, the activity feed, the share of
 * the wallet's incoming deposits already streamed (the hero's water) and the round-number milestones.
 *
 * Imports carry the .ts extension so `node --test` runs this module as is (like ../../lib/claim.ts).
 */

import { dayOf, finished, ratePerDayRaw, state, streamed, type Stream, type StreamEvent, type StreamState, type Token } from "../../lib/stream.ts";

/* ---------------------------------------------------------------- money in vs out */

export interface Flow {
  /** Raw units a day streaming to the wallet (streams it holds the NFT of). */
  inPerDay: bigint;
  /** Raw units a day the wallet streams out (streams it sent). */
  outPerDay: bigint;
  /** in − out. */
  net: bigint;
  /** The beam's tilt in degrees, ±maxDeg: positive (clockwise) lowers the right, "out", side. */
  tilt: number;
  /** Streams contributing to each side (rate above zero right now). */
  inCount: number;
  outCount: number;
}

/**
 * Per-day inflow and outflow of the wallet `me` at `now`, from each stream's real rate (0 while paused, cancelled or
 * finished). A stream to yourself counts on both sides. Stablecoins are summed 1:1, like the dashboard's dollar totals.
 */
export function flowPerDay(streams: Stream[], me: string | null, now: number, maxDeg = 8): Flow {
  let inPerDay = 0n;
  let outPerDay = 0n;
  let inCount = 0;
  let outCount = 0;
  if (me) {
    for (const s of streams) {
      if (s.token === "ADA") continue;
      const r = ratePerDayRaw(s, now);
      if (r <= 0n) continue;
      if (s.recipient === me) {
        inPerDay += r;
        inCount++;
      }
      if (s.sender === me) {
        outPerDay += r;
        outCount++;
      }
    }
  }
  return { inPerDay, outPerDay, net: inPerDay - outPerDay, tilt: tiltOf(inPerDay, outPerDay, maxDeg), inCount, outCount };
}

/** The beam's angle: the heavier side goes down, in proportion to the difference over the larger side, ±maxDeg. */
export function tiltOf(inPerDay: bigint, outPerDay: bigint, maxDeg = 8): number {
  const big = inPerDay > outPerDay ? inPerDay : outPerDay;
  if (big <= 0n) return 0;
  // Basis points of the larger side, so huge bigints never lose precision in a Number.
  const bps = Number(((outPerDay - inPerDay) * 10_000n) / big);
  return Math.round(((bps / 10_000) * maxDeg) * 100) / 100;
}

/* ---------------------------------------------------------------- lanes */

export interface Lane {
  stream: Stream;
  direction: "in" | "out" | "self";
  state: StreamState;
  /** 0–1: streamed / deposit, where the dot sits. */
  share: number;
  /** 0–1: where the cliff ends along the track (0 for a plain linear stream). */
  cliff: number;
  day: number;
  days: number;
  /** The stream's schedule rate (raw units a day), shown even while paused. */
  nominalPerDay: bigint;
}

/** deposit × 86 400 / window: what the stream pays a day when running. */
export function nominalPerDay(s: Stream): bigint {
  return s.end > s.start ? (s.deposit * 86_400n) / BigInt(s.end - s.start) : 0n;
}

/** part / whole as 0–1, to 1/10 000. */
export function ratio(part: bigint, whole: bigint): number {
  if (whole <= 0n) return 0;
  const r = Number((part * 10_000n) / whole) / 10_000;
  return Math.min(1, Math.max(0, r));
}

/** One lane's geometry at `now`. */
export function laneOf(s: Stream, me: string | null, now: number): Lane {
  const st = state(s, now);
  const { day, total } = dayOf(s, now);
  const window = s.end - s.start;
  const cliff = window > 0 && s.cliff > s.start ? Math.min(1, (s.cliff - s.start) / window) : 0;
  return {
    stream: s,
    direction: s.sender === me && s.recipient === me ? "self" : s.recipient === me ? "in" : "out",
    state: st,
    share: st === "done" ? 1 : ratio(streamed(s, now), s.deposit),
    cliff,
    day,
    days: total,
    nominalPerDay: nominalPerDay(s),
  };
}

const ORDER: Record<StreamState, number> = { streaming: 0, cliff: 1, paused: 2, scheduled: 3, done: 4, cancelled: 5 };

/**
 * The wallet's live lanes: every stream it sends or holds that is not finished, running ones first (then cliff,
 * paused, scheduled, done-but-unclaimed), at most `max`. `total` is how many there were before the cut.
 */
export function pickLanes(streams: Stream[], me: string | null, now: number, max = 6): { lanes: Lane[]; total: number } {
  if (!me) return { lanes: [], total: 0 };
  const all = streams
    .filter((s) => (s.sender === me || s.recipient === me) && !finished(s, now))
    .map((s) => laneOf(s, me, now))
    .sort((a, b) => ORDER[a.state] - ORDER[b.state] || b.share - a.share || a.stream.id.localeCompare(b.stream.id));
  return { lanes: all.slice(0, max), total: all.length };
}

/* ---------------------------------------------------------------- the hero */

/** Share (0–1) of the deposits of the wallet's incoming, unfinished streams already streamed. */
export function incomingShare(streams: Stream[], me: string | null, now: number): number {
  if (!me) return 0;
  let dep = 0n;
  let done = 0n;
  for (const s of streams) {
    if (s.recipient !== me || finished(s, now)) continue;
    dep += s.deposit;
    done += streamed(s, now);
  }
  return ratio(done, dep);
}

/* ---------------------------------------------------------------- activity */

export interface Activity extends StreamEvent {
  stream: Stream;
  /** Unique across the feed: one transaction can touch several streams. */
  key: string;
}

/** Every recorded event of the wallet's streams, newest first, at most `max`. Events come from the chain's history. */
export function activityFeed(streams: Stream[], max = 8): Activity[] {
  return streams
    .flatMap((s) => s.events.map((e, i) => ({ ...e, stream: s, key: `${s.id}:${e.txHash}:${e.kind}:${i}` })))
    .sort((a, b) => b.time - a.time || a.key.localeCompare(b.key))
    .slice(0, max);
}

/** `just now`, `42 s ago`, `5 min ago`, `3 h ago`, `2 d ago`. */
export function ago(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 10) return "just now";
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86_400)} d ago`;
}

/* ---------------------------------------------------------------- delight */

export function greeting(hour: number): string {
  return hour < 5 ? "Working late" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

/** Round numbers worth a cheer, in whole tokens. */
export const MILESTONES = [10, 25, 50, 100, 250, 500, 1_000, 2_500, 5_000, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000];

/** The largest milestone `raw` (6-decimal units) has reached, or null below the first. */
export function milestoneOf(raw: bigint): number | null {
  let hit: number | null = null;
  for (const m of MILESTONES) if (raw >= BigInt(m) * 1_000_000n) hit = m;
  return hit;
}

/**
 * The best milestone streamed to the wallet: per token, everything its received streams have streamed so far (finished
 * ones included), and the token with the highest milestone reached.
 */
export function bestMilestone(streams: Stream[], me: string | null, now: number): { token: Token; value: number } | null {
  if (!me) return null;
  const per = new Map<Token, bigint>();
  for (const s of streams) if (s.recipient === me) per.set(s.token, (per.get(s.token) ?? 0n) + streamed(s, now));
  let best: { token: Token; value: number } | null = null;
  for (const [token, raw] of per) {
    const m = milestoneOf(raw);
    if (m !== null && (!best || m > best.value)) best = { token, value: m };
  }
  return best;
}
