/**
 * The stream model the UI renders. It mirrors the datum of the `stream` validator (on-chain/validators/stream.ak,
 * spec/stream.md), read from the chain by ./onchain, so the screens show what the chain enforces.
 *
 * Streaming on Cardano accrues at claim time, never with a transaction per second:
 *   streamed(t) = deposit × (t − start) / (end − start), clamped to [0, deposit], frozen at paused_at
 * The validator evaluates this when someone withdraws or cancels. The browser evaluates the same formula every frame,
 * so balances tick live while the chain settles only on a claim. Resume moves start, cliff and end out by the time
 * paused, so the rate never changes.
 */

// The token list lives in ./tokens. Types only here, so this module keeps no runtime imports (node --test runs it as is).
export type { StreamToken, Token } from "./tokens";
import type { Token } from "./tokens";

/** The datum, plus its NFT and a display name. Times are unix seconds, amounts raw 6-decimal units. */
export interface Stream {
  /** The stream's id: the 28-byte hex that names its NFT pair. */
  id: string;
  name: string;
  /** The sender's address: the connected wallet's when it is the sender, else the enterprise address of its key or script. */
  sender: string;
  /** Set when the sender is a script (a team's multisig treasury): its hash. */
  senderScript?: string | null;
  /** The team that sent it, when the sender is the treasury of a team the connected wallet is an admin of. */
  team?: { id: string; name: string } | null;
  /** Who holds the stream NFT, and so may withdraw. Empty while unknown. */
  recipient: string;
  token: Token;
  /** The datum's `amount`. */
  deposit: bigint;
  start: number;
  end: number;
  /** Nothing is withdrawable before this. Equal to start for a plain linear stream. */
  cliff: number;
  /** `amount` minus what the UTxO still holds. */
  withdrawn: bigint;
  /** Set while paused: accrual freezes here. */
  pausedAt: number | null;
  /** When this browser cancelled it (the chain only shows the schedule ending then). */
  cancelledAt: number | null;
  /** The CIP-68 pair: (222) user token with the recipient, (100) reference token in the stream UTxO. */
  nft: { policyId: string; assetName: string; burned: boolean };
  /** Created with other streams in one transaction: that transaction. */
  batch: string | null;
  /** One share of a split stream: the group's id (its members share token, sender and schedule). Null otherwise. */
  group: string | null;
  /** Its share of the group in basis points (10000 = 100%); 10000 for a stream that isn't split. */
  shareBps: number;
  events: StreamEvent[];
}

export type EventKind = "created" | "withdraw" | "cancel" | "pause" | "resume" | "update";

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

/** 1% of every withdrawal goes to the treasury (the validator's fee_bps parameter). */
export const FEE_BPS = 100n;

/** The fee on a payout, rounded down like the validator (the recipient is never charged more than 1%). */
export const feeOn = (amount: bigint) => (amount * FEE_BPS) / 10_000n;

/** A stream's short label, from its id: `#5e899c`. */
export const nftLabel = (id: string) => `#${id.slice(0, 6)}`;

export type StreamState = "scheduled" | "cliff" | "streaming" | "paused" | "done" | "cancelled";

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** The moment accrual is evaluated at: frozen at pause, otherwise now. */
export function evalTime(s: Stream, now: number): number {
  if (s.pausedAt !== null) return Math.min(now, s.pausedAt);
  return now;
}

/** Total streamed by `now` (withdrawn or not, cliff or not), rounded down like the validator's integer division. */
export function streamed(s: Stream, now: number): bigint {
  const t = evalTime(s, now);
  if (s.end <= s.start) return t >= s.end ? s.deposit : 0n;
  // Milliseconds, like the POSIX time in a Cardano validity range; `now` may carry a fraction of a second.
  const span = (s.end - s.start) * 1000;
  const elapsed = Math.floor(clamp((t - s.start) * 1000, 0, span));
  return (s.deposit * BigInt(elapsed)) / BigInt(span);
}

/** What the NFT holder may withdraw now: streamed minus withdrawn, and nothing before the cliff. */
export function withdrawable(s: Stream, now: number): bigint {
  if (s.nft.burned || evalTime(s, now) < s.cliff) return 0n;
  // Never negative: a clock read a moment before the last withdrawal would otherwise dip below zero.
  const free = streamed(s, now) - s.withdrawn;
  return free > 0n ? free : 0n;
}

/** Still locked in the stream UTxO. */
export function locked(s: Stream): bigint {
  return s.nft.burned ? 0n : s.deposit - s.withdrawn;
}

/** Not yet streamed: what a cancel now would return to the sender. */
export function unstreamed(s: Stream, now: number): bigint {
  const vested = evalTime(s, now) < s.cliff ? 0n : streamed(s, now);
  return s.deposit - (vested > s.withdrawn ? vested : s.withdrawn);
}

/** Raw units per day (0 while paused, cancelled or finished). Exact for whole-day windows. */
export function ratePerDayRaw(s: Stream, now: number): bigint {
  const st = state(s, now);
  if (st !== "streaming" && st !== "cliff" && st !== "scheduled") return 0n;
  if (s.end <= s.start) return 0n;
  return (s.deposit * 86_400n) / BigInt(s.end - s.start);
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

/** Finished: closed on chain (NFT burned), or past the end with everything withdrawn. */
export function finished(s: Stream, now: number): boolean {
  return s.nft.burned || (now >= s.end && s.pausedAt === null && s.withdrawn >= s.deposit);
}

/** Who the connected wallet is to this stream. The validator lets only the sender cancel, only the NFT holder withdraw. */
/**
 * What the wallet may do with a stream. A wallet can be both: a stream to yourself (a demo, or a vesting you hold)
 * is sent and received by the same address, so the sender's controls and the holder's withdraw both apply.
 */
export function roles(s: Stream, me: string | null): { sender: boolean; recipient: boolean } {
  return { sender: me !== null && me === s.sender, recipient: me !== null && me === s.recipient };
}

/** The wallet's main role, for labels; see `roles` for permissions (a self-stream is both). */
export function role(s: Stream, me: string | null): "sender" | "recipient" | "viewer" {
  if (me === s.sender) return "sender";
  if (me === s.recipient) return "recipient";
  return "viewer";
}

/* ---------------------------------------------------------------- transitions: what each redeemer does to the datum */

/** Withdraw: pay out everything accrued, keep the rest locked; the last withdrawal burns the NFT pair. */
export function applyWithdraw(s: Stream, now: number, txHash: string): Stream {
  const amount = withdrawable(s, now);
  if (amount <= 0n) throw new Error("Nothing to withdraw yet.");
  const withdrawn = s.withdrawn + amount;
  const closed = withdrawn >= s.deposit;
  return {
    ...s,
    withdrawn,
    nft: closed ? { ...s.nft, burned: true } : s.nft,
    events: [
      ...s.events,
      { kind: "withdraw", time: now, amount, fee: feeOn(amount), txHash, note: closed ? "Final withdrawal · NFT burned" : "Accrued paid out, 1% to treasury, rest stays locked" },
    ],
  };
}

/**
 * Cancel: the schedule ends now. What the recipient earned stays locked for the NFT holder to withdraw (the deposit
 * becomes the vested amount); the sender takes the unstreamed rest. With nothing owed the stream closes.
 */
export function applyCancel(s: Stream, now: number, txHash: string): Stream {
  if (s.cancelledAt !== null) throw new Error("Already cancelled.");
  if (now >= s.end && s.pausedAt === null) throw new Error("The stream has finished; there is nothing to cancel.");
  const vested = evalTime(s, now) < s.cliff ? 0n : streamed(s, now);
  const owed = vested - s.withdrawn;
  const refund = s.deposit - (vested > s.withdrawn ? vested : s.withdrawn);
  const closed = owed <= 0n;
  return {
    ...s,
    deposit: closed ? s.withdrawn : vested,
    end: Math.floor(now),
    pausedAt: null,
    cancelledAt: now,
    nft: closed ? { ...s.nft, burned: true } : s.nft,
    events: [
      ...s.events,
      {
        kind: "cancel",
        time: now,
        amount: refund,
        txHash,
        note: closed ? "Unstreamed deposit refunded · stream closed" : "Unstreamed refunded · earned share stays claimable",
      },
    ],
  };
}

/** Pause: accrual freezes at this moment; nothing more accrues until resume. */
export function applyPause(s: Stream, now: number, txHash: string): Stream {
  if (state(s, now) === "done" || s.cancelledAt !== null || s.pausedAt !== null) throw new Error("Only a running stream can pause.");
  return { ...s, pausedAt: now, events: [...s.events, { kind: "pause", time: now, amount: null, txHash, note: "Accrual frozen" }] };
}

/** Resume: start, cliff and end move out by the time paused, so the rate and what had accrued are unchanged. */
export function applyResume(s: Stream, now: number, txHash: string): Stream {
  if (s.pausedAt === null) throw new Error("The stream is not paused.");
  const shift = Math.max(0, now - s.pausedAt);
  return {
    ...s,
    start: s.start + shift,
    cliff: s.cliff + shift,
    end: s.end + shift,
    pausedAt: null,
    events: [...s.events, { kind: "resume", time: now, amount: null, txHash, note: `Accrual restarts · end moved ${Math.round(shift / 3600)} h later` }],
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

/** A payroll batch is capped at 5 streams: past that, tx size and the script budget fail on Cardano. */
export const BATCH_MAX = 5;
