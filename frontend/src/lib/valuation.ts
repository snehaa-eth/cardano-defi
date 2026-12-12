/**
 * What a stream's NFT is worth to a buyer right now: "a stream is an asset".
 *
 * Whoever holds the user token receives the rest of the stream, so the NFT has a price. We price it like a bond:
 *
 *   fairValue = claimableNow + futurePV
 *   claimableNow = withdrawable(now) − 1% fee                       (already accrued: cancel can't touch it)
 *   futurePV     = Σ PV of every future payment, discounted e^{−(r+h)·t}, − 1% fee
 *
 * r is the buyer's annual discount rate (time value of money) and h the annual hazard that the sender cancels, both
 * continuous and converted to per-second (k = (r + h) / YEAR). A stream pays `rate` raw units per second from
 * t1 to t2 (offsets from now), so its present value has a closed form:
 *
 *   PV = rate × (e^{−k·t1} − e^{−k·t2}) / k            (t1 = 0: rate × (1 − e^{−k·T}) / k)
 *
 * Before a cliff nothing is withdrawable, and a cancel then refunds everything (the validator's accrued() is 0 before
 * the cliff), so what accrues up to the cliff is one lump paid AT the cliff, discounted over the whole wait.
 *
 * The discount is split in two, sequentially: timeDiscount = face − PV(k = r), cancelRiskDiscount = PV(r) − PV(r + h).
 * So claimableNow + futurePV + timeDiscount + cancelRiskDiscount + fee = faceValue exactly (the stacked bar).
 *
 * Paused streams: accrual is frozen and only the sender can resume, with no promise to. By default we value only what
 * has accrued, and the unstreamed rest counts as lost to sender risk (basis "accruedOnly"). `pausedResumes: true`
 * instead assumes a resume right now (the schedule shifts out by the pause, like applyResume) and values the rest
 * at the same r + h.
 *
 * Sell now vs wait: the 1% fee is paid whether the holder sells or waits, so the honest comparison is like with like.
 * `wait.value` is everything still owed, net of its fee, received by the end (claimableNow + net(unstreamed)); the
 * fair value is what a buyer pays for it today. Their gap splits exactly into a time cost and a stop-risk cost, both
 * net of fee: gap = net(U) − net(PV(r)) + net(PV(r)) − net(PV(r + h)), where net(x) = x − 1%.
 *
 * Pure: bigint raw units like ./stream.ts. Floating point only inside the PV sums, floored back to raw units.
 */

import { amt, dayMonthYear, withUnit } from "./format.ts";
import { feeOn, finished, state, streamed, unstreamed, withdrawable, type Stream, type StreamState } from "./stream.ts";

/** Seconds in a (365-day) year: annual rates become per-second ones. */
export const YEAR = 31_536_000;

export interface Assumptions {
  /** Annual discount rate, continuous: 0.12 is 12%/yr. */
  rate: number;
  /** Annual hazard that the sender cancels, continuous: 0.2 is 20%/yr. */
  hazard: number;
  /** For a paused stream: assume the sender resumes now (true), or value only what has accrued (false, default). */
  pausedResumes?: boolean;
}

export const DEFAULT_ASSUMPTIONS: Required<Assumptions> = { rate: 0.12, hazard: 0.2, pausedResumes: false };

/** "How much do you trust the sender?": the friendly face of the cancel hazard h. */
export type TrustLevel = "trusted" | "normal" | "unknown";

export const TRUST_PRESETS: readonly { id: TrustLevel; label: string; hazard: number; hint: string }[] = [
  { id: "trusted", label: "Trusted", hazard: 0.05, hint: "about a 5% a year chance they stop it" },
  { id: "normal", label: "Normal", hazard: 0.2, hint: "about a 20% a year chance they stop it" },
  { id: "unknown", label: "Unknown", hazard: 0.5, hint: "about a 50% a year chance they stop it" },
];

/** The preset a hazard matches, or null for a custom (Advanced) value. */
export function trustOf(hazard: number): TrustLevel | null {
  return TRUST_PRESETS.find((t) => Math.abs(t.hazard - hazard) < 1e-9)?.id ?? null;
}

/** An amount net of the 1% fee paid when it is withdrawn. */
export const net = (x: bigint) => x - feeOn(x);

/** How the future was valued: all of it, only what has accrued (paused), or nothing left (cancelled, done). */
export type Basis = "full" | "accruedOnly" | "noFuture" | "empty";

export interface Valuation {
  state: StreamState;
  basis: Basis;
  /** Everything still owed to the holder: withdrawable + unstreamed. Raw units. */
  faceValue: bigint;
  /** What a buyer should pay for the NFT now. Raw units. */
  fairValue: bigint;
  /** (face − fair) / face, in percent (0 for an empty stream). */
  discountPct: number;
  /** Sums to faceValue. Raw units. */
  breakdown: {
    /** Withdrawable now, net of its 1% fee. */
    claimableNow: bigint;
    /** Future payments at present value, net of their 1% fee. */
    futurePV: bigint;
    /** Lost to waiting (rate r). */
    timeDiscount: bigint;
    /** Lost to the chance the sender cancels (hazard h), or to a pause. */
    cancelRiskDiscount: bigint;
    /** The 1% protocol fee on everything paid out. */
    fee: bigint;
  };
  /**
   * Sell now (fairValue) against waiting (`value`), like with like: both net of the 1% fee. gap = timeCost + riskCost
   * exactly. Outside basis "full" there is nothing to wait for: value = fairValue and the gap is 0.
   */
  wait: {
    /** Everything still owed, net of fee, received by `until`: earned + toCome. Raw units. */
    value: bigint;
    /** Already earned and withdrawable, net of fee: safe from a cancel. Same as breakdown.claimableNow. */
    earned: bigint;
    /** Not streamed yet, net of fee (0 when not valued, e.g. paused). */
    toCome: bigint;
    /** wait.value − fairValue: the price of getting it today. */
    gap: bigint;
    /** gap / wait.value, in percent. */
    gapPct: number;
    /** Part of the gap for waiting (rate r), net of fee. */
    timeCost: bigint;
    /** Part of the gap for the chance the sender stops it (hazard h), net of fee. */
    riskCost: bigint;
    /** The 1% fee on everything still owed: paid either way. */
    fee: bigint;
    /** Paused: what streams again (net of fee) if the sender resumes, not counted in the value. */
    onHold: bigint;
  };
  /** When the last of it streams (unix seconds), null when nothing is left to wait for. */
  until: number | null;
  /** "Sell today for ~X instead of waiting until <end>", or what applies instead. */
  sentence: string;
  assumptions: Required<Assumptions>;
}

/** A future payment: `amount` raw units spread evenly over [t1, t2] seconds from now (t1 = t2: one lump at t1). */
interface Flow {
  amount: bigint;
  t1: number;
  t2: number;
}

/** Present value of one flow at per-second rate k. */
export function pvFlow(f: Flow, k: number): number {
  const a = Number(f.amount);
  if (a <= 0) return 0;
  const t1 = Math.max(0, f.t1);
  const t2 = Math.max(t1, f.t2);
  if (k <= 0) return a;
  const at1 = Math.exp(-k * t1);
  if (t2 - t1 <= 0) return a * at1;
  // rate × (e^{−k·t1} − e^{−k·t2}) / k, written with expm1 so a tiny k·T keeps its precision.
  const rate = a / (t2 - t1);
  return (rate * at1 * -Math.expm1(-k * (t2 - t1))) / k;
}

/** The payments still to come on a running (or scheduled, or cliff) stream, as seen at `now`. */
function futureFlows(s: Stream, now: number): Flow[] {
  const flows: Flow[] = [];
  if (now < s.cliff) {
    // Nothing is claimable before the cliff and cancel would refund it all: what accrues by then lands at the cliff.
    const atCliff = streamed({ ...s, pausedAt: null }, s.cliff);
    const lump = atCliff - s.withdrawn;
    if (lump > 0n) flows.push({ amount: lump, t1: s.cliff - now, t2: s.cliff - now });
    const rest = s.deposit - (atCliff > s.withdrawn ? atCliff : s.withdrawn);
    if (rest > 0n) flows.push({ amount: rest, t1: s.cliff - now, t2: s.end - now });
  } else {
    // A scheduled stream (now < start) only starts paying at start.
    const rest = unstreamed(s, now);
    if (rest > 0n) flows.push({ amount: rest, t1: Math.max(0, s.start - now), t2: s.end - now });
  }
  return flows;
}

const floorRaw = (x: number) => (x > 0 ? BigInt(Math.floor(x)) : 0n);
const min = (a: bigint, b: bigint) => (a < b ? a : b);

/** Value the stream's NFT at `now` (unix seconds, may be fractional). */
export function valueStream(s: Stream, now: number, assumptions: Partial<Assumptions> = {}): Valuation {
  const a: Required<Assumptions> = { ...DEFAULT_ASSUMPTIONS, ...assumptions };
  const r = Math.max(0, a.rate);
  const h = Math.max(0, a.hazard);
  const st = state(s, now);
  const unit = (x: bigint) => withUnit(amt(x, "headline"), s.token);

  const empty = finished(s, now);
  const W = empty ? 0n : withdrawable(s, now);
  const U = empty ? 0n : unstreamed(s, now);
  const face = W + U;
  const feeNow = feeOn(W);
  const claimableNow = W - feeNow;

  let basis: Basis;
  let flows: Flow[] = [];
  let excluded = 0n;
  let until: number | null = null;
  if (face === 0n) basis = "empty";
  else if (U === 0n || st === "cancelled" || st === "done") basis = "noFuture";
  else if (st === "paused") {
    if (a.pausedResumes && s.pausedAt !== null) {
      // As if resumed now: the schedule moves out by the pause, like applyResume, so the rate is unchanged.
      const shift = Math.max(0, now - s.pausedAt);
      const resumed = { ...s, start: s.start + shift, cliff: s.cliff + shift, end: s.end + shift, pausedAt: null };
      flows = futureFlows(resumed, now);
      until = resumed.end;
      basis = "full";
    } else {
      excluded = U;
      basis = "accruedOnly";
    }
  } else {
    flows = futureFlows(s, now);
    until = s.end;
    basis = "full";
  }
  // Cancelled or done but something still unstreamed can't happen on chain; anything unvalued counts as sender risk.
  if (basis === "noFuture") excluded = U;

  const valued = U - excluded;
  const pv = (k: number) => flows.reduce((sum, f) => sum + pvFlow(f, k), 0);
  const pvR = min(valued, floorRaw(pv(r / YEAR)));
  const pvRH = min(pvR, floorRaw(pv((r + h) / YEAR)));
  const feeFuture = feeOn(pvRH);
  const futurePV = pvRH - feeFuture;
  const timeDiscount = valued - pvR;
  const cancelRiskDiscount = pvR - pvRH + excluded;
  const fee = feeNow + feeFuture;
  const fairValue = claimableNow + futurePV;
  const discountPct = face > 0n ? (Number(face - fairValue) / Number(face)) * 100 : 0;

  const toCome = net(valued);
  const timeCost = toCome - net(pvR);
  const riskCost = net(pvR) - net(pvRH);
  const waitValue = claimableNow + toCome;
  const gap = waitValue - fairValue;
  const wait = {
    value: waitValue,
    earned: claimableNow,
    toCome,
    gap,
    gapPct: waitValue > 0n ? (Number(gap) / Number(waitValue)) * 100 : 0,
    timeCost,
    riskCost,
    fee: feeNow + feeOn(valued),
    onHold: net(excluded),
  };

  let sentence: string;
  if (basis === "empty") sentence = "Nothing is left in this stream: everything has been withdrawn.";
  else if (basis === "noFuture") sentence = `Nothing left to wait for: the holder can withdraw ${unit(claimableNow)} (after the fee) any time.`;
  else if (basis === "accruedOnly")
    sentence = `Paused, so valued at what has accrued: ${unit(claimableNow)}. If the sender resumes, the other ${unit(U)} streams again.`;
  else sentence = `Sell today for ~${unit(fairValue)} instead of waiting until ${dayMonthYear(until!)} for the full ${unit(face - feeNow - feeOn(U))}.`;

  return {
    state: st,
    basis,
    faceValue: face,
    fairValue,
    discountPct,
    breakdown: { claimableNow, futurePV, timeDiscount, cancelRiskDiscount, fee },
    wait,
    until,
    sentence,
    assumptions: a,
  };
}

/**
 * What the NFT would sell for at each moment from `now` to the end, if the sender keeps paying: the fair value seen at
 * that moment (earned so far counts in full, the rest discounted from there). It rises to wait.value at the end. For
 * the mini chart; `points` ≥ 2 samples, evenly spaced. Empty when there is nothing to wait for (basis not "full").
 */
export function valueSeries(s: Stream, now: number, assumptions: Partial<Assumptions> = {}, points = 48): { t: number; value: bigint }[] {
  const v = valueStream(s, now, assumptions);
  if (v.basis !== "full" || v.until === null || v.until <= now) return [];
  const n = Math.max(2, Math.floor(points));
  const out: { t: number; value: bigint }[] = [];
  for (let i = 0; i < n; i++) {
    const t = i === n - 1 ? v.until : now + ((v.until - now) * i) / (n - 1);
    out.push({ t, value: i === 0 ? v.fairValue : i === n - 1 ? v.wait.value : valueStream(s, t, assumptions).fairValue });
  }
  return out;
}
