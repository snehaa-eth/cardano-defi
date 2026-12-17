"use client";

import { createElement, useCallback, useEffect, useRef, useState } from "react";

import type { Hyperfluid, HyperStream } from "./hyperfluid.js";
import { fromBaseUnits } from "./tokens.js";

// React hooks and a live counter, behind "@hyperfluid-cardano/sdk/react" so
// React is only needed by apps that use it. The chain is read every 30 s; the
// numbers in between come from the stream's own maths, so they tick smoothly
// without a request a second.

export type Loaded<T> = {
  data: T | null;
  loading: boolean;
  /** The last read's error. `data` keeps the last good value. */
  error: unknown;
  refresh: () => void;
};

function usePolled<T>(read: (() => Promise<T>) | null, key: string, pollMs: number): Loaded<T> {
  const [state, setState] = useState<{ key: string; data: T | null; error: unknown }>({ key: "", data: null, error: null });
  const [tick, setTick] = useState(0);
  const latest = useRef(read);
  latest.current = read;
  const on = read !== null;
  useEffect(() => {
    if (!on) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
      try {
        const data = await latest.current!();
        if (live) setState({ key, data, error: null });
      } catch (error) {
        if (live) setState((s) => ({ key, data: s.key === key ? s.data : null, error }));
      }
      if (live) timer = setTimeout(() => void run(), pollMs);
    };
    void run();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [on, key, pollMs, tick]);
  const refresh = useCallback(() => setTick((n) => n + 1), []);
  const current = on && state.key === key;
  return { data: current ? state.data : null, error: current ? state.error : null, loading: on && !current, refresh };
}

export type PollOptions = { pollMs?: number };

/** One stream, kept fresh. Pass null until you have an SDK or an id. */
export function useStream(hf: Hyperfluid | null, id: string | null, { pollMs = 30_000 }: PollOptions = {}): Loaded<HyperStream> {
  return usePolled(hf && id ? () => hf.get(id) : null, `${hf?.network}:${id}`, pollMs);
}

/** The streams paying a recipient, or funded by a sender, kept fresh. */
export function useStreams(
  hf: Hyperfluid | null,
  filter: { recipient?: string; sender?: string } | null,
  { pollMs = 30_000 }: PollOptions = {},
): Loaded<HyperStream[]> {
  const on = hf && (filter?.recipient || filter?.sender);
  return usePolled(on ? () => hf.list(filter!) : null, `${hf?.network}:${filter?.recipient ?? ""}:${filter?.sender ?? ""}`, pollMs);
}

/** POSIX milliseconds, re-rendering every `everyMs`. Null on the server and the first render, so hydration matches. */
export function useNow(everyMs = 1000): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}

/** What `recipient` can withdraw now, per token unit, ticking. `streams` are the ones with something due. */
export function useClaimable(hf: Hyperfluid | null, recipient: string | null, options?: PollOptions) {
  const { data, loading, error, refresh } = useStreams(hf, recipient ? { recipient } : null, options);
  const now = useNow();
  const totals: Record<string, bigint> = {};
  const streams: HyperStream[] = [];
  if (data && now !== null) {
    for (const s of data) {
      const due = s.claimable(now);
      if (due <= 0n) continue;
      streams.push(s);
      totals[s.unit] = (totals[s.unit] ?? 0n) + due;
    }
  }
  return { totals, streams, loading: loading || (data !== null && now === null), error, refresh };
}

export type StreamTickerProps = {
  stream: HyperStream;
  /** "accrued": earned so far. "claimable": earned and not withdrawn. */
  show?: "accrued" | "claimable";
  /** Digits after the point; the token's own by default. Rounded down. */
  decimals?: number;
  everyMs?: number;
  className?: string;
};

/** The stream's live number, as a plain <span> to style as you like: <StreamTicker stream={s} /> → 12.438217 */
export function StreamTicker({ stream, show = "accrued", decimals, everyMs = 1000, className }: StreamTickerProps) {
  const now = useNow(everyMs);
  const places = stream.token?.decimals ?? 0;
  const text = now === null ? "–" : fixed(show === "accrued" ? stream.accrued(now) : stream.claimable(now), places, decimals ?? places);
  return createElement("span", { className, style: { fontVariantNumeric: "tabular-nums" } }, text);
}

/** A fixed number of digits, so the width doesn't jump as it ticks. */
function fixed(units: bigint, tokenDecimals: number, digits: number): string {
  const [whole, frac = ""] = fromBaseUnits(units, tokenDecimals).split(".");
  return digits > 0 ? `${whole}.${frac.padEnd(digits, "0").slice(0, digits)}` : whole!;
}
