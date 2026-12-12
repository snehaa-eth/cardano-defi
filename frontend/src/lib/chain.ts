import { TESTNETS, type Network } from "./networks";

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
 * Which network a wallet is on. CIP-30's network id says mainnet (1) or "a testnet" (0); which testnet comes from the
 * transaction that made one of its UTxOs, since it exists on one chain only. Null when that can't be told.
 */
export async function detectWalletNetwork(txHashes: string[], networkId: number): Promise<Network | null> {
  if (networkId === 1) return "mainnet";
  const hash = txHashes[0];
  if (!hash) return null;
  for (const n of TESTNETS) if (await txOnChain(n, hash)) return n;
  return null;
}

/**
 * The stream validator's deployment parameters (on-chain/validators/stream.ak): the treasury the 1% fee goes to and
 * the fee itself. The validator takes the treasury's key and stake credentials, not its bech32, so the testnet and
 * mainnet addresses below (one key, network id 0 and 1) give the same script hash and NFT policy everywhere; only the
 * script address differs by network. They match TREASURY_ADDRESS in off-chain/.env.local and off-chain/deployments/.
 */
export const STREAM_PARAMS = {
  feeBps: 100,
} as const;
const TESTNET_TREASURY = "addr_test1qpeuecd2d0pk4uaw6u2vupa7lu9c8f0qjwpw244xtvlv7j0kc92th8q6s9d3dum97q00westv2p9g753dwpmstrcumksx4qfhl";
const MAINNET_TREASURY = "addr1q9euecd2d0pk4uaw6u2vupa7lu9c8f0qjwpw244xtvlv7j0kc92th8q6s9d3dum97q00westv2p9g753dwpmstrcumks9rafmq";
export const treasuryOf = (n: Network) => (n === "mainnet" ? MAINNET_TREASURY : TESTNET_TREASURY);

/** The test stablecoins' policy; defined with the other token units in ./tokens. */
export { TEST_TOKEN_POLICY } from "./tokens";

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
