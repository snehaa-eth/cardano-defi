import type { Network } from "./networks";

/**
 * Every token the app knows, in one place. A stream can carry any Cardano asset: the validator only compares the
 * datum's token_policy and token_name with the UTxO (spec/stream.md). This list is what the app offers and can name.
 *
 * On Preview and Preprod each stablecoin is a test stand-in, minted under the pinned test policy (TEST_TOKEN_POLICY,
 * a one-signature native script of the deploy wallet) with a `t` asset name, and handed out by /api/faucet. On Mainnet
 * they are the real assets (MAINNET_TOKENS, each checked on chain: ticker and 6 decimals in the token registry).
 */

/** The policy of the test stablecoins (a one-signature native script of the deploy wallet), on both testnets. */
export const TEST_TOKEN_POLICY = "d0e8da5e2bf496457281e83925b573a861d29d08be8a7dd6bc788b7d";

/** The real stablecoins on mainnet. A unit is policy id + hex asset name. */
export const MAINNET_TOKENS = {
  USDM: { policyId: "c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad", assetName: "0014df105553444d" },
  USDCx: { policyId: "1f3aec8bfe7ea4fe14c5f121e2a92e301afe414147860d557cac7e34", assetName: "5553444378" },
  DJED: { policyId: "8db269c3ec630e06ae29f74bc39edd1f87c819f1056206e879a1cd61", assetName: "446a65644d6963726f555344" },
  iUSD: { policyId: "f66d78b4a3cb3d37afa0ec36461e51ecbde00f26c8f0a68f94b69880", assetName: "69555344" },
} as const;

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

/** A token's policy and hex asset name on `network`: the test stand-in on the testnets, the real asset on mainnet. */
export function tokenUnit(t: Token, network: Network): { policy: string; name: string } {
  if (t === "ADA") return { policy: "", name: "" };
  if (network === "mainnet") return { policy: MAINNET_TOKENS[t].policyId, name: MAINNET_TOKENS[t].assetName };
  return { policy: TEST_TOKEN_POLICY, name: hex(TOKEN_INFO[t].testName) };
}

/** The provider's unit string: policy + hex name, or `lovelace`. */
export const unitString = (t: Token, network: Network) => {
  const u = tokenUnit(t, network);
  return t === "ADA" ? "lovelace" : u.policy + u.name;
};

/**
 * Which token a policy and asset name are, or null for one the app doesn't know. Test and mainnet units never share a
 * policy, so no network is needed to tell.
 */
export function tokenOf(policy: string, name: string): Token | null {
  const p = policy.toLowerCase();
  const n = name.toLowerCase();
  return TOKENS.find((t) => (["preview", "mainnet"] as const).some((net) => {
    const u = tokenUnit(t, net);
    return u.policy === p && u.name === n;
  })) ?? null;
}

/** As the wallet holds it: `tUSDM` / `tADA` on the testnets, `USDM` / `ADA` on mainnet. */
export const testTicker = (t: Token, network: Network = "preview") =>
  network === "mainnet" ? TOKEN_INFO[t].ticker : t === "ADA" ? "tADA" : TOKEN_INFO[t].testName;

/** Zero of every token. */
export const zeroBalances = (): Record<Token, bigint> => Object.fromEntries(TOKENS.map((t) => [t, 0n])) as Record<Token, bigint>;
