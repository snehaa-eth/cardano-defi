import { BlockfrostProvider, type BuiltTx, deserializeAddress, metadata, output, type TxPart, type TxWallet, type UTxO, validity } from "@meshsdk/core";

import { BatchError, type BatchState } from "./batch.js";
import { DEPLOYMENTS, type Deployment, type Network } from "./deployments.js";
import { StreamError } from "./errors.js";
import { isNotFound, readHistory, type StreamHistory } from "./history.js";
import { checkAddress } from "./recipients.js";
import {
  accrued,
  checkNewStream,
  credentialHash,
  feeOn,
  lockedIn,
  metadataName,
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
import { type Valuation, type ValuationOptions, valueOf } from "./valuation.js";
import { type WatchEvent, type WatchOptions, watchStreams, type WatchTarget } from "./watch.js";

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

/** How long a batch transaction stays valid. After it, one that didn't land never will, so a retry is safe. */
const BATCH_VALID_MS = 15 * 60_000;
/** Extra wait before trusting "not found": the provider's index can lag the chain. */
const INDEX_LAG_MS = 2 * 60_000;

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

export type CreateBatch = Omit<CreateStream, "recipient" | "amount" | "end" | "name"> & {
  duration: Duration;
  name?: string;
  recipients: { address: string; amount: string | bigint; name?: string }[];
};

export type Quote = {
  token: Token;
  amount: bigint;
  start: bigint;
  cliff: bigint;
  end: bigint;
  /** Base units per second, rounded down. */
  perSecond: bigint;
  /** Base units per day, rounded down. */
  perDay: bigint;
  /** What unlocks at once when the cliff passes; 0 without a cliff. */
  atCliff: bigint;
  /** The protocol fee if the whole stream is withdrawn at once. */
  protocolFee: bigint;
  /** What the recipient ends up with after that fee. */
  recipientGets: bigint;
  /** Base units in the token's decimals: format(q.perDay) → "33.333333". */
  format: (units: bigint) => string;
};

export type PaymentQuery = {
  /** Who must be receiving: the stream NFT's holder. */
  to: string;
  /** The token that counts. Required: otherwise a stream of a worthless token would pass. */
  token: TokenInput;
  /** Who must be sending: an address or a credential hash. Anyone when omitted. */
  from?: string;
  /** The least that must be flowing, over all matching streams: { amount: "10", per: { days: 30 } }. */
  minRate?: { amount: string | bigint; per: Duration };
};

export type Payments = {
  paying: boolean;
  /** The matching streams that are flowing right now. */
  streams: HyperStream[];
  /** Their total, in base units per day. */
  perDay: bigint;
};

const DAY_MS = 86_400_000n;
/** Rates are compared at this precision, in base units per ms. */
const RATE_SCALE = 10n ** 18n;

/** The Hyperfluid app, for `shareUrl`. */
export const APP_URL = "https://hyperfluid-app.vercel.app";

/** A stream's public page: live numbers and history for anyone, no wallet needed. */
export const publicUrl = (network: Network, id: string, origin = APP_URL) => `${origin.replace(/\/+$/, "")}/s/${id}?network=${network}`;

/**
 * A stream's numbers before it exists: no wallet, provider or recipient needed. For the exact network fee and ada
 * deposit, build the transaction (`hf.build.create(spec)`) and read its `costs`.
 */
export function quote(network: Network, spec: Omit<CreateStream, "recipient" | "name">, now = Date.now()): Quote {
  const { token, ...s } = schedule(network, spec, now);
  const { amount, startTime: start, cliffTime: cliff, endTime: end } = s;
  if (end <= start) throw new StreamError("BAD_STREAM", "The stream must end after it starts");
  if (cliff < start || cliff > end) throw new StreamError("BAD_STREAM", "The cliff must lie between the start and the end");
  const protocolFee = feeOn(amount, DEPLOYMENTS[network].feeBps);
  return {
    token,
    amount,
    start,
    cliff,
    end,
    perSecond: (amount * 1000n) / (end - start),
    perDay: (amount * DAY_MS) / (end - start),
    atCliff: cliff > start ? (amount * (cliff - start)) / (end - start) : 0n,
    protocolFee,
    recipientGets: amount - protocolFee,
    format: (units) => fromBaseUnits(units, token.decimals),
  };
}

function schedule(network: Network, spec: Omit<CreateStream, "recipient" | "name">, now: number) {
  const token = resolveToken(network, spec.token);
  const start = toTime(spec.start ?? "now", now);
  const at = (w: When | Duration) => (isDuration(w) ? start + durationMs(w) : toTime(w, now));
  return {
    token,
    amount: toBaseUnits(spec.amount, token.decimals),
    startTime: start,
    cliffTime: spec.cliff === undefined ? start : at(spec.cliff),
    endTime: at(spec.end),
  };
}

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

  /** What the stream is worth today, net of the fee: an estimate from your `rate` and `hazard`, not a market price. */
  value(options: ValuationOptions = {}, now: number | bigint = Date.now()): Valuation {
    const { amount, withdrawn, start, cliff, end, pausedAt, feeBps } = this;
    return valueOf({ amount, withdrawn, start, cliff, end, pausedAt, feeBps }, BigInt(now), options);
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
      return filter.sender ? out.filter((h) => h.sender === credentialHash(filter.sender!)) : out;
    }
    if (filter.sender) return (await this.contract.streamsFrom(filter.sender)).map((su) => wrap(su));
    return (await this.contract.streams()).map((su) => wrap(su));
  }

  /** Streams the connected wallet receives, whichever of its addresses holds their NFTs. */
  async mine(): Promise<HyperStream[]> {
    return (await this.contract.streamsInWallet()).map((su) => new HyperStream(su, this.network, null, this.deployment.feeBps));
  }

  /**
   * Is someone streaming to `to` right now? For access that lasts as long as the payment: check it on your server, and
   * again on a timer, since the sender can pause or cancel at any moment. Scheduled, paused, ended and still-in-cliff
   * streams don't count (cancelling before the cliff refunds everything).
   */
  async isPaying(query: PaymentQuery): Promise<boolean> {
    return (await this.payments(query)).paying;
  }

  /** `isPaying` with the streams behind it. */
  async payments(query: PaymentQuery, now = Date.now()): Promise<Payments> {
    const token = resolveToken(this.network, query.token);
    const t = BigInt(now);
    const streams = (await this.list({ recipient: query.to, sender: query.from })).filter(
      (s) => s.unit === token.policyId + token.assetName && s.start <= t && s.phase(t) === "streaming",
    );
    const sum = (scale: bigint) => streams.reduce((total, s) => total + (s.amount * scale) / (s.end - s.start), 0n);
    let paying = streams.length > 0;
    if (paying && query.minRate) {
      const per = durationMs(query.minRate.per);
      if (per <= 0n) throw new StreamError("BAD_AMOUNT", "minRate.per must be longer than zero");
      const want = (toBaseUnits(query.minRate.amount, token.decimals) * RATE_SCALE) / per;
      // Each stream's rate is rounded down once, so allow that much.
      paying = sum(RATE_SCALE) + BigInt(streams.length) >= want;
    }
    return { paying, streams, perDay: sum(DAY_MS) };
  }

  /**
   * Everything that happened to a stream, also after it closed. Needs a Blockfrost-compatible provider
   * (HISTORY_UNAVAILABLE otherwise).
   */
  history(id: string): Promise<StreamHistory> {
    return readHistory(this.contract, id);
  }

  /**
   * Calls `onEvent` when a stream is created, starts, passes its cliff, is paused, resumed, cancelled, withdrawn from,
   * transferred, ends or closes. Returns a function that stops it. It polls, so events come up to one interval late.
   */
  watch(target: WatchTarget, onEvent: (e: WatchEvent) => void, options?: WatchOptions): () => void {
    return watchStreams(this, target, onEvent, options);
  }

  /** The numbers of a stream before creating it. Also exported as `quote(network, spec)`, for before connecting. */
  quote(spec: Omit<CreateStream, "recipient" | "name">): Quote {
    return quote(this.network, spec);
  }

  /** The stream's public page on the Hyperfluid app (or `origin`), which anyone can open. */
  shareUrl(id: string, origin?: string): string {
    return publicUrl(this.network, id, origin);
  }

  // ---------------------------------------------------------------- create

  /** Create one stream: signs with the wallet and submits. */
  async create(spec: CreateStream): Promise<{ txHash: string; streamId: string; nft: string; costs: Costs }> {
    const p = await this.build.create(spec);
    await send(p);
    const streamId = p.streamIds[0]!;
    return { txHash: p.txHash, streamId, nft: this.contract.userUnit(streamId), costs: p.costs };
  }

  /** How many transactions (and signatures) a batch needs: one per 5 recipients. */
  batchSize(recipients: number): { transactions: number; perTransaction: number } {
    return { transactions: Math.ceil(recipients / BATCH_PER_TX), perTransaction: BATCH_PER_TX };
  }

  /**
   * Batch payroll. Up to 5 streams go in one transaction; a longer list is split, and each transaction is signed,
   * submitted and awaited before the next is built (each spends the previous one's change). Every recipient is checked
   * before the first signature. If it stops part way it throws a BatchError: pass it to `resumeBatch`.
   */
  async createBatch(
    spec: CreateBatch,
    onProgress?: (done: number, total: number, txHash: string) => void,
  ): Promise<{ txHashes: string[]; streamIds: string[] }> {
    if (spec.recipients.length === 0) throw new StreamError("BATCH_SIZE", "No recipients");
    this.batchStreams(spec).forEach((n, i) => {
      checkNewStream(n, i);
      checkAddress(n.recipient, this.contract.isMainnet, `Recipient ${i + 1}`);
    });
    return this.runBatch({ spec, completed: [], uncertain: null, remaining: spec.recipients }, onProgress);
  }

  /**
   * Carry on a batch that stopped, paying only those who weren't paid. A transaction whose fate isn't known is looked
   * up first; while it could still land this throws BATCH_PENDING, so nobody is paid twice.
   */
  async resumeBatch(
    stopped: BatchError | BatchState,
    onProgress?: (done: number, total: number, txHash: string) => void,
  ): Promise<{ txHashes: string[]; streamIds: string[] }> {
    const state = stopped instanceof BatchError ? stopped.state : stopped;
    const { uncertain } = state;
    if (!uncertain) return this.runBatch(state, onProgress);
    const { expiresAt, ...part } = uncertain;
    if (await this.landed(part.txHash)) {
      return this.runBatch({ ...state, completed: [...state.completed, part], uncertain: null }, onProgress);
    }
    if (Date.now() <= expiresAt + INDEX_LAG_MS) {
      throw new BatchError("BATCH_PENDING", `Transaction ${part.txHash} may still land; try again in a few minutes`, state);
    }
    return this.runBatch({ ...state, uncertain: null, remaining: [...part.recipients, ...state.remaining] }, onProgress);
  }

  private async landed(txHash: string): Promise<boolean> {
    try {
      return (await this.contract.streamsIn(txHash)).length > 0;
    } catch (e) {
      if (isNotFound(e)) return false;
      throw e; // the provider couldn't answer: don't guess
    }
  }

  private async runBatch(from: BatchState, onProgress?: (done: number, total: number, txHash: string) => void) {
    let state = from;
    const total = state.completed.length + Math.ceil(state.remaining.length / BATCH_PER_TX);
    const stop = (at: BatchState, cause: unknown) =>
      new BatchError(
        "BATCH_INCOMPLETE",
        `The batch stopped after ${at.completed.length} of ${total} transactions: ${cause instanceof Error ? cause.message : String(cause)}`,
        at,
        cause,
      );
    while (state.remaining.length > 0) {
      const recipients = state.remaining.slice(0, BATCH_PER_TX);
      const rest = state.remaining.slice(BATCH_PER_TX);
      const expiresAt = Math.floor((Date.now() + BATCH_VALID_MS) / 1000) * 1000;
      let p: Prepared;
      try {
        p = await this.prepareCreate(this.batchStreams({ ...state.spec, recipients }), [validity({ until: expiresAt })]);
        await p.tx.sign();
      } catch (e) {
        throw stop(state, e); // nothing was sent
      }
      const part = { txHash: p.txHash, streamIds: p.streamIds, recipients };
      try {
        await p.tx.submit();
        if (rest.length > 0) await p.tx.awaitInclusion();
      } catch (e) {
        throw stop({ ...state, uncertain: { ...part, expiresAt }, remaining: rest }, e);
      }
      state = { ...state, completed: [...state.completed, part], uncertain: null, remaining: rest };
      try {
        onProgress?.(state.completed.length, total, p.txHash);
      } catch (e) {
        throw stop(state, e); // keep the record of who was paid
      }
    }
    return { txHashes: state.completed.map((c) => c.txHash), streamIds: state.completed.flatMap((c) => c.streamIds) };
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

  /**
   * Withdraw everything that is due on every stream the wallet receives, five streams per transaction. Returns no
   * hashes when nothing is due. Safe to call again if it stops part way: a stream never pays the same amount twice.
   */
  async withdrawAll(
    onProgress?: (done: number, total: number, txHash: string) => void,
  ): Promise<{ txHashes: string[]; streamIds: string[] }> {
    const { from } = validityWindow();
    const due = (await this.mine()).filter((s) => s.claimable(from) > 0n).map((s) => s.id);
    const total = Math.ceil(due.length / BATCH_PER_TX);
    const txHashes: string[] = [];
    for (let i = 0; i < total; i++) {
      const p = await this.build.withdraw(due.slice(i * BATCH_PER_TX, (i + 1) * BATCH_PER_TX));
      await send(p);
      if (i < total - 1) await p.tx.awaitInclusion();
      txHashes.push(p.txHash);
      onProgress?.(i + 1, total, p.txHash);
    }
    return { txHashes, streamIds: due };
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

  /** Send the stream's NFT, and with it the rest of the stream, to `to`. */
  async transfer(id: string, to: string): Promise<{ txHash: string; costs: Costs }> {
    return done(await this.build.transfer(id, to));
  }

  /** Every action as an unsigned, checked transaction (`Prepared`), without signing. */
  readonly build = {
    create: (spec: CreateStream): Promise<Prepared> => this.build.createMany([this.toNewStream(spec)]),

    createMany: (streams: NewStream[]): Promise<Prepared> => this.prepareCreate(streams),

    withdraw: async (ids: string | string[]): Promise<Prepared> => {
      const list = await Promise.all((Array.isArray(ids) ? ids : [ids]).map((id) => this.live(id)));
      const { from, until } = validityWindow();
      return this.prepared(await this.contract.withdraw(list, from, until, this.tag()));
    },

    pause: async (id: string, options: SenderOptions = {}): Promise<Prepared> => {
      const su = await this.live(id);
      await this.mustBeSender(su.stream, options);
      if (su.stream.pausedAt !== null) throw new StreamError("WRONG_STATE", `Stream ${id} is already paused`);
      const { from, until } = validityWindow();
      const built = await this.contract.pause(su, from, until, this.withTag(options));
      this.holderSafe([su], built, BigInt(until));
      return this.prepared(built);
    },

    resume: async (id: string, options: SenderOptions = {}): Promise<Prepared> => {
      const su = await this.live(id);
      await this.mustBeSender(su.stream, options);
      const { from, until } = validityWindow();
      const built = await this.contract.resume(su, from, until, this.withTag(options));
      this.holderSafe([su], built, BigInt(until));
      return this.prepared(built);
    },

    cancel: async (id: string, options: SenderOptions = {}): Promise<Prepared> => {
      const su = await this.live(id);
      await this.mustBeSender(su.stream, options);
      const { from, until } = validityWindow();
      const built = await this.contract.cancel(su, from, until, this.withTag(options));
      this.holderSafe([su], built, BigInt(until));
      return this.prepared(built);
    },

    transfer: async (id: string, to: string): Promise<Prepared> => {
      const su = await this.live(id);
      checkAddress(to, this.contract.isMainnet, "The new holder");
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

  private async prepareCreate(streams: NewStream[], extra: TxPart[] = []): Promise<Prepared> {
    if (streams.length > BATCH_PER_TX) {
      throw new StreamError("BATCH_SIZE", `At most ${BATCH_PER_TX} streams per transaction; use createBatch to split`);
    }
    const { built, ids } = await this.contract.create(streams, [...this.tag(), ...extra]);
    return this.prepared(built, ids);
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
    const { token, ...fields } = schedule(this.network, spec, Date.now());
    return { recipient: spec.recipient, tokenPolicy: token.policyId, tokenName: token.assetName, ...fields, label: spec.name };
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

