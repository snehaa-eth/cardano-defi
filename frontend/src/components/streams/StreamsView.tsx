"use client";

import Link from "next/link";
import { useState } from "react";
import btn from "@/components/ahead/Button.module.css";
import { Button } from "@/components/ahead/Button";
import { CalendarView } from "@/components/calendar/CalendarView";
import r from "@/components/region/Region.module.css";
import { Loading, Panel } from "@/components/region/Region";
import { PageHead } from "@/components/region/PageHead";
import { NETWORKS } from "@/lib/networks";
import { useNow, useStore } from "@/lib/store";
import { finished, withdrawable, type Stream } from "@/lib/stream";
import { EmptyTank, StreamRow } from "./StreamList";
import s from "./Streams.module.css";

type Tab = "received" | "sent" | "finished";
export type StreamsViewMode = "list" | "calendar";

/**
 * Screen 5 · My Streams. Two views: List (Received, Sent and Finished, as rows: name, amount, Day X of Y, claimable
 * now, cliff status) and Calendar (each stream's start, cliff and end on a month). Withdrawing everything lives on
 * /claim; batch pause / resume on /admin, linked from the Sent tab.
 */
export function StreamsView({ view = "list" }: { view?: StreamsViewMode }) {
  const { ready, streams, me, network, openWallet } = useStore();
  const now = useNow(100);
  const [tab, setTab] = useState<Tab>("received");
  /** The Sent tab's filter: everything, only the wallet's own, or one team's. */
  const [from, setFrom] = useState<string>("all");

  const t = now ?? 0;
  const mine = streams.filter((x) => x.recipient === me || x.sender === me || x.team);
  const received = mine.filter((x) => x.recipient === me && !finished(x, t));
  const sentAll = mine.filter((x) => (x.sender === me || x.team) && !finished(x, t));
  // The teams that sent something, for the filter.
  const teams = [...new Map(sentAll.flatMap((x) => (x.team ? [[x.team.id, x.team.name] as const] : []))).entries()];
  const sent = sentAll.filter((x) => from === "all" || (from === "you" ? !x.team : x.team?.id === from));
  const done = mine.filter((x) => finished(x, t));
  const rows: Stream[] = tab === "received" ? received : tab === "sent" ? sent : done;
  const claimable = received.filter((x) => withdrawable(x, t) > 0n);

  return (
    <main className={r.page}>
      <PageHead
        kicker={`Cardano ${NETWORKS[network].label}${me && now !== null ? ` · ${mine.length} ${mine.length === 1 ? "stream" : "streams"}` : ""}`}
        title="My streams"
        sub="Everything you send and receive, and what your teams send, as a list or on the calendar."
        actions={
          <>
            <Link href="/create" className={`${btn.button} ${btn.outline} ${s.linkButton}`}>
              <span className={btn.label}>New stream</span>
            </Link>
            <Link href="/claim" className={`${btn.button} ${s.linkButton}`}>
              <span className={btn.stub} aria-hidden="true">
                <span className="ah-glyph">→</span>
              </span>
              <span className={btn.label}>{claimable.length > 0 ? `Claim from ${claimable.length}` : "Claim"}</span>
            </Link>
          </>
        }
      />

      <nav className={s.viewSwitch} aria-label="View">
        <Link href="/streams" aria-current={view === "list" ? "page" : undefined} scroll={false}>
          List
        </Link>
        <Link href="/streams?view=calendar" aria-current={view === "calendar" ? "page" : undefined} scroll={false}>
          Calendar
        </Link>
      </nav>

      {view === "calendar" ? (
        <CalendarView embedded />
      ) : (
        <Panel>
          <div className={s.tabRow}>
            <div className={r.segment} role="tablist" aria-label="Streams">
              {(
                [
                  ["received", `Received ${received.length}`],
                  ["sent", `Sent ${sentAll.length}`],
                  ["finished", `Finished ${done.length}`],
                ] as const
              ).map(([k, label]) => (
                <Button key={k} size="small" kind={tab === k ? "ticket" : "outline"} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
                  {label}
                </Button>
              ))}
            </div>
            {tab === "sent" && (
              <Link href="/admin" className={s.sideLink}>
                Batch pause / resume →
              </Link>
            )}
            {tab === "received" && claimable.length > 0 && (
              <Link href="/claim" className={s.sideLink}>
                Claim page →
              </Link>
            )}
          </div>
          {tab === "sent" && teams.length > 0 && (
            <div className={s.fromRow} role="group" aria-label="Sent by">
              <span>From</span>
              {[["all", "All"], ["you", "You"], ...teams.map(([id, name]) => [id, `Team · ${name}`] as const)].map(([k, label]) => (
                <Button key={k} size="small" kind={from === k ? "ticket" : "outline"} aria-pressed={from === k} onClick={() => setFrom(k)}>
                  {label}
                </Button>
              ))}
            </div>
          )}
          {!ready || now === null ? (
            <Loading heights={[64, 64, 64]} />
          ) : !me ? (
            <EmptyTank
              action={
                <Button glyph="→" onClick={openWallet}>
                  Connect wallet
                </Button>
              }
            >
              Connect a wallet to see the streams you send and receive, ticking every second.
            </EmptyTank>
          ) : rows.length === 0 ? (
            <EmptyTank
              action={
                <Link href="/create" className={`${btn.button} ${s.linkButton}`}>
                  <span className={btn.stub} aria-hidden="true">
                    <span className="ah-glyph">→</span>
                  </span>
                  <span className={btn.label}>New stream</span>
                </Link>
              }
            >
              {tab === "received"
                ? "Nothing is streaming to you yet. When someone sends you a stream it shows up here, or send one to yourself to try it."
                : tab === "sent"
                  ? "You haven't sent a stream yet. Lock a deposit once and it pays out every second."
                  : "No finished streams yet. Streams land here once they've fully paid out or closed."}
            </EmptyTank>
          ) : (
            <div className={s.list}>
              {rows.map((x) => (
                <StreamRow key={x.id} stream={x} me={me} now={now} origin />
              ))}
            </div>
          )}
        </Panel>
      )}
    </main>
  );
}
