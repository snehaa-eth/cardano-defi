import { blake2b } from "@noble/hashes/blake2b";
import {
  applyParamsToScript,
  byteString,
  collateral,
  collateralReturn,
  conStr0,
  conStr1,
  conStr2,
  conStr,
  conStr3,
  deserializeAddress,
  deserializeDatum,
  guard,
  integer,
  mint,
  output,
  outputReference,
  pubKeyAddress,
  resolveScriptHash,
  spend,
  stringToHex,
  toMeshUtxo,
  TxBuilder,
  validity,
  type BuiltTx,
  type IFetcher,
  type ISubmitter,
  type NetworkInput,
  type PlutusData,
  type TxPart,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";

import { splitAmounts } from "./split";

/**
 * An organisation's treasury paying and acting for itself (lib/org.ts): its UTxOs are spent with its native script
 * (M admin signatures), change goes back to it, and the proposer's own pure-ada UTxO is the collateral. The same as
 * the SDK's `Treasury` (off-chain/src/stream.ts).
 */
export type Treasury = {
  scriptCbor: string;
  scriptHash: string;
  address: string;
  threshold: number;
  utxos: UTxO[];
  collateral: UTxO;
  /** A proposal's deadline (POSIX ms): the validity upper bound, unless the parts already set one. */
  validUntil?: number;
  /** Where the change goes: the treasury itself, unless the team is moving to a new one. */
  changeAddress?: string;
};

export { MAX_SPLIT, splitAmounts } from "./split";

/**
 * Transaction builders for the `stream` validator (on-chain/validators/stream.ak, spec/stream.md), for the browser.
 *
 * The frontend talks to the on-chain code through the blueprint only (AGENTS.md, Golden rules 1 and 5), so this is
 * its own copy of the datum, redeemers and transactions that off-chain/src/stream.ts builds; keep the two in step
 * with the validator. Every amount is in the streamed token's base units; every time is POSIX milliseconds.
 *
 * One script both guards the streams (spend) and mints their NFTs (mint), so the NFT policy id is the script hash.
 * Each stream has a CIP-68 pair named by its id: the reference token (100) stays in the stream UTxO, the user token
 * (222) goes to the recipient. Whoever holds the user token may withdraw.
 */

const LANGUAGE_VERSION = "V3" as const;
export const REF_LABEL = "000643b0";
export const USER_LABEL = "000de140";

/** One stream as its datum holds it. */
export type OnchainStream = {
  /** Hash of the sender's credential (authorizes Cancel, Pause, Resume): a payment key hash unless `senderIsScript`. */
  senderKeyHash: string;
  /** Set when the sender is a script (a multisig or DAO authorizing by withdraw-0). */
  senderIsScript?: true;
  /** The stream's 28-byte id (hex): names its NFT pair. */
  nft: string;
  tokenPolicy: string;
  /** Hex asset name. */
  tokenName: string;
  amount: bigint;
  startTime: bigint;
  cliffTime: bigint;
  endTime: bigint;
  pausedAt: bigint | null;
  /** The split stream this stream is one share of (`groupId(seed)`), or null for a single stream or a batch. */
  group: string | null;
  /** This stream's share of its group in basis points (10000 = 100%); 10000 when `group` is null. */
  shareBps: number;
};

/** A stream UTxO read from the chain, with the CIP-68 fields it carries. */
export type StreamUtxo = {
  utxo: UTxO;
  stream: OnchainStream;
  /** The CIP-68 metadata, in Mesh's JSON data form; carried over unchanged. */
  metadata: object;
  version: bigint;
};

/** What a new stream needs; its id comes from the seed it is minted with. */
export type NewOnchainStream = Omit<OnchainStream, "nft" | "pausedAt" | "senderIsScript" | "group" | "shareBps"> & {
  /** Who receives the user token (the NFT), in bech32. */
  recipient: string;
  /** The NFT's name, shown by wallets. */
  label: string;
};

export type StreamScript = { code: string; hash: string; address: string; treasury: string; feeBps: number };

// ---------------------------------------------------------------- names

const hexToBytes = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (b) => parseInt(b, 16));
const bytesToHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/** The id of the `i`-th stream minted with `seed`: blake2b_224 of [i, index, tx id]. */
export function nftId(seed: { txHash: string; outputIndex: number }, i = 0): string {
  const byte = (n: number) => {
    if (!Number.isInteger(n) || n < 0 || n > 255) throw new Error("Seed index and stream count must be 0..255");
    return n.toString(16).padStart(2, "0");
  };
  return bytesToHex(blake2b(hexToBytes(byte(i) + byte(seed.outputIndex) + seed.txHash), { dkLen: 28 }));
}

/** A split stream's group id: blake2b_224 of [index, tx id] (a stream id's preimage without the stream byte). */
export function groupId(seed: { txHash: string; outputIndex: number }): string {
  const i = seed.outputIndex;
  if (!Number.isInteger(i) || i < 0 || i > 255) throw new Error("Seed index must be 0..255");
  return bytesToHex(blake2b(hexToBytes(i.toString(16).padStart(2, "0") + seed.txHash), { dkLen: 28 }));
}

export const refName = (id: string) => REF_LABEL + id;
export const userName = (id: string) => USER_LABEL + id;

// ---------------------------------------------------------------- script

/** The validator with its deployment parameters applied. */
export function streamScript(builder: TxBuilder, compiledCode: string, treasury: string, feeBps: number): StreamScript {
  const t = deserializeAddress(treasury);
  if (!t.pubKeyHash) throw new Error(`Treasury must be a key address: ${treasury}`);
  const code = applyParamsToScript(compiledCode, [pubKeyAddress(t.pubKeyHash, t.stakeCredentialHash || undefined), integer(feeBps)], "JSON");
  return {
    code,
    hash: resolveScriptHash(code, LANGUAGE_VERSION),
    address: builder.scriptAddress({ code, version: LANGUAGE_VERSION }),
    treasury,
    feeBps,
  };
}

// ---------------------------------------------------------------- datum

export function streamJson(s: OnchainStream) {
  return conStr0([
    (s.senderIsScript ? conStr1 : conStr0)([byteString(s.senderKeyHash)]),
    byteString(s.nft),
    byteString(s.tokenPolicy),
    byteString(s.tokenName),
    integer(s.amount),
    integer(s.startTime),
    integer(s.cliffTime),
    integer(s.endTime),
    s.pausedAt === null ? conStr1([]) : conStr0([integer(s.pausedAt)]),
    s.group === null ? conStr1([]) : conStr0([byteString(s.group)]),
    integer(s.shareBps),
  ]);
}

export function stateJson(metadata: object, version: bigint, s: OnchainStream) {
  return conStr0([metadata as PlutusData, integer(version), streamJson(s)]);
}

const text = (s: string) => byteString(stringToHex(s));

/** CIP-68 metadata for a new stream: name, image, description. */
export function defaultMetadata(s: OnchainStream, label: string): object {
  const short = s.nft.slice(0, 8);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="16" fill="#0b0d12"/>` +
    `<path d="M14 80c22-30 38 10 60-16s28-6 32-10" stroke="#7cf3c4" stroke-width="6" fill="none" stroke-linecap="round"/>` +
    `<text x="14" y="30" fill="#e8ecf1" font-family="monospace" font-size="12">#${short}</text></svg>`;
  return {
    map: [
      { k: text("name"), v: text(label) },
      { k: text("image"), v: text(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`) },
      { k: text("description"), v: text("Per-second token stream. Whoever holds this NFT receives the stream.") },
    ],
  };
}

/** The `name` field of a stream's CIP-68 metadata, if it has one. */
export function metadataName(metadata: object): string | null {
  const entries = (metadata as { map?: { k?: { bytes?: string }; v?: { bytes?: string } }[] }).map ?? [];
  const hex = entries.find((e) => e.k?.bytes === stringToHex("name"))?.v?.bytes;
  if (!hex) return null;
  try {
    return new TextDecoder().decode(hexToBytes(hex));
  } catch {
    return null;
  }
}

/** Mesh's deserializer gives constructors as bigint; JSON data wants numbers. */
function normalize(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(normalize);
  if (x && typeof x === "object") {
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === "constructor" ? Number(v) : normalize(v)]));
  }
  return x;
}

/** Read a stream back from its UTxO's inline datum. Throws if it isn't one. */
export function parseStream(utxo: UTxO): StreamUtxo {
  if (!utxo.output.plutusData) throw new Error("Stream UTxO has no inline datum");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const st = normalize(deserializeDatum<any>(utxo.output.plutusData)) as any;
  const f = st.fields[2].fields;
  const paused = f[8];
  const group = f[9];
  return {
    utxo,
    metadata: st.fields[0],
    version: BigInt(st.fields[1].int),
    stream: {
      senderKeyHash: f[0].fields[0].bytes,
      ...(f[0].constructor === 1 ? { senderIsScript: true as const } : {}),
      nft: f[1].bytes,
      tokenPolicy: f[2].bytes,
      tokenName: f[3].bytes,
      amount: BigInt(f[4].int),
      startTime: BigInt(f[5].int),
      cliffTime: BigInt(f[6].int),
      endTime: BigInt(f[7].int),
      pausedAt: paused.constructor === 0 ? BigInt(paused.fields[0].int) : null,
      group: group.constructor === 0 ? group.fields[0].bytes : null,
      shareBps: Number(f[10].int),
    },
  };
}

// ---------------------------------------------------------------- maths (helpers.ak)

export function accrued(s: OnchainStream, now: bigint): bigint {
  const t = s.pausedAt !== null && s.pausedAt < now ? s.pausedAt : now;
  if (t < s.cliffTime) return 0n;
  if (t <= s.startTime) return 0n;
  if (t >= s.endTime) return s.amount;
  return (s.amount * (t - s.startTime)) / (s.endTime - s.startTime);
}

export const feeOn = (payout: bigint, feeBps: number) => (payout * BigInt(feeBps)) / 10_000n;

export const unitOf = (s: OnchainStream) => s.tokenPolicy + s.tokenName;
export const lockedIn = (s: OnchainStream, u: UTxO) => BigInt(u.output.amount.find((a) => a.unit === unitOf(s))?.quantity ?? "0");

// ---------------------------------------------------------------- split streams

/** A split stream: one payment of `total`, streamed to up to 3 recipients on one schedule. */
export type NewSplit = Omit<NewOnchainStream, "recipient" | "amount" | "label"> & {
  total: bigint;
  recipients: { recipient: string; shareBps: number; label: string }[];
};

const json = (content: object) => ({ type: "JSON" as const, content });

/** The payout tag: the spent stream's OutputReference as inline datum. */
/** The inline datum a treasury refund carries: the stream UTxO it refunds (spec/stream.md: Script senders). */
export const tag = (u: UTxO) => ({ type: "inline" as const, data: json(outputReference(u.input.txHash, u.input.outputIndex)) });

export const REDEEMER = { Withdraw: conStr0([]), Cancel: conStr1([]), Pause: conStr2([]), Resume: conStr3([]) };
/** Handover { to }: constructor 4, `to` a script credential (an organisation's new treasury). */
export const handoverRedeemer = (scriptHash: string) => conStr(4, [conStr1([byteString(scriptHash)])]);

const mintStreams = (seed: UTxO, count: number) => conStr0([outputReference(seed.input.txHash, seed.input.outputIndex), integer(count)]);
const burnNfts = conStr1([]);
const refKey = (u: UTxO) => `${u.input.txHash}#${u.input.outputIndex}`;

// ---------------------------------------------------------------- transactions

export type StreamProvider = IFetcher & ISubmitter;

/**
 * Builds stream transactions. Preview and Preprod both use 1 s slots, so the validity bounds the script reads are the
 * whole-second times given here.
 */
export class StreamContract {
  readonly builder: TxBuilder;
  readonly script: StreamScript;

  constructor(
    readonly input: {
      provider: StreamProvider;
      network: NetworkInput;
      /** The unapplied validator from blueprint/plutus.json. */
      compiledCode: string;
      treasury: string;
      feeBps: number;
      /** The signer; only reads work without one. */
      wallet?: TxWallet;
    },
  ) {
    this.builder = new TxBuilder({ network: input.network, provider: input.provider });
    this.script = streamScript(this.builder, input.compiledCode, input.treasury, input.feeBps);
  }

  private get plutus() {
    return { code: this.script.code, version: LANGUAGE_VERSION };
  }

  private get payer(): TxWallet {
    if (!this.input.wallet) throw new Error("Connect a wallet to sign.");
    return this.input.wallet;
  }

  get policyId() {
    return this.script.hash;
  }

  refUnit = (s: OnchainStream) => this.script.hash + refName(s.nft);
  userUnit = (s: OnchainStream) => this.script.hash + userName(s.nft);

  /** Every stream UTxO at the script (those holding their reference token). */
  async streams(): Promise<StreamUtxo[]> {
    const utxos = await this.input.provider.fetchAddressUTxOs(this.script.address);
    const out: StreamUtxo[] = [];
    for (const u of utxos) {
      try {
        const su = parseStream(u);
        if (u.output.amount.some((a) => a.unit === this.refUnit(su.stream))) out.push(su);
      } catch {
        // not a stream datum
      }
    }
    return out;
  }

  /** The live members of a split stream, largest share first. */
  async group(id: string): Promise<StreamUtxo[]> {
    return (await this.streams())
      .filter((su) => su.stream.group === id)
      .sort((a, b) => b.stream.shareBps - a.stream.shareBps || (a.stream.nft < b.stream.nft ? -1 : 1));
  }

  /** Create streams in one transaction (batch payroll): each funded at the script with its reference token, its user token to its recipient. */
  async create(streams: NewOnchainStream[], treasury?: Treasury): Promise<{ built: BuiltTx; ids: string[] }> {
    if (streams.length === 0) throw new Error("No streams to create");
    if (streams.length > 255) throw new Error("At most 255 streams per transaction");
    const { built, ids } = await this.mintStreams(streams, null, treasury);
    return { built, ids };
  }

  /**
   * Create a split stream: one payment of `total` to up to 3 recipients, each with their own share, NFT and stream
   * UTxO, in one transaction. Refuses a recipient named twice.
   */
  async createSplit(split: NewSplit, treasury?: Treasury): Promise<{ built: BuiltTx; ids: string[]; group: string; amounts: bigint[] }> {
    const amounts = splitAmounts(split.total, split.recipients.map((r) => r.shareBps));
    const seen = new Set<string>();
    for (const r of split.recipients) {
      const a = deserializeAddress(r.recipient);
      const cred = a.pubKeyHash || a.scriptHash;
      if (seen.has(cred)) throw new Error("A recipient appears twice in the split.");
      seen.add(cred);
    }
    const { recipients, total: _total, ...shared } = split;
    const { built, ids, group } = await this.mintStreams(
      recipients.map((r, i) => ({ ...shared, recipient: r.recipient, label: r.label, amount: amounts[i]! })),
      recipients.map((r) => r.shareBps),
      treasury,
    );
    return { built, ids, group: group!, amounts };
  }

  /** Mint `streams` from one seed: a batch (`shares` null) or a split group with those shares. */
  private async mintStreams(
    streams: NewOnchainStream[],
    shares: number[] | null,
    treasury?: Treasury,
  ): Promise<{ built: BuiltTx; ids: string[]; group: string | null }> {
    // One spent UTxO seeds every NFT id of the batch: a wallet UTxO, or a treasury UTxO for an org (spent anyway).
    const seed = (treasury ? treasury.utxos : await this.walletUtxos()).find((u) => u.input.outputIndex <= 255);
    if (!seed) throw new Error(treasury ? "The treasury has no UTxO: fund it first." : "This wallet has no UTxO to seed the stream NFTs. Fund it with some ada first.");
    // An org's streams name its treasury script as their sender.
    if (treasury) streams = streams.map((n) => ({ ...n, senderKeyHash: treasury.scriptHash, senderIsScript: true }));
    const ids = streams.map((_, i) => nftId(seed.input, i));
    const group = shares ? groupId(seed.input) : null;
    const parts: TxPart[] = treasury ? [] : [spend.pubKey({ utxo: seed })];
    const minted: Record<string, bigint> = {};
    streams.forEach((n, i) => {
      const id = ids[i]!;
      const { recipient, label, ...fields } = n;
      const s: OnchainStream = { ...fields, nft: id, pausedAt: null, group, shareBps: shares ? shares[i]! : 10_000 };
      minted[refName(id)] = 1n;
      minted[userName(id)] = 1n;
      parts.push(
        output({
          address: this.script.address,
          value: { [unitOf(s)]: s.amount, [this.refUnit(s)]: 1n },
          datum: { type: "inline", data: json(stateJson(defaultMetadata(s, label), 1n, s)) },
          label: `stream${i}`,
        }),
        output({ address: recipient, value: { [this.userUnit(s)]: 1n }, label: `nft${i}` }),
      );
    });
    parts.push(mint.plutus({ script: this.plutus, redeemer: { data: json(mintStreams(seed, streams.length)) }, assets: minted }));
    return { built: await this.buildFor(parts, treasury), ids, group };
  }

  /** Build `parts`, paid by the wallet, or by an org's treasury (its inputs, its change, the proposer's collateral). */
  private buildFor(parts: TxPart[], treasury?: Treasury): Promise<BuiltTx> {
    if (!treasury) return this.builder.build(parts, { payer: this.payer });
    if (treasury.utxos.length === 0) throw new Error("The treasury has no UTxO to spend: fund it first.");
    return this.builder.build(
      [
        ...parts,
        ...(treasury.validUntil !== undefined && !parts.some((p) => (p as { kind?: string }).kind === "validity")
          ? [validity({ until: treasury.validUntil })]
          : []),
        ...treasury.utxos.map((utxo) => spend.native({ utxo, script: treasury.scriptCbor })),
        collateral({ utxo: treasury.collateral }),
        collateralReturn({ address: treasury.collateral.output.address }),
      ],
      { payer: { changeAddress: treasury.changeAddress ?? treasury.address, utxos: [] }, extraKeyWitnesses: treasury.threshold, topUpCollateral: false },
    );
  }

  private async walletUtxos(): Promise<UTxO[]> {
    const { utxos } = await this.builder.readPayer(this.payer);
    return utxos.map(toMeshUtxo);
  }

  /** The wallet UTxO holding a stream's user token, if this wallet holds it. */
  private nftIn(utxos: UTxO[], s: OnchainStream): UTxO | undefined {
    return utxos.find((u) => u.output.amount.some((a) => a.unit === this.userUnit(s)));
  }

  /** The NFT holder takes what accrued by `from` on each stream, in one transaction; a last withdrawal burns the NFT. */
  async withdraw(list: StreamUtxo[], from: number, until: number, treasury?: Treasury): Promise<BuiltTx> {
    // An org holding the NFT withdraws from its treasury: the NFT's UTxO is among the treasury UTxOs spent.
    const wallet = treasury ? treasury.utxos : await this.walletUtxos();
    const parts: TxPart[] = [validity({ from, until })];
    const nftInputs = new Map<string, UTxO>();
    const burns: string[] = [];
    for (const { utxo: u, stream: s } of list) {
      const nft = this.nftIn(wallet, s);
      if (!nft) throw new Error("This wallet does not hold the stream's NFT.");
      nftInputs.set(refKey(nft), nft);
      const withdrawn = s.amount - lockedIn(s, u);
      const vested = accrued(s, BigInt(from));
      const claim = vested - withdrawn;
      if (claim <= 0n) throw new Error("Nothing has accrued yet.");
      const remainder = s.amount - vested;
      const fee = feeOn(claim, this.script.feeBps);
      parts.push(spend.plutus({ utxo: u, script: this.plutus, redeemer: { data: json(REDEEMER.Withdraw) } }));
      if (remainder > 0n) {
        parts.push(
          output({
            address: this.script.address,
            value: { [unitOf(s)]: remainder, [this.refUnit(s)]: 1n },
            // The same datum, byte for byte.
            datum: { type: "inline", data: { type: "CBOR", content: u.output.plutusData! } },
          }),
        );
      } else {
        burns.push(refName(s.nft), userName(s.nft));
      }
      if (fee > 0n) parts.push(output({ address: this.script.treasury, value: { [unitOf(s)]: fee }, datum: tag(u) }));
    }
    if (!treasury) for (const n of nftInputs.values()) parts.push(spend.pubKey({ utxo: n }));
    if (burns.length > 0) parts.push(this.burn(burns));
    return this.buildFor(parts, treasury);
  }

  /**
   * The sender stops each stream at `until`, in one transaction (one stream, or every member of a split). What each
   * holder earned stays locked for them; the sender gets the rest. A stream with nothing owed closes (and if this
   * wallet holds its NFT, that is burned too).
   */
  async cancel(streams: StreamUtxo | StreamUtxo[], from: number, until: number, treasury?: Treasury): Promise<BuiltTx> {
    const list = Array.isArray(streams) ? streams : [streams];
    if (list.length === 0) throw new Error("No streams picked.");
    const parts: TxPart[] = [validity({ from, until }), ...this.senderAuth(list, treasury)];
    const wallet = treasury ? treasury.utxos : await this.walletUtxos();
    const burns: string[] = [];
    for (const su of list) {
      const { utxo: u, stream: s } = su;
      // The validator caps Cancel's `now` at the end and at the pause; the continuation's datum must use the same `now`.
      let now = BigInt(until) < s.endTime ? BigInt(until) : s.endTime;
      if (s.pausedAt !== null && s.pausedAt < now) now = s.pausedAt;
      const withdrawn = s.amount - lockedIn(s, u);
      const vested = accrued(s, now);
      const owed = vested - withdrawn;
      parts.push(spend.plutus({ utxo: u, script: this.plutus, redeemer: { data: json(REDEEMER.Cancel) } }));
      if (owed <= 0n) {
        const nft = this.nftIn(wallet, s);
        if (nft && !treasury) parts.push(spend.pubKey({ utxo: nft }));
        burns.push(refName(s.nft), ...(nft ? [userName(s.nft)] : []));
      } else {
        const next: OnchainStream = { ...s, amount: vested, endTime: now, pausedAt: null };
        parts.push(this.continuation(su, next, owed));
      }
      // An org gets the unearned part back at its treasury, tagged to this stream (spec/stream.md: Script senders).
      if (treasury && s.senderIsScript && s.senderKeyHash === treasury.scriptHash) {
        const unearned = lockedIn(s, u) - (owed > 0n ? owed : 0n);
        if (unearned > 0n) parts.push(output({ address: treasury.address, value: { [unitOf(s)]: unearned }, datum: tag(u) }));
      }
    }
    if (burns.length > 0) parts.push(this.burn(burns));
    return this.buildFor(parts, treasury);
  }

  /** Freeze accrual at `until` (capped at the end, as the validator does), on each stream, in one transaction. */
  pause(list: StreamUtxo[], from: number, until: number, treasury?: Treasury): Promise<BuiltTx> {
    const next = list.map((su) => {
      const at = BigInt(until) < su.stream.endTime ? BigInt(until) : su.stream.endTime;
      return [su, { ...su.stream, pausedAt: at }] as const;
    });
    return this.carry(next, REDEEMER.Pause, from, until, treasury);
  }

  /** Restart at `from`: each schedule moves out by the time paused. */
  resume(list: StreamUtxo[], from: number, until: number, treasury?: Treasury): Promise<BuiltTx> {
    const next = list.map((su) => {
      const s = su.stream;
      if (s.pausedAt === null) throw new Error("Stream is not paused.");
      const shift = BigInt(from) > s.pausedAt ? BigInt(from) - s.pausedAt : 0n;
      return [su, { ...s, startTime: s.startTime + shift, cliffTime: s.cliffTime + shift, endTime: s.endTime + shift, pausedAt: null }] as const;
    });
    return this.carry(next, REDEEMER.Resume, from, until, treasury);
  }

  /**
   * Give streams to a new sender (a script credential): an organisation whose admins changed hands its streams to its
   * new treasury. Only the sender changes; the current sender authorizes, as for a pause.
   */
  handover(list: StreamUtxo[], toScriptHash: string, from: number, until: number, treasury?: Treasury): Promise<BuiltTx> {
    const next = list.map((su) => [su, { ...su.stream, senderKeyHash: toScriptHash, senderIsScript: true as const }] as const);
    return this.carry(next, handoverRedeemer(toScriptHash), from, until, treasury);
  }

  private burn(names: string[]) {
    return mint.plutus({ script: this.plutus, redeemer: { data: json(burnNfts) }, assets: Object.fromEntries(names.map((n) => [n, -1n])) });
  }

  private continuation(su: StreamUtxo, next: OnchainStream, qty: bigint) {
    return output({
      address: this.script.address,
      value: { [unitOf(next)]: qty, [this.refUnit(next)]: 1n },
      datum: { type: "inline", data: json(stateJson(su.metadata, su.version, next)) },
    });
  }

  private carry(list: (readonly [StreamUtxo, OnchainStream])[], redeemer: object, from: number, until: number, treasury?: Treasury) {
    if (list.length === 0) throw new Error("No streams picked.");
    const parts: TxPart[] = [validity({ from, until }), ...this.senderAuth(list.map(([su]) => su), treasury)];
    for (const [su, next] of list) {
      parts.push(
        spend.plutus({ utxo: su.utxo, script: this.plutus, redeemer: { data: json(redeemer) } }),
        this.continuation(su, next, lockedIn(su.stream, su.utxo)),
      );
    }
    return this.buildFor(parts, treasury);
  }

  /**
   * Each key sender signs. An org's treasury authorizes by the treasury inputs `buildFor` spends. Another script
   * sender (a DAO's withdraw-0) is beyond this app.
   */
  private senderAuth(list: StreamUtxo[], treasury?: Treasury): TxPart[] {
    const keys = new Set<string>();
    for (const { stream: s } of list) {
      if (s.senderIsScript && treasury?.scriptHash === s.senderKeyHash) continue;
      if (s.senderIsScript) throw new Error("This stream's sender is a team's treasury: act on it from that team's page in Team Streams.");
      keys.add(s.senderKeyHash);
    }
    return [...keys].map((keyHash) => guard.pubKey({ keyHash }));
  }
}
