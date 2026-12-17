// What a stream is worth today. Whoever holds the NFT receives the rest of the
// stream, so it can be priced like a bond: what is already earned counts in
// full (Cancel can't touch it), and what is still to come is discounted for the
// wait (`rate`) and for the chance the sender cancels (`hazard`), both annual
// and continuous. An estimate from your assumptions, not a market price.

export type ValuationOptions = {
  /** Annual discount rate for waiting: 0.12 is 12% a year. */
  rate?: number;
  /** Annual chance that the sender cancels: 0.2 is 20% a year. */
  hazard?: number;
};

/** All amounts in base units, net of the protocol fee. */
export type Valuation = {
  /** A fair price for the stream's NFT now. */
  fairValue: bigint;
  /** What the holder gets by waiting to the end, if the sender never cancels. */
  waitValue: bigint;
  /** Claimable now: safe whatever the sender does. */
  earned: bigint;
  /** waitValue − fairValue. */
  discount: bigint;
  /** The discount as a percentage of waitValue. */
  discountPct: number;
  /** Paused: what streams again only if the sender resumes. Not counted above. */
  onHold: bigint;
};

export type Valued = {
  amount: bigint;
  withdrawn: bigint;
  start: bigint;
  cliff: bigint;
  end: bigint;
  pausedAt: bigint | null;
  feeBps: number;
};

const YEAR_MS = 31_536_000_000;

/** Present value of `amount` paid evenly from t1 to t2 (ms from now), or at once when they're equal, at rate k per ms. */
function presentValue(amount: bigint, t1: number, t2: number, k: number): number {
  if (amount <= 0n) return 0;
  const a = Number(amount);
  if (k <= 0) return a;
  const at1 = Math.exp(-k * t1);
  return t2 > t1 ? (a / (t2 - t1)) * at1 * (-Math.expm1(-k * (t2 - t1)) / k) : a * at1;
}

export function valueOf(s: Valued, now: bigint, options: ValuationOptions = {}): Valuation {
  const { rate = 0.12, hazard = 0.2 } = options;
  for (const [name, v] of [["rate", rate], ["hazard", hazard]] as const) {
    if (!Number.isFinite(v) || v < 0) throw new RangeError(`${name} must be a number of at least 0, like 0.12 for 12%`);
  }
  const net = (x: bigint) => x - (x * BigInt(s.feeBps)) / 10_000n;
  const accruedAt = (t: bigint) =>
    t < s.cliff || t <= s.start ? 0n : t >= s.end ? s.amount : (s.amount * (t - s.start)) / (s.end - s.start);
  const at = s.pausedAt !== null && s.pausedAt < now ? s.pausedAt : now;
  const vested = accruedAt(at);
  const claimable = vested > s.withdrawn ? vested - s.withdrawn : 0n;
  const locked = s.amount - s.withdrawn;
  const ahead = locked - claimable;
  const earned = net(claimable);
  if (s.pausedAt !== null || ahead <= 0n) {
    return { fairValue: earned, waitValue: earned, earned, discount: 0n, discountPct: 0, onHold: net(ahead > 0n ? ahead : 0n) };
  }
  const k = (rate + hazard) / YEAR_MS;
  const from = (t: bigint) => Math.max(0, Number(t - now));
  let pv: number;
  if (now < s.cliff) {
    // Before the cliff a cancel refunds everything, so what accrues by then is one payment at the cliff.
    const lump = accruedAt(s.cliff);
    pv = presentValue(lump, from(s.cliff), from(s.cliff), k) + presentValue(s.amount - lump, from(s.cliff), from(s.end), k);
  } else {
    pv = presentValue(ahead, from(s.start), from(s.end), k);
  }
  const floored = BigInt(Math.floor(pv));
  const waitValue = earned + net(ahead);
  const fairValue = earned + net(floored < ahead ? floored : ahead);
  const discount = waitValue - fairValue;
  return { fairValue, waitValue, earned, discount, discountPct: waitValue > 0n ? (Number(discount) / Number(waitValue)) * 100 : 0, onHold: 0n };
}
