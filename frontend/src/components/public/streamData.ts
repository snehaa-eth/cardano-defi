import type { Network } from "../../lib/networks.ts";
import type { EventKind, Stream, StreamEvent } from "../../lib/stream.ts";
import { tokenOf, type Token } from "../../lib/tokens.ts";
import { decodePlutusData, type PlutusJson } from "./cbor.ts";

/**
 * One stream, read for anyone: no wallet, no store. Everything comes from the stream's reference token (CIP-68 label
 * 100, spec/stream.md), through a Blockfrost-shaped `fetch` (the browser's /api/chain/<network> proxy, or the same
 * provider on the server):
 *
 *   assets/<ref>/transactions   every transaction that moved the reference token: created, each withdraw, pause,
 *                               resume, cancel, and the one that burned it
 *   txs/<hash>/utxos            per transaction: the stream UTxO it spent and the one it made, with their datums
 *   assets/<user>/addresses     who holds the user token (222) now, the recipient
 *
 * So a stream that has closed (its NFT burned) still reads: the last transaction's spent input holds its final datum.
 * What each transaction did is worked out by comparing the datum and locked quantity before and after it, the way the
 * validator's redeemers change them. Pure apart from `fetch`, so `node --test` covers it.
 */

export const REF_LABEL = "000643b0";
export const USER_LABEL = "000de140";

/** A stream id: the 28-byte hex that names its NFT pair. */
export const isStreamId = (id: string) => /^[0-9a-f]{56}$/.test(id);

/** The datum's stream fields, times in POSIX ms as on chain. */
export interface DatumStream {
  senderKeyHash: string;
  /** The sender is a script credential (a multisig or DAO). */
  senderIsScript: boolean;
  nft: string;
  tokenPolicy: string;
  tokenName: string;
  amount: bigint;
  startTime: bigint;
  cliffTime: bigint;
  endTime: bigint;
  pausedAt: bigint | null;
  /** The split stream it is one share of, or null. */
  group: string | null;
  /** Its share of the group in basis points; 10000 when not split. */
  shareBps: number;
  /** The CIP-68 metadata `name`, if any. */
  name: string | null;
}

const field = (d: PlutusJson | undefined, what: string): PlutusJson => {
  if (!d) throw new Error(`Missing ${what}`);
  return d;
};
const bytes = (d: PlutusJson | undefined, what: string) => {
  const v = field(d, what);
  if (!("bytes" in v)) throw new Error(`${what} is not bytes`);
  return v.bytes;
};
const int = (d: PlutusJson | undefined, what: string) => {
  const v = field(d, what);
  if (!("int" in v)) throw new Error(`${what} is not an int`);
  return v.int;
};
const constr = (d: PlutusJson | undefined, what: string): { constructor: number; fields: PlutusJson[] } => {
  const v = field(d, what);
  if (!("fields" in v)) throw new Error(`${what} is not a constructor`);
  return v;
};

const utf8 = (hex: string): string | null => {
  try {
    const b = Uint8Array.from(hex.match(/../g) ?? [], (x) => parseInt(x, 16));
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    return null;
  }
};
const NAME_HEX = "6e616d65"; // "name"

/** The `name` of a CIP-68 metadata map. */
export function metadataName(meta: PlutusJson): string | null {
  if (!("map" in meta)) return null;
  const e = meta.map.find((x) => "bytes" in x.k && x.k.bytes === NAME_HEX);
  if (!e || !("bytes" in e.v)) return null;
  const s = utf8(e.v.bytes)?.trim();
  return s ? s : null;
}

/** A stream UTxO's inline datum (CIP-68 shape: metadata, version, stream). Throws if it isn't one. */
export function parseStreamDatum(cborHex: string): DatumStream {
  const st = constr(decodePlutusData(cborHex), "datum");
  const f = constr(st.fields[2], "stream").fields;
  const sender = constr(f[0], "sender");
  const paused = constr(f[8], "paused_at");
  // Streams of the first deployment have no group or share fields: read them as unsplit.
  const group = f[9] === undefined ? null : constr(f[9], "group");
  return {
    senderKeyHash: bytes(sender.fields[0], "sender"),
    senderIsScript: sender.constructor === 1,
    nft: bytes(f[1], "nft"),
    tokenPolicy: bytes(f[2], "token_policy"),
    tokenName: bytes(f[3], "token_name"),
    amount: int(f[4], "amount"),
    startTime: int(f[5], "start_time"),
    cliffTime: int(f[6], "cliff_time"),
    endTime: int(f[7], "end_time"),
    pausedAt: paused.constructor === 0 ? int(paused.fields[0], "paused_at") : null,
    group: group && group.constructor === 0 ? bytes(group.fields[0], "group") : null,
    shareBps: f[10] === undefined ? 10_000 : Number(int(f[10], "share_bps")),
    name: st.fields[0] ? metadataName(st.fields[0]) : null,
  };
}

/* ---------------------------------------------------------------- the provider's shapes */

export interface BfAmount {
  unit: string;
  quantity: string;
}
export interface BfIo {
  address: string;
  amount: BfAmount[];
  inline_datum?: string | null;
  tx_hash?: string;
  output_index: number;
  collateral?: boolean;
  reference?: boolean;
}
export interface BfTxUtxos {
  hash: string;
  inputs: BfIo[];
  outputs: BfIo[];
}
export interface BfAssetTx {
  tx_hash: string;
  block_time: number;
}

/* ---------------------------------------------------------------- history */

export type PublicEventKind = Exclude<EventKind, "update"> | "update";

export interface PublicEvent {
  kind: PublicEventKind;
  /** Block time, unix seconds. */
  time: number;
  txHash: string;
  /** Withdraw: gross paid out. Cancel: unstreamed refunded to the sender. Created: the deposit. */
  amount: bigint | null;
  /** Withdraw: the 1% to the treasury, when its tagged output is found. */
  fee: bigint | null;
  /** This transaction burned the reference token: the stream closed. */
  closes: boolean;
}

/** One step of a stream: the UTxO a transaction spent (before) and the one it made (after). */
export interface Step {
  txHash: string;
  time: number;
  before: { datum: DatumStream; locked: bigint; ref: { txHash: string; index: number } } | null;
  after: { datum: DatumStream; locked: bigint } | null;
  /** The fee output to the treasury tagged with the spent stream UTxO, if any. */
  fee: bigint | null;
}

const qty = (io: BfIo, unit: string) => BigInt(io.amount.find((a) => a.unit === unit)?.quantity ?? "0");
const holds = (io: BfIo, unit: string) => qty(io, unit) > 0n;
const tokenUnitOf = (d: DatumStream) => (d.tokenPolicy + d.tokenName) || "lovelace";

/** The tag on a fee output: the OutputReference of the stream it settles. */
function feeTag(io: BfIo): { txHash: string; index: number } | null {
  if (!io.inline_datum) return null;
  try {
    const d = decodePlutusData(io.inline_datum);
    if (!("fields" in d) || d.constructor !== 0) return null;
    const [h, i] = d.fields;
    if (!h || !i || !("bytes" in h) || !("int" in i)) return null;
    return { txHash: h.bytes, index: Number(i.int) };
  } catch {
    return null;
  }
}

/** A transaction's effect on the stream whose reference token is `refUnit`. */
export function stepOf(tx: BfTxUtxos, time: number, refUnit: string, treasury: string): Step {
  const inp = tx.inputs.find((i) => !i.collateral && !i.reference && holds(i, refUnit) && i.inline_datum);
  const out = tx.outputs.find((o) => holds(o, refUnit) && o.inline_datum);
  const before = inp ? parseStreamDatum(inp.inline_datum!) : null;
  const after = out ? parseStreamDatum(out.inline_datum!) : null;
  let fee: bigint | null = null;
  if (inp && before) {
    const unit = tokenUnitOf(before);
    for (const o of tx.outputs) {
      if (o.address !== treasury) continue;
      const tag = feeTag(o);
      if (tag && tag.txHash === inp.tx_hash && tag.index === inp.output_index) fee = (fee ?? 0n) + qty(o, unit);
    }
  }
  return {
    txHash: tx.hash,
    time,
    before: inp && before ? { datum: before, locked: qty(inp, tokenUnitOf(before)), ref: { txHash: inp.tx_hash ?? "", index: inp.output_index } } : null,
    after: out && after ? { datum: after, locked: qty(out, tokenUnitOf(after)) } : null,
    fee,
  };
}

/** What a step did, from the datum and locked quantity on either side (the validator's redeemers, spec/stream.md). */
export function classify(step: Step): PublicEvent {
  const base = { time: step.time, txHash: step.txHash, fee: null as bigint | null, closes: false };
  const { before: b, after: a } = step;
  if (!b && a) return { ...base, kind: "created", amount: a.datum.amount };
  if (!b) return { ...base, kind: "update", amount: null };
  if (!a) {
    // Closed. The last Withdraw can only come once everything accrued (now ≥ end); a Cancel that closes comes before.
    const endS = Number(b.datum.endTime / 1000n);
    const withdraw = step.fee !== null || step.time >= endS;
    return { ...base, closes: true, kind: withdraw ? "withdraw" : "cancel", amount: b.locked, fee: withdraw ? step.fee : null };
  }
  const B = b.datum;
  const A = a.datum;
  if (A.amount !== B.amount) return { ...base, kind: "cancel", amount: b.locked - a.locked };
  if (B.pausedAt === null && A.pausedAt !== null) return { ...base, kind: "pause", amount: null };
  if (B.pausedAt !== null && A.pausedAt === null) return { ...base, kind: "resume", amount: null };
  if (a.locked < b.locked) return { ...base, kind: "withdraw", amount: b.locked - a.locked, fee: step.fee };
  if (A.endTime !== B.endTime) return { ...base, kind: "cancel", amount: b.locked - a.locked };
  return { ...base, kind: "update", amount: null };
}

/* ---------------------------------------------------------------- the stream */

export interface PublicStream {
  network: Network;
  id: string;
  policyId: string;
  name: string;
  token: Token;
  /** The UI's model, so the app's own maths (lib/stream) drives the page. */
  stream: Stream;
  senderKeyHash: string;
  senderIsScript: boolean;
  /** The address that funded the stream (the creating transaction's first wallet input). */
  senderAddress: string | null;
  /** Who holds the user token now; null once burned. */
  holder: string | null;
  createdTx: string;
  createdAt: number;
  /** Set once the reference token is burned. */
  closed: { kind: "completed" | "cancelled"; time: number; txHash: string } | null;
  /** Cancelled (closed or still holding what the recipient earned). */
  cancelled: { time: number; txHash: string } | null;
  /** Gross withdrawn by the holder so far. */
  paidOut: bigint;
  /** The rate, raw units per day, from the datum it was created with: Cancel rewrites amount and end, Resume keeps it. */
  perDay: bigint;
  events: PublicEvent[];
  /** Only the first and the latest transactions were read (a very long history). */
  truncated: boolean;
}

export type PublicResult = { kind: "found"; data: PublicStream } | { kind: "missing" } | { kind: "error"; message: string };

/** A GET against the provider: the HTTP status and parsed JSON. Throws when the provider can't be reached. */
export type ChainFetch = (path: string) => Promise<{ status: number; body: unknown }>;

const MAX_TXS = 30;
const sec = (ms: bigint) => Number(ms / 1000n);

/** Read stream `id` on `network`: found (open or closed), missing (never minted there), or an error reaching the chain. */
export async function loadPublicStream(
  fetch: ChainFetch,
  opts: { network: Network; policyId: string; id: string; treasury: string; scriptAddress?: string },
): Promise<PublicResult> {
  const { network, policyId, treasury, scriptAddress } = opts;
  const id = opts.id.toLowerCase();
  if (!isStreamId(id)) return { kind: "missing" };
  const refUnit = policyId + REF_LABEL + id;
  const userUnit = policyId + USER_LABEL + id;
  const down = (what: string, status?: number): PublicResult => ({ kind: "error", message: `Couldn't read ${what}${status ? ` (HTTP ${status})` : ""}.` });

  try {
    const [txsRes, holdersRes] = await Promise.all([
      fetch(`assets/${refUnit}/transactions?order=asc&count=100`),
      fetch(`assets/${userUnit}/addresses`),
    ]);
    if (txsRes.status === 404) return { kind: "missing" };
    if (txsRes.status !== 200) return down("the stream's history", txsRes.status);
    const all = (Array.isArray(txsRes.body) ? (txsRes.body as BfAssetTx[]) : []).slice().sort((x, y) => x.block_time - y.block_time);
    if (all.length === 0) return { kind: "missing" };

    const truncated = all.length > MAX_TXS;
    const picked = truncated ? [all[0]!, ...all.slice(-(MAX_TXS - 1))] : all;
    const txs = await Promise.all(
      picked.map(async (t) => {
        const r = await fetch(`txs/${t.tx_hash}/utxos`);
        if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
        return { utxos: r.body as BfTxUtxos, time: t.block_time };
      }),
    );

    const steps = txs.map((t) => stepOf(t.utxos, t.time, refUnit, treasury));
    const events = steps.map(classify);
    const last = steps[steps.length - 1]!;
    const latest = last.after ?? last.before;
    if (!latest) return { kind: "missing" };
    const d = latest.datum;
    const token = tokenOf(d.tokenPolicy, d.tokenName);
    if (!token) return { kind: "error", message: "This stream carries an asset the page can't name." };

    const closing = last.after === null ? events[events.length - 1]! : null;
    const cancel = [...events].reverse().find((e) => e.kind === "cancel");
    const paidOut = events.filter((e) => e.kind === "withdraw").reduce((t, e) => t + (e.amount ?? 0n), 0n);
    // Withdrawn = amount − locked. Closed by the last Withdraw: all of it. Closed by Cancel: what had been withdrawn.
    const withdrawn = last.after ? d.amount - last.after.locked : closing?.kind === "withdraw" ? d.amount : d.amount - (last.before?.locked ?? 0n);

    const created = steps[0]!;
    const createdTx = txs[0]!.utxos;
    const funder = createdTx.inputs.find((i) => !i.collateral && !i.reference && i.address !== scriptAddress && !i.address.startsWith("addr_test1w") && !i.address.startsWith("addr1w"));
    const holders = holdersRes.status === 200 && Array.isArray(holdersRes.body) ? (holdersRes.body as { address: string; quantity: string }[]) : [];
    const holder = holders.find((h) => h.quantity !== "0")?.address ?? null;

    const uiEvents: StreamEvent[] = events.map((e) => ({
      kind: e.kind,
      time: e.time,
      amount: e.amount,
      ...(e.fee !== null ? { fee: e.fee } : {}),
      txHash: e.txHash,
      note: "",
    }));

    const name = d.name ?? created.after?.datum.name ?? `Stream #${id.slice(0, 6)}`;
    const stream: Stream = {
      id,
      name,
      sender: funder?.address ?? "",
      recipient: holder ?? "",
      token,
      deposit: d.amount,
      start: sec(d.startTime),
      end: sec(d.endTime),
      cliff: sec(d.cliffTime),
      withdrawn,
      pausedAt: d.pausedAt === null ? null : sec(d.pausedAt),
      cancelledAt: cancel ? cancel.time : null,
      nft: { policyId, assetName: USER_LABEL + id, burned: last.after === null },
      batch: null,
      group: d.group,
      shareBps: d.shareBps,
      events: uiEvents,
    };

    return {
      kind: "found",
      data: {
        network,
        id,
        policyId,
        name,
        token,
        stream,
        senderKeyHash: d.senderKeyHash,
        senderIsScript: d.senderIsScript,
        senderAddress: funder?.address ?? null,
        holder,
        createdTx: created.txHash,
        createdAt: created.time,
        closed: closing ? { kind: closing.kind === "cancel" ? "cancelled" : "completed", time: closing.time, txHash: closing.txHash } : null,
        cancelled: cancel ? { time: cancel.time, txHash: cancel.txHash } : null,
        paidOut,
        perDay: created.after ? rateOf(created.after.datum) : nominalPerDay(stream),
        events,
        truncated,
      },
    };
  } catch (e) {
    return { kind: "error", message: `Couldn't reach the chain${e instanceof Error && e.message ? `: ${e.message}` : "."}` };
  }
}

/* ---------------------------------------------------------------- links */

/** The public page of a stream, absolute: `https://…/s/<id>?network=preview`. */
export const publicStreamPath = (id: string, network: Network) => `/s/${id}?network=${network}`;
export const publicStreamUrl = (origin: string, id: string, network: Network) => `${origin.replace(/\/$/, "")}${publicStreamPath(id, network)}`;

const rateOf = (d: DatumStream) => (d.endTime > d.startTime ? (d.amount * 86_400_000n) / (d.endTime - d.startTime) : 0n);

/** The nominal rate in raw units per day, whatever the state (for titles and previews). */
export const nominalPerDay = (s: Stream) => (s.end > s.start ? (s.deposit * 86_400n) / BigInt(s.end - s.start) : 0n);
