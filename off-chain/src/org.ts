// Organisations: a company, DAO or grant program that pays from a Cardano
// native multisig treasury, M of N admin keys (like a Safe on Ethereum).
//
// The treasury is a native script `atLeast(M, [sig(admin)…])`. Its hash is the
// org's credential: a stream whose datum names `Script(hash)` as sender is
// controlled by the org, which acts by spending one of the treasury's own
// inputs (the stream validator's "treasury" path, spec/stream.md). Creating an
// org needs no transaction: the address exists as soon as the script does.
//
// Admin key hashes are sorted (CIP-1854), so the same admins and threshold
// always give the same treasury, whatever order they were entered in. The
// pattern follows MeshJS/multisig (docs/multisig-reference-notes.md).
import {
  addWitnesses,
  deserializeAddress,
  resolveNativeScriptHash,
  serializeNativeScript,
  signedKeyHashes,
  type NativeScript,
  type UTxO,
} from "@meshsdk/core";
import type { Network } from "./deployments.js";
import { StreamError } from "./errors.js";

export const MIN_ADMINS = 2;
export const MAX_ADMINS = 10;
/** Bytes, as on the NFT names: keeps an org name readable everywhere it shows. */
export const MAX_ORG_NAME = 64;

export type NewOrg = {
  name: string;
  /** Each admin's wallet address (a key address: base or enterprise). */
  admins: string[];
  /** M: how many admins must sign each action. */
  threshold: number;
  network: Network;
};

export type OrgAdmin = { address: string; keyHash: string };

/**
 * Not errors, but worth a confirmation before the treasury is funded:
 * - `ALL_REQUIRED` (M = N): one lost key freezes the treasury for good.
 * - `SINGLE_SIGNER` (M = 1): any one admin can move everything alone.
 */
export type OrgWarning = "ALL_REQUIRED" | "SINGLE_SIGNER";

export type Org = {
  name: string;
  network: Network;
  threshold: number;
  /** Sorted by key hash: the order the script lists them in. */
  admins: OrgAdmin[];
  script: NativeScript;
  scriptCbor: string;
  /** The org's credential: `Script(scriptHash)` is a stream's sender. */
  scriptHash: string;
  /** The treasury: fund it with ada and tokens; no signatures needed to receive. */
  address: string;
  warnings: OrgWarning[];
};

/** The threshold to suggest for `n` admins: a majority, e.g. 3 of 5 (2 of 2 and 2 of 3 below 4). */
export function suggestedThreshold(n: number): number {
  return Math.max(MIN_ADMINS, Math.floor(n / 2) + 1);
}

const isTestnet = (network: Network) => network !== "mainnet";

/** An admin's payment key hash. Refuses script addresses and addresses of the other network. */
export function adminKeyHash(address: string, network: Network): string {
  const a = address.trim();
  if (a.startsWith("addr_test1") !== isTestnet(network) || !/^addr(_test)?1/.test(a)) {
    throw new StreamError("BAD_ORG", `${short(a)} is not a ${network} wallet address`);
  }
  let keyHash: string;
  try {
    keyHash = deserializeAddress(a).pubKeyHash;
  } catch {
    throw new StreamError("BAD_ORG", `${short(a)} is not a valid address`);
  }
  if (!keyHash) {
    throw new StreamError("BAD_ORG", `${short(a)} is a script address: an admin must be a wallet with its own key`);
  }
  return keyHash;
}

/** Build the org's treasury from its admins and threshold. Pure: nothing is sent on chain. */
export function createOrg(input: NewOrg): Org {
  const name = input.name.trim();
  if (!name) throw new StreamError("BAD_ORG", "An organisation needs a name");
  if (new TextEncoder().encode(name).length > MAX_ORG_NAME) {
    throw new StreamError("BAD_ORG", `The name is over ${MAX_ORG_NAME} bytes`);
  }
  const n = input.admins.length;
  if (n < MIN_ADMINS || n > MAX_ADMINS) {
    throw new StreamError("BAD_ORG", `An organisation has ${MIN_ADMINS} to ${MAX_ADMINS} admins, not ${n}`);
  }
  const m = input.threshold;
  if (!Number.isInteger(m) || m < 1 || m > n) {
    throw new StreamError("BAD_ORG", `The threshold must be a whole number from 1 to ${n}`);
  }
  const admins: OrgAdmin[] = input.admins.map((address) => ({
    address: address.trim(),
    keyHash: adminKeyHash(address, input.network),
  }));
  const seen = new Set<string>();
  for (const a of admins) {
    if (seen.has(a.keyHash)) {
      throw new StreamError("BAD_ORG", `${short(a.address)} is the same wallet key as another admin`);
    }
    seen.add(a.keyHash);
  }
  admins.sort((a, b) => (a.keyHash < b.keyHash ? -1 : a.keyHash > b.keyHash ? 1 : 0));
  return { name, network: input.network, threshold: m, admins, ...treasury(admins.map((a) => a.keyHash), m, input.network), warnings: warnings(m, n) };
}

/** The native script, its CBOR, hash and address, for sorted admin key hashes. */
export function treasury(keyHashes: string[], threshold: number, network: Network) {
  const sorted = [...keyHashes].sort();
  const script: NativeScript = {
    type: "atLeast",
    required: threshold,
    scripts: sorted.map((keyHash) => ({ type: "sig" as const, keyHash })),
  };
  const { address, scriptCbor } = serializeNativeScript(script, undefined, isTestnet(network) ? 0 : 1);
  if (!scriptCbor) throw new StreamError("BAD_ORG", "Could not serialize the treasury script");
  return { script, scriptCbor, scriptHash: resolveNativeScriptHash(script), address };
}

export function warnings(threshold: number, admins: number): OrgWarning[] {
  const w: OrgWarning[] = [];
  if (threshold === admins) w.push("ALL_REQUIRED");
  if (threshold === 1) w.push("SINGLE_SIGNER");
  return w;
}

// ------------------------------------------------------------ proposals: building and signing

/** Ada a proposal keeps in hand from the treasury for the fee and outputs' min-ada, over what it pays out. */
export const TREASURY_BUFFER = 5_000_000n;
/** The least a proposer's collateral UTxO holds (pure ada). */
export const COLLATERAL_LOVELACE = 5_000_000n;
/**
 * Ada each new stream takes from the treasury, to put in `need.lovelace`: the min-ada of the stream UTxO (datum,
 * reference NFT, tokens) and of the recipient's NFT output, about 7.4 ada together, with room. It comes back to
 * whoever closes the stream.
 */
export const STREAM_LOVELACE = 8_000_000n;

const qty = (u: UTxO, unit: string) => BigInt(u.output.amount.find((a) => a.unit === unit)?.quantity ?? "0");

/**
 * The treasury UTxOs an action spends: for each token it pays out, its largest holders until covered, then lovelace
 * (`need.lovelace` plus `TREASURY_BUFFER`) the same way. Spending few UTxOs keeps other proposals from going stale.
 */
export function selectTreasuryUtxos(utxos: UTxO[], need: Record<string, bigint> = {}, buffer = TREASURY_BUFFER): UTxO[] {
  const picked: UTxO[] = [];
  const take = (unit: string, amount: bigint) => {
    let have = picked.reduce((t, u) => t + qty(u, unit), 0n);
    for (const u of [...utxos].sort((a, b) => (qty(b, unit) > qty(a, unit) ? 1 : -1))) {
      if (have >= amount) return;
      if (picked.includes(u) || qty(u, unit) === 0n) continue;
      picked.push(u);
      have += qty(u, unit);
    }
    if (have < amount) throw new StreamError("TREASURY_SHORT", `The treasury holds ${have} of ${unit}; this needs ${amount}`);
  };
  for (const [unit, amount] of Object.entries(need)) if (unit !== "lovelace" && amount > 0n) take(unit, amount);
  take("lovelace", (need.lovelace ?? 0n) + buffer);
  return picked;
}

/** A pure-ada UTxO of the proposer's wallet to put up as collateral, or undefined. */
export function pickCollateral(walletUtxos: UTxO[]): UTxO | undefined {
  return walletUtxos
    .filter((u) => u.output.amount.every((a) => a.unit === "lovelace") && qty(u, "lovelace") >= COLLATERAL_LOVELACE)
    .sort((a, b) => (qty(a, "lovelace") > qty(b, "lovelace") ? 1 : -1))[0];
}

/**
 * Merge an admin's witnesses (a wallet's `signTx(tx, true)` result, or a whole signed tx) into `tx`. The body's bytes
 * are kept, so every signature already in it stays valid (Mesh's addWitnesses; see the reference notes §4).
 */
export function addAdminWitnesses(tx: string, signed: string): Promise<string> {
  return addWitnesses(tx, signed);
}

/** Which of `admins` (key hashes) have a vkey witness in `tx` that verifies against its body. */
export async function adminsSigned(tx: string, admins: string[]): Promise<string[]> {
  const valid = new Set(await signedKeyHashes(tx));
  return admins.filter((k) => valid.has(k));
}

const short = (a: string) => (a.length > 24 ? `${a.slice(0, 14)}…${a.slice(-6)}` : a || "(empty)");
