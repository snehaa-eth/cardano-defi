"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ahead/Button";
import { TokenIcon } from "@/components/ahead/TokenIcon";
import type { ReactNode } from "react";
import r from "@/components/region/Region.module.css";
import { Loading } from "@/components/region/Region";
import { PageHead } from "@/components/region/PageHead";
import {
  addMonths, byDay, calendarEvents, dayKey, monthGrid, monthOf, upcoming,
  type CalendarEvent, type CalendarFilter, type CalendarKind, type Month,
} from "@/lib/calendar";
import { clock, countdown, weekdayDayMonth } from "@/lib/format";
import { NETWORKS } from "@/lib/networks";
import { useNow, useStore } from "@/lib/store";
import k from "./Calendar.module.css";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const PER_CELL = 3;

export const KIND_LABEL: Record<CalendarKind, string> = { start: "Starts", cliff: "Cliff ends", end: "Ends", paused: "Paused" };

const FILTERS: [CalendarFilter, string][] = [
  ["all", "All"],
  ["receiving", "Receiving"],
  ["sending", "Sending"],
];

const arrow = (e: CalendarEvent) => (e.directions.length === 2 ? "↕" : e.directions[0] === "receiving" ? "↓" : "↑");
const dirText = (e: CalendarEvent) => (e.directions.length === 2 ? "to yourself" : e.directions[0] === "receiving" ? "receiving" : "sending");

function describe(e: CalendarEvent): string {
  const extra = e.paused && e.kind === "end" ? " · paused: the end moves out when the sender resumes" : e.cancelled && e.kind === "end" ? " · cancelled" : "";
  return `${e.name} · ${KIND_LABEL[e.kind]} · ${weekdayDayMonth(e.time)} ${clock(e.time)} UTC · ${dirText(e)}${extra}`;
}

/** An event's mark: a shape per kind (circle, diamond, square, hatched bar), the same in the grid, list and legend. */
function Shape({ kind }: { kind: CalendarKind }) {
  return <span className={k.shape} data-kind={kind} aria-hidden="true" />;
}

/**
 * The earnings calendar, shown as the Calendar tab of /streams (`embedded`: no page header of its own; /calendar
 * redirects there). The connected wallet's streams, as recipient and as sender, laid on a UTC month:
 * when each starts, when its cliff ends, when it ends, and when it was paused. Each mark opens its stream. The next
 * eight moments are listed below the grid (on narrow screens the grid shrinks to marks only).
 */
export function CalendarView({ embedded = false }: { embedded?: boolean }) {
  const { ready, streams, me, openWallet, network } = useStore();
  const now = useNow(10_000);
  const [month, setMonth] = useState<Month | null>(null);
  const [filter, setFilter] = useState<CalendarFilter>("all");

  // On its own the calendar has the app's page header; embedded in /streams it is just the cards.
  const frame = (children: ReactNode) =>
    embedded ? (
      <div className={`${k.page} ${k.embedded}`}>{children}</div>
    ) : (
      <main className={`${r.page} ${k.page}`}>
        <PageHead
          kicker={`Cardano ${NETWORKS[network].label} · dates in UTC`}
          title="Calendar"
          sub="When your streams start, unlock and end, coming in and going out."
        />
        {children}
      </main>
    );

  if (!me) {
    return frame(
      <section className={k.card}>
        <p className={k.empty}>Connect a wallet to see its streams on the calendar.</p>
        <Button glyph="→" onClick={openWallet}>
          Connect wallet
        </Button>
      </section>,
    );
  }

  if (!ready || now === null) {
    return frame(<Loading heights={[480, 200]} />);
  }

  const today = monthOf(now);
  const shown = month ?? today;
  const all = calendarEvents(streams, me, "all");
  const events = filter === "all" ? all : calendarEvents(streams, me, filter);
  const days = byDay(events);
  const todayKey = dayKey(now);
  const next = upcoming(events, now);

  if (all.length === 0) {
    return frame(
      <section className={k.card}>
        <p className={k.empty}>No streams yet for this wallet on {NETWORKS[network].label}. Their start, cliff and end dates will show here.</p>
        <Link href="/create">Create a stream →</Link>
      </section>,
    );
  }

  return frame(
    <>
      <section className={k.card} aria-label={`${MONTHS[shown.month]} ${shown.year}`}>
        <div className={k.toolbar}>
          <div className={k.monthNav}>
            <Button size="small" kind="outline" onClick={() => setMonth(addMonths(shown, -1))} aria-label="Previous month">
              ‹
            </Button>
            <h2 className={k.monthTitle} aria-live="polite">
              {MONTHS[shown.month]} {shown.year}
            </h2>
            <Button size="small" kind="outline" onClick={() => setMonth(addMonths(shown, 1))} aria-label="Next month">
              ›
            </Button>
            <Button size="small" kind="outline" disabled={shown.year === today.year && shown.month === today.month} onClick={() => setMonth(null)}>
              Today
            </Button>
          </div>
          <div className={k.segment} role="tablist" aria-label="Direction">
            {FILTERS.map(([f, label]) => (
              <Button key={f} size="small" kind={filter === f ? "ticket" : "outline"} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}>
                {label}
              </Button>
            ))}
          </div>
        </div>

        <ul className={k.legend} aria-label="Legend">
          {(["start", "cliff", "end", "paused"] as const).map((kind) => (
            <li key={kind}>
              <Shape kind={kind} />
              {KIND_LABEL[kind]}
            </li>
          ))}
          <li>
            <span className={k.legendPaused} aria-hidden="true" />
            Stream paused now
          </li>
          <li className={k.legendNote}>↓ receiving · ↑ sending</li>
        </ul>

        <div className={k.week} aria-hidden="true">
          {WEEK.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>
        <div className={k.grid}>
          {monthGrid(shown).map((d) => {
            const list = days.get(d.key) ?? [];
            const extra = list.length - PER_CELL;
            return (
              <div key={d.key} className={k.cell} data-out={!d.inMonth || undefined} data-today={d.key === todayKey || undefined}>
                <span className={k.date}>{d.date}</span>
                <div className={k.marks}>
                  {list.slice(0, PER_CELL).map((e) => (
                    <Link key={e.key} href={`/streams/${e.streamId}`} className={k.marker} data-kind={e.kind} data-paused={e.paused || undefined} title={describe(e)} aria-label={describe(e)}>
                      <Shape kind={e.kind} />
                      <span className={k.markerText}>
                        {arrow(e)} {e.name}
                      </span>
                    </Link>
                  ))}
                  {extra > 0 && (
                    <span className={k.more} title={list.slice(PER_CELL).map(describe).join("\n")}>
                      +{extra} more
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className={k.card} aria-label="Upcoming">
        <div className={k.cardHead}>
          <h2 className={k.cardTitle}>Upcoming</h2>
          {next.length > 0 && <span className={k.cardMeta}>the next {next.length === 1 ? "moment" : `${next.length} moments`}</span>}
        </div>
        {next.length === 0 ? (
          <p className={k.empty}>
            Nothing ahead{filter === "all" ? "" : ` for ${filter}`}. Every start, cliff and end is behind you{all.some((e) => e.paused) ? ", and paused streams end only once resumed" : ""}.
          </p>
        ) : (
          <ul className={k.rows}>
            {next.map((e) => (
              <li key={e.key}>
                <Link href={`/streams/${e.streamId}`} className={k.row} title={describe(e)}>
                  <span className={k.rowWhen}>
                    <b>{weekdayDayMonth(e.time)}</b>
                    <span>{clock(e.time)} UTC</span>
                  </span>
                  <span className={k.rowKind} data-kind={e.kind}>
                    <Shape kind={e.kind} />
                    {KIND_LABEL[e.kind]}
                  </span>
                  <span className={k.rowName}>
                    <TokenIcon token={e.token} size={20} />
                    <span>{e.name}</span>
                    <span className={k.rowDir}>
                      {arrow(e)} {dirText(e)}
                      {e.paused ? " · paused" : ""}
                    </span>
                  </span>
                  <span className={k.rowIn}>in {countdown(e.time - now)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>,
  );
}
