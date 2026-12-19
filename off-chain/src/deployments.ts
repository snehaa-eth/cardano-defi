// The canonical Hyperfluid deployments: the `stream` validator with the
// protocol's own parameters applied. An integrator that wants the shared
// streams (one address per network, one NFT policy everywhere) uses these
// through `StreamContract.forNetwork`. One that wants its own treasury or fee
// constructs `StreamContract` with `treasury` and `feeBps` instead, and gets a
// script address of its own.
//
// Mirrors deployments/<network>.json, which `just deploy-stream` writes; the
// unit tests check the two agree and that the bundled blueprint, with these
// parameters applied, gives this script hash.

export const NETWORKS = ["preview", "preprod", "mainnet"] as const;
export type Network = (typeof NETWORKS)[number];

export type Deployment = {
  network: Network;
  /** Address network id: 0 on every testnet, 1 on mainnet. */
  networkId: 0 | 1;
  /** Script hash; also the stream NFTs' policy id. */
  scriptHash: string;
  scriptAddress: string;
  /** Where the fee goes: a validator parameter. */
  treasury: string;
  feeBps: number;
  /** True while the deployment is a beta that holds real funds before an audit. */
  beta: boolean;
};

// v2 (split streams, Cancel and Pause capped at the end): on the testnets.
const SCRIPT_HASH = "9d17646e079995c5eb6ef516f25c406044d986386a80ba26f672d320";
const TESTNET_TREASURY =
  "addr_test1qpeuecd2d0pk4uaw6u2vupa7lu9c8f0qjwpw244xtvlv7j0kc92th8q6s9d3dum97q00westv2p9g753dwpmstrcumksx4qfhl";
const TESTNET_ADDRESS = "addr_test1wzw3werwq7vet30tdm63dujugpsyfkvx8p4gpw3x7eedxgqstm559";

// v1, still the mainnet beta's until its streams are migrated. A build of this validator refuses it
// (BLUEPRINT_MISMATCH), and a release refuses to publish while any network is behind.
const MAINNET_V1_HASH = "5e899c411212ceb3b7249b07d31c960e56b0ccc547e595285fc204f3";

export const DEPLOYMENTS: Readonly<Record<Network, Deployment>> = {
  preview: {
    network: "preview",
    networkId: 0,
    scriptHash: SCRIPT_HASH,
    scriptAddress: TESTNET_ADDRESS,
    treasury: TESTNET_TREASURY,
    feeBps: 100,
    beta: false,
  },
  preprod: {
    network: "preprod",
    networkId: 0,
    scriptHash: SCRIPT_HASH,
    scriptAddress: TESTNET_ADDRESS,
    treasury: TESTNET_TREASURY,
    feeBps: 100,
    beta: false,
  },
  mainnet: {
    network: "mainnet",
    networkId: 1,
    scriptHash: MAINNET_V1_HASH,
    scriptAddress: "addr1w90gn8zpzgfvavahyjds05cujc89dvxvc4r7t9fgtlpqfucwtzpn6",
    treasury:
      "addr1q9euecd2d0pk4uaw6u2vupa7lu9c8f0qjwpw244xtvlv7j0kc92th8q6s9d3dum97q00westv2p9g753dwpmstrcumks9rafmq",
    feeBps: 100,
    beta: true,
  },
};

export const isNetwork = (v: unknown): v is Network =>
  typeof v === "string" && (NETWORKS as readonly string[]).includes(v);
