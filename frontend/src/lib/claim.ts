/**
 * The recipient's side, summed: what every stream this wallet holds has accrued and can withdraw right now, per token,
 * with the 1% fee and the net, and which streams the next Withdraw All transaction takes. Pure functions over ./stream's
 * maths (withdrawable, feeOn, state), so /claim, the dashboard reminder and the tests agree with the stream detail page.
 *
 * Imports carry the .ts extension so `node --test` runs this module as is (like ./stream.test.ts).
 */

import { BATCH_MAX, feeOn, finished, state, streamed, withdrawable, type Stream, type Token } from "./stream.ts";

/**
 * The store's withdraw builds the transaction with its validity lower bound a minute before now, and the validator pays
 * what had accrued at that bound (spec/stream.md: Withdraw reads `now` from the lower bound). Kept in step with
 * `withdrawIds` in ./store.tsx.
 */
export const SETTLE_LAG_S = 60;

/** One transaction claims at most this many streams (the store slices to 5; tx size and script budget). */
export const WITHDRAW_MAX = BATCH_MAX;

export interface TokenTotal {
  token: Token;
  /** Accrued and withdrawable, before the fee. */
  gross: bigint;
  /** The fee, summed per stream: the validator floors 1% of each payout separately. */
  fee: bigint;
  /** What the wallet receives. */
  net: bigint;
  /** Streams contributing. */
  count: number;
}

export interface ClaimSummary {
  /** Streams this wallet holds the NFT of and that are not finished. */
  received: Stream[];
  /** Of those, the ones with something withdrawable now, largest first. */
  claimable: Stream[];
  /** Per token, every claimable stream. Tokens in first-seen order of `claimable` (largest stream first). */
  totals: TokenTotal[];
  /** The ids the next Withdraw All takes: due at the transaction's lower bound, largest first, at most WITHDRAW_MAX. */
  batch: string[];
  /** Per token, just the streams in `batch`. */
  batchTotals: TokenTotal[];
  /** Claimable streams left for a later transaction. */
  more: number;
  /** Received streams paused by their sender (accrual frozen; what had accrued is still withdrawable). */
  paused: Stream[];
}

/** Per token gross, fee and net over `list`, each stream's amount taken by `amountOf`. */
export function sumByToken(list: Stream[], amountOf: (s: Stream) => bigint): TokenTotal[] {
  const out = new Map<Token, TokenTotal>();
  for (const s of list) {
    const gross = amountOf(s);
    if (gross <= 0n) continue;
    const t = out.get(s.token) ?? { token: s.token, gross: 0n, fee: 0n, net: 0n, count: 0 };
    const fee = feeOn(gross);
    t.gross += gross;
    t.fee += fee;
    t.net += gross - fee;
    t.count += 1;
    out.set(s.token, t);
  }
  return [...out.values()];
}

const byAmountDesc = (now: number) => (a: Stream, b: Stream) => {
  const d = withdrawable(b, now) - withdrawable(a, now);
  return d > 0n ? 1 : d < 0n ? -1 : a.id.localeCompare(b.id);
};

/** Everything /claim shows, for the wallet `me` at `now` (unix seconds). */
export function claimSummary(streams: Stream[], me: string | null, now: number): ClaimSummary {
  if (!me) return { received: [], claimable: [], totals: [], batch: [], batchTotals: [], more: 0, paused: [] };
  const received = streams.filter((s) => s.recipient === me && !finished(s, now));
  const claimable = received.filter((s) => withdrawable(s, now) > 0n).sort(byAmountDesc(now));
  const settle = now - SETTLE_LAG_S;
  const due = claimable.filter((s) => withdrawable(s, settle) > 0n);
  const batchStreams = due.slice(0, WITHDRAW_MAX);
  const at = (s: Stream) => withdrawable(s, now);
  return {
    received,
    claimable,
    totals: sumByToken(claimable, at),
    batch: batchStreams.map((s) => s.id),
    batchTotals: sumByToken(batchStreams, at),
    more: claimable.length - batchStreams.length,
    paused: received.filter((s) => s.pausedAt !== null && s.cancelledAt === null),
  };
}

export interface NextUnlock {
  stream: Stream;
  /** Unix seconds. */
  at: number;
  /** "cliff": a lump unlocks at the cliff; "start": the stream starts accruing. */
  kind: "cliff" | "start";
  /** What becomes withdrawable at `at` (0 for a plain start). */
  amount: bigint;
}

/**
 * When the next amount unlocks among received streams with nothing withdrawable yet: the earliest future cliff or
 * start. Paused streams never unlock on their own (accrual is frozen until the sender resumes), so they are skipped.
 */
export function nextUnlock(streams: Stream[], me: string | null, now: number): NextUnlock | null {
  if (!me) return null;
  let best: NextUnlock | null = null;
  for (const s of streams) {
    if (s.recipient !== me || finished(s, now) || s.pausedAt !== null || s.nft.burned) continue;
    const st = state(s, now);
    if (st !== "scheduled" && st !== "cliff") continue;
    const cliffLump = s.cliff > s.start;
    const at = cliffLump ? s.cliff : s.start;
    if (at <= now) continue;
    const amount = cliffLump ? streamed(s, at) - s.withdrawn : 0n;
    if (!best || at < best.at) best = { stream: s, at, kind: cliffLump ? "cliff" : "start", amount: amount > 0n ? amount : 0n };
  }
  return best;
}

/** At least one token has `min` raw units or more waiting: the dashboard reminder's threshold. */
export function worthReminding(totals: TokenTotal[], min: bigint): boolean {
  return totals.some((t) => t.gross >= min);
}
