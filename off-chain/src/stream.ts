import { blake2b } from "@noble/hashes/blake2b";
import {
  applyParamsToScript,
  type BuiltTx,
  byteString,
  conStr0,
  conStr1,
  conStr2,
  conStr3,
  deserializeAddress,
  deserializeDatum,
  guard,
  integer,
  type IFetcher,
  type ISubmitter,
  mint,
  type NativeScript,
  type NetworkInput,
  output,
  outputReference,
  type PlutusData,
  pubKeyAddress,
  resolveNativeScriptHash,
  resolveScriptHash,
  spend,
  stringToHex,
  toMeshUtxo,
  TxBuilder,
  type TxPart,
  type TxWallet,
  type UTxO,
  validity,
} from "@meshsdk/core";

import { bundledBlueprint } from "./blueprint.generated.js";
import { findValidator, LANGUAGE_VERSION } from "./contract.js";
import { DEPLOYMENTS, type Network } from "./deployments.js";
import { StreamError } from "./errors.js";
import { checkAddress } from "./recipients.js";

// Off-chain bindings for the `stream` validator (on-chain/validators/stream.ak,
// spec/stream.md). Browser-safe: no Node-only imports. Every amount is in the
// streamed token's base units; every time is POSIX milliseconds.
//
// One script both guards the streams (spend) and mints their NFTs (mint), so
// the NFT policy id is the script hash. Each stream has a CIP-68 pair named by
// its id: the reference token (100) stays in the stream UTxO, the user token
// (222) goes to the recipient. Whoever holds the user token may withdraw.

/** The protocol fee of the canonical deployments: 100 bps = 1%. */
export const FEE_BPS = 100;

/** The validator's limit on streams per create (ids are single bytes). Tx size caps a batch at about 5 in practice. */
export const MAX_BATCH = 255;

export const REF_LABEL = "000643b0";
export const USER_LABEL = "000de140";

/** One stream as its datum holds it. */
export type Stream = {
  /** Hash of the sender's credential (authorizes Cancel, Pause, Resume): a payment key hash unless `senderIsScript`. */
  senderKeyHash: string;
  /** Set when the sender is a script (a multisig or DAO authorizing by withdraw-0). */
  senderIsScript?: true;
  /** The stream's 28-byte id (hex): names its NFT pair. */
  nft: string;
  /** The streamed asset's policy id; "" for ada. */
  tokenPolicy: string;
  /** Hex asset name; "" for ada. */
  tokenName: string;
  amount: bigint;
  startTime: bigint;
  cliffTime: bigint;
  endTime: bigint;
  pausedAt: bigint | null;
};

/** A stream UTxO read from the chain, with the CIP-68 fields it carries. */
export type StreamUtxo = {
  utxo: UTxO;
  stream: Stream;
  /** The CIP-68 metadata, in Mesh's JSON data form; carried over unchanged. */
  metadata: object;
  version: bigint;
};

/** What a new stream needs; its id comes from the seed it is minted with. */
export type NewStream = Omit<Stream, "nft" | "pausedAt" | "senderKeyHash" | "senderIsScript"> & {
  /** Who receives the user token (the NFT), in bech32. */
  recipient: string;
  /** The sender's payment key hash, or script hash with `senderIsScript`; the signing wallet's key when omitted. */
  senderKeyHash?: string;
  /** The sender is a script (a multisig or DAO): its actions are authorized by its own withdraw-0. */
  senderIsScript?: true;
  /** The NFT's name, shown by wallets. Default: "Hyperfluid stream #<id>". */
  label?: string;
};

export type StreamScript = {
  code: string;
  /** Script hash: also the NFT policy id. */
  hash: string;
  address: string;
  treasury: string;
  feeBps: number;
};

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

export const refName = (id: string) => REF_LABEL + id;
export const userName = (id: string) => USER_LABEL + id;

/** The stream ids whose user token appears among `units` (e.g. a wallet's balance), for the policy `policyId`. */
export function heldIds(policyId: string, units: Iterable<string>): Set<string> {
  const prefix = policyId + USER_LABEL;
  const ids = new Set<string>();
  for (const u of units) if (u.startsWith(prefix) && u.length === prefix.length + 56) ids.add(u.slice(prefix.length));
  return ids;
}

// ---------------------------------------------------------------- script

/** The validator with its deployment parameters applied. */
export function streamScript(
  builder: TxBuilder,
  treasury: string,
  feeBps = FEE_BPS,
  compiledCode?: string,
): StreamScript {
  if (compiledCode === undefined && bundledBlueprint === null) {
    throw new StreamError("NO_BLUEPRINT", "No blueprint bundled: run `just -f ../on-chain/Justfile build`, or pass compiledCode.");
  }
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 10_000) {
    throw new StreamError("BAD_PARAMS", `feeBps must be an integer in 0..10000: ${feeBps}`);
  }
  let t: ReturnType<typeof deserializeAddress>;
  try {
    t = deserializeAddress(treasury);
  } catch {
    throw new StreamError("BAD_PARAMS", `Treasury is not an address: ${treasury}`);
  }
  if (!t.pubKeyHash) throw new StreamError("BAD_PARAMS", `Treasury must be a key address: ${treasury}`);
  const code = applyParamsToScript(
    compiledCode ?? findValidator(bundledBlueprint!, "stream.spend"),
    [pubKeyAddress(t.pubKeyHash, t.stakeCredentialHash || undefined), integer(feeBps)],
    "JSON",
  );
  return {
    code,
    hash: resolveScriptHash(code, LANGUAGE_VERSION),
    address: builder.scriptAddress({ code, version: LANGUAGE_VERSION }),
    treasury,
    feeBps,
  };
}

// ---------------------------------------------------------------- datum

export function streamJson(s: Stream) {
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
  ]);
}

export function stateJson(metadata: object, version: bigint, s: Stream) {
  return conStr0([metadata as PlutusData, integer(version), streamJson(s)]);
}

const text = (s: string) => byteString(stringToHex(s));

/** The default NFT name: "Hyperfluid stream #<first 8 hex of the id>". */
export const defaultLabel = (id: string) => `Hyperfluid stream #${id.slice(0, 8)}`;

/** CIP-68 metadata for a new stream: name, image, description. */
export function defaultMetadata(s: Stream, label = defaultLabel(s.nft)): object {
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
    return new TextDecoder("utf-8", { fatal: true }).decode(hexToBytes(hex));
  } catch {
    return null;
  }
}

/** Mesh's deserializer gives constructors as bigint; JSON data wants numbers. */
function normalize(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(normalize);
  if (x && typeof x === "object") {
    return Object.fromEntries(
      Object.entries(x).map(([k, v]) => [k, k === "constructor" ? Number(v) : normalize(v)]),
    );
  }
  return x;
}

/** Read a stream back from its UTxO's inline datum. Throws a `NOT_A_STREAM` StreamError if it isn't one. */
export function parseStream(utxo: UTxO): StreamUtxo {
  if (!utxo.output.plutusData) throw new StreamError("NOT_A_STREAM", "Stream UTxO has no inline datum");
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const st = normalize(deserializeDatum<any>(utxo.output.plutusData)) as any;
    const f = st.fields[2].fields;
    const paused = f[8];
    const stream: Stream = {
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
    };
    if (typeof stream.senderKeyHash !== "string" || typeof stream.nft !== "string") throw new Error("shape");
    return { utxo, metadata: st.fields[0], version: BigInt(st.fields[1].int), stream };
  } catch (e) {
    if (e instanceof StreamError) throw e;
    throw new StreamError("NOT_A_STREAM", "UTxO datum is not a stream datum");
  }
}

// ---------------------------------------------------------------- maths
// Mirrors on-chain/lib/stream/helpers.ak.

export function accrued(s: Stream, now: bigint): bigint {
  const t = s.pausedAt !== null && s.pausedAt < now ? s.pausedAt : now;
  if (t < s.cliffTime) return 0n;
  if (t <= s.startTime) return 0n;
  if (t >= s.endTime) return s.amount;
  return (s.amount * (t - s.startTime)) / (s.endTime - s.startTime);
}

export const feeOn = (payout: bigint, feeBps = FEE_BPS) => (payout * BigInt(feeBps)) / 10_000n;

/** The streamed asset's unit: policy id ++ asset name, or "lovelace" for ada. */
export const unitOf = (s: Stream) => s.tokenPolicy + s.tokenName || "lovelace";

/** How much of the streamed asset the stream UTxO still holds. */
export const lockedIn = (s: Stream, u: UTxO) =>
  BigInt(u.output.amount.find((a) => a.unit === unitOf(s))?.quantity ?? "0");

export type StreamPhase = "scheduled" | "cliff" | "streaming" | "paused" | "ended";

/** Where a stream stands at `now` (POSIX ms), in the validator's terms. */
export type StreamStatus = {
  phase: StreamPhase;
  /** Accrued to the holder in total by `now`, withdrawn or not. */
  accrued: bigint;
  /** Already paid out to holders. */
  withdrawn: bigint;
  /** Still in the stream UTxO. */
  locked: bigint;
  /** What a Withdraw with `from = now` would pay out, before the fee. */
  claimable: bigint;
  /** The fee on `claimable`. */
  fee: bigint;
  /** What a Cancel at `now` would return to the sender. */
  refundable: bigint;
};

/**
 * The stream's numbers at `now`. For a figure that matches a transaction, pass
 * the time its validator reads: `from` for Withdraw, `until` for Cancel.
 */
export function status(su: StreamUtxo, now: bigint | number, feeBps = FEE_BPS): StreamStatus {
  const t = BigInt(now);
  const s = su.stream;
  const locked = lockedIn(s, su.utxo);
  const withdrawn = s.amount - locked;
  const total = accrued(s, t);
  const owed = total > withdrawn ? total - withdrawn : 0n;
  const claimable = t >= s.startTime ? owed : 0n;
  const phase: StreamPhase =
    s.pausedAt !== null
      ? "paused"
      : t >= s.endTime
        ? "ended"
        : t < s.startTime
          ? "scheduled"
          : t < s.cliffTime
            ? "cliff"
            : "streaming";
  return { phase, accrued: total, withdrawn, locked, claimable, fee: feeOn(claimable, feeBps), refundable: locked - owed };
}

/**
 * What a Cancel with validity upper bound `until` does, as the validator
 * computes it: `now` is capped at the end and at the pause. With `owed > 0`
 * the stream continues as `next` (fully vested, ending at `now`) holding
 * `owed`; otherwise it closes and `next` is null.
 */
export function cancelOutcome(su: StreamUtxo, until: number | bigint): { now: bigint; owed: bigint; next: Stream | null } {
  const s = su.stream;
  let now = BigInt(until) < s.endTime ? BigInt(until) : s.endTime;
  if (s.pausedAt !== null && s.pausedAt < now) now = s.pausedAt;
  const vested = accrued(s, now);
  const owed = vested - (s.amount - lockedIn(s, su.utxo));
  if (owed <= 0n) return { now, owed, next: null };
  return { now, owed, next: { ...s, amount: vested, endTime: now, pausedAt: null } };
}

/**
 * A validity window for a stream transaction, on whole seconds: from a minute
 * before `nowMs` to five minutes after. Withdraw pays what accrued by `from`;
 * Cancel and Pause take effect at `until`.
 */
export function validityWindow(nowMs = Date.now(), pastMs = 60_000, futureMs = 300_000): { from: number; until: number } {
  const t = Math.floor(nowMs / 1000) * 1000;
  return { from: t - pastMs, until: t + futureMs };
}

// ---------------------------------------------------------------- validation

const HEX = /^(?:[0-9a-f]{2})*$/;

/** Throws a `BAD_STREAM` StreamError if the validator would refuse to mint this stream. */
export function checkNewStream(n: NewStream, i = 0): void {
  const bad = (why: string) => new StreamError("BAD_STREAM", `Stream ${i}: ${why}`);
  if (n.tokenPolicy === "") {
    // The validator counts every lovelace in the UTxO as streamed funds, so the ledger's minimum ada would be paid
    // out and a near-empty continuation would fall below it.
    throw new StreamError("TOKEN_NOT_SUPPORTED", `Stream ${i}: ada can't be streamed; stream a native token`);
  }
  if (n.amount <= 0n) throw bad("amount must be positive");
  if (!(n.startTime < n.endTime)) throw bad("startTime must be before endTime");
  if (!(n.startTime <= n.cliffTime && n.cliffTime <= n.endTime)) throw bad("cliffTime must lie in [startTime, endTime]");
  if (!(n.tokenPolicy.length === 56 && HEX.test(n.tokenPolicy))) throw bad("tokenPolicy must be 28 bytes of hex");
  if (!(n.tokenName.length <= 64 && HEX.test(n.tokenName))) throw bad("tokenName must be hex, at most 32 bytes");
  if (n.senderKeyHash !== undefined && !(n.senderKeyHash.length === 56 && HEX.test(n.senderKeyHash))) {
    throw bad("senderKeyHash must be 28 bytes of hex");
  }
  try {
    deserializeAddress(n.recipient);
  } catch {
    throw bad(`recipient is not an address: ${n.recipient}`);
  }
}

/** The payment credential's hash of a bech32 address (key or script), or a 56-character hash as it is. */
export function credentialHash(who: string): string {
  if (/^[0-9a-f]{56}$/.test(who)) return who;
  const a = deserializeAddress(who);
  return a.pubKeyHash || a.scriptHash;
}

const json = (content: object) => ({ type: "JSON" as const, content });

/** The payout tag: the spent stream's OutputReference as inline datum. */
const tag = (u: UTxO) => ({
  type: "inline" as const,
  data: json(outputReference(u.input.txHash, u.input.outputIndex)),
});

export const REDEEMER = {
  Withdraw: conStr0([]),
  Cancel: conStr1([]),
  Pause: conStr2([]),
  Resume: conStr3([]),
};

const mintStreams = (seed: UTxO, count: number) =>
  conStr0([outputReference(seed.input.txHash, seed.input.outputIndex), integer(count)]);
const burnNfts = conStr1([]);
const refKey = (u: UTxO) => `${u.input.txHash}#${u.input.outputIndex}`;
const many = <T>(x: T | T[]): T[] => (Array.isArray(x) ? x : [x]);

// ---------------------------------------------------------------- test tokens

/** A one-signature native policy: the test-token issuer is the given key. */
export function testTokenPolicy(keyHash: string): { script: NativeScript; policyId: string } {
  const script: NativeScript = { type: "sig", keyHash };
  return { script, policyId: resolveNativeScriptHash(script) };
}

// ---------------------------------------------------------------- transactions

export type StreamProvider = IFetcher & ISubmitter;

/** Options of the sender actions (Cancel, Pause, Resume). */
export type SenderOptions = {
  /** A script sender's withdraw-0 (e.g. Mesh's `withdrawal.native` or `withdrawal.plutus` with amount 0). */
  authorize?: TxPart[];
  /** More parts for the same transaction, e.g. a metadata entry. */
  extra?: TxPart[];
};

export type StreamContractInput = {
  provider: StreamProvider;
  network: NetworkInput;
  /** The signer; reads work without one. */
  wallet?: TxWallet;
  /** Fee recipient, a key address: a validator parameter. */
  treasury: string;
  /** Fee in basis points: a validator parameter. Default 100 (1%). */
  feeBps?: number;
  /** Unapplied validator code; the bundled blueprint's when omitted. */
  compiledCode?: string;
};

/**
 * Builds stream transactions and reads streams. Times are whole seconds
 * (Preview, Preprod and Mainnet use 1 s slots), so the validity bounds the
 * script reads equal the ones given.
 *
 * Use `StreamContract.forNetwork` for the canonical Hyperfluid deployment, or
 * the constructor with your own `treasury` and `feeBps` for a deployment of
 * your own.
 */
export class StreamContract {
  readonly builder: TxBuilder;
  readonly script: StreamScript;

  constructor(readonly input: StreamContractInput) {
    this.builder = new TxBuilder({ network: input.network, provider: input.provider });
    this.script = streamScript(this.builder, input.treasury, input.feeBps ?? FEE_BPS, input.compiledCode);
  }

  /**
   * The canonical Hyperfluid deployment on `network`. Refuses (BLUEPRINT_MISMATCH)
   * if this build's validator is not the deployed one, so a changed validator
   * can never send funds to an address nobody else reads.
   */
  static forNetwork(
    network: Network,
    options: { provider: StreamProvider; wallet?: TxWallet; compiledCode?: string },
  ): StreamContract {
    const d = DEPLOYMENTS[network];
    if (!d) throw new StreamError("BAD_PARAMS", `No Hyperfluid deployment on "${network}"`);
    const c = new StreamContract({ ...options, network, treasury: d.treasury, feeBps: d.feeBps });
    if (c.script.hash !== d.scriptHash || c.script.address !== d.scriptAddress) {
      throw new StreamError(
        "BLUEPRINT_MISMATCH",
        `This build's stream validator (${c.script.hash}) is not the one deployed on ${network} (${d.scriptHash}).`,
      );
    }
    return c;
  }

  private get plutus() {
    return { code: this.script.code, version: LANGUAGE_VERSION };
  }

  private get payer(): TxWallet {
    if (!this.input.wallet) throw new StreamError("NO_WALLET", "Connect a wallet to sign.");
    return this.input.wallet;
  }

  /** Whether this contract's addresses are mainnet ones. */
  get isMainnet() {
    return this.script.address.startsWith("addr1");
  }

  /** The NFT policy id: the script hash. */
  get policyId() {
    return this.script.hash;
  }

  refUnit = (s: Stream | string) => this.script.hash + refName(typeof s === "string" ? s : s.nft);
  userUnit = (s: Stream | string) => this.script.hash + userName(typeof s === "string" ? s : s.nft);

  /** The UTxOs that are streams of this script: a stream datum and its own reference token. */
  private onlyStreams(utxos: UTxO[]): StreamUtxo[] {
    const out: StreamUtxo[] = [];
    for (const u of utxos) {
      if (u.output.address !== this.script.address) continue;
      try {
        const su = parseStream(u);
        if (u.output.amount.some((a) => a.unit === this.refUnit(su.stream) && a.quantity === "1")) out.push(su);
      } catch {
        // not a stream datum
      }
    }
    return out;
  }

  // ------------------------------------------------------------ reads

  /** Every live stream of this deployment. */
  async streams(): Promise<StreamUtxo[]> {
    return this.onlyStreams(await this.input.provider.fetchAddressUTxOs(this.script.address));
  }

  /** One stream by its id, or undefined once it has closed (or never existed). */
  async stream(id: string): Promise<StreamUtxo | undefined> {
    const utxos = await this.input.provider.fetchAddressUTxOs(this.script.address, this.refUnit(id));
    return this.onlyStreams(utxos).find((su) => su.stream.nft === id);
  }

  /** The streams a sender created, by their bech32 address or payment credential's hash (a key's or a script's). */
  async streamsFrom(sender: string): Promise<StreamUtxo[]> {
    const hash = credentialHash(sender);
    return (await this.streams()).filter((su) => su.stream.senderKeyHash === hash);
  }

  /** The streams whose NFT `address` holds: what it receives. */
  async streamsHeldBy(address: string): Promise<StreamUtxo[]> {
    const utxos = await this.input.provider.fetchAddressUTxOs(address);
    const ids = heldIds(this.policyId, utxos.flatMap((u) => u.output.amount.map((a) => a.unit)));
    if (ids.size === 0) return [];
    return (await this.streams()).filter((su) => ids.has(su.stream.nft));
  }

  /** The streams whose NFT the signing wallet holds, at any of its addresses. */
  async streamsInWallet(): Promise<StreamUtxo[]> {
    const ids = heldIds(this.policyId, (await this.walletUtxos()).flatMap((u) => u.output.amount.map((a) => a.unit)));
    if (ids.size === 0) return [];
    return (await this.streams()).filter((su) => ids.has(su.stream.nft));
  }

  /** The address that holds a stream's NFT (the recipient), or null once it is burned. */
  async holderOf(s: Stream | string): Promise<string | null> {
    const holders = await this.input.provider.fetchAssetAddresses(this.userUnit(s));
    return holders.find((h) => h.quantity !== "0")?.address ?? null;
  }

  /** The stream UTxOs a transaction produced. */
  async streamsIn(txHash: string): Promise<StreamUtxo[]> {
    return this.onlyStreams(await this.input.provider.fetchUTxOs(txHash));
  }

  /** `status(su, now)` with this deployment's fee. */
  status(su: StreamUtxo, now: bigint | number = Date.now()): StreamStatus {
    return status(su, now, this.script.feeBps);
  }

  // ------------------------------------------------------------ writes

  /** Mint test tokens under the signer's one-sig policy (testnets). */
  mintTestTokens(keyHash: string, tokens: Record<string, bigint>): Promise<BuiltTx> {
    const { script } = testTokenPolicy(keyHash);
    const assets = Object.fromEntries(Object.entries(tokens).map(([name, q]) => [stringToHex(name), q]));
    return this.builder.build([mint.native({ script, assets })], { payer: this.payer });
  }

  /**
   * Create one or more streams in one transaction (batch payroll): each is
   * funded at the script with its reference token, and its user token is sent
   * to its recipient. Returns the transaction and the new streams' ids.
   */
  async create(streams: NewStream[], extra: TxPart[] = []): Promise<{ built: BuiltTx; ids: string[] }> {
    if (streams.length === 0) throw new StreamError("BATCH_SIZE", "No streams to create");
    if (streams.length > MAX_BATCH) throw new StreamError("BATCH_SIZE", `At most ${MAX_BATCH} streams per transaction`);
    streams.forEach(checkNewStream);
    streams.forEach((n, i) => checkAddress(n.recipient, this.isMainnet, `Stream ${i}: recipient`));
    const payer = await this.builder.readPayer(this.payer);
    const defaultSender = deserializeAddress(payer.changeAddress).pubKeyHash;
    // One spent wallet UTxO seeds every NFT id of the batch.
    const seed = payer.utxos.map(toMeshUtxo).find((u) => u.input.outputIndex <= 255);
    if (!seed) throw new StreamError("NO_SEED", "This wallet has no UTxO to seed the stream NFTs. Fund it with some ada first.");
    const ids = streams.map((_, i) => nftId(seed.input, i));
    const parts: TxPart[] = [spend.pubKey({ utxo: seed })];
    const minted: Record<string, bigint> = {};
    streams.forEach((n, i) => {
      const id = ids[i]!;
      const { recipient, label, senderKeyHash, senderIsScript, ...fields } = n;
      const sender = senderKeyHash ?? defaultSender;
      if (!sender) throw new StreamError("BAD_STREAM", `Stream ${i}: no senderKeyHash, and the wallet's address has no payment key`);
      if (senderIsScript && !senderKeyHash) throw new StreamError("BAD_STREAM", `Stream ${i}: a script sender needs its script hash`);
      const s: Stream = { ...fields, senderKeyHash: sender, ...(senderIsScript ? { senderIsScript } : {}), nft: id, pausedAt: null };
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
    parts.push(
      mint.plutus({ script: this.plutus, redeemer: { data: json(mintStreams(seed, streams.length)) }, assets: minted }),
    );
    return { built: await this.builder.build([...parts, ...extra], { payer: this.payer }), ids };
  }

  private async walletUtxos(): Promise<UTxO[]> {
    const { utxos } = await this.builder.readPayer(this.payer);
    return utxos.map(toMeshUtxo);
  }

  private nftIn(utxos: UTxO[], s: Stream): UTxO | undefined {
    return utxos.find((u) => u.output.amount.some((a) => a.unit === this.userUnit(s)));
  }

  /** The wallet UTxO holding a stream's user token, if the signing wallet holds it. */
  async nftHolding(s: Stream): Promise<UTxO | undefined> {
    return this.nftIn(await this.walletUtxos(), s);
  }

  /**
   * The NFT holder takes what accrued by `from` on each stream, in one
   * transaction; a stream's last withdrawal burns its NFT pair.
   */
  async withdraw(streams: StreamUtxo | StreamUtxo[], from: number, until: number, extra: TxPart[] = []): Promise<BuiltTx> {
    const list = many(streams);
    if (list.length === 0) throw new StreamError("BATCH_SIZE", "No streams picked");
    const wallet = await this.walletUtxos();
    const parts: TxPart[] = [validity({ from, until })];
    const nftInputs = new Map<string, UTxO>();
    const burns: string[] = [];
    for (const { utxo: u, stream: s } of list) {
      const nft = this.nftIn(wallet, s);
      if (!nft) throw new StreamError("NOT_HOLDER", `This wallet does not hold the NFT of stream ${s.nft}`);
      nftInputs.set(refKey(nft), nft);
      if (BigInt(from) < s.startTime) throw new StreamError("NOTHING_ACCRUED", `Stream ${s.nft} has not started`);
      const withdrawn = s.amount - lockedIn(s, u);
      const vested = accrued(s, BigInt(from));
      const claim = vested - withdrawn;
      if (claim <= 0n) throw new StreamError("NOTHING_ACCRUED", `Nothing has accrued on stream ${s.nft} yet`);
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
    for (const n of nftInputs.values()) parts.push(spend.pubKey({ utxo: n }));
    if (burns.length > 0) parts.push(this.burn(burns));
    return this.builder.build([...parts, ...extra], { payer: this.payer });
  }

  /**
   * The sender stops the stream at `until`. What the holder earned stays
   * locked for them; the sender gets the rest. With nothing owed the stream
   * closes (and if this wallet holds the NFT, it is burned too).
   */
  async cancel(su: StreamUtxo, from: number, until: number, options: SenderOptions = {}): Promise<BuiltTx> {
    const { utxo: u, stream: s } = su;
    const { owed, next } = cancelOutcome(su, until);
    const parts: TxPart[] = [
      spend.plutus({ utxo: u, script: this.plutus, redeemer: { data: json(REDEEMER.Cancel) } }),
      validity({ from, until }),
      ...this.senderAuth([s], options),
    ];
    if (owed <= 0n) {
      const nft = this.input.wallet ? await this.nftHolding(s) : undefined;
      if (nft) parts.push(spend.pubKey({ utxo: nft }));
      parts.push(this.burn(nft ? [refName(s.nft), userName(s.nft)] : [refName(s.nft)]));
    } else {
      parts.push(this.continuation(su, next!, owed));
    }
    return this.builder.build([...parts, ...(options.extra ?? [])], { payer: this.payer });
  }

  /** Freeze accrual at `until`, on each stream, in one transaction. */
  async pause(streams: StreamUtxo | StreamUtxo[], from: number, until: number, options: SenderOptions = {}): Promise<BuiltTx> {
    const next = many(streams).map((su) => {
      if (su.stream.pausedAt !== null) throw new StreamError("WRONG_STATE", `Stream ${su.stream.nft} is already paused`);
      return [su, { ...su.stream, pausedAt: BigInt(until) }] as const;
    });
    return this.carry(next, REDEEMER.Pause, from, until, options);
  }

  /** Restart at `from`: each schedule moves out by the time paused. */
  async resume(streams: StreamUtxo | StreamUtxo[], from: number, until: number, options: SenderOptions = {}): Promise<BuiltTx> {
    const next = many(streams).map((su) => {
      const s = su.stream;
      if (s.pausedAt === null) throw new StreamError("WRONG_STATE", `Stream ${s.nft} is not paused`);
      const shift = BigInt(from) > s.pausedAt ? BigInt(from) - s.pausedAt : 0n;
      return [
        su,
        { ...s, startTime: s.startTime + shift, cliffTime: s.cliffTime + shift, endTime: s.endTime + shift, pausedAt: null },
      ] as const;
    });
    return this.carry(next, REDEEMER.Resume, from, until, options);
  }

  /**
   * How the senders authorize: a key sender signs (a required signer), a script sender runs its own withdraw-0, which
   * the caller passes in `options.authorize` (the validator checks the withdrawal's credential, not its amount).
   */
  private senderAuth(streams: Stream[], options: SenderOptions): TxPart[] {
    const keys = new Set<string>();
    for (const s of streams) {
      if (!s.senderIsScript) keys.add(s.senderKeyHash);
      else if (!options.authorize?.length) {
        throw new StreamError(
          "NEEDS_AUTHORIZATION",
          `Stream ${s.nft}'s sender is the script ${s.senderKeyHash}: pass its withdraw-0 in options.authorize`,
        );
      }
    }
    return [...[...keys].map((keyHash) => guard.pubKey({ keyHash })), ...(options.authorize ?? [])];
  }

  private burn(names: string[]) {
    return mint.plutus({
      script: this.plutus,
      redeemer: { data: json(burnNfts) },
      assets: Object.fromEntries(names.map((n) => [n, -1n])),
    });
  }

  private continuation(su: StreamUtxo, next: Stream, qty: bigint) {
    return output({
      address: this.script.address,
      value: { [unitOf(next)]: qty, [this.refUnit(next)]: 1n },
      datum: { type: "inline", data: json(stateJson(su.metadata, su.version, next)) },
      label: "continuation",
    });
  }

  private carry(list: (readonly [StreamUtxo, Stream])[], redeemer: object, from: number, until: number, options: SenderOptions) {
    if (list.length === 0) throw new StreamError("BATCH_SIZE", "No streams picked");
    const parts: TxPart[] = [validity({ from, until }), ...this.senderAuth(list.map(([su]) => su.stream), options)];
    for (const [su, next] of list) {
      parts.push(
        spend.plutus({ utxo: su.utxo, script: this.plutus, redeemer: { data: json(redeemer) } }),
        this.continuation(su, next, lockedIn(su.stream, su.utxo)),
      );
    }
    return this.builder.build([...parts, ...(options.extra ?? [])], { payer: this.payer });
  }
}
