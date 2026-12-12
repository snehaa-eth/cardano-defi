/**
 * Every amount, percentage, address, hash and time on screen goes through here. Nothing else formats an amount.
 *
 * Amounts are raw token units (6 decimals for every token in ./tokens, and for ADA's lovelace) as bigints.
 *   - money streamed, withdrawable or held rounds DOWN
 *   - money still owed to a recipient rounds UP
 * so the screen never shows more paid out, or less still to come, than the datum records. Tooltips show the exact value.
 */

export const TOKEN_DECIMALS = 6;
const SCALE = 10n ** BigInt(TOKEN_DECIMALS);

/** Decimal places by where the amount appears. */
export const PLACES = {
  /** Headline numbers and buttons: `412.50 USDM`. */
  headline: 2,
  /** Ledger rows and chips: `+12.0833`. */
  ledger: 4,
  /** The live ticker and tooltips: every unit, so the number visibly moves. */
  exact: 6,
} as const;
export type Place = keyof typeof PLACES;

function group(int: bigint): string {
  return int.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** `raw` at `places` decimals, rounded toward zero ("down") or away from it ("up"). Never negative input. */
export function units(raw: bigint, places: number, dir: "down" | "up"): string {
  if (raw < 0n) throw new RangeError("amounts are never negative");
  if (places < 0 || places > TOKEN_DECIMALS) throw new RangeError(`places must be 0 to ${TOKEN_DECIMALS}`);
  const step = 10n ** BigInt(TOKEN_DECIMALS - places);
  const scaled = dir === "down" ? raw / step : (raw + step - 1n) / step;
  const base = 10n ** BigInt(places);
  const int = scaled / base;
  if (places === 0) return group(int);
  const frac = (scaled % base).toString().padStart(places, "0");
  return `${group(int)}.${frac}`;
}

/** Money streamed, withdrawn or held. Rounds down. */
export const amt = (raw: bigint, place: Place) => units(raw, PLACES[place], "down");

/** Money still owed to the recipient. Rounds up. */
export const owed = (raw: bigint, place: Place) => units(raw, PLACES[place], "up");

/** The exact datum value, 6 decimals. */
export const exact = (raw: bigint) => units(raw, TOKEN_DECIMALS, "down");

/** With the unit: `412.50 USDM`. */
export const withUnit = (s: string, token: string) => `${s} ${token}`;

/** Whole-token amount to raw units: `toRaw("0.008")` → 8000n. Throws on anything that is not a plain amount. */
export function toRaw(s: string): bigint {
  const m = /^(\d+)(?:\.(\d{0,6}))?$/.exec(s.trim().replace(/,/g, ""));
  if (!m) throw new RangeError(`not an amount: ${s}`);
  return BigInt(m[1]!) * SCALE + BigInt((m[2] ?? "").padEnd(TOKEN_DECIMALS, "0"));
}

/** Like toRaw, but null for anything that isn't an amount (form inputs). */
export function tryRaw(s: string): bigint | null {
  try {
    return toRaw(s);
  } catch {
    return null;
  }
}

/** `part` of `whole` to one decimal, rounded down, so `100%` appears only when the stream is fully streamed: `34.2%`. */
export function percent(part: bigint, whole: bigint): string {
  if (whole <= 0n) return "0%";
  const tenths = (part * 1000n) / whole;
  if (tenths >= 1000n) return "100%";
  return `${tenths / 10n}.${tenths % 10n}%`;
}

/** A Cardano address as rows show it: `addr_test1qz…k3x9`. */
export function shortAddress(a: string): string {
  return a.length <= 20 ? a : `${a.slice(0, 12)}…${a.slice(-4)}`;
}

/** A testnet bech32 address, by shape (bech32 has no 1, b, i or o after the separator); the transaction build checks the rest. */
export const looksLikeAddress = (a: string, mainnet = false) => (mainnet ? /^addr1[02-9ac-hj-np-z]{50,}$/ : /^addr_test1[02-9ac-hj-np-z]{50,}$/).test(a);

/** A transaction or policy hash: `9f3a…c21e`. */
export function shortHash(h: string): string {
  const l = h.toLowerCase();
  return `${l.slice(0, 4)}…${l.slice(-4)}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const utc = (unix: number) => new Date(unix * 1000);

/** `14:02:31` (UTC). */
export const clock = (unix: number) => utc(unix).toISOString().slice(11, 19);

/** `1 Dec` (UTC). */
export function dayMonth(unix: number): string {
  const d = utc(unix);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** `1 Dec 2026` (UTC). */
export const dayMonthYear = (unix: number) => `${dayMonth(unix)} ${utc(unix).getUTCFullYear()}`;

/** `Tue 1 Dec` (UTC). */
export const weekdayDayMonth = (unix: number) => `${DAYS[utc(unix).getUTCDay()]} ${dayMonth(unix)}`;

/** A duration in the largest sensible unit: `30 days`, `7 days`, `5 h`, `12 min`. */
export function duration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s >= 86_400 * 2) return `${Math.round(s / 86_400)} days`;
  if (s >= 86_400) return "1 day";
  if (s >= 3600) return `${Math.round(s / 3600)} h`;
  return `${Math.max(1, Math.round(s / 60))} min`;
}

/** Time left, never negative: `12d 4h`, `4h 10m`, `9m 02s`. */
export function countdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${String(s % 60).padStart(2, "0")}s`;
}

/** A per-day rate (raw units per day) as people read it: `200.00`. */
export const ratePerDay = (perDayRaw: bigint) => amt(perDayRaw, "headline");

/** A stablecoin aggregate in dollars, rounded down: `$6,842.17`. tUSDM and tUSDCx count 1:1. */
export const usd = (raw: bigint, place: Place = "headline") => `$${amt(raw, place)}`;
