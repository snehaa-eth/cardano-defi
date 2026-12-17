"use client";

import {
  certificate,
  collateral,
  collateralReturn,
  conStr0,
  integer,
  mint,
  output,
  outputReference,
  resolveNativeScriptHash,
  serializeNativeScript,
  serializeRewardAddress,
  spend,
  toMeshUtxo,
  validity,
  withdrawal,
  type BuiltTx,
  type NativeScript,
  type TxPart,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";
import { accrued, defaultMetadata, lockedIn, metadataName, nftId, parseStream, REDEEMER, refName, stateJson, unitOf, userName, type OnchainStream, type StreamContract, type StreamUtxo } from "./contract";

/**
 * Streams whose sender is a team: M of N members approve, enforced by a Cardano native script. The team's address holds
 * its money (payment and stake credential are the same script), and the stream validator authorizes a script sender by
 * that script's withdraw-0 in the transaction (spec/stream.md), so the stake credential must be registered once.
 *
 * Each builder returns one fixed transaction. Members sign those same bytes (`signTx(tx, true)`), in any order. The
 * requester's own wallet gives the collateral, so the requester must always be one of those who sign.
 */

export interface Team {
  script: NativeScript;
  hash: string;
  address: string;
  /** Where the team's one-time registration shows on chain. */
  stakeAddress: string;
  required: number;
  /** How many members: any of them may sign, so the fee covers every signature. */
  size: number;
}

/** The team of these payment key hashes. The order is fixed by sorting, so the same people get the same address. */
export function teamOf(keyHashes: string[], required: number): Team {
  const keys = [...new Set(keyHashes)].sort();
  if (keys.length !== keyHashes.length) throw new Error("The same account is in the team twice.");
  if (!Number.isInteger(required) || required < 1 || required > keys.length) throw new Error(`A team of ${keys.length} can't need ${required} approvals.`);
  const script: NativeScript = { type: "atLeast", required, scripts: keys.map((keyHash) => ({ type: "sig" as const, keyHash })) };
  const hash = resolveNativeScriptHash(script);
  // Testnets only for now: network id 0.
  return { script, hash, address: serializeNativeScript(script, hash, 0, true).address, stakeAddress: serializeRewardAddress(hash, true, 0) as string, required, size: keys.length };
}

export interface Requester {
  address: string;
  signer: TxWallet;
}

/** The times a transaction is valid between, in ms. `until` is the approval deadline. */
export interface Window {
  from: number;
  until: number;
}

export interface TeamStream {
  recipient: string;
  label: string;
  tokenPolicy: string;
  tokenName: string;
  amount: bigint;
  startTime: number;
  cliffTime?: number;
  endTime: number;
}

const ADA = 1_000_000n;
/** An ada-only UTxO the requester's wallet puts up while a contract runs. Never spent by a valid transaction. */
const SAFETY = 5n * ADA;
const json = (content: object) => ({ type: "JSON" as const, content });
const quantity = (u: UTxO, unit: string) => BigInt(u.output.amount.find((a) => a.unit === unit)?.quantity ?? "0");

export class TeamContract {
  constructor(
    readonly contract: StreamContract,
    readonly team: Team,
  ) {}

  private get plutus() {
    return { code: this.contract.script.code, version: "V3" as const };
  }

  vault(): Promise<UTxO[]> {
    return this.contract.input.provider.fetchAddressUTxOs(this.team.address);
  }

  /** Put money in the team balance. Also leaves the sender a safety deposit for requests, if it has none. One signature. */
  async fund(from: Requester, value: { lovelace: bigint } & Record<string, bigint>): Promise<BuiltTx> {
    const parts: TxPart[] = [output({ address: this.team.address, value })];
    if (!(await this.safety(from))) parts.push(output({ address: from.address, value: { lovelace: SAFETY } }));
    return this.contract.builder.build(parts, { payer: from.signer });
  }

  /** Set the safety deposit aside in the requester's own wallet: a payment to itself. */
  setAside(from: Requester): Promise<BuiltTx> {
    return this.contract.builder.build([output({ address: from.address, value: { lovelace: SAFETY } })], { payer: from.signer });
  }

  /** The requester's smallest ada-only UTxO that can serve as the safety deposit. */
  async safety(from: Pick<Requester, "address">): Promise<UTxO | undefined> {
    const own = await this.contract.input.provider.fetchAddressUTxOs(from.address);
    return own
      .filter((u) => u.output.amount.length === 1 && quantity(u, "lovelace") >= SAFETY)
      .sort((a, b) => (quantity(a, "lovelace") < quantity(b, "lovelace") ? -1 : 1))[0];
  }

  /** Streams paid from the team balance, in one transaction. `register` adds the team's one-time 2 ada registration. */
  async create(from: Requester, items: TeamStream[], opts: { register: boolean; until: number }): Promise<{ built: BuiltTx; ids: string[] }> {
    if (items.length === 0) throw new Error("No streams to create.");
    const vault = await this.vault();
    const seed = vault.find((u) => u.input.outputIndex <= 255);
    if (!seed) throw new Error("The team balance is empty. Add money first.");
    const ids = items.map((_, i) => nftId(seed.input, i));
    const parts: TxPart[] = [validity({ until: opts.until })];
    const minted: Record<string, bigint> = {};
    items.forEach((it, i) => {
      const id = ids[i]!;
      const s: OnchainStream = {
        senderKeyHash: this.team.hash,
        senderIsScript: true,
        nft: id,
        tokenPolicy: it.tokenPolicy,
        tokenName: it.tokenName,
        amount: it.amount,
        startTime: BigInt(it.startTime),
        cliffTime: BigInt(it.cliffTime ?? it.startTime),
        endTime: BigInt(it.endTime),
        pausedAt: null,
        group: null,
        shareBps: 10_000,
      };
      minted[refName(id)] = 1n;
      minted[userName(id)] = 1n;
      parts.push(
        output({
          address: this.contract.script.address,
          value: { [unitOf(s)]: s.amount, [this.contract.refUnit(s)]: 1n },
          datum: { type: "inline", data: json(stateJson(defaultMetadata(s, it.label), 1n, s)) },
        }),
        output({ address: it.recipient, value: { [this.contract.userUnit(s)]: 1n } }),
      );
    });
    parts.push(
      mint.plutus({
        script: this.plutus,
        redeemer: { data: json(conStr0([outputReference(seed.input.txHash, seed.input.outputIndex), integer(items.length)])) },
        assets: minted,
      }),
    );
    if (opts.register) parts.push(certificate.stakeRegistration({ stake: { type: "SCRIPT", value: this.team.hash } as never, deposit: 2n * ADA, witness: { native: this.team.script } }));
    return { built: await this.build(from, vault, parts), ids };
  }

  /** Freeze a stream at the deadline (capped at its end): the recipient earns until then, however early people approve. */
  pause(from: Requester, su: StreamUtxo, window: Window): Promise<BuiltTx> {
    if (su.stream.pausedAt !== null) throw new Error("This stream is already paused.");
    const at = BigInt(window.until) < su.stream.endTime ? BigInt(window.until) : su.stream.endTime;
    return this.carry(from, su, { ...su.stream, pausedAt: at }, "Pause", window);
  }

  /** Restart a paused stream: its dates move out by the time it was paused, counted up to `window.from`. */
  resume(from: Requester, su: StreamUtxo, window: Window): Promise<BuiltTx> {
    const s = su.stream;
    if (s.pausedAt === null) throw new Error("This stream isn't paused.");
    const shift = BigInt(window.from) > s.pausedAt ? BigInt(window.from) - s.pausedAt : 0n;
    const next = { ...s, startTime: s.startTime + shift, cliffTime: s.cliffTime + shift, endTime: s.endTime + shift, pausedAt: null };
    return this.carry(from, su, next, "Resume", window);
  }

  private async carry(from: Requester, su: StreamUtxo, next: OnchainStream, action: "Pause" | "Resume", window: Window): Promise<BuiltTx> {
    this.owns(su);
    return this.build(from, await this.vault(), [
      validity(window),
      withdrawal.native({ amount: 0n, script: this.team.script }),
      spend.plutus({ utxo: su.utxo, script: this.plutus, redeemer: { data: json(REDEEMER[action]) } }),
      this.continuation(su, next, lockedIn(su.stream, su.utxo)),
    ]);
  }

  /** Send money out of the team balance; the rest stays. */
  async send(to: string, value: Record<string, bigint>, until: number): Promise<BuiltTx> {
    const vault = await this.vault();
    if (vault.length === 0) throw new Error("The team balance is empty.");
    return this.contract.builder.build([...this.spendAll(vault), validity({ until }), output({ address: to, value })], {
      payer: { changeAddress: this.team.address, utxos: [] },
      extraKeyWitnesses: this.team.size,
    });
  }

  private owns(su: StreamUtxo) {
    if (!su.stream.senderIsScript || su.stream.senderKeyHash !== this.team.hash) throw new Error("This stream belongs to another sender.");
  }

  private continuation(su: StreamUtxo, next: OnchainStream, qty: bigint): TxPart {
    return output({
      address: this.contract.script.address,
      value: { [unitOf(next)]: qty, [this.contract.refUnit(next)]: 1n },
      datum: { type: "inline", data: json(stateJson(su.metadata, su.version, next)) },
    });
  }

  /**
   * Stop a team stream at `until`. The recipient keeps what they earned by then; the rest goes back to the team balance
   * (the transaction's change address), never to the member who asked.
   */
  async cancel(from: Requester, su: StreamUtxo, window: Window): Promise<BuiltTx> {
    const { utxo: u, stream: s } = su;
    this.owns(su);
    let now = BigInt(window.until) < s.endTime ? BigInt(window.until) : s.endTime;
    if (s.pausedAt !== null && s.pausedAt < now) now = s.pausedAt;
    const vested = accrued(s, now);
    const owed = vested - (s.amount - lockedIn(s, u));
    const parts: TxPart[] = [
      validity(window),
      withdrawal.native({ amount: 0n, script: this.team.script }),
      spend.plutus({ utxo: u, script: this.plutus, redeemer: { data: json(REDEEMER.Cancel) } }),
    ];
    if (owed > 0n) {
      const next: OnchainStream = { ...s, amount: vested, endTime: now, pausedAt: null };
      parts.push(this.continuation(su, next, owed));
    } else {
      parts.push(mint.plutus({ script: this.plutus, redeemer: { data: json({ constructor: 1, fields: [] }) }, assets: { [refName(s.nft)]: -1n } }));
    }
    return this.build(from, await this.vault(), parts);
  }

  /** Send the whole team balance to `to`. */
  async empty(to: string): Promise<BuiltTx> {
    const vault = await this.vault();
    if (vault.length === 0) throw new Error("The team balance is already empty.");
    return this.contract.builder.build(this.spendAll(vault), { payer: { changeAddress: to, utxos: [] }, extraKeyWitnesses: this.team.size });
  }

  private spendAll = (vault: UTxO[]): TxPart[] => vault.map((utxo) => spend.native({ utxo, script: this.team.script }));

  /** Everything is paid from the team balance and changes back to it; the requester only puts up collateral. */
  private async build(from: Requester, vault: UTxO[], parts: TxPart[]): Promise<BuiltTx> {
    const safety = await this.safety(from);
    if (!safety) throw new Error("Your wallet needs 5 ADA set aside to make requests.");
    return this.contract.builder.build([...this.spendAll(vault), ...parts, collateral({ utxo: safety }), collateralReturn({ address: from.address })], {
      payer: { changeAddress: this.team.address, utxos: [] },
      extraKeyWitnesses: this.team.size,
    });
  }
}

// ---------------------------------------------------------------- what a request really does

export interface StreamFact {
  id: string;
  name: string;
  recipient: string | null;
  after: OnchainStream;
  /** What stays locked in it. */
  locked: bigint;
}
export interface RequestFacts {
  /** The streams it leaves at the contract. */
  streams: StreamFact[];
  /** Money leaving to someone else: address and amounts. */
  pays: { address: string; value: Record<string, bigint> }[];
  /** What comes back to the team balance. */
  back: Record<string, bigint>;
  until: number | null;
  txHash: string;
}

/**
 * Read a request from its transaction alone, never from what the server says about it. Throws when it does something a
 * request of its kind can't: an approver must not be asked to sign it.
 */
export async function readRequest(t: TeamContract, tx: string, kind: string): Promise<RequestFacts> {
  const blind = await t.contract.builder.fromCbor(tx, { blind: true });
  const script = t.contract.script;
  const bad = (why: string) => new Error(`Don't approve this: ${why}. Ask for a new request.`);
  const facts: RequestFacts = { streams: [], pays: [], back: {}, until: blind.validity?.until ?? null, txHash: blind.txHash };
  const nftTo = new Map<string, string>();
  const prefix = script.hash + userName("");
  for (const o of blind.outputs) {
    const u = toMeshUtxo(o);
    const value = Object.fromEntries(u.output.amount.map((a) => [a.unit, BigInt(a.quantity)]));
    if (u.output.address === t.team.address) {
      for (const [k, q] of Object.entries(value)) facts.back[k] = (facts.back[k] ?? 0n) + q;
    } else if (u.output.address === script.address) {
      const su = parseStream(u);
      if (!su.stream.senderIsScript || su.stream.senderKeyHash !== t.team.hash) throw bad("the stream isn't the team's");
      facts.streams.push({ id: su.stream.nft, name: metadataName(su.metadata) ?? "Stream", recipient: null, after: su.stream, locked: lockedIn(su.stream, u) });
    } else {
      const nfts = Object.keys(value).filter((k) => k.startsWith(prefix));
      const others = Object.keys(value).filter((k) => k !== "lovelace" && !k.startsWith(prefix));
      if (kind === "create" && nfts.length > 0 && others.length === 0 && value.lovelace! <= 5n * ADA) for (const n of nfts) nftTo.set(n.slice(prefix.length), u.output.address);
      else facts.pays.push({ address: u.output.address, value });
    }
  }
  for (const s of facts.streams) s.recipient = nftTo.get(s.id) ?? null;

  if (facts.until === null) throw bad("it never expires");
  if (BigInt(blind.fee) > 5n * ADA) throw bad("its network fee is far too high");
  // What the contract is told to do, in the transaction itself: Cancel, Pause and Resume are constructors 1, 2 and 3.
  const told = blind.redeemers.filter((r) => r.tag === "SPEND").map((r) => r.data).join();
  const expected: Record<string, string> = { create: "", send: "", cancel: "d87a80", pause: "d87b80", resume: "d87c80" };
  if (told !== expected[kind]) throw bad("it does something else to a stream");
  if (kind === "send") {
    if (facts.pays.length !== 1 || facts.streams.length > 0) throw bad("it does more than send money");
    return facts;
  }
  if (facts.pays.length > 0) throw bad("it also sends money somewhere else");
  if (kind === "create") {
    if (facts.streams.length === 0 || facts.streams.some((s) => !s.recipient)) throw bad("it doesn't start a stream");
  } else if (facts.streams.length > 1 || (kind !== "cancel" && facts.streams.length !== 1)) throw bad("it changes more than one stream");
  const s = facts.streams[0]?.after;
  if (kind === "pause" && s?.pausedAt == null) throw bad("it doesn't pause the stream");
  if ((kind === "resume" || kind === "cancel") && s && s.pausedAt !== null) throw bad("the stream would stay paused");
  return facts;
}
