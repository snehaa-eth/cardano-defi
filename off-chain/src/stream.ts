import { blake2b } from "@noble/hashes/blake2b";
import {
  applyParamsToScript,
  BuiltTx,
  byteString,
  conStr0,
  conStr1,
  conStr2,
  conStr3,
  deserializeAddress,
  deserializeDatum,
  guard,
  integer,
  IFetcher,
  ISubmitter,
  mint,
  NativeScript,
  NetworkInput,
  output,
  outputReference,
  pubKeyAddress,
  resolveNativeScriptHash,
  resolveScriptHash,
  spend,
  stringToHex,
  TxBuilder,
  TxPart,
  toMeshUtxo,
  TxWallet,
  UTxO,
  validity,
} from "@meshsdk/core";
import type { PlutusData } from "@meshsdk/core";

import { bundledBlueprint } from "./blueprint.generated.js";
import { findValidator, LANGUAGE_VERSION } from "./contract.js";

// Off-chain bindings for the `stream` validator (on-chain/validators/stream.ak,
// spec/stream.md). Browser-safe: no Node-only imports. Every amount is in the
// streamed token's base units; every time is POSIX milliseconds.
//
// One script both guards the streams (spend) and mints their NFTs (mint), so
// the NFT policy id is the script hash. Each stream has a CIP-68 pair named by
// its id: the reference token (100) stays in the stream UTxO, the user token
// (222) goes to the recipient. Whoever holds the user token may withdraw.

/** The protocol fee of this deployment: 100 bps = 1%. */
export const FEE_BPS = 100;

export const REF_LABEL = "000643b0";
export const USER_LABEL = "000de140";

/** One stream as its datum holds it. */
export type Stream = {
  /** Payment key hash of the sender (authorizes Cancel, Pause, Resume). */
  senderKeyHash: string;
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
export type NewStream = Omit<Stream, "nft" | "pausedAt"> & {
  /** Who receives the user token (the NFT), in bech32. */
  recipient: string;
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

// ---------------------------------------------------------------- script

/** The validator with its deployment parameters applied. */
export function streamScript(
  builder: TxBuilder,
  treasury: string,
  feeBps = FEE_BPS,
  compiledCode?: string,
): StreamScript {
  if (compiledCode === undefined && bundledBlueprint === null) {
    throw new Error("No blueprint bundled: run `just -f ../on-chain/Justfile build`.");
  }
  const t = deserializeAddress(treasury);
  if (!t.pubKeyHash) throw new Error(`Treasury must be a key address: ${treasury}`);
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
    conStr0([byteString(s.senderKeyHash)]),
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

/** CIP-68 metadata for a new stream: name, image, description. */
export function defaultMetadata(s: Stream, label = "Hyperfluid stream"): object {
  const short = s.nft.slice(0, 8);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="16" fill="#0b0d12"/>` +
    `<path d="M14 80c22-30 38 10 60-16s28-6 32-10" stroke="#7cf3c4" stroke-width="6" fill="none" stroke-linecap="round"/>` +
    `<text x="14" y="30" fill="#e8ecf1" font-family="monospace" font-size="12">#${short}</text></svg>`;
  return {
    map: [
      { k: text("name"), v: text(`${label} #${short}`) },
      { k: text("image"), v: text(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`) },
      { k: text("description"), v: text("Per-second token stream. Whoever holds this NFT receives the stream.") },
    ],
  };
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

/** Read a stream back from its UTxO's inline datum. */
export function parseStream(utxo: UTxO): StreamUtxo {
  if (!utxo.output.plutusData) throw new Error("Stream UTxO has no inline datum");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const st = normalize(deserializeDatum<any>(utxo.output.plutusData)) as any;
  const f = st.fields[2].fields;
  const paused = f[8];
  return {
    utxo,
    metadata: st.fields[0],
    version: BigInt(st.fields[1].int),
    stream: {
      senderKeyHash: f[0].fields[0].bytes,
      nft: f[1].bytes,
      tokenPolicy: f[2].bytes,
      tokenName: f[3].bytes,
      amount: BigInt(f[4].int),
      startTime: BigInt(f[5].int),
      cliffTime: BigInt(f[6].int),
      endTime: BigInt(f[7].int),
      pausedAt: paused.constructor === 0 ? BigInt(paused.fields[0].int) : null,
    },
  };
}

// ---------------------------------------------------------------- maths
// Mirrors on-chain/lib/stream/helpers.ak and frontend/src/lib/stream.ts.

export function accrued(s: Stream, now: bigint): bigint {
  const t = s.pausedAt !== null && s.pausedAt < now ? s.pausedAt : now;
  if (t < s.cliffTime) return 0n;
  if (t <= s.startTime) return 0n;
  if (t >= s.endTime) return s.amount;
  return (s.amount * (t - s.startTime)) / (s.endTime - s.startTime);
}

export const feeOn = (payout: bigint, feeBps = FEE_BPS) => (payout * BigInt(feeBps)) / 10_000n;

const unitOf = (s: Stream) => s.tokenPolicy + s.tokenName;
const lockedIn = (s: Stream, u: UTxO) =>
  BigInt(u.output.amount.find((a) => a.unit === unitOf(s))?.quantity ?? "0");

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

// ---------------------------------------------------------------- test tokens

/** A one-signature native policy: the test-token issuer is the given key. */
export function testTokenPolicy(keyHash: string): { script: NativeScript; policyId: string } {
  const script: NativeScript = { type: "sig", keyHash };
  return { script, policyId: resolveNativeScriptHash(script) };
}

// ---------------------------------------------------------------- transactions

export type StreamProvider = IFetcher & ISubmitter;

/**
 * Builds stream transactions. Times are whole seconds (Preview and Preprod use
 * 1 s slots), so the validity bounds the script reads equal the ones given.
 */
export class StreamContract {
  readonly builder: TxBuilder;
  readonly script: StreamScript;

  constructor(
    readonly input: {
      provider: StreamProvider;
      network: NetworkInput;
      wallet: TxWallet;
      treasury: string;
      feeBps?: number;
      /** Unapplied validator code; the bundled blueprint's when omitted. */
      compiledCode?: string;
    },
  ) {
    this.builder = new TxBuilder({ network: input.network, provider: input.provider });
    this.script = streamScript(this.builder, input.treasury, input.feeBps ?? FEE_BPS, input.compiledCode);
  }

  private get plutus() {
    return { code: this.script.code, version: LANGUAGE_VERSION };
  }

  /** The NFT policy id: the script hash. */
  get policyId() {
    return this.script.hash;
  }

  refUnit = (s: Stream) => this.script.hash + refName(s.nft);
  userUnit = (s: Stream) => this.script.hash + userName(s.nft);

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

  /** The stream UTxOs a transaction produced. */
  async streamsIn(txHash: string): Promise<StreamUtxo[]> {
    const utxos = await this.input.provider.fetchUTxOs(txHash);
    return utxos.filter((u) => u.output.address === this.script.address).map(parseStream);
  }

  /** Mint test tokens under the signer's one-sig policy (Preview/Preprod only). */
  mintTestTokens(keyHash: string, tokens: Record<string, bigint>): Promise<BuiltTx> {
    const { script } = testTokenPolicy(keyHash);
    const assets = Object.fromEntries(Object.entries(tokens).map(([name, q]) => [stringToHex(name), q]));
    return this.builder.build([mint.native({ script, assets })], { payer: this.input.wallet });
  }

  /**
   * Create one or more streams in one transaction (batch payroll): each is
   * funded at the script with its reference token, and its user token is sent
   * to its recipient. Returns the transaction and the new streams' ids.
   */
  async create(streams: NewStream[]): Promise<{ built: BuiltTx; ids: string[] }> {
    if (streams.length === 0) throw new Error("No streams to create");
    if (streams.length > 255) throw new Error("At most 255 streams per transaction");
    // One spent wallet UTxO seeds every NFT id of the batch.
    const seed = (await this.walletUtxos()).find((u) => u.input.outputIndex <= 255);
    if (!seed) throw new Error("No wallet UTxO to seed the stream NFTs");
    const ids = streams.map((_, i) => nftId(seed.input, i));
    const parts: TxPart[] = [spend.pubKey({ utxo: seed })];
    const minted: Record<string, bigint> = {};
    streams.forEach((n, i) => {
      const id = ids[i]!;
      const { recipient, ...fields } = n;
      const s: Stream = { ...fields, nft: id, pausedAt: null };
      minted[refName(id)] = 1n;
      minted[userName(id)] = 1n;
      parts.push(
        output({
          address: this.script.address,
          value: { [unitOf(s)]: s.amount, [this.refUnit(s)]: 1n },
          datum: { type: "inline", data: json(stateJson(defaultMetadata(s), 1n, s)) },
          label: `stream${i}`,
        }),
        output({ address: recipient, value: { [this.userUnit(s)]: 1n }, label: `nft${i}` }),
      );
    });
    parts.push(
      mint.plutus({ script: this.plutus, redeemer: { data: json(mintStreams(seed, streams.length)) }, assets: minted }),
    );
    return { built: await this.builder.build(parts, { payer: this.input.wallet }), ids };
  }

  private async walletUtxos(): Promise<UTxO[]> {
    const { utxos } = await this.builder.readPayer(this.input.wallet);
    return utxos.map(toMeshUtxo);
  }

  /** The wallet UTxO holding a stream's user token, if this wallet holds it. */
  async nftHolding(s: Stream): Promise<UTxO | undefined> {
    const utxos = await this.walletUtxos();
    return utxos.find((u) => u.output.amount.some((a) => a.unit === this.userUnit(s)));
  }

  /** The NFT holder takes what accrued by `from`; the last withdrawal burns the NFT. */
  async withdraw(su: StreamUtxo, from: number, until: number): Promise<BuiltTx> {
    const { utxo: u, stream: s } = su;
    const nft = await this.nftHolding(s);
    if (!nft) throw new Error("This wallet does not hold the stream's NFT");
    const withdrawn = s.amount - lockedIn(s, u);
    const vested = accrued(s, BigInt(from));
    const claim = vested - withdrawn;
    if (claim <= 0n) throw new Error("Nothing has accrued yet");
    const remainder = s.amount - vested;
    const fee = feeOn(claim, this.script.feeBps);
    const parts: TxPart[] = [
      spend.plutus({ utxo: u, script: this.plutus, redeemer: { data: json(REDEEMER.Withdraw) } }),
      spend.pubKey({ utxo: nft }),
      validity({ from, until }),
    ];
    if (remainder > 0n) {
      parts.push(
        output({
          address: this.script.address,
          value: { [unitOf(s)]: remainder, [this.refUnit(s)]: 1n },
          // The same datum, byte for byte.
          datum: { type: "inline", data: { type: "CBOR", content: u.output.plutusData! } },
          label: "continuation",
        }),
      );
    } else {
      parts.push(this.burn([refName(s.nft), userName(s.nft)]));
    }
    if (fee > 0n) {
      parts.push(output({ address: this.script.treasury, value: { [unitOf(s)]: fee }, datum: tag(u), label: "fee" }));
    }
    return this.builder.build(parts, { payer: this.input.wallet });
  }

  /**
   * The sender stops the stream at `until`. What the holder earned stays
   * locked for them; the sender gets the rest. With nothing owed the stream
   * closes (and if this wallet holds the NFT, it is burned too).
   */
  async cancel(su: StreamUtxo, from: number, until: number): Promise<BuiltTx> {
    const { utxo: u, stream: s } = su;
    const withdrawn = s.amount - lockedIn(s, u);
    const vested = accrued(s, BigInt(until));
    const owed = vested - withdrawn;
    const parts: TxPart[] = [
      spend.plutus({ utxo: u, script: this.plutus, redeemer: { data: json(REDEEMER.Cancel) } }),
      validity({ from, until }),
      guard.pubKey({ keyHash: s.senderKeyHash }),
    ];
    if (owed <= 0n) {
      const nft = await this.nftHolding(s);
      if (nft) parts.push(spend.pubKey({ utxo: nft }));
      parts.push(this.burn(nft ? [refName(s.nft), userName(s.nft)] : [refName(s.nft)]));
    } else {
      const next: Stream = { ...s, amount: vested, endTime: BigInt(until), pausedAt: null };
      parts.push(this.continuation(su, next, owed));
    }
    return this.builder.build(parts, { payer: this.input.wallet });
  }

  /** Freeze accrual at `until`. */
  pause(su: StreamUtxo, from: number, until: number): Promise<BuiltTx> {
    const next: Stream = { ...su.stream, pausedAt: BigInt(until) };
    return this.carry(su, next, REDEEMER.Pause, from, until);
  }

  /** Restart at `from`: the schedule moves out by the time paused. */
  resume(su: StreamUtxo, from: number, until: number): Promise<BuiltTx> {
    const s = su.stream;
    if (s.pausedAt === null) throw new Error("Stream is not paused");
    const shift = BigInt(from) > s.pausedAt ? BigInt(from) - s.pausedAt : 0n;
    const next: Stream = {
      ...s,
      startTime: s.startTime + shift,
      cliffTime: s.cliffTime + shift,
      endTime: s.endTime + shift,
      pausedAt: null,
    };
    return this.carry(su, next, REDEEMER.Resume, from, until);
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

  private carry(su: StreamUtxo, next: Stream, redeemer: object, from: number, until: number) {
    return this.builder.build(
      [
        spend.plutus({ utxo: su.utxo, script: this.plutus, redeemer: { data: json(redeemer) } }),
        validity({ from, until }),
        guard.pubKey({ keyHash: su.stream.senderKeyHash }),
        this.continuation(su, next, lockedIn(su.stream, su.utxo)),
      ],
      { payer: this.input.wallet },
    );
  }
}
