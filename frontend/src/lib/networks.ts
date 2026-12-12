/**
 * The networks the app runs on: Preview and Preprod, and Mainnet when NEXT_PUBLIC_ENABLE_MAINNET=1 (real funds, so it
 * stays off until the mainnet test run and the contract review are done). The testnets use network id 0, so a CIP-30 wallet cannot say which one it is on: the store
 * checks one of its UTxOs against each chain instead (see detectWalletNetwork in ./chain).
 *
 * The stream script is the same on both: the validator from blueprint/plutus.json with the same parameters gives the
 * same hash and, with network id 0 on both, the same address. It is attached to every transaction, so nothing has to
 * be deployed on a network before it is used there.
 */

export const NETWORK_IDS = ["preview", "preprod", "mainnet"] as const;
export type Network = (typeof NETWORK_IDS)[number];

export interface NetworkInfo {
  id: Network;
  label: string;
  /** Explorer base for /transaction/<hash> and /address/<addr>. */
  explorer: string;
  /** Where to get test ada (testnets only). */
  faucet: string;
  /** CIP-30 / address network id: 0 for every testnet, 1 for mainnet. */
  networkId: 0 | 1;
}

export const NETWORKS: Record<Network, NetworkInfo> = {
  preview: { id: "preview", label: "Preview", explorer: "https://preview.cardanoscan.io", faucet: "https://docs.cardano.org/cardano-testnets/tools/faucet", networkId: 0 },
  preprod: { id: "preprod", label: "Preprod", explorer: "https://preprod.cardanoscan.io", faucet: "https://docs.cardano.org/cardano-testnets/tools/faucet", networkId: 0 },
  mainnet: { id: "mainnet", label: "Mainnet", explorer: "https://cardanoscan.io", faucet: "", networkId: 1 },
};

/** Mainnet is offered only when this build sets NEXT_PUBLIC_ENABLE_MAINNET=1. */
export const MAINNET_ENABLED = process.env.NEXT_PUBLIC_ENABLE_MAINNET === "1";
/** The networks this build offers, in switch order. */
export const ENABLED_NETWORKS: readonly Network[] = NETWORK_IDS.filter((n) => n !== "mainnet" || MAINNET_ENABLED);
export const TESTNETS: readonly Network[] = NETWORK_IDS.filter((n) => NETWORKS[n].networkId === 0);
export const isMainnet = (n: Network) => n === "mainnet";

/** A network this build offers (Mainnet only when enabled). */
export const isNetwork = (v: unknown): v is Network => typeof v === "string" && (ENABLED_NETWORKS as readonly string[]).includes(v);

/** The network a fresh visitor starts on: CARDANO_NETWORK from the repo's ../.env, else Preview. */
export const DEFAULT_NETWORK: Network = isNetwork(process.env.NEXT_PUBLIC_CARDANO_NETWORK) ? process.env.NEXT_PUBLIC_CARDANO_NETWORK : "preview";

export const txUrl = (n: Network, hash: string) => `${NETWORKS[n].explorer}/transaction/${hash}`;
export const addressUrl = (n: Network, address: string) => `${NETWORKS[n].explorer}/address/${address}`;
