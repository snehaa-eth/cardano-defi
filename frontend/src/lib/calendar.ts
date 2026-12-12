/**
 * The earnings calendar's data: each stream's dated moments (start, cliff end, end, and the moment it was paused) as
 * events, for the connected wallet as recipient and as sender, plus the month grid they sit on. Days are UTC, like
 * every date the app shows (./format). Pure, so `node --test` runs it as is (hence the .ts import).
 */

import type { Stream, Token } from "./stream.ts";

export type CalendarKind = "start" | "cliff" | "end" | "paused";
export type Direction = "receiving" | "sending";
export type CalendarFilter = "all" | Direction;

export interface CalendarEvent {
  /** Unique per stream and kind. */
  key: string;
  streamId: string;
  name: string;
  kind: CalendarKind;
  /** Unix seconds. */
  time: number;
  /** Both, for a stream the wallet sends to itself. */
  directions: Direction[];
  token: Token;
  /** The stream is paused now: its end is not fixed (Resume moves it out by the time paused). */
  paused: boolean;
  /** Cancelled: the end is when the sender stopped it. */
  cancelled: boolean;
}

/** The wallet's dated events, filtered by direction, oldest first. */
export function calendarEvents(streams: Stream[], me: string | null, filter: CalendarFilter = "all"): CalendarEvent[] {
  if (!me) return [];
  const out: CalendarEvent[] = [];
  const seen = new Set<string>();
  for (const s of streams) {
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    const directions: Direction[] = [];
    if (s.recipient === me) directions.push("receiving");
    if (s.sender === me) directions.push("sending");
    if (directions.length === 0) continue;
    if (filter !== "all" && !directions.includes(filter)) continue;
    const paused = s.pausedAt !== null && s.cancelledAt === null;
    const base = { streamId: s.id, name: s.name, directions, token: s.token, paused, cancelled: s.cancelledAt !== null };
    const add = (kind: CalendarKind, time: number) => out.push({ ...base, key: `${s.id}:${kind}`, kind, time });
    add("start", s.start);
    // A cliff equal to the start is a plain linear stream: no separate cliff moment.
    if (s.cliff > s.start) add("cliff", s.cliff);
    add("end", s.end);
    if (paused) add("paused", s.pausedAt!);
  }
  return out.sort((a, b) => a.time - b.time || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name));
}

const KIND_ORDER: Record<CalendarKind, number> = { start: 0, cliff: 1, paused: 2, end: 3 };

/**
 * The next `n` events at or after `now`. A paused stream's end is left out: it has no date until the sender resumes.
 */
export function upcoming(events: CalendarEvent[], now: number, n = 8): CalendarEvent[] {
  return events.filter((e) => e.time >= now && !(e.paused && e.kind === "end")).slice(0, n);
}

/** `2026-12-01`: the UTC day an instant falls on. */
export const dayKey = (unix: number) => new Date(unix * 1000).toISOString().slice(0, 10);

/** Events grouped by UTC day. */
export function byDay(events: CalendarEvent[]): Map<string, CalendarEvent[]> {
  const m = new Map<string, CalendarEvent[]>();
  for (const e of events) {
    const k = dayKey(e.time);
    const list = m.get(k);
    if (list) list.push(e);
    else m.set(k, [e]);
  }
  return m;
}

export interface Month {
  year: number;
  /** 0-based, like Date. */
  month: number;
}

/** The UTC month `unix` falls in. */
export function monthOf(unix: number): Month {
  const d = new Date(unix * 1000);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
}

/** `m` moved by `by` months. */
export function addMonths(m: Month, by: number): Month {
  const i = m.year * 12 + m.month + by;
  return { year: Math.floor(i / 12), month: ((i % 12) + 12) % 12 };
}

export interface GridDay {
  key: string;
  /** Day of the month. */
  date: number;
  /** Falls in the month shown (not the spill from either side). */
  inMonth: boolean;
}

/** The month as whole weeks, Monday first: 5 or 6 rows of 7. */
export function monthGrid({ year, month }: Month): GridDay[] {
  const first = Date.UTC(year, month, 1);
  // getUTCDay: 0 = Sunday. Monday-first offset.
  const lead = (new Date(first).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells = Math.ceil((lead + days) / 7) * 7;
  return Array.from({ length: cells }, (_, i) => {
    const d = new Date(first + (i - lead) * 86_400_000);
    return { key: d.toISOString().slice(0, 10), date: d.getUTCDate(), inMonth: d.getUTCMonth() === month };
  });
}

