"use client";

import Link from "next/link";
import type { CSSProperties } from "react";
import { TxRef } from "@/components/ahead/TxRef";
import type { CalendarEvent, CalendarKind } from "@/lib/calendar";
import { amt, countdown, dayMonth } from "@/lib/format";
import type { EventKind } from "@/lib/stream";
import { ago, type Activity as Item } from "./dashMath";
import a from "./Activity.module.css";

const KIND: Record<EventKind, { label: string; color: string; glyph: string }> = {
  created: { label: "Stream created", color: "#9DC4F5", glyph: "+" },
  withdraw: { label: "Withdrawn", color: "#05C92F", glyph: "↓" },
  pause: { label: "Paused", color: "#FFCADC", glyph: "Ⅱ" },
  resume: { label: "Resumed", color: "#FBE74E", glyph: "▶" },
  cancel: { label: "Cancelled", color: "#FFD0C9", glyph: "×" },
  update: { label: "Updated on chain", color: "#E3E6E0", glyph: "·" },
};

const NEXT: Record<CalendarKind, { label: string; glyph: string }> = {
  start: { label: "Starts streaming", glyph: "▶" },
  cliff: { label: "Cliff unlocks", glyph: "◆" },
  end: { label: "Fully streamed", glyph: "✓" },
  paused: { label: "Paused", glyph: "Ⅱ" },
};

/** Rows the card aims for, so it never leaves a hole beside the token mix. */
export const ACTIVITY_ROWS = 5;

/**
 * What happened to the wallet's streams, newest first: each event is a transaction in the stream's on-chain history
 * (named by this browser's log where it made it), with how long ago and a link to the explorer. New ones slide in.
 * With only a few, the rest of the card shows what comes next on the wallet's streams (lib/calendar: starts, cliffs,
 * ends), so the card stays full with real dates.
 */
export function Activity({ items, next, now }: { items: Item[]; next: CalendarEvent[]; now: number }) {
  const shown = items.slice(0, ACTIVITY_ROWS);
  const room = Math.max(0, ACTIVITY_ROWS - shown.length - (shown.length > 0 ? 1 : 0));
  const coming = shown.length <= 2 ? next.slice(0, Math.max(room, 2)) : [];
  return (
    <section className={a.card} aria-label="Activity">
      <div className={a.head}>
        <h2 className={a.title}>Activity</h2>
        <span className={a.meta}>your streams, on chain</span>
      </div>
      {shown.length === 0 && coming.length === 0 ? (
        <div className={a.empty}>
          <span className={a.emptyIcon} aria-hidden="true">
            ✦
          </span>
          <p>No transactions on your streams yet.</p>
          <Link href="/create">Create your first stream →</Link>
        </div>
      ) : (
        <>
          {shown.length > 0 ? (
            <ol className={a.list}>
              {shown.map((e, i) => {
                const k = KIND[e.kind];
                const sign = e.kind === "withdraw" ? "+" : e.kind === "cancel" ? "↩ " : "";
                // A creation the chain alone shows still has its amount: the stream's deposit.
                const amount = e.amount ?? (e.kind === "created" ? e.stream.deposit : null);
                return (
                  <li key={e.key} className={a.item} style={{ "--i": i } as CSSProperties}>
                    <span className={a.icon} style={{ background: k.color }} aria-hidden="true">
                      {k.glyph}
                    </span>
                    <span className={a.body}>
                      <span className={a.what}>
                        {k.label}
                        {amount !== null && amount > 0n && (
                          <b>
                            {" "}
                            {sign}
                            {amt(amount, "headline")} {e.stream.token}
                          </b>
                        )}
                      </span>
                      <Link href={`/streams/${e.stream.id}`} className={a.stream}>
                        {e.stream.name}
                      </Link>
                    </span>
                    <span className={a.when}>
                      <time dateTime={new Date(e.time * 1000).toISOString()}>{ago(now - e.time)}</time>
                      {e.txHash && <TxRef hash={e.txHash} compact />}
                    </span>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className={a.none}>No transactions yet. Here is what comes next.</p>
          )}
          {coming.length > 0 && (
            <>
              <h3 className={a.sub}>Coming up</h3>
              <ol className={a.list}>
                {coming.map((e, i) => (
                  <li key={e.key} className={`${a.item} ${a.next}`} style={{ "--i": shown.length + i } as CSSProperties}>
                    <span className={a.icon} aria-hidden="true">
                      {NEXT[e.kind].glyph}
                    </span>
                    <span className={a.body}>
                      <span className={a.what}>{NEXT[e.kind].label}</span>
                      <Link href={`/streams/${e.streamId}`} className={a.stream}>
                        {e.name} · {e.directions.includes("receiving") ? "to you" : "from you"}
                      </Link>
                    </span>
                    <span className={a.when}>
                      <span>in {countdown(e.time - now)}</span>
                      <span className={a.date}>{dayMonth(e.time)}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </>
          )}
          {shown.length + coming.length < 3 && (
            <Link href="/create" className={a.filler}>
              <span className={a.emptyIcon} aria-hidden="true">
                ✦
              </span>
              Start another stream →
            </Link>
          )}
        </>
      )}
    </section>
  );
}
