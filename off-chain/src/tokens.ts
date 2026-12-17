import type { Network } from "./deployments.js";
import { StreamError } from "./errors.js";

// The streamable tokens, by network, and exact conversions between decimal
// strings and base units. A token is always matched by policy id and asset
// name, never by its ticker alone, so a look-alike token is never taken for a
// listed one.
//
// On Preview and Preprod each stablecoin is the Hyperfluid faucet's test
// stand-in, minted under the deploy wallet's one-signature policy with a `t`
// asset name. On Mainnet they are the real assets. Ada is not streamable: the
// validator counts every lovelace in the stream UTxO as streamed funds, so the
// ledger's minimum ada would be paid out.

export type Token = {
  symbol: string;
  name: string;
  policyId: string;
  /** Hex asset name. */
  assetName: string;
  decimals: number;
};

/** A token given by its ticker from the registry, or as a policy id + asset name of your own. */
export type TokenInput = string | Pick<Token, "policyId" | "assetName" | "decimals"> & Partial<Pick<Token, "symbol" | "name">>;

const TEST_POLICY = "d0e8da5e2bf496457281e83925b573a861d29d08be8a7dd6bc788b7d";
const hex = (s: string) => Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, "0")).join("");
const testToken = (symbol: string, name: string): Token => ({
  symbol,
  name,
  policyId: TEST_POLICY,
  assetName: hex(`t${symbol}`),
  decimals: 6,
});
const TESTNET: Token[] = [
  testToken("USDM", "USDM (Hyperfluid test token)"),
  testToken("USDCx", "USD Coin, USDCx (Hyperfluid test token)"),
  testToken("DJED", "Djed (Hyperfluid test token)"),
  testToken("iUSD", "Indigo USD (Hyperfluid test token)"),
];

export const TOKENS: Readonly<Record<Network, readonly Token[]>> = {
  preview: TESTNET,
  preprod: [
    ...TESTNET,
    {
      symbol: "tUSDM",
      name: "USDM test token (Moneta)",
      policyId: "e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9",
      assetName: "0014df10745553444d",
      decimals: 6,
    },
  ],
  mainnet: [
    { symbol: "USDM", name: "USDM", policyId: "c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad", assetName: "0014df105553444d", decimals: 6 },
    { symbol: "USDCx", name: "USD Coin (USDCx)", policyId: "1f3aec8bfe7ea4fe14c5f121e2a92e301afe414147860d557cac7e34", assetName: "5553444378", decimals: 6 },
    { symbol: "DJED", name: "Djed", policyId: "8db269c3ec630e06ae29f74bc39edd1f87c819f1056206e879a1cd61", assetName: "446a65644d6963726f555344", decimals: 6 },
    { symbol: "iUSD", name: "Indigo USD", policyId: "f66d78b4a3cb3d37afa0ec36461e51ecbde00f26c8f0a68f94b69880", assetName: "69555344", decimals: 6 },
  ],
};

/** The token for a ticker on `network`, or a custom token checked for shape. Throws TOKEN_NOT_SUPPORTED. */
export function resolveToken(network: Network, token: TokenInput): Token {
  if (typeof token === "string") {
    if (/^(ada|lovelace|t?ada)$/i.test(token)) {
      throw new StreamError("TOKEN_NOT_SUPPORTED", "Ada can't be streamed; stream a native token");
    }
    const t = TOKENS[network].find((x) => x.symbol === token);
    if (!t) {
      const known = TOKENS[network].map((x) => x.symbol).join(", ");
      throw new StreamError("TOKEN_NOT_SUPPORTED", `${token} isn't listed on ${network}. Listed: ${known}, or pass { policyId, assetName, decimals }`);
    }
    return t;
  }
  const policyId = token.policyId.toLowerCase();
  const assetName = token.assetName.toLowerCase();
  if (!/^[0-9a-f]{56}$/.test(policyId)) throw new StreamError("TOKEN_NOT_SUPPORTED", "policyId must be 28 bytes of hex");
  if (!/^(?:[0-9a-f]{2}){0,32}$/.test(assetName)) throw new StreamError("TOKEN_NOT_SUPPORTED", "assetName must be hex, at most 32 bytes");
  if (!Number.isInteger(token.decimals) || token.decimals < 0 || token.decimals > 18) {
    throw new StreamError("TOKEN_NOT_SUPPORTED", "decimals must be an integer in 0..18");
  }
  const listed = tokenOf(network, policyId, assetName);
  return listed ?? { symbol: token.symbol ?? `${policyId.slice(0, 8)}…`, name: token.name ?? "Custom token", policyId, assetName, decimals: token.decimals };
}

/** The listed token with this exact policy id and asset name on `network`, or null. */
export function tokenOf(network: Network, policyId: string, assetName: string): Token | null {
  const p = policyId.toLowerCase();
  const n = assetName.toLowerCase();
  return TOKENS[network].find((t) => t.policyId === p && t.assetName === n) ?? null;
}

/**
 * "1000.5" → base units, exactly; a bigint is base units already. Commas only group thousands ("1,200.50"): "1,5" is
 * refused, not read as 15. Throws BAD_AMOUNT, also on too many decimals.
 */
export function toBaseUnits(amount: string | bigint, decimals: number): bigint {
  if (typeof amount === "bigint") {
    if (amount <= 0n) throw new StreamError("BAD_AMOUNT", "Amount must be positive");
    return amount;
  }
  const m = /^\s*(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d+))?\s*$/.exec(amount.replace(/_/g, ""));
  if (!m) throw new StreamError("BAD_AMOUNT", `Not a decimal amount: "${amount}"`);
  const [, whole, frac = ""] = m;
  if (frac.length > decimals) throw new StreamError("BAD_AMOUNT", `"${amount}" has more than ${decimals} decimals`);
  const units = BigInt(whole!.replace(/,/g, "")) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, "0") || "0");
  if (units <= 0n) throw new StreamError("BAD_AMOUNT", "Amount must be positive");
  return units;
}

/** Base units → a decimal string with no trailing zeros: 1_000_500_000n, 6 → "1000.5". */
export function fromBaseUnits(units: bigint, decimals: number): string {
  const neg = units < 0n;
  const v = neg ? -units : units;
  const base = 10n ** BigInt(decimals);
  const frac = (v % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${v / base}${frac ? `.${frac}` : ""}`;
}

// ---------------------------------------------------------------- time

export type Duration = { days?: number; hours?: number; minutes?: number; seconds?: number };
/** A moment: "now", a Date, POSIX milliseconds, or an offset from now. */
export type When = "now" | Date | number | bigint | { in: Duration };

export function durationMs(d: Duration): bigint {
  const ms = (((d.days ?? 0) * 24 + (d.hours ?? 0)) * 60 + (d.minutes ?? 0)) * 60_000 + (d.seconds ?? 0) * 1000;
  if (!Number.isFinite(ms) || ms < 0) throw new StreamError("BAD_AMOUNT", "A duration must be finite and not negative");
  return BigInt(Math.round(ms / 1000) * 1000);
}

/** A moment as POSIX milliseconds on a whole second. */
export function toTime(w: When, nowMs = Date.now()): bigint {
  const sec = (ms: bigint) => (ms / 1000n) * 1000n;
  if (w === "now") return sec(BigInt(nowMs));
  if (w instanceof Date) return sec(BigInt(w.getTime()));
  if (typeof w === "number") return sec(BigInt(Math.floor(w)));
  if (typeof w === "bigint") return sec(w);
  return sec(BigInt(nowMs)) + durationMs(w.in);
}
