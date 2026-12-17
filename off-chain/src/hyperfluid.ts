import { BlockfrostProvider, type BuiltTx, deserializeAddress, metadata, output, type TxPart, type TxWallet, type UTxO } from "@meshsdk/core";

import { DEPLOYMENTS, type Deployment, type Network } from "./deployments.js";
import { StreamError } from "./errors.js";
import {
  accrued,
  lockedIn,
  metadataName,
  type NewSplit,
  type NewStream,
  parseStream,
  refName,
  type SenderOptions,
  status as streamStatus,
  type Stream,
  StreamContract,
  type StreamPhase,
  type StreamProvider,
  type StreamUtxo,
  validityWindow,
} from "./stream.js";
import { type Duration, durationMs, fromBaseUnits, resolveToken, toBaseUnits, toTime, type Token, tokenOf, type TokenInput, type When } from "./tokens.js";

// The high-level SDK: `Hyperfluid.connect(...)`, then streams by id, amounts as
// decimal strings, tokens by ticker, durations instead of milliseconds. It
// builds on StreamContract (stream.ts), which stays available for full control.
//
// Every write is checked twice before anything is signed: Mesh evaluates the
// scripts while building (a transaction the validator would refuse fails here),
// and the SDK reads the built transaction back to confirm no stream holder ends
// up with less than they had earned.

/** Streams per transaction: more would pass the validator but not the transaction size limit. */
export const BATCH_PER_TX = 5;

export type ConnectOptions = {
  network: Network;
  /** A Mesh provider (Blockfrost, Koios, Maestro, Yaci…), or a Blockfrost project id. */
  provider: StreamProvider | { blockfrost: string };
  /** The signer: a CIP-30 api (`BrowserWallet.walletInstance`) or a MeshWallet. Reads work without one. */
  wallet?: TxWallet;
  /** Tags every transaction with your integration's name (CIP-20 message metadata), for volume attribution. */
  partner?: string;
  /** Unapplied validator code, instead of the bundled blueprint. */
  compiledCode?: string;
};

/** What an action costs, read from the built transaction. Lovelace for ada, base units for tokens. */
export type Costs = {
  /** The network fee, in lovelace. */
  networkFee: bigint;
  /** The protocol fee: what this transaction pays the treasury, per token. */
  protocolFee: { token: Token | null; unit: string; amount: bigint; display: string }[];
  /**
   * Ada locked in new stream and NFT outputs (the ledger's minimum). It isn't spent: the stream's share comes back to
   * whoever closes the stream, and the NFT's stays with its holder.
   */
  deposit: bigint;
};

/** A transaction built and checked but not signed: for multisigs, DAO tools and backend signers, or to show costs. */
export type Prepared = {
  /** Mesh's built transaction: `sign()`, `submit()`, `awaitInclusion()`. */
  tx: BuiltTx;
  /** The unsigned transaction, CBOR hex. */
  cbor: string;
  txHash: string;
  costs: Costs;
  /** The streams this transaction creates (create only). */
  streamIds: string[];
};

export type CreateStream = {
  recipient: string;
  token: TokenInput;
  /** Decimal string in token units ("1000.5"), or a bigint of base units. */
  amount: string | bigint;
  start?: When;
  /** When the stream ends: a moment, or a duration after the start. */
  end: When | Duration;
  /** Nothing is withdrawable before the cliff: a moment, or a duration after the start. */
  cliff?: When | Duration;
  /** The NFT's name, shown in wallets. */
  name?: string;
};

/** A split stream: one payment streamed to up to 3 recipients, each with their own share. */
export type CreateSplit = Omit<CreateStream, "recipient" | "amount"> & {
  /** The whole payment: a decimal string in token units, or a bigint of base units. */
  amount: string | bigint;
  /**
   * 1 to 3 recipients. `share` is a percentage with at most 2 decimals (`50`, `"33.34"`); the shares add up to 100.
   * Each recipient gets their own stream and NFT; the first gets any rounding remainder.
   */
  recipients: { address: string; share: number | string; name?: string }[];
};

/** A split stream as it stands: its live members, largest share first. */
export type StreamGroup = {
  id: string;
  /** Members that have closed (fully withdrawn, or cancelled with nothing owed) are no longer on chain. */
  members: HyperStream[];
};

export type CreateBatch = Omit<CreateStream, "recipient" | "amount" | "end" | "name"> & {
  duration: Duration;
  name?: string;
  recipients: { address: string; amount: string | bigint; name?: string }[];
};

const isDuration = (x: unknown): x is Duration =>
  typeof x === "object" && x !== null && !(x instanceof Date) && !("in" in x) &&
  ["days", "hours", "minutes", "seconds"].some((k) => k in x);

// ------------------------------------------------------------------ a stream

/** One live stream, with its numbers worked out exactly as the validator does. */
export class HyperStream {
  readonly id: string;
  /** The sender's key hash, or script hash when `senderIsScript`. */
  readonly sender: string;
  readonly senderIsScript: boolean;
  /** The registry's token, or null for one it doesn't list. */
  readonly token: Token | null;
  readonly unit: string;
  /** The deposit, in base units. */
  readonly amount: bigint;
  readonly start: bigint;
  readonly cliff: bigint;
  readonly end: bigint;
  readonly pausedAt: bigint | null;
  /** The NFT's name from its CIP-68 metadata. */
  readonly name: string | null;
  /** The split stream this stream is one share of, or null. */
  readonly group: string | null;
  /** Its share of the group in basis points (10000 = 100%). */
  readonly shareBps: number;

  constructor(
    readonly utxo: StreamUtxo,
    network: Network,
    /** The NFT's current holder (the recipient), when it was read. */
    readonly holder: string | null = null,
    private readonly feeBps = 100,
  ) {
    const s = utxo.stream;
    this.id = s.nft;
    this.sender = s.senderKeyHash;
    this.senderIsScript = Boolean(s.senderIsScript);
    this.token = tokenOf(network, s.tokenPolicy, s.tokenName);
    this.unit = s.tokenPolicy + s.tokenName;
    this.amount = s.amount;
    this.start = s.startTime;
    this.cliff = s.cliffTime;
    this.end = s.endTime;
    this.pausedAt = s.pausedAt;
    this.name = metadataName(utxo.metadata);
    this.group = s.group;
    this.shareBps = s.shareBps;
  }

  get stream(): Stream {
    return this.utxo.stream;
  }

  /** Paid out so far. */
  get withdrawn(): bigint {
    return this.amount - this.locked;
  }

  /** Still in the stream. */
  get locked(): bigint {
    return lockedIn(this.utxo.stream, this.utxo.utxo);
  }

  /** Earned by `now` in total, withdrawn or not: the validator's formula. */
  accrued(now: number | bigint = Date.now()): bigint {
    return accrued(this.utxo.stream, BigInt(now));
  }

  /** What a withdraw at `now` pays out, before the 1% fee. */
  claimable(now: number | bigint = Date.now()): bigint {
    return streamStatus(this.utxo, now, this.feeBps).claimable;
  }

  claimableNow(): bigint {
    return this.claimable(Date.now());
  }

  /** Base units per second while streaming, rounded down. 0 while paused. */
  ratePerSecond(): bigint {
    if (this.pausedAt !== null) return 0n;
    return (this.amount * 1000n) / (this.end - this.start);
  }

  /** "scheduled" | "cliff" | "streaming" | "paused" | "ended", now. */
  get status(): StreamPhase {
    return this.phase(Date.now());
  }

  phase(now: number | bigint): StreamPhase {
    return streamStatus(this.utxo, now, this.feeBps).phase;
  }

  /** Base units in the token's decimals: format(1_500_000n) → "1.5" for a 6-decimal token. */
  format(units: bigint): string {
    return this.token ? fromBaseUnits(units, this.token.decimals) : units.toString();
  }
}

// ------------------------------------------------------------------ the SDK

export class Hyperfluid {
  readonly network: Network;
  readonly deployment: Deployment;
  /** The low-level contract: every builder and read, for full control. */
  readonly contract: StreamContract;
  private readonly partner?: string;

  private constructor(network: Network, contract: StreamContract, partner?: string) {
    this.network = network;
    this.deployment = DEPLOYMENTS[network];
    this.contract = contract;
    this.partner = partner;
  }

  /**
   * Connect to the canonical deployment on `network`. Refuses a wallet on another network (WRONG_NETWORK), and a
   * build whose validator isn't the deployed one (BLUEPRINT_MISMATCH).
   */
  static async connect(options: ConnectOptions): Promise<Hyperfluid> {
    const { network, wallet, partner, compiledCode } = options;
    const provider = "blockfrost" in options.provider ? new BlockfrostProvider(options.provider.blockfrost) : options.provider;
    const contract = StreamContract.forNetwork(network, { provider, wallet, compiledCode });
    if (wallet) await checkWalletNetwork(wallet, network);
    if (partner !== undefined && !/^[\w.-]{1,40}$/.test(partner)) {
      throw new StreamError("BAD_PARAMS", "partner must be 1-40 letters, digits, '.', '_' or '-'");
    }
    return new Hyperfluid(network, contract, partner);
  }

  // ---------------------------------------------------------------- reads

  /** One stream with its holder. Throws STREAM_NOT_FOUND once it has closed. */
  async get(id: string): Promise<HyperStream> {
    const su = await this.contract.stream(id);
    if (!su) throw new StreamError("STREAM_NOT_FOUND", `No live stream ${id} on ${this.network}`);
    return new HyperStream(su, this.network, await this.contract.holderOf(su.stream), this.deployment.feeBps);
  }

  /** Streams paying `recipient` (by the NFTs it holds), or funded by `sender`; every live stream with neither. */
  async list(filter: { recipient?: string; sender?: string } = {}): Promise<HyperStream[]> {
    const wrap = (su: StreamUtxo, holder: string | null = null) => new HyperStream(su, this.network, holder, this.deployment.feeBps);
    if (filter.recipient) {
      const held = await this.contract.streamsHeldBy(filter.recipient);
      const out = held.map((su) => wrap(su, filter.recipient!));
      return filter.sender ? out.filter((h) => h.sender === senderHash(filter.sender!)) : out;
    }
    if (filter.sender) return (await this.contract.streamsFrom(filter.sender)).map((su) => wrap(su));
    return (await this.contract.streams()).map((su) => wrap(su));
  }

  /** A split stream's live members with their holders. Throws STREAM_NOT_FOUND once every member has closed. */
  async getGroup(id: string): Promise<StreamGroup> {
    const members = await this.contract.group(id);
    if (members.length === 0) throw new StreamError("STREAM_NOT_FOUND", `No live split stream ${id} on ${this.network}`);
    const holders = await Promise.all(members.map((su) => this.contract.holderOf(su.stream)));
    return {
      id,
      members: members.map((su, i) => new HyperStream(su, this.network, holders[i] ?? null, this.deployment.feeBps)),
    };
  }

  // ---------------------------------------------------------------- create

  /** Create one stream: signs with the wallet and submits. */
  async create(spec: CreateStream): Promise<{ txHash: string; streamId: string; nft: string; costs: Costs }> {
    const p = await this.build.create(spec);
    await send(p);
    const streamId = p.streamIds[0]!;
    return { txHash: p.txHash, streamId, nft: this.contract.userUnit(streamId), costs: p.costs };
  }

  /** Create a split stream in one transaction: signs with the wallet and submits. */
  async createSplit(
    spec: CreateSplit,
  ): Promise<{ txHash: string; groupId: string; streamIds: string[]; amounts: bigint[]; costs: Costs }> {
    const p = await this.build.createSplit(spec);
    await send(p.prepared);
    return { txHash: p.prepared.txHash, groupId: p.groupId, streamIds: p.prepared.streamIds, amounts: p.amounts, costs: p.prepared.costs };
  }

  /** How many transactions (and signatures) a batch needs: one per 5 recipients. */
  batchSize(recipients: number): { transactions: number; perTransaction: number } {
    return { transactions: Math.ceil(recipients / BATCH_PER_TX), perTransaction: BATCH_PER_TX };
  }

  /**
   * Batch payroll. Up to 5 streams go in one transaction; a longer list is split, and each transaction is signed,
   * submitted and awaited before the next is built (each spends the previous one's change).
   */
  async createBatch(
    spec: CreateBatch,
    onProgress?: (done: number, total: number, txHash: string) => void,
  ): Promise<{ txHashes: string[]; streamIds: string[] }> {
    if (spec.recipients.length === 0) throw new StreamError("BATCH_SIZE", "No recipients");
    const chunks: CreateBatch["recipients"][] = [];
    for (let i = 0; i < spec.recipients.length; i += BATCH_PER_TX) chunks.push(spec.recipients.slice(i, i + BATCH_PER_TX));
    const txHashes: string[] = [];
    const streamIds: string[] = [];
    for (const [i, chunk] of chunks.entries()) {
      const p = await this.build.createMany(this.batchStreams({ ...spec, recipients: chunk }));
      await send(p);
      if (i < chunks.length - 1) await p.tx.awaitInclusion();
      txHashes.push(p.txHash);
      streamIds.push(...p.streamIds);
      onProgress?.(i + 1, chunks.length, p.txHash);
    }
    return { txHashes, streamIds };
  }

  /** Ready-made schedules. */
  readonly templates = {
    /** A month's salary streamed over 30 days, starting now (or `start`). */
    monthlySalary: (s: { recipient: string; token: TokenInput; amount: string | bigint; start?: When; name?: string }) =>
      this.create({ ...s, end: { days: 30 }, name: s.name ?? "Monthly salary" }),
    /** Vesting over `years`, with a cliff of `cliffMonths` (30-day months). */
    vesting: (s: { recipient: string; token: TokenInput; amount: string | bigint; years: number; cliffMonths?: number; start?: When; name?: string }) =>
      this.create({ ...s, end: { days: Math.round(s.years * 365) }, cliff: { days: (s.cliffMonths ?? 0) * 30 }, name: s.name ?? "Vesting" }),
    /** A grant paid out evenly over `days`. */
    grant: (s: { recipient: string; token: TokenInput; amount: string | bigint; days: number; start?: When; name?: string }) =>
      this.create({ ...s, end: { days: s.days }, name: s.name ?? "Grant" }),
  };

  // ---------------------------------------------------------------- manage

  /** The holder withdraws what has accrued on one stream or several (one transaction). */
  async withdraw(ids: string | string[]): Promise<{ txHash: string; costs: Costs }> {
    return done(await this.build.withdraw(ids));
  }

  async pause(id: string, options?: SenderOptions): Promise<{ txHash: string; costs: Costs }> {
    return done(await this.build.pause(id, options));
  }

  async resume(id: string, options?: SenderOptions): Promise<{ txHash: string; costs: Costs }> {
    return done(await this.build.resume(id, options));
  }

  /** Refunds what hasn't accrued; the recipient keeps everything earned. */
  async cancel(id: string, options?: SenderOptions): Promise<{ txHash: string; costs: Costs }> {
    return done(await this.build.cancel(id, options));
  }

  /** Pause every live member of a split stream, in one transaction. */
  async pauseGroup(groupId: string, options?: SenderOptions): Promise<{ txHash: string; costs: Costs }> {
    return done(await this.build.pauseGroup(groupId, options));
  }

  async resumeGroup(groupId: string, options?: SenderOptions): Promise<{ txHash: string; costs: Costs }> {
    return done(await this.build.resumeGroup(groupId, options));
  }

  /** Cancel every live member of a split stream, in one transaction: each recipient keeps what they earned. */
  async cancelGroup(groupId: string, options?: SenderOptions): Promise<{ txHash: string; costs: Costs }> {
    return done(await this.build.cancelGroup(groupId, options));
  }

  /** Send the stream's NFT, and with it the rest of the stream, to `to`. */
  async transfer(id: string, to: string): Promise<{ txHash: string; costs: Costs }> {
    return done(await this.build.transfer(id, to));
  }

  /** Every action as an unsigned, checked transaction (`Prepared`), without signing. */
  readonly build = {
    create: (spec: CreateStream): Promise<Prepared> => this.build.createMany([this.toNewStream(spec)]),

    createMany: async (streams: NewStream[]): Promise<Prepared> => {
      if (streams.length > BATCH_PER_TX) {
        throw new StreamError("BATCH_SIZE", `At most ${BATCH_PER_TX} streams per transaction; use createBatch to split`);
      }
      const { built, ids } = await this.contract.create(streams, this.tag());
      return this.prepared(built, ids);
    },

    withdraw: async (ids: string | string[]): Promise<Prepared> => {
      const list = await Promise.all((Array.isArray(ids) ? ids : [ids]).map((id) => this.live(id)));
      const { from, until } = validityWindow();
      return this.prepared(await this.contract.withdraw(list, from, until, this.tag()));
    },

    createSplit: async (spec: CreateSplit): Promise<{ prepared: Prepared; groupId: string; amounts: bigint[] }> => {
      const { built, ids, group, amounts } = await this.contract.createSplit(this.toNewSplit(spec), this.tag());
      return { prepared: this.prepared(built, ids), groupId: group, amounts };
    },

    pause: async (id: string, options: SenderOptions = {}): Promise<Prepared> =>
      this.senderAction("pause", [await this.live(id)], options),

    resume: async (id: string, options: SenderOptions = {}): Promise<Prepared> =>
      this.senderAction("resume", [await this.live(id)], options),

    cancel: async (id: string, options: SenderOptions = {}): Promise<Prepared> =>
      this.senderAction("cancel", [await this.live(id)], options),

    /** Pauses the members that are streaming; refuses if none is. */
    pauseGroup: async (groupId: string, options: SenderOptions = {}): Promise<Prepared> => {
      const members = (await this.liveGroup(groupId)).filter((su) => su.stream.pausedAt === null);
      if (members.length === 0) throw new StreamError("WRONG_STATE", `Every member of split stream ${groupId} is already paused`);
      return this.senderAction("pause", members, options);
    },

    /** Resumes the members that are paused; refuses if none is. */
    resumeGroup: async (groupId: string, options: SenderOptions = {}): Promise<Prepared> => {
      const members = (await this.liveGroup(groupId)).filter((su) => su.stream.pausedAt !== null);
      if (members.length === 0) throw new StreamError("WRONG_STATE", `No member of split stream ${groupId} is paused`);
      return this.senderAction("resume", members, options);
    },

    cancelGroup: async (groupId: string, options: SenderOptions = {}): Promise<Prepared> =>
      this.senderAction("cancel", await this.liveGroup(groupId), options),

    transfer: async (id: string, to: string): Promise<Prepared> => {
      const su = await this.live(id);
      try {
        deserializeAddress(to);
      } catch {
        throw new StreamError("BAD_PARAMS", `Not an address: ${to}`);
      }
      const nft = await this.contract.nftHolding(su.stream);
      if (!nft) throw new StreamError("NOT_HOLDER", `This wallet does not hold the NFT of stream ${id}`);
      const unit = this.contract.userUnit(su.stream);
      const built = await this.contract.builder.build(
        [output({ address: to, value: { [unit]: 1n }, label: "nft" }), ...this.tag()],
        { payer: this.contract.input.wallet! },
      );
      return this.prepared(built);
    },
  };

  // ---------------------------------------------------------------- internals

  private async liveGroup(id: string): Promise<StreamUtxo[]> {
    const members = await this.contract.group(id);
    if (members.length === 0) throw new StreamError("STREAM_NOT_FOUND", `No live split stream ${id} on ${this.network}`);
    return members;
  }

  /** Pause, resume or cancel streams in one transaction, after the sender check, and with the holder rule after. */
  private async senderAction(kind: "pause" | "resume" | "cancel", list: StreamUtxo[], options: SenderOptions): Promise<Prepared> {
    for (const su of list) {
      await this.mustBeSender(su.stream, options);
      if (kind === "pause" && su.stream.pausedAt !== null) throw new StreamError("WRONG_STATE", `Stream ${su.stream.nft} is already paused`);
      if (kind === "resume" && su.stream.pausedAt === null) throw new StreamError("WRONG_STATE", `Stream ${su.stream.nft} is not paused`);
    }
    const { from, until } = validityWindow();
    const built = await this.contract[kind](list, from, until, this.withTag(options));
    this.holderSafe(list, built, BigInt(until));
    return this.prepared(built);
  }

  private async live(id: string): Promise<StreamUtxo> {
    const su = await this.contract.stream(id);
    if (!su) throw new StreamError("STREAM_NOT_FOUND", `No live stream ${id} on ${this.network}`);
    return su;
  }

  /** A key sender must be the signing wallet; a script sender must come with its withdraw-0. */
  private async mustBeSender(s: Stream, options: SenderOptions) {
    if (s.senderIsScript || options.authorize?.length) return;
    const wallet = this.contract.input.wallet;
    if (!wallet) throw new StreamError("NO_WALLET", "Connect a wallet to sign.");
    // CIP-30 gives the change address in hex; the builder's read gives it in bech32.
    const me = deserializeAddress((await this.contract.builder.readPayer(wallet)).changeAddress).pubKeyHash;
    if (me !== s.senderKeyHash) throw new StreamError("NOT_SENDER", `Only the sender of stream ${s.nft} can do this`);
  }

  private toNewStream(spec: CreateStream): NewStream {
    const token = resolveToken(this.network, spec.token);
    const now = Date.now();
    const start = toTime(spec.start ?? "now", now);
    const at = (w: When | Duration) => (isDuration(w) ? start + durationMs(w) : toTime(w, now));
    return {
      recipient: spec.recipient,
      tokenPolicy: token.policyId,
      tokenName: token.assetName,
      amount: toBaseUnits(spec.amount, token.decimals),
      startTime: start,
      cliffTime: spec.cliff === undefined ? start : at(spec.cliff),
      endTime: at(spec.end),
      label: spec.name,
    };
  }

  private toNewSplit(spec: CreateSplit): NewSplit {
    const token = resolveToken(this.network, spec.token);
    const { recipient: _r, amount: _a, label: _l, ...shared } = this.toNewStream({ ...spec, recipient: "", amount: 1n });
    return {
      ...shared,
      total: toBaseUnits(spec.amount, token.decimals),
      recipients: spec.recipients.map((r) => ({
        recipient: r.address,
        shareBps: percentToBps(r.share),
        label: r.name ?? (spec.name ? `${spec.name} (${String(r.share)}%)` : undefined),
      })),
    };
  }

  private batchStreams(spec: CreateBatch): NewStream[] {
    return spec.recipients.map((r) =>
      this.toNewStream({ ...spec, recipient: r.address, amount: r.amount, end: spec.duration, name: r.name ?? spec.name }),
    );
  }

  /** The partner tag: a CIP-20 message, shown by explorers. */
  private tag(): TxPart[] {
    return this.partner ? [metadata({ metadataLabel: 674, value: { msg: ["hyperfluid", `partner:${this.partner}`] } })] : [];
  }

  private withTag(options: SenderOptions): SenderOptions {
    return { ...options, extra: [...(options.extra ?? []), ...this.tag()] };
  }

  /**
   * The holder rule, on the built transaction: for each spent stream, what the holder can still claim at `until`
   * must not drop. A stream that closes must owe nothing.
   */
  private holderSafe(spent: StreamUtxo[], built: BuiltTx, until: bigint) {
    for (const su of spent) {
      const s = su.stream;
      const owedBefore = owed(su, until);
      const ref = this.contract.policyId + refName(s.nft);
      const out = built.outputs.find((o) => (o.value[ref] ?? 0n) === 1n && o.address === this.contract.script.address);
      let owedAfter = 0n;
      if (out) {
        if (out.datum?.type !== "inline") throw new StreamError("UNSAFE_FOR_HOLDER", `Stream ${s.nft}'s continuation has no inline datum`);
        owedAfter = owed(parseStream(asUtxo(out, built.txHash, out.datum.data.content)), until);
      } else if (owedBefore > 0n) {
        throw new StreamError("UNSAFE_FOR_HOLDER", `Stream ${s.nft} would close while its holder is owed ${owedBefore}`);
      }
      if (out && owedAfter < owedBefore) {
        throw new StreamError("UNSAFE_FOR_HOLDER", `Stream ${s.nft}: the holder would be owed ${owedAfter}, not ${owedBefore}`);
      }
    }
  }

  private prepared(built: BuiltTx, streamIds: string[] = []): Prepared {
    const treasury = this.deployment.treasury;
    const fees = new Map<string, bigint>();
    let deposit = 0n;
    for (const o of built.outputs) {
      if (o.address === treasury && o.datum) {
        for (const [unit, q] of Object.entries(o.value)) if (unit !== "lovelace") fees.set(unit, (fees.get(unit) ?? 0n) + q);
      }
      if (o.label?.startsWith("stream") || o.label?.startsWith("nft")) deposit += o.value.lovelace;
    }
    const protocolFee = [...fees].map(([unit, amount]) => {
      const token = tokenOf(this.network, unit.slice(0, 56), unit.slice(56));
      return { token, unit, amount, display: token ? `${fromBaseUnits(amount, token.decimals)} ${token.symbol}` : amount.toString() };
    });
    return { tx: built, cbor: built.tx, txHash: built.txHash, costs: { networkFee: built.fee, protocolFee, deposit }, streamIds };
  }
}

// ------------------------------------------------------------------ helpers

/** What the holder could claim at `t`: accrued minus withdrawn, never negative. */
function owed(su: StreamUtxo, t: bigint): bigint {
  const s = su.stream;
  const o = accrued(s, t) - (s.amount - lockedIn(s, su.utxo));
  return o > 0n ? o : 0n;
}

function asUtxo(o: BuiltTx["outputs"][number], txHash: string, datum: string): UTxO {
  return {
    input: { txHash, outputIndex: o.outputIndex },
    output: {
      address: o.address,
      amount: Object.entries(o.value).map(([unit, q]) => ({ unit, quantity: q.toString() })),
      plutusData: datum,
    },
  };
}

/** A percentage with at most 2 decimals, as basis points: "33.34" → 3334. */
export function percentToBps(share: number | string): number {
  const s = String(share).trim();
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) throw new StreamError("BAD_STREAM", `Split: a share is a percentage with at most 2 decimals, not "${s}"`);
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}

const senderHash = (sender: string) => (/^[0-9a-f]{56}$/.test(sender) ? sender : deserializeAddress(sender).pubKeyHash);

async function checkWalletNetwork(wallet: TxWallet, network: Network) {
  const get = (wallet as { getNetworkId?: () => Promise<number> }).getNetworkId;
  if (typeof get !== "function") return;
  const id = await get.call(wallet);
  const want = DEPLOYMENTS[network].networkId;
  if (id !== want) {
    throw new StreamError(
      "WRONG_NETWORK",
      `The wallet is on ${id === 1 ? "mainnet" : "a testnet"}, the SDK on ${network}. Switch the wallet's network.`,
    );
  }
}

async function send(p: Prepared) {
  await p.tx.sign();
  await p.tx.submit();
}

async function done(p: Prepared): Promise<{ txHash: string; costs: Costs }> {
  await send(p);
  return { txHash: p.txHash, costs: p.costs };
}

