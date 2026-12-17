import { isStreamError } from "./errors.js";
import { isNotFound } from "./history.js";
import type { HyperStream } from "./hyperfluid.js";
import { REF_LABEL, type StreamContract } from "./stream.js";

// Changes on a stream, by polling. A provider can answer "nothing here" when it
// is really down or behind, so a stream that disappears is only reported as
// closed once the chain says its NFT was burned.

export type WatchEventType =
  | "created"
  | "started"
  | "cliff"
  | "ended"
  | "paused"
  | "resumed"
  | "cancelled"
  | "withdrawn"
  /** The NFT moved: a new recipient. */
  | "transferred"
  | "closed";

export type WatchEvent = {
  type: WatchEventType;
  id: string;
  /** The stream as last read: after the change, or before it for "closed". */
  stream: HyperStream;
  /** Withdrawn: base units paid out since the last look, before the fee. */
  amount?: bigint;
};

/** One stream by id, or every stream paying `recipient` or funded by `sender`. */
export type WatchTarget = string | { recipient: string } | { sender: string };

export type WatchOptions = {
  /** Time between looks. Default 20 s, about one block. */
  intervalMs?: number;
  /** A failed look, or an error from your callback. Watching goes on. */
  onError?: (error: unknown) => void;
};

export type Reader = {
  contract: StreamContract;
  get(id: string): Promise<HyperStream>;
  list(filter: { recipient?: string; sender?: string }): Promise<HyperStream[]>;
};

/** What changed on one stream between two looks. Several things can have: they come in a sensible order. */
export function changes(before: HyperStream, after: HyperStream): WatchEvent[] {
  const ev = (type: WatchEventType, amount?: bigint): WatchEvent => ({ type, id: after.id, stream: after, ...(amount === undefined ? {} : { amount }) });
  const out: WatchEvent[] = [];
  if (after.withdrawn > before.withdrawn) out.push(ev("withdrawn", after.withdrawn - before.withdrawn));
  // Resume moves the whole schedule out; Cancel rewrites the amount and keeps the start.
  const cancelled = after.amount !== before.amount;
  const moved = after.start !== before.start;
  if (moved || (before.pausedAt !== null && after.pausedAt === null && !cancelled)) out.push(ev("resumed"));
  if (cancelled) out.push(ev("cancelled"));
  if (after.pausedAt !== null && after.pausedAt !== before.pausedAt) out.push(ev("paused"));
  if (before.holder && after.holder && before.holder !== after.holder) out.push(ev("transferred"));
  return out;
}

/** Schedule moments passed between two times. None while paused. */
export function moments(s: HyperStream, since: number, now: number): WatchEvent[] {
  if (s.pausedAt !== null) return [];
  const passed = (t: bigint) => BigInt(since) < t && t <= BigInt(now);
  const out: WatchEvent[] = [];
  const add = (type: WatchEventType) => out.push({ type, id: s.id, stream: s });
  if (passed(s.start)) add("started");
  if (s.cliff > s.start && passed(s.cliff)) add("cliff");
  if (passed(s.end)) add("ended");
  return out;
}

export function watchStreams(reader: Reader, target: WatchTarget, onEvent: (e: WatchEvent) => void, options: WatchOptions = {}): () => void {
  const interval = Math.max(1000, options.intervalMs ?? 20_000);
  let known: Map<string, HyperStream> | null = null;
  const misses = new Map<string, number>();
  let last = Date.now();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const fail = (e: unknown) => {
    if (!stopped) options.onError?.(e);
  };
  const emit = (events: WatchEvent[]) => {
    for (const e of events) {
      if (stopped) return;
      try {
        onEvent(e);
      } catch (err) {
        fail(err);
      }
    }
  };

  const read = async (): Promise<HyperStream[]> => {
    if (typeof target !== "string") return reader.list(target);
    try {
      return [await reader.get(target)];
    } catch (e) {
      if (isStreamError(e, "STREAM_NOT_FOUND")) return [];
      throw e;
    }
  };

  /** Why a stream we knew is missing, or null while that isn't certain. */
  const whyGone = async (s: HyperStream): Promise<"closed" | "transferred" | null> => {
    const { contract } = reader;
    if (typeof target !== "string" && "recipient" in target && (await contract.stream(s.id))) {
      const holder = await contract.holderOf(s.id);
      return holder && holder !== target.recipient ? "transferred" : null;
    }
    const provider = contract.input.provider as { get?: (url: string) => Promise<{ quantity?: string }> };
    if (provider.get) {
      try {
        const asset = await provider.get(`assets/${contract.policyId}${REF_LABEL}${s.id}`);
        if (typeof asset?.quantity === "string") return asset.quantity === "0" ? "closed" : null;
      } catch (e) {
        if (!isUnsupported(e)) return isNotFound(e) ? null : Promise.reject(e);
      }
    }
    // This provider can't tell burned from unreachable: believe it after three looks in a row.
    const n = (misses.get(s.id) ?? 0) + 1;
    misses.set(s.id, n);
    return n >= 3 ? "closed" : null;
  };

  const look = async () => {
    const now = Date.now();
    const streams = await read();
    if (stopped) return;
    if (known === null) {
      if (typeof target === "string" && streams.length === 0) {
        // Not there yet (just created, or a wrong id): say so, and report "created" if it turns up.
        fail(await reader.get(target).then(() => null, (e: unknown) => e));
      }
      known = new Map(streams.map((s) => [s.id, s]));
      last = now;
      return;
    }
    const next = new Map<string, HyperStream>();
    for (const s of streams) {
      const before = known.get(s.id);
      emit(before ? changes(before, s) : [{ type: "created", id: s.id, stream: s }]);
      emit(moments(s, last, now));
      misses.delete(s.id);
      next.set(s.id, s);
    }
    for (const s of known.values()) {
      if (next.has(s.id)) continue;
      let gone: "closed" | "transferred" | null = null;
      try {
        gone = await whyGone(s);
      } catch (e) {
        fail(e);
      }
      if (gone) emit([{ type: gone, id: s.id, stream: s }]);
      else next.set(s.id, s);
    }
    known = next;
    last = now;
  };

  const loop = async () => {
    try {
      await look();
    } catch (e) {
      fail(e);
    }
    if (!stopped) timer = setTimeout(() => void loop(), interval);
  };
  void loop();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

const isUnsupported = (e: unknown) => (e as { kind?: unknown } | null)?.kind === "unsupported";
