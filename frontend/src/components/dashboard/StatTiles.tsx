"use client";

import type { ReactNode } from "react";
import { Ticker, tokens } from "@/components/motion/Ticker";
import { usd } from "@/lib/format";
import type { Protocol } from "@/lib/store";
import { type Stream, state, streamed, withdrawable } from "@/lib/stream";
import st from "./StatTiles.module.css";

const I = (p: ReactNode) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {p}
  </svg>
);

const ICON = {
  active: I(<><path d="M3 9c3-3 6 3 9 0s6 3 9 0" /><path d="M3 15c3-3 6 3 9 0s6 3 9 0" /></>),
  accrued: I(<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>),
  free: I(<><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" /></>),
  fees: I(<><path d="M4 7h16v12H4z" /><path d="M4 7l3-4h10l3 4" /><path d="M10 12h4" /></>),
};

const sumOf = (list: Stream[], fn: (x: Stream) => bigint) => list.reduce((a, x) => a + fn(x), 0n);

/**
 * The protocol on this network in four pastel figures: streams running, earned but not yet taken, takeable now, and
 * the fees in the treasury. Every figure comes from the stream maths at `now`; the money ones tick every second.
 */
export function StatTiles({ protocol, now, loading, networkLabel }: { protocol: Protocol | null; now: number; loading: boolean; networkLabel: string }) {
  const all = (protocol?.streams ?? []).filter((x) => x.token !== "ADA");
  const active = all.filter((x) => ["scheduled", "cliff", "streaming", "paused"].includes(state(x, now))).length;
  const accrued = sumOf(all, (x) => {
    const owed = streamed(x, now) - x.withdrawn;
    return owed > 0n ? owed : 0n;
  });
  const free = sumOf(all, (x) => withdrawable(x, now));

  const dash = (v: ReactNode) => (loading ? "···" : v);
  const tick = (raw: bigint) => dash(<Ticker value={tokens(raw)} decimals={4} roll={4} prefix="$" />);

  return (
    <section className={st.wrap} aria-label={`Across Cardano ${networkLabel}`}>
      <h2 className={st.title}>
        Across the protocol <span>· Cardano {networkLabel}</span>
      </h2>
      <dl className={st.tiles}>
        <Tile color="#9DC4F5" icon={ICON.active} label="Active streams" value={dash(String(active))} note="scheduled, in a cliff, streaming or paused" />
        <Tile color="#C8EBCF" icon={ICON.accrued} label="Accrued, unclaimed" value={tick(accrued)} note="earned by recipients, not yet withdrawn" />
        <Tile color="#FFCADC" icon={ICON.free} label="Withdrawable now" value={tick(free)} note="past the cliff, ready to take" />
        <Tile color="#FFD0C9" icon={ICON.fees} label="Fees collected" value={dash(protocol ? usd(protocol.fees) : "")} note="1% of each withdrawal, in the treasury" />
      </dl>
    </section>
  );
}

function Tile({ color, icon, label, value, note }: { color: string; icon: ReactNode; label: string; value: ReactNode; note: string }) {
  return (
    <div className={st.tile} style={{ background: color }}>
      <div className={st.top}>
        <dt className={st.label}>{label}</dt>
        <span className={st.icon}>{icon}</span>
      </div>
      <dd className={`${st.value} ah-display`}>{value}</dd>
      <span className={st.note}>{note}</span>
    </div>
  );
}
