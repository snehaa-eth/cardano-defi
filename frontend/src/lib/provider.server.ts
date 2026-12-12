import type { Network } from "./networks";

/**
 * Server only: Demeter's Blockfrost-compatible endpoint for `network`, with the key from frontend/.env.local. A key per
 * network (DEMETER_API_KEY_PREVIEW, DEMETER_API_KEY_PREPROD) wins over the shared DEMETER_API_KEY. Mainnet takes only
 * DEMETER_API_KEY_MAINNET: a testnet project's key never answers for mainnet. Null when unset.
 */
export function providerBase(network: Network): string | null {
  const own = process.env[`DEMETER_API_KEY_${network.toUpperCase()}`];
  const key = (network === "mainnet" ? own : (own ?? process.env.DEMETER_API_KEY))?.trim();
  return key ? `https://${key}.cardano-${network}.blockfrost-m1.dmtr.host/api/v0` : null;
}
