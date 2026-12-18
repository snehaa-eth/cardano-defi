import "server-only";
import { addWitnesses, signedKeyHashes } from "@meshsdk/core";
import { SLOT_CONFIG_NETWORK, slotToBeginUnixTime } from "@meshsdk/common";
import { HexBlob, Transaction, TransactionWitnessSet, TxCBOR, resolveTxHash } from "@meshsdk/core-cst";
import type { Network } from "@/lib/networks";

/**
 * Reading and signing multisig proposals' transactions. Signatures are merged with Mesh's addWitnesses, which keeps
 * the body's bytes (every earlier signature stays valid), and checked with signedKeyHashes, which verifies each vkey
 * witness against the body hash. See docs/multisig-reference-notes.md §4.
 */

export type TxFacts = {
  /** The body hash: what every admin signs, and the tx id. */
  bodyHash: string;
  /** Every input and collateral input, "txhash#index": any of them spent elsewhere makes the tx stale. */
  inputs: string[];
  /** The validity upper bound, POSIX ms; null when the tx has none. */
  validUntil: number | null;
  /** Vkey witnesses already in the tx. */
  witnesses: number;
};

const slotConfig = (network: Network) => SLOT_CONFIG_NETWORK[network];

export function readTx(cbor: string, network: Network): TxFacts {
  const tx = Transaction.fromCbor(TxCBOR(cbor));
  const body = tx.body();
  const refs = (set: { values(): readonly { transactionId(): string; index(): bigint }[] } | undefined) =>
    (set?.values() ?? []).map((i) => `${i.transactionId()}#${i.index()}`);
  const ttl = body.ttl();
  return {
    bodyHash: resolveTxHash(cbor),
    inputs: [...refs(body.inputs()), ...refs(body.collateral())],
    validUntil: ttl === undefined ? null : slotToBeginUnixTime(Number(ttl), slotConfig(network)),
    witnesses: tx.witnessSet().vkeys()?.size() ?? 0,
  };
}

/** How many vkey witnesses a wallet's answer holds: a witness set (signTx(tx, true)) or a whole signed tx. */
function witnessCount(signed: string): number {
  try {
    return TransactionWitnessSet.fromCbor(HexBlob(signed)).vkeys()?.size() ?? 0;
  } catch {
    return Transaction.fromCbor(TxCBOR(signed)).witnessSet().vkeys()?.size() ?? 0;
  }
}

/**
 * An admin's signature on a proposal: the keys whose witness in `signed` verifies against `unsignedTx`'s body.
 * Refuses an answer with a witness that doesn't verify, or one for a key that isn't an admin (the ledger rejects a
 * transaction that carries witnesses it doesn't need).
 */
export async function acceptWitnesses(unsignedTx: string, signed: string, admins: string[]): Promise<string[]> {
  const merged = await addWitnesses(unsignedTx, signed);
  const valid = await signedKeyHashes(merged);
  const total = witnessCount(signed);
  if (valid.length === 0) throw new SignatureError("This signature is not for this transaction.");
  if (valid.length < total) throw new SignatureError("One of the signatures doesn't match this transaction's body.");
  const strangers = valid.filter((k) => !admins.includes(k));
  if (strangers.length > 0) throw new SignatureError("The wallet signed with a key that isn't an admin of this team.");
  return valid;
}

/** The transaction with every stored signature, ready to submit. */
export function assemble(unsignedTx: string, signed: string[]): Promise<string> {
  return addWitnesses(unsignedTx, ...[...new Set(signed)]);
}

export class SignatureError extends Error {}
