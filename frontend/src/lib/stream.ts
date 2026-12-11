/**
 * The stream model the UI renders. It mirrors the datum the v1 stream validator will hold, so the screens show what
 * the chain will enforce; until that validator exists, every value here is mock data (see mock.ts).
 *
 * Streaming on Cardano accrues at claim time, never with a transaction per second:
 *   streamed(t) = base + (deposit − base) × (t − start) / (end − start)
 * The validator evaluates this when someone withdraws, cancels, pauses or rebalances. The browser evaluates the same
 * formula every frame, so balances tick live while the chain settles only on a claim.
 *
 * `base` is what had streamed when the current segment began. A fresh stream has base 0; resume and rebalance start a
 * new segment (base = streamed so far, start = now), which is how the datum changes rate without a redeploy.
 */

export const TOKENS = ["USDM", "USDCx", "ADA"] as const;
export type Token = (typeof TOKENS)[number];

/** The datum, plus the receipt NFT and a display name. Times are unix seconds, amounts raw 6-decimal units. */
export interface Stream {
  id: string;
  name: string;
  sender: string;
  recipient: string;
  token: Token;
  deposit: bigint;
  /** Streamed when the current segment began. */
  base: bigint;
  start: number;
  end: number;
  /** Nothing is withdrawable before this. Equal to the first start for a plain linear stream. */
  cliff: number;
  withdrawn: bigint;
  /** Settings datum: set while paused. Accrual freezes here. */
  pausedAt: number | null;
  cancelledAt: number | null;
  /** On cancel: everything the recipient ended up with (0 if cancelled before the cliff). */
  settled: bigint | null;
  /** The CIP-68 receipt minted to the recipient: (222) user token, burned on finish or cancel. `no` is its serial, #042. */
  nft: { no: number; policyId: string; assetName: string; burned: boolean };
  /** Created in a payroll batch: the batch's transaction. */
  batch: string | null;
  events: StreamEvent[];
}

export type EventKind = "created" | "withdraw" | "cancel" | "pause" | "resume" | "rebalance";

export interface StreamEvent {
  kind: EventKind;
  time: number;
  /** The amount moved: withdrawn (gross, before the fee), refunded on cancel, or deposited. */
  amount: bigint | null;
  /** The protocol fee taken on this payout, to the treasury. */
  fee?: bigint;
  txHash: string;
  note: string;
}

/* ---------------------------------------------------------------- fees: shown upfront, taken by the validator */

/** 1% of every payout to the recipient goes to the treasury: at withdraw, and on the earned share at cancel. */
export const FEE_BPS = 100n;
/** Per stream created in a payroll batch, paid by the sender at creation: 0.50 (USDM). */
export const BATCH_FEE = 500_000n;

/** The fee on a payout, rounded down (the recipient is never charged more than 1%). */
export const feeOn = (amount: bigint) => (amount * FEE_BPS) / 10_000n;

/** `#042`. */
export const nftLabel = (no: number) => `#${String(no).padStart(3, "0")}`;

export type StreamState = "scheduled" | "cliff" | "streaming" | "paused" | "done" | "cancelled";

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** The moment accrual is evaluated at: frozen at pause or cancel, otherwise now. */
export function evalTime(s: Stream, now: number): number {
  if (s.cancelledAt !== null) return Math.min(now, s.cancelledAt);
  if (s.pausedAt !== null) return Math.min(now, s.pausedAt);
  return now;
}

/** Total streamed to the recipient by `now` (withdrawn or not), rounded down like the validator's integer division. */
export function streamed(s: Stream, now: number): bigint {
  if (s.settled !== null) return s.settled;
  const t = evalTime(s, now);
  if (s.end <= s.start) return t >= s.end ? s.deposit : s.base;
  // Milliseconds, like the POSIX time in a Cardano validity range; `now` may carry a fraction of a second.
  const span = (s.end - s.start) * 1000;
  const elapsed = Math.floor(clamp((t - s.start) * 1000, 0, span));
  return s.base + ((s.deposit - s.base) * BigInt(elapsed)) / BigInt(span);
}

/** What the recipient may withdraw now: streamed minus withdrawn, and nothing before the cliff. */
export function withdrawable(s: Stream, now: number): bigint {
  if (evalTime(s, now) < s.cliff) return 0n;
  // Never negative: a clock read a moment before the last withdrawal would otherwise dip below zero.
  const free = streamed(s, now) - s.withdrawn;
  return free > 0n ? free : 0n;
}

/** Still locked in the stream UTxO: deposit minus everything withdrawn (cancel empties it). */
export function locked(s: Stream, now: number): bigint {
  if (s.cancelledAt !== null) return 0n;
  void now;
  return s.deposit - s.withdrawn;
}

/** Not yet streamed: what a cancel would refund the sender. */
export function unstreamed(s: Stream, now: number): bigint {
  return s.deposit - streamed(s, now);
}

/** Raw units per day for the current segment (0 while paused, cancelled or finished). Exact for whole-day windows. */
export function ratePerDayRaw(s: Stream, now: number): bigint {
  const st = state(s, now);
  if (st !== "streaming" && st !== "cliff" && st !== "scheduled") return 0n;
  if (s.end <= s.start) return 0n;
  return ((s.deposit - s.base) * 86_400n) / BigInt(s.end - s.start);
}

export function state(s: Stream, now: number): StreamState {
  if (s.cancelledAt !== null) return "cancelled";
  if (s.pausedAt !== null) return "paused";
  if (now >= s.end) return "done";
  if (now < s.start) return "scheduled";
  if (now < s.cliff) return "cliff";
  return "streaming";
}

/** Day X of Y: the current day of the window (1-based, clamped), and the window's length in days. */
export function dayOf(s: Stream, now: number): { day: number; total: number } {
  const total = Math.max(1, Math.round((s.end - s.start) / 86_400));
  const t = evalTime(s, now);
  const day = Math.min(total, Math.max(0, Math.floor((t - s.start) / 86_400) + 1));
  return { day, total };
}

/** Finished: cancelled, or past the end with everything withdrawn. */
export function finished(s: Stream, now: number): boolean {
  return s.cancelledAt !== null || (now >= s.end && s.pausedAt === null && s.withdrawn >= s.deposit);
}

/** Who the connected wallet is to this stream. The validator lets only the sender cancel, only the recipient withdraw. */
export function role(s: Stream, me: string | null): "sender" | "recipient" | "viewer" {
  if (me === s.sender) return "sender";
  if (me === s.recipient) return "recipient";
  return "viewer";
}

/* ---------------------------------------------------------------- transitions: what each redeemer does to the datum */

/** Withdraw: pay out everything accrued, keep the rest locked; the stream continues. */
export function applyWithdraw(s: Stream, now: number, txHash: string): Stream {
  const amount = withdrawable(s, now);
  if (amount <= 0n) throw new Error("Nothing to withdraw yet.");
  const withdrawn = s.withdrawn + amount;
  const finished = withdrawn >= s.deposit;
  return {
    ...s,
    withdrawn,
    nft: finished ? { ...s.nft, burned: true } : s.nft,
    events: [
      ...s.events,
      { kind: "withdraw", time: now, amount, fee: feeOn(amount), txHash, note: finished ? "Final withdrawal · receipt NFT burned" : "Accrued paid out, 1% to treasury, rest stays locked" },
    ],
  };
}

/** Cancel: the recipient keeps what was earned, the sender gets the unstreamed rest back, in the same transaction. */
export function applyCancel(s: Stream, now: number, txHash: string): Stream {
  if (s.cancelledAt !== null) throw new Error("Already cancelled.");
  if (now >= s.end && s.pausedAt === null) throw new Error("The stream has finished; there is nothing to cancel.");
  const toRecipient = withdrawable(s, now);
  const settled = s.withdrawn + toRecipient;
  const refund = s.deposit - settled;
  return {
    ...s,
    withdrawn: settled,
    settled,
    cancelledAt: now,
    pausedAt: null,
    nft: { ...s.nft, burned: true },
    events: [
      ...s.events,
      {
        kind: "cancel",
        time: now,
        amount: refund,
        fee: feeOn(toRecipient),
        txHash,
        note: toRecipient > 0n ? "Earned share paid to recipient · unstreamed refunded · NFT burned" : "Unstreamed deposit refunded · NFT burned",
      },
    ],
  };
}

/** Pause (Settings datum): accrual freezes at this moment; no withdraw until resume. */
export function applyPause(s: Stream, now: number, txHash: string): Stream {
  if (state(s, now) === "done" || s.cancelledAt !== null || s.pausedAt !== null) throw new Error("Only a running stream can pause.");
  return { ...s, pausedAt: now, events: [...s.events, { kind: "pause", time: now, amount: null, txHash, note: "Accrual frozen" }] };
}

/** Resume: a new segment from now, the same length as what was left, so the rate is unchanged. */
export function applyResume(s: Stream, now: number, txHash: string): Stream {
  if (s.pausedAt === null) throw new Error("The stream is not paused.");
  const at = s.pausedAt;
  const base = streamed(s, at);
  const leftEnd = Math.max(0, s.end - Math.max(at, s.start));
  const shift = now - at;
  const start = Math.max(now, s.start + shift);
  return {
    ...s,
    base,
    start,
    end: start + leftEnd,
    cliff: s.cliff > at ? s.cliff + shift : s.cliff,
    pausedAt: null,
    events: [...s.events, { kind: "resume", time: now, amount: null, txHash, note: `Accrual restarts · end moved ${Math.round(shift / 3600)} h later` }],
  };
}

/** Rebalance: keep what has streamed, stream the remainder to a new end time (a new rate), no redeploy. */
export function applyRebalance(s: Stream, now: number, newEnd: number, txHash: string): Stream {
  if (s.cancelledAt !== null || s.pausedAt !== null) throw new Error("Resume the stream before rebalancing.");
  if (newEnd <= now) throw new Error("The new end must be in the future.");
  const base = streamed(s, now);
  const start = Math.max(now, s.start);
  return {
    ...s,
    base,
    start,
    end: newEnd,
    events: [...s.events, { kind: "rebalance", time: now, amount: null, txHash, note: `Settings updated · new end time` }],
  };
}

/* ---------------------------------------------------------------- the meter */

export const CELLS = 40;

/** How many of `cells` cells `part` of `whole` fills (rounded down). */
export function filledCells(part: bigint, whole: bigint, cells = CELLS): number {
  if (whole <= 0n) return 0;
  return Number((part * BigInt(cells)) / whole);
}

/** The 256 bits of a hash, for the receipt barcode. */
export function hashBits(hash: string): boolean[] {
  const hex = hash.toLowerCase().replace(/^0x/, "").padStart(64, "0").slice(-64);
  const bits: boolean[] = [];
  for (const ch of hex) {
    const v = parseInt(ch, 16);
    for (let b = 3; b >= 0; b--) bits.push(((v >> b) & 1) === 1);
  }
  return bits;
}

/** v1 caps a payroll batch at 5 outputs: past that, tx size and the script budget fail on Cardano. */
export const BATCH_MAX = 5;
