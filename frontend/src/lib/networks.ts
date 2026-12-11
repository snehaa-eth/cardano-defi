/**
 * The testnets the app runs on. Both use network id 0, so a CIP-30 wallet cannot say which one it is on: the store
 * checks one of its UTxOs against each chain instead (see detectWalletNetwork in ./chain).
 *
 * The stream script is the same on both: the validator from blueprint/plutus.json with the same parameters gives the
 * same hash and, with network id 0 on both, the same address. It is attached to every transaction, so nothing has to
 * be deployed on a network before it is used there.
 */

export const NETWORK_IDS = ["preview", "preprod"] as const;
export type Network = (typeof NETWORK_IDS)[number];

export interface NetworkInfo {
  id: Network;
  label: string;
  /** Explorer base for /transaction/<hash> and /address/<addr>. */
  explorer: string;
  /** Where to get test ada. */
  faucet: string;
}

export const NETWORKS: Record<Network, NetworkInfo> = {
  preview: { id: "preview", label: "Preview", explorer: "https://preview.cardanoscan.io", faucet: "https://docs.cardano.org/cardano-testnets/tools/faucet" },
  preprod: { id: "preprod", label: "Preprod", explorer: "https://preprod.cardanoscan.io", faucet: "https://docs.cardano.org/cardano-testnets/tools/faucet" },
};

export const isNetwork = (v: unknown): v is Network => typeof v === "string" && (NETWORK_IDS as readonly string[]).includes(v);

/** The network a fresh visitor starts on: CARDANO_NETWORK from the repo's ../.env, else Preview. */
export const DEFAULT_NETWORK: Network = isNetwork(process.env.NEXT_PUBLIC_CARDANO_NETWORK) ? process.env.NEXT_PUBLIC_CARDANO_NETWORK : "preview";

export const txUrl = (n: Network, hash: string) => `${NETWORKS[n].explorer}/transaction/${hash}`;
export const addressUrl = (n: Network, address: string) => `${NETWORKS[n].explorer}/address/${address}`;
