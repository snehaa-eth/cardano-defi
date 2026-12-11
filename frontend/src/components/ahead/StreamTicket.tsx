"use client";

import type { ReactNode } from "react";
import { amt, countdown, dayMonth, dayMonthYear, duration, exact, owed, percent, ratePerDay, shortAddress, withUnit } from "@/lib/format";
import { contactName } from "@/lib/contacts";
import { dayOf, ratePerDayRaw, state, streamed, withdrawable, type Stream, type StreamState } from "@/lib/stream";
import { useNow } from "@/lib/store";
import { CopyButton } from "./CopyButton";
import { StreamMeter, type MeterMode } from "./StreamMeter";
import s from "./Ticket.module.css";

const METER: Record<StreamState, MeterMode> = {
  scheduled: "draft",
  cliff: "cliff",
  streaming: "streaming",
  paused: "paused",
  done: "done",
  cancelled: "cancelled",
};

interface Props {
  stream: Stream;
  /** A stream not yet signed (the create form's preview): drawn owed, dashed. */
  draft?: boolean;
  /** An action is waiting for a block: drawn pending, solid outline. */
  busy?: boolean;
  /** Buttons under the meter: withdraw, cancel… */
  actions?: ReactNode;
  /** Fixed clock for previews; otherwise the browser's, ticking. */
  now?: number;
}

/** A party: its contact name if known, the short address, and copy. */
function Party({ address, label, right }: { address: string; label: string; right?: boolean }) {
  const name = address ? contactName(address) : "Reading the NFT holder…";
  return (
    <div className={`${s.end} ${right ? s.endRight : ""}`}>
      <span className="ah-label">{label}</span>
      {name && <span className={s.pool}>{name}</span>}
      {address && (
        <span className={s.who}>
          <span>{shortAddress(address)}</span>
          <CopyButton value={address} label="Copy address" />
        </span>
      )}
    </div>
  );
}

/**
 * The Stream Ticket: a deposit streaming from sender to recipient, cut by a perforation. Terms above; the live meter,
 * the latest settlement and the receipt NFT's barcode below. The amount ticks every 100ms off-chain; the chain settles
 * the same formula only when someone withdraws or cancels.
 */
export function StreamTicket({ stream: m, draft, busy, actions, now: fixedNow }: Props) {
  const ticking = useNow(100);
  const now = fixedNow ?? ticking;
  const st: StreamState = now === null ? "scheduled" : state(m, now);
  const shown = now === null ? 0n : streamed(m, now);
  const free = now === null ? 0n : withdrawable(m, now);
  const cls = [s.ticket, draft && s.owed, busy && s.pending].filter(Boolean).join(" ");
  const hasCliff = m.cliff > m.start;
  const rate = now === null ? 0n : ratePerDayRaw(m, now);

  let headRight = "";
  if (now !== null) {
    if (draft) headRight = "Starts when signed";
    else if (st === "scheduled") headRight = `Starts in ${countdown(m.start - now)}`;
    else if (st === "cliff") headRight = `Cliff in ${countdown(m.cliff - now)}`;
    else if (st === "paused") headRight = "Paused";
    else if (st === "cancelled") headRight = "Cancelled";
    else if (st === "done") headRight = free > 0n ? `${withUnit(amt(free, "headline"), m.token)} left to withdraw` : "All withdrawn";
    else {
      const { day, total } = dayOf(m, now);
      headRight = `Day ${day} of ${total}`;
    }
  }

  return (
    <section className={cls} aria-label={`Stream ${m.name}`}>
      <div className={s.stubTop}>
        <div className={s.route}>
          <Party address={m.sender} label={`From · ${dayMonth(m.start)}`} />
          <div className={s.leg} aria-hidden="true">
            <hr />
            <span className={s.legText}>
              {duration(m.end - m.start)} <span className="ah-glyph">→</span>
            </span>
            <hr />
          </div>
          <Party address={m.recipient} label={`To · NFT holder · ends ${dayMonth(m.end)}`} right />
        </div>

        <div className={s.principalRow}>
          <div className={s.principal}>
            <span className="ah-label">Deposit</span>
            <span className={`${s.principalValue} ah-display`} title={withUnit(exact(m.deposit), m.token)}>
              {amt(m.deposit, "headline")}
              <span className={s.unit}>{m.token}</span>
            </span>
          </div>
          <dl className={s.terms}>
            <Term label="Rate" value={st === "paused" || st === "cancelled" || st === "done" ? "0 / day" : `${ratePerDay(rate)} / day`} />
            <Term label="Cliff" value={hasCliff ? dayMonthYear(m.cliff) : "None"} />
            <Term label="Ends" value={dayMonthYear(m.end)} />
          </dl>
        </div>

      </div>

      <div className={s.perf} aria-hidden="true">
        <i />
      </div>

      <div className={s.stubBottom}>
        <div className={s.meterHead}>
          <div>
            <span className="ah-label">{st === "cliff" ? "Accrued · locked until cliff" : "Streamed to recipient"}</span>
            <div>
              <span className={`${s.big} ah-display`}>{now === null ? "···" : amt(shown, draft ? "headline" : "exact")}</span>
              <span className={s.of}>of {withUnit(owed(m.deposit, "headline"), m.token)}</span>
            </div>
          </div>
          <div className={s.headRight}>
            <span className={`${s.big} ah-display`}>{draft ? "0%" : percent(shown, m.deposit)}</span>
            <span className="ah-label">{headRight}</span>
          </div>
        </div>

        <StreamMeter deposit={m.deposit} streamed={draft ? 0n : shown} token={m.token} mode={draft ? "draft" : METER[st]} />

        {actions && <div className={s.action}>{actions}</div>}

      </div>
    </section>
  );
}

function Term({ label, value }: { label: string; value: string }) {
  return (
    <div className={s.term}>
      <dt className="ah-label">{label}</dt>
      <dd className={s.termValue}>{value}</dd>
    </div>
  );
}
