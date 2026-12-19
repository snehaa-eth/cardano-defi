import { amt, dayMonthYear, withUnit } from "../../lib/format.ts";
import { evalTime, state, streamed, type Stream } from "../../lib/stream.ts";
import type { PublicStream } from "./streamData.ts";

/**
 * What the public page says about a stream at `now`: its state in a word, the sentence under the title, the amount
 * the hero shows, and the moment a countdown runs to. Pure, over lib/stream's maths, so `node --test` covers it.
 */

export type PublicStatusKind = "scheduled" | "cliff" | "streaming" | "paused" | "done" | "cancelled" | "completed";

export interface PublicStatus {
  kind: PublicStatusKind;
  /** The chip: `Streaming`, `Paused`… */
  label: string;
  /** A sentence for the banner; null while simply streaming. */
  line: string | null;
  /** The hero figure: accrued (nothing before the cliff), frozen once paused, cancelled or closed. */
  shown: bigint;
  /** A countdown target (unix seconds): to the start, or to the cliff. */
  countdownTo: number | null;
  /** The figure moves every second. */
  live: boolean;
}

/** Accrued at `now` by the validator's rule: nothing before the cliff, frozen at pause. */
export function accruedAt(s: Stream, now: number): bigint {
  return evalTime(s, now) < s.cliff ? 0n : streamed(s, now);
}

/** How far through the window `now` is, and where the cliff sits: fractions 0..1 for the progress bar. */
export function progressOf(s: Stream, now: number): { at: number; cliff: number } {
  const span = s.end - s.start;
  if (span <= 0) return { at: 1, cliff: 0 };
  const f = (t: number) => Math.min(1, Math.max(0, (t - s.start) / span));
  return { at: f(evalTime(s, now)), cliff: f(s.cliff) };
}

export function publicStatus(p: PublicStream, now: number): PublicStatus {
  const s = p.stream;
  const u = (x: bigint) => withUnit(amt(x, "headline"), s.token);

  if (p.cancelled) {
    // Closed by the Cancel itself (nothing owed): the recipient keeps what it had withdrawn. Otherwise the datum's
    // amount became what had accrued, and all of it is the recipient's.
    const keeps = p.closed?.kind === "cancelled" ? s.withdrawn : s.deposit;
    return {
      kind: "cancelled",
      label: "Cancelled",
      line: `Cancelled by the sender on ${dayMonthYear(p.cancelled.time)} · recipient keeps ${u(keeps)}`,
      shown: keeps,
      countdownTo: null,
      live: false,
    };
  }
  if (p.closed) {
    return {
      kind: "completed",
      label: "Completed",
      line: `Completed · ${u(p.paidOut > 0n ? p.paidOut : s.deposit)} paid out · closed on ${dayMonthYear(p.closed.time)}`,
      shown: s.deposit,
      countdownTo: null,
      live: false,
    };
  }
  const st = state(s, now);
  const shown = accruedAt(s, now);
  switch (st) {
    case "scheduled":
      return { kind: "scheduled", label: "Scheduled", line: `Starts on ${dayMonthYear(s.start)}`, shown: 0n, countdownTo: s.start, live: false };
    case "cliff":
      return { kind: "cliff", label: "Before cliff", line: `Unlocks on ${dayMonthYear(s.cliff)} · nothing can be withdrawn before then`, shown: 0n, countdownTo: s.cliff, live: false };
    case "paused":
      return { kind: "paused", label: "Paused", line: `Paused by the sender on ${dayMonthYear(s.pausedAt!)} · ${u(shown)} earned`, shown, countdownTo: null, live: false };
    case "done": {
      const left = s.deposit - s.withdrawn;
      return {
        kind: "done",
        label: "Fully streamed",
        line: left > 0n ? `Fully streamed · ${u(left)} waiting to be withdrawn` : `Fully streamed · ${u(s.deposit)} paid out`,
        shown: s.deposit,
        countdownTo: null,
        live: false,
      };
    }
    default:
      return { kind: "streaming", label: "Streaming", line: null, shown, countdownTo: null, live: true };
  }
}
