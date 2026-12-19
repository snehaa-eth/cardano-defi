/**
 * Split streams: one payment streamed to up to 3 recipients, each with their own share, stream and NFT (spec/stream.md,
 * "Split streams"). The rounding here is the validator's: the create form previews exactly what the contract mints.
 */

/** The most recipients a split stream may have (the validator's limit). */
export const MAX_SPLIT = 3;

/**
 * Each recipient's amount: every share after the first gets `floor(total × shareBps / 10000)`, and the first gets the
 * rest, so the amounts add up to `total`. Throws for shares that aren't 1 to 3 positive integers summing to 10000, or an
 * amount that rounds to 0.
 */
export function splitAmounts(total: bigint, sharesBps: number[]): bigint[] {
  if (sharesBps.length < 1 || sharesBps.length > MAX_SPLIT) throw new Error(`A split has 1 to ${MAX_SPLIT} recipients.`);
  if (sharesBps.some((b) => !Number.isInteger(b) || b <= 0)) throw new Error("Every share must be above 0%.");
  const sum = sharesBps.reduce((a, b) => a + b, 0);
  if (sum !== 10_000) throw new Error(`The shares add up to ${bpsToPercent(sum)}%, not 100%.`);
  if (total <= 0n) throw new Error("The total must be positive.");
  const rest = sharesBps.slice(1).map((b) => (total * BigInt(b)) / 10_000n);
  const amounts = [total - rest.reduce((a, b) => a + b, 0n), ...rest];
  const zero = amounts.findIndex((a) => a <= 0n);
  if (zero >= 0) throw new Error(`Recipient ${zero + 1}'s share of the total rounds to 0.`);
  return amounts;
}

/** A percentage typed by the user, with at most 2 decimals, as basis points ("33.34" → 3334); null if it isn't one. */
export function percentToBps(input: string): number | null {
  const m = /^(\d{1,3})(?:\.(\d{0,2}))?$/.exec(input.trim());
  if (!m) return null;
  const bps = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return bps <= 10_000 ? bps : null;
}

/** Basis points as a percentage string: 3334 → "33.34", 5000 → "50". */
export const bpsToPercent = (bps: number) => (bps % 100 === 0 ? String(bps / 100) : (bps / 100).toFixed(2).replace(/0$/, ""));

/** Even shares for `n` recipients as percentages; the first takes the odd basis point: 3 → 33.34 / 33.33 / 33.33. */
export function evenShares(n: number): string[] {
  const base = Math.floor(10_000 / n);
  return Array.from({ length: n }, (_, i) => bpsToPercent(i === 0 ? 10_000 - base * (n - 1) : base));
}
