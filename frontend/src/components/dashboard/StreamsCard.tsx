"use client";

import Link from "next/link";
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { History } from "./Activity";
import type { Activity, Lane } from "./dashMath";
import { LaneList } from "./Lanes";
import c from "./StreamsCard.module.css";

/** The one black pill that starts a stream: in the card's header, and as the empty state's call to action. */
export function NewStreamPill() {
  return (
    <Link href="/create" className={c.newPill}>
      <span className={c.plus} aria-hidden="true">+</span>
      <span>
        New<span className={c.newWord}> stream</span>
      </span>
    </Link>
  );
}

type Tab = "live" | "history";

/**
 * "Your streams (N)": one card, two tabs. Live: the wallet's unfinished streams as lanes (at most five; See all goes
 * to /streams). History: withdraws, pauses, resumes and cancels on them, newest first, at most five.
 */
export function StreamsCard({ lanes, total, history, now }: { lanes: Lane[]; total: number; history: Activity[]; now: number }) {
  const [tab, setTab] = useState<Tab>("live");
  const id = useId();
  const tabs: { key: Tab; label: string }[] = [
    { key: "live", label: "Live" },
    { key: "history", label: "History" },
  ];
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const next: Tab = tab === "live" ? "history" : "live";
    setTab(next);
    document.getElementById(`${id}-${next}-tab`)?.focus();
  };
  return (
    <section className={c.card} aria-labelledby={`${id}-title`}>
      <div className={c.head}>
        <h2 className={c.title} id={`${id}-title`}>
          Your streams <span className={c.count}>({total})</span>
        </h2>
        <div className={c.tabs} role="tablist" aria-label="Your streams">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              id={`${id}-${t.key}-tab`}
              aria-selected={tab === t.key}
              aria-controls={`${id}-${t.key}`}
              tabIndex={tab === t.key ? 0 : -1}
              className={c.tab}
              onClick={() => setTab(t.key)}
              onKeyDown={onKey}
            >
              {t.label}
            </button>
          ))}
        </div>
        <span className={c.actions}>
          {tab === "live" && total > lanes.length ? (
            <Link href="/streams" className={c.all}>
              See all →
            </Link>
          ) : null}
          <NewStreamPill />
        </span>
      </div>
      <div role="tabpanel" id={`${id}-${tab}`} aria-labelledby={`${id}-${tab}-tab`}>
        {tab === "live" ? (
          lanes.length > 0 ? (
            <LaneList lanes={lanes} now={now} />
          ) : (
            <Empty>Nothing is streaming to or from this wallet right now.</Empty>
          )
        ) : (
          <History items={history} now={now} />
        )}
      </div>
    </section>
  );
}

/** No wallet: a few real streams from the protocol, read-only. */
export function SampleCard({ lanes, now, network }: { lanes: Lane[]; now: number; network: string }) {
  return (
    <section className={c.card} aria-label={`Live on ${network}`}>
      <div className={c.head}>
        <h2 className={c.title}>
          <span className={c.liveDot} aria-hidden="true" />
          Live on {network}
        </h2>
        <span className={c.actions}>
          <Link href="/streams" className={c.all}>
            See all →
          </Link>
        </span>
      </div>
      {lanes.length > 0 ? <LaneList lanes={lanes} now={now} /> : <p className={c.note}>No streams are running on {network} right now. Connect a wallet and start the first one.</p>}
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <div className={c.empty}>
      <p>{children}</p>
      <NewStreamPill />
    </div>
  );
}
