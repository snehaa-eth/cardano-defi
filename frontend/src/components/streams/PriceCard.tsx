"use client";

import { useId, useState, type CSSProperties } from "react";
import { Chip } from "@/components/ahead/Chip";
import { Ticker, tokens, useNow } from "@/components/motion/Ticker";
import { Panel } from "@/components/region/Region";
import { amt, withUnit } from "@/lib/format";
import type { Stream } from "@/lib/stream";
import { DEFAULT_ASSUMPTIONS, valueStream } from "@/lib/valuation";
import p from "./PriceCard.module.css";

/** Who is looking: the NFT holder (who could sell it), the sender, or anyone else (a public page). */
export type PriceView = "holder" | "sender" | "viewer";

const SUB: Record<PriceView, string> = {
  holder: "What a buyer would pay you for your Stream NFT right now.",
  sender: "What your recipient could sell it for.",
  viewer: "What a buyer would pay for this Stream NFT right now.",
};

/**
 * "A stream is an asset": the Stream NFT's fair value today (src/lib/valuation.ts), against its face value, with the
 * two assumptions on sliders so the price moves live. Shown only; selling and borrowing are v2.
 */
export function PriceCard({ stream: m, view = "viewer" }: { stream: Stream; view?: PriceView }) {
  const now = useNow(250);
  const [rate, setRate] = useState(DEFAULT_ASSUMPTIONS.rate * 100);
  const [hazard, setHazard] = useState(DEFAULT_ASSUMPTIONS.hazard * 100);
  const tipId = useId();
  if (now === null) return null;

  const v = valueStream(m, now, { rate: rate / 100, hazard: hazard / 100 });
  const u = (x: bigint) => withUnit(amt(x, "headline"), m.token);
  const b = v.breakdown;
  const face = v.faceValue;
  const pct = (x: bigint) => (face > 0n ? (Number(x) / Number(face)) * 100 : 0);
  const segments = [
    { key: "claim", label: "Claimable now", value: b.claimableNow, cls: p.segClaim },
    { key: "future", label: "Future, discounted", value: b.futurePV, cls: p.segFuture },
    { key: "time", label: "Lost to time", value: b.timeDiscount, cls: p.segTime },
    { key: "risk", label: v.basis === "accruedOnly" ? "Lost to the pause" : "Lost to cancel risk", value: b.cancelRiskDiscount, cls: p.segRisk },
    { key: "fee", label: "Fee · 1%", value: b.fee, cls: p.segFee },
  ];
  const tunable = v.basis === "full";

  const help = (
    <span className={p.help}>
      <button type="button" className={p.helpBtn} aria-describedby={tipId} aria-label="How this price is worked out">
        ?
      </button>
      <span role="tooltip" id={tipId} className={p.tip}>
        What you can withdraw now counts in full, since a cancel never takes back what has accrued. Every future
        second&apos;s payment is discounted by e<sup>−(r+h)·t</sup>, r for waiting and h for the chance the sender
        cancels, and 1% goes to the protocol on every withdrawal.
      </span>
    </span>
  );

  return (
    <Panel title="What this stream is worth today" right={help} className={p.card}>
      <p className={p.sub}>{SUB[view]}</p>

      <div className={p.hero}>
        <Ticker className={p.value} value={tokens(v.fairValue)} decimals={2} roll={2} unit={m.token} />
        <div className={p.vs}>
          <span className={p.face}>
            Face value <s>{u(face)}</s>
          </span>
          {face > 0n && <Chip tone="yellow">−{v.discountPct.toFixed(v.discountPct < 10 ? 2 : 1)}% vs face</Chip>}
        </div>
      </div>

      {face > 0n && (
        <>
          <div className={p.bar} role="img" aria-label={segments.map((x) => `${x.label} ${u(x.value)}`).join(", ")}>
            {segments.map((x) =>
              x.value > 0n ? <span key={x.key} className={`${p.seg} ${x.cls}`} style={{ width: `${pct(x.value)}%` }} /> : null,
            )}
          </div>
          <ul className={p.legend}>
            {segments.filter((x) => tunable || x.value > 0n).map((x) => (
              <li key={x.key} className={x.value === 0n ? p.zero : undefined}>
                <span className={`${p.dot} ${x.cls}`} aria-hidden="true" />
                <span className={p.legendLabel}>{x.label}</span>
                <span className={p.legendValue}>{amt(x.value, "headline")}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      <p className={p.sentence}>{v.sentence}</p>

      {tunable && (
        <div className={p.sliders}>
          <Slider label="Discount rate" value={rate} max={30} onChange={setRate} />
          <Slider label="Cancel risk" value={hazard} max={50} onChange={setHazard} suffix="/yr" />
        </div>
      )}

      {view === "holder" && face > 0n && (
        <div className={p.v2}>
          <div className={p.pills}>
            <button type="button" className={p.pill} disabled>
              Sell this stream · coming in v2
            </button>
            <button type="button" className={p.pill} disabled>
              Borrow against it · v2
            </button>
          </div>
          <p className={p.note}>Your Stream NFT is the right to the rest of this stream — it can be sold or used as collateral.</p>
        </div>
      )}
    </Panel>
  );
}

function Slider({ label, value, max, onChange, suffix = "" }: { label: string; value: number; max: number; onChange: (n: number) => void; suffix?: string }) {
  const id = useId();
  return (
    <div className={p.slider}>
      <label htmlFor={id} className={p.sliderHead}>
        <span>{label}</span>
        <span className={p.sliderValue}>
          {value}%{suffix}
        </span>
      </label>
      <input
        id={id}
        type="range"
        min={0}
        max={max}
        step={1}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ "--fill": `${(value / max) * 100}%` } as CSSProperties}
      />
    </div>
  );
}
