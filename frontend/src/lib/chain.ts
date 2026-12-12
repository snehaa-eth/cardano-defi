import { NETWORK_IDS, type Network } from "./networks.ts";

/**
 * The browser's view of the chain, through the server-side proxy at /api/chain/<network>/… (which holds the provider
 * key). Every read here returns null rather than throwing when the provider is missing or down, so the UI can say so.
 */

export interface Tip {
  height: number;
  slot: number;
  epoch: number;
  /** POSIX seconds of the block. */
  time: number;
}

/** The proxy base for a network: what Mesh's BlockfrostProvider is pointed at. */
export const chainBase = (n: Network) => `${window.location.origin}/api/chain/${n}`;

/** GET a provider path as JSON; null on 404 or any failure. */
export async function chainGet<T>(n: Network, path: string): Promise<T | null> {
  try {
    const res = await fetch(`/api/chain/${n}/${path}`, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** The latest block, or null when no provider is configured or reachable. */
export async function chainTip(n: Network): Promise<Tip | null> {
  const b = await chainGet<Tip>(n, "blocks/latest");
  return b ? { height: b.height, slot: b.slot, epoch: b.epoch, time: b.time } : null;
}

/** Has `txHash` landed on `n`? */
export async function txOnChain(n: Network, txHash: string): Promise<boolean> {
  return (await chainGet<unknown>(n, `txs/${txHash}`)) !== null;
}

/** Wait for a submitted transaction to be indexed. Resolves false after `timeoutMs`. */
export async function awaitTx(n: Network, txHash: string, timeoutMs = 240_000): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (await txOnChain(n, txHash)) return true;
    await new Promise((r) => setTimeout(r, 4_000));
  }
  return false;
}

/**
 * Which testnet a wallet is on, from the transaction that made one of its UTxOs: it exists on one chain only.
 * Null when the wallet has no UTxOs or neither chain answers.
 */
export async function detectWalletNetwork(txHashes: string[]): Promise<Network | null> {
  const hash = txHashes[0];
  if (!hash) return null;
  for (const n of NETWORK_IDS) if (await txOnChain(n, hash)) return n;
  return null;
}

/**
 * The stream validator's deployment parameters (on-chain/validators/stream.ak): the treasury the 1% fee goes to and
 * the fee itself. With the blueprint's code they fix the script hash and address, the same on Preview and Preprod.
 * They match TREASURY_ADDRESS in off-chain/.env.local, which off-chain's deploy-stream applies.
 */
export const STREAM_PARAMS = {
  treasury: "addr_test1qpeuecd2d0pk4uaw6u2vupa7lu9c8f0qjwpw244xtvlv7j0kc92th8q6s9d3dum97q00westv2p9g753dwpmstrcumksx4qfhl",
  feeBps: 100,
} as const;

/** The policy of the tUSDM / tUSDCx test tokens (a one-signature native script of the deploy wallet), on both testnets. */
export const TEST_TOKEN_POLICY = "d0e8da5e2bf496457281e83925b573a861d29d08be8a7dd6bc788b7d";

/** The unapplied stream validator from blueprint/plutus.json, via /api/blueprint. Null when it hasn't been built. */
export async function fetchValidatorCode(): Promise<string | null> {
  try {
    const res = await fetch("/api/blueprint", { cache: "no-store" });
    if (!res.ok) return null;
    const body = (await res.json()) as { stream?: string };
    return body.stream ?? null;
  } catch {
    return null;
  }
}
