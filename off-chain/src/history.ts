import type { UTxO } from "@meshsdk/core";

import { StreamError } from "./errors.js";
import { lockedIn, metadataName, parseStream, REF_LABEL, type Stream, type StreamContract, unitOf } from "./stream.js";

// A stream's past, read from its reference token: every transaction that moved
// it is one the stream went through, and the last one burned it. So a stream
// that has closed can still be read. What each transaction did is worked out by
// comparing the stream before and after it, the way the validator's redeemers
// change it.

export type StreamEventKind = "created" | "withdrawn" | "paused" | "resumed" | "cancelled";

export type StreamEvent = {
  kind: StreamEventKind;
  txHash: string;
  /** Block time, POSIX milliseconds. */
  time: number;
  /** Created: the deposit. Withdrawn: paid out, before the fee. Cancelled: refunded to the sender. Otherwise null. */
  amount: bigint | null;
  /** Withdrawn: what the treasury got. Otherwise null. */
  fee: bigint | null;
};

export type StreamHistory = {
  id: string;
  /** "cancelled" covers a cancelled stream whose holder can still withdraw; `closed` says whether it is gone. */
  outcome: "live" | "cancelled" | "completed";
  /** The stream's UTxO is gone and its NFT burned. */
  closed: boolean;
  name: string | null;
  unit: string;
  /** The original deposit. Cancel rewrites the amount on chain, so a live read can't give this. */
  deposit: bigint;
  /** Paid out to holders, before fees. */
  paidOut: bigint;
  /** Refunded to the sender by a cancel. */
  refunded: bigint;
  /** Oldest first. */
  events: StreamEvent[];
};

type State = { stream: Stream; locked: bigint };
type Io = {
  address: string;
  amount: { unit: string; quantity: string }[];
  inline_datum?: string | null;
  tx_hash?: string;
  output_index: number;
  collateral?: boolean;
  reference?: boolean;
};
type TxIo = { inputs: Io[]; outputs: Io[] };

const toUtxo = (io: Io, txHash: string): UTxO => ({
  input: { txHash: io.tx_hash ?? txHash, outputIndex: io.output_index },
  output: { address: io.address, amount: io.amount, plutusData: io.inline_datum ?? undefined },
});

/** What one transaction did. `before` is null for the creation and `after` for the one that closed the stream. */
export function eventOf(before: State | null, after: State | null, time: number, fee: bigint | null): Omit<StreamEvent, "txHash" | "time"> | null {
  const ev = (kind: StreamEventKind, amount: bigint | null = null, f: bigint | null = null) => ({ kind, amount, fee: f });
  if (!before) return after && ev("created", after.stream.amount);
  if (!after) {
    // A last withdrawal can only come once everything has accrued; a cancel that closes comes before that.
    const last = fee !== null || BigInt(time) >= before.stream.endTime;
    return last ? ev("withdrawn", before.locked, fee ?? 0n) : ev("cancelled", before.locked);
  }
  const b = before.stream;
  const a = after.stream;
  if (b.pausedAt === null && a.pausedAt !== null) return ev("paused");
  const moved = before.locked - after.locked;
  if (a.amount !== b.amount) return ev("cancelled", moved);
  if (b.pausedAt !== null && a.pausedAt === null && moved === 0n) return ev("resumed");
  if (a.endTime !== b.endTime) return ev("cancelled", moved);
  return moved > 0n ? ev("withdrawn", moved, fee ?? 0n) : null;
}

const PAGE = 100;

export async function readHistory(contract: StreamContract, id: string): Promise<StreamHistory> {
  const get = (contract.input.provider as { get?: (url: string) => Promise<unknown> }).get?.bind(contract.input.provider);
  const unsupported = () =>
    new StreamError("HISTORY_UNAVAILABLE", "History needs a Blockfrost-compatible provider (Blockfrost, Demeter or Yaci)");
  if (!get) throw unsupported();
  if (!/^[0-9a-f]{56}$/.test(id)) throw new StreamError("STREAM_NOT_FOUND", `Not a stream id: ${id}`);
  const ref = contract.policyId + REF_LABEL + id;

  const txs: { tx_hash: string; block_time: number }[] = [];
  for (let page = 1; ; page++) {
    let rows: unknown;
    try {
      rows = await get(`assets/${ref}/transactions?order=asc&count=${PAGE}&page=${page}`);
    } catch (e) {
      if (isNotFound(e)) throw new StreamError("STREAM_NOT_FOUND", `No stream ${id} was ever created here`);
      throw e;
    }
    if (!Array.isArray(rows)) throw unsupported();
    txs.push(...(rows as typeof txs));
    if (rows.length < PAGE) break;
  }
  if (txs.length === 0) throw new StreamError("STREAM_NOT_FOUND", `No stream ${id} was ever created here`);

  const ios: TxIo[] = [];
  for (let i = 0; i < txs.length; i += 5) {
    ios.push(...((await Promise.all(txs.slice(i, i + 5).map((t) => get(`txs/${t.tx_hash}/utxos`)))) as TxIo[]));
  }

  const has = (io: Io) => io.amount.some((a) => a.unit === ref && a.quantity !== "0") && Boolean(io.inline_datum);
  const read = (io: Io | undefined, hash: string) => {
    if (!io) return null;
    const su = parseStream(toUtxo(io, hash));
    return { stream: su.stream, locked: lockedIn(su.stream, su.utxo), metadata: su.metadata };
  };
  const events: StreamEvent[] = [];
  let first: ReturnType<typeof read> = null;
  let closed = false;
  txs.forEach((t, i) => {
    const spent = ios[i]!.inputs.find((io) => !io.collateral && !io.reference && has(io));
    const before = read(spent, t.tx_hash);
    const after = read(ios[i]!.outputs.find(has), t.tx_hash);
    first ??= after;
    closed = after === null;
    const fee = spent && before ? feeOf(ios[i]!.outputs, spent, contract.script.treasury, unitOf(before.stream)) : null;
    const time = t.block_time * 1000;
    const ev = eventOf(before, after, time, fee);
    if (ev) events.push({ ...ev, txHash: t.tx_hash, time });
  });
  const start = first as ReturnType<typeof read>;
  if (!start) throw new StreamError("NOT_A_STREAM", `${id} has no stream datum in its history`);
  const total = (kind: StreamEventKind) => events.reduce((sum, e) => (e.kind === kind ? sum + (e.amount ?? 0n) : sum), 0n);
  return {
    id,
    outcome: events.some((e) => e.kind === "cancelled") ? "cancelled" : closed ? "completed" : "live",
    closed,
    name: metadataName(start.metadata),
    unit: unitOf(start.stream),
    deposit: start.stream.amount,
    paidOut: total("withdrawn"),
    refunded: total("cancelled"),
    events,
  };
}

/** The fee output tagged with the stream UTxO it settles, so a batch withdrawal's fees aren't mixed up. */
function feeOf(outputs: Io[], spent: Io, treasury: string, unit: string): bigint | null {
  // The tag is an OutputReference: its CBOR holds the 32-byte transaction id, then the index.
  const tag = `5820${spent.tx_hash}${cborUint(spent.output_index)}`;
  const out = outputs.find((o) => o.address === treasury && o.inline_datum?.includes(tag));
  return out ? BigInt(out.amount.find((a) => a.unit === unit)?.quantity ?? "0") : null;
}

const cborUint = (n: number) =>
  n < 24 ? n.toString(16).padStart(2, "0") : n < 256 ? `18${n.toString(16).padStart(2, "0")}` : `19${n.toString(16).padStart(4, "0")}`;

/**
 * A provider's "there is no such thing", as against not being able to answer. Mesh's Blockfrost provider throws its
 * HTTP errors as JSON text; others throw an object with a `kind` or `status`.
 */
export function isNotFound(e: unknown): boolean {
  let x: unknown = e;
  for (let i = 0; i < 3 && typeof x === "string"; i++) {
    try {
      x = JSON.parse(x);
    } catch {
      return false;
    }
  }
  const o = x as { kind?: unknown; status?: unknown; status_code?: unknown } | null;
  return o?.kind === "notFound" || o?.status === 404 || o?.status_code === 404;
}
