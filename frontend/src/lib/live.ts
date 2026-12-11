"use client";

import { BlockfrostProvider, deserializeAddress, pubKeyAddress, serializeAddressObj, type TxWallet } from "@meshsdk/core";
import { chainBase, chainGet, STREAM_PARAMS, TEST_TOKEN_POLICY } from "./chain";
import { metadataName, refName, StreamContract, userName, type StreamUtxo } from "./contract";
import type { Network } from "./networks";
import type { Stream, StreamEvent, Token } from "./stream";

/**
 * The chain side of the store: everything that needs MeshJS, loaded on demand (the store imports this module
 * dynamically), so the server render and the first paint never pull Mesh in.
 */

const hex = (s: string) => Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, "0")).join("");

/** The streamable test tokens, by asset name under the pinned test policy. */
export const TOKEN_UNITS: Record<Exclude<Token, "ADA">, { policy: string; name: string }> = {
  USDM: { policy: TEST_TOKEN_POLICY, name: hex("tUSDM") },
  USDCx: { policy: TEST_TOKEN_POLICY, name: hex("tUSDCx") },
};

export function tokenOf(policy: string, name: string): Token | null {
  if (policy === "" && name === "") return "ADA";
  for (const [t, u] of Object.entries(TOKEN_UNITS)) if (u.policy === policy && u.name === name) return t as Token;
  return null;
}

/** A read-only (no wallet) or signing contract for `network`, its provider going through /api/chain/<network>. */
export function openContract(network: Network, compiledCode: string, wallet?: TxWallet): StreamContract {
  const provider = new BlockfrostProvider(chainBase(network));
  return new StreamContract({ provider, network, compiledCode, treasury: STREAM_PARAMS.treasury, feeBps: STREAM_PARAMS.feeBps, wallet });
}

/** The payment key hash of a bech32 address. */
export const keyHashOf = (address: string) => deserializeAddress(address).pubKeyHash;

/** The enterprise testnet address of a key: how a sender is shown when it isn't the connected wallet. */
export const keyAddress = (keyHash: string) => serializeAddressObj(pubKeyAddress(keyHash), 0);

export const isAddress = (a: string) => {
  try {
    return /^addr_test1/.test(a) && Boolean(deserializeAddress(a).pubKeyHash || deserializeAddress(a).scriptHash);
  } catch {
    return false;
  }
};

/** Everything known about one stream besides its UTxO; fetched per stream and cached. */
export interface Extra {
  recipient: string;
  /** Every transaction that moved its reference token, oldest first. */
  history: { txHash: string; time: number }[];
  /** The UTxO the history was read at; a newer one means the stream changed and the history is stale. */
  at: string;
}

const utxoKey = (su: StreamUtxo) => `${su.utxo.input.txHash}#${su.utxo.input.outputIndex}`;

/** Who holds a stream's user token, and the transactions of its reference token. */
export async function readExtra(network: Network, contract: StreamContract, su: StreamUtxo): Promise<Extra> {
  const unit = (name: string) => contract.policyId + name;
  const [holders, txs] = await Promise.all([
    chainGet<{ address: string; quantity: string }[]>(network, `assets/${unit(userName(su.stream.nft))}/addresses`),
    chainGet<{ tx_hash: string; block_time: number }[]>(network, `assets/${unit(refName(su.stream.nft))}/transactions`),
  ]);
  return {
    recipient: holders?.find((h) => h.quantity !== "0")?.address ?? "",
    history: (txs ?? []).map((t) => ({ txHash: t.tx_hash, time: t.block_time })).sort((a, b) => a.time - b.time),
    at: utxoKey(su),
  };
}

export const extraIsFresh = (e: Extra | undefined, su: StreamUtxo) => e !== undefined && e.at === utxoKey(su);

/** What this browser did, by transaction: the ledger's labels for transactions the chain alone can't name. */
export type ActionLog = Record<string, Omit<StreamEvent, "txHash" | "time"> & { time: number }>;

const ms = (t: bigint) => Number(t / 1000n);

/** A stream UTxO as the UI's Stream. */
export function toStream(
  su: StreamUtxo,
  ctx: { policyId: string; me: { address: string; keyHash: string } | null; held?: boolean; extra?: Extra; log: ActionLog; batch: string | null },
): Stream | null {
  const s = su.stream;
  const token = tokenOf(s.tokenPolicy, s.tokenName);
  if (!token) return null;
  const left = BigInt(su.utxo.output.amount.find((a) => a.unit === (s.tokenPolicy + s.tokenName || "lovelace"))?.quantity ?? "0");
  const history = ctx.extra?.history ?? [];
  const events: StreamEvent[] = history.map((h, i) => {
    const known = ctx.log[h.txHash];
    if (known) return { ...known, txHash: h.txHash, time: h.time };
    return i === 0
      ? { kind: "created", time: h.time, amount: s.amount, txHash: h.txHash, note: "Deposit locked · Stream NFT minted" }
      : { kind: "update", time: h.time, amount: null, txHash: h.txHash, note: "Stream updated on chain" };
  });
  const cancel = Object.entries(ctx.log).find(([hash, e]) => e.kind === "cancel" && history.some((h) => h.txHash === hash));
  return {
    id: s.nft,
    name: metadataName(su.metadata) ?? `Stream #${s.nft.slice(0, 6)}`,
    sender: ctx.me && ctx.me.keyHash === s.senderKeyHash ? ctx.me.address : keyAddress(s.senderKeyHash),
    recipient: ctx.held && ctx.me ? ctx.me.address : (ctx.extra?.recipient ?? ""),
    token,
    deposit: s.amount,
    start: ms(s.startTime),
    end: ms(s.endTime),
    cliff: ms(s.cliffTime),
    withdrawn: s.amount - left,
    pausedAt: s.pausedAt === null ? null : ms(s.pausedAt),
    cancelledAt: cancel ? cancel[1].time : null,
    nft: { policyId: ctx.policyId, assetName: userName(s.nft), burned: false },
    batch: ctx.batch,
    events,
  };
}

/** The stream ids whose user token a wallet holds, from its balance's units. */
export function heldIds(policyId: string, units: string[]): Set<string> {
  const prefix = policyId + userName("");
  return new Set(units.filter((u) => u.startsWith(prefix)).map((u) => u.slice(prefix.length)));
}

/** The treasury's stablecoin holdings: the fees the protocol has collected (less anything moved out). */
export async function feesCollected(network: Network): Promise<bigint> {
  const info = await chainGet<{ amount: { unit: string; quantity: string }[] }>(network, `addresses/${STREAM_PARAMS.treasury}`);
  const units = Object.values(TOKEN_UNITS).map((u) => u.policy + u.name);
  return (info?.amount ?? []).filter((a) => units.includes(a.unit)).reduce((t, a) => t + BigInt(a.quantity), 0n);
}

/** A readable message for a failed build, sign or submit. */
export function txError(e: unknown): string {
  const raw = e instanceof Error ? e.message : typeof e === "object" && e !== null ? JSON.stringify(e) : String(e);
  const info = (e as { info?: string })?.info;
  const msg = info ?? raw;
  if (/declin|reject|refus|cancel|denied|user/i.test(msg) && /sign|declin|reject|user/i.test(msg)) return "You declined to sign in the wallet.";
  if (/insufficient|not enough|UTxO Balance|balance/i.test(msg)) return "Not enough funds in the wallet for this transaction (tokens plus test ada for fees and deposits).";
  if (/collateral/i.test(msg)) return "The wallet has no collateral. Set collateral in the wallet (about 5 tADA), then try again.";
  if (/BadInputs|already been spent|ValueNotConserved/i.test(msg)) return "The chain moved on since this was built. Wait for the last transaction to settle, then try again.";
  if (/OutsideValidityInterval/i.test(msg)) return "The transaction's time window passed before it landed. Try again.";
  return msg.length > 400 ? `${msg.slice(0, 400)}…` : msg;
}
