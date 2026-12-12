import { TEST_TOKEN_POLICY } from "./chain.ts";

/**
 * Every token the app knows, in one place. A stream can carry any Cardano asset: the validator only compares the
 * datum's token_policy and token_name with the UTxO (spec/stream.md). This list is what the app offers and can name.
 *
 * On Preview and Preprod each stablecoin is a test stand-in, minted under the pinned test policy (TEST_TOKEN_POLICY,
 * a one-signature native script of the deploy wallet) with a `t` asset name, and handed out by /api/faucet. Adding a
 * stable is one entry here: the faucet mints it, the pickers offer it, balances and streams pick it up.
 */

export const STREAM_TOKENS = ["USDM", "USDCx", "DJED", "iUSD"] as const;
/** The streamable stablecoins. */
export type StreamToken = (typeof STREAM_TOKENS)[number];

/**
 * Ada is listed for balances and display only. It is not streamable: the validator counts every lovelace in the UTxO
 * as streamed funds, so the ledger's minimum ada would be paid out and a near-empty continuation would fall below it.
 */
export const TOKENS = [...STREAM_TOKENS, "ADA"] as const;
export type Token = (typeof TOKENS)[number];

/** The ledger ink a token is drawn in (globals.css, --ah-tier-a … e). */
export type Ink = "A" | "B" | "C" | "D" | "E";

export interface TokenInfo {
  /** What the screens call it: `USDM`. */
  ticker: Token;
  /** The full name, for labels and tooltips. */
  name: string;
  /** Its asset name on the testnets, as text: `tUSDM`. Empty for ada. */
  testName: string;
  ink: Ink;
  /** Counted 1:1 as dollars in the dashboard totals. */
  stable: boolean;
}

export const TOKEN_INFO: Record<Token, TokenInfo> = {
  USDM: { ticker: "USDM", name: "USDM", testName: "tUSDM", ink: "A", stable: true },
  USDCx: { ticker: "USDCx", name: "USD Coin (USDCx)", testName: "tUSDCx", ink: "B", stable: true },
  DJED: { ticker: "DJED", name: "Djed", testName: "tDJED", ink: "D", stable: true },
  iUSD: { ticker: "iUSD", name: "Indigo USD (iUSD)", testName: "tiUSD", ink: "E", stable: true },
  ADA: { ticker: "ADA", name: "Cardano ada", testName: "", ink: "C", stable: false },
};

/** The ada sign. */
export const ADA_SIGN = "₳";

const hex = (s: string) => Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, "0")).join("");

/** A token's policy and hex asset name on the testnets. Ada is the empty policy and name. */
export function tokenUnit(t: Token): { policy: string; name: string } {
  return t === "ADA" ? { policy: "", name: "" } : { policy: TEST_TOKEN_POLICY, name: hex(TOKEN_INFO[t].testName) };
}

/** The provider's unit string: policy + hex name, or `lovelace`. */
export const unitString = (t: Token) => (t === "ADA" ? "lovelace" : TEST_TOKEN_POLICY + hex(TOKEN_INFO[t].testName));

/** Which token a policy and asset name are, or null for one the app doesn't know. */
export function tokenOf(policy: string, name: string): Token | null {
  const p = policy.toLowerCase();
  const n = name.toLowerCase();
  return TOKENS.find((t) => {
    const u = tokenUnit(t);
    return u.policy === p && u.name === n;
  }) ?? null;
}

/** As the wallet holds it: `tUSDM`, or `tADA` for test ada. */
export const testTicker = (t: Token) => (t === "ADA" ? "tADA" : TOKEN_INFO[t].testName);

/** Zero of every token. */
export const zeroBalances = (): Record<Token, bigint> => Object.fromEntries(TOKENS.map((t) => [t, 0n])) as Record<Token, bigint>;
