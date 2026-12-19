"use client";

import { useId, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { Ticker, formatTicker, tokens, useNow } from "@/components/motion/Ticker";
import { Panel } from "@/components/region/Region";
import { amt, dayMonth, dayMonthYear, withUnit } from "@/lib/format";
import type { Stream } from "@/lib/stream";
import { DEFAULT_ASSUMPTIONS, TRUST_PRESETS, trustOf, valueSeries, valueStream, type Valuation } from "@/lib/valuation";
import p from "./PriceCard.module.css";

/** Who is looking: the NFT holder (who could sell it), the sender, or anyone else (a public page). */
export type PriceView = "holder" | "sender" | "viewer";

const WHO: Record<PriceView, string> = {
  holder: "You get",
  sender: "Your recipient could get",
  viewer: "The holder can get",
};

const TRUST_Q: Record<PriceView, string> = {
  holder: "How much do you trust the sender?",
  sender: "How much would a buyer trust you?",
  viewer: "How much do you trust the sender?",
};

/**
 * "A stream is an asset": what the Stream NFT is worth today (src/lib/valuation.ts). The hero is a like-with-like
 * choice, both net of the 1% fee: sell now for the fair value, or wait until the end for everything still owed. A mini
 * line shows the value rising to the wait amount; one trust control moves the price live. Shown only; selling is v2.
 */
export function PriceCard({ stream: m, view = "viewer" }: { stream: Stream; view?: PriceView }) {
  const now = useNow(250);
  const [rate, setRate] = useState(Math.round(DEFAULT_ASSUMPTIONS.rate * 100));
  const [hazard, setHazard] = useState(Math.round(DEFAULT_ASSUMPTIONS.hazard * 100));
  const ids = useId();
  if (now === null) return null;

  const a = { rate: rate / 100, hazard: hazard / 100 };
  const v = valueStream(m, now, a);
  const u = (x: bigint) => withUnit(amt(x, "headline"), m.token);
  const title = view === "holder" || view === "sender" ? "What your stream is worth" : "What this stream is worth";

  const help = (
    <Tip id={`${ids}-help`} label="Why it's worth less than the full amount" mark="?">
      A buyer pays a little less than the full amount, because they have to wait for it and the sender might stop the
      stream early. What&apos;s already earned is safe: stopping a stream never takes it back.
    </Tip>
  );

  if (v.basis === "empty") {
    return (
      <Panel title={title} right={help} className={p.card}>
        <p className={p.nothing}>Nothing left to sell: everything in this stream has been withdrawn.</p>
      </Panel>
    );
  }

  const full = v.basis === "full";
  const w = v.wait;
  const chars = Math.max(formatTicker(tokens(v.fairValue)).length, formatTicker(tokens(w.value)).length);
  const endLabel = v.until !== null ? (new Date(v.until * 1000).getUTCFullYear() === new Date(now * 1000).getUTCFullYear() ? dayMonth(v.until) : dayMonthYear(v.until)) : "";
  const nothingEarned = full && w.earned === 0n;
  // Shown in cents, so the tiles, the gap and the math rows add up on screen: gap = wait − sell as displayed, the
  // time cost rounded to the nearest cent and the risk cost the rest (each within a cent of its exact value).
  const CENT = 10_000n;
  const cents = (x: bigint) => (x / CENT) * CENT;
  const shownGap = cents(w.value) - cents(v.fairValue);
  const shownTime = shownGap === 0n ? 0n : ((w.timeCost + CENT / 2n) / CENT) * CENT > shownGap ? shownGap : ((w.timeCost + CENT / 2n) / CENT) * CENT;
  const shownRisk = shownGap - shownTime;
  const trust = trustOf(a.hazard);
  const trustLabel = TRUST_PRESETS.find((t) => t.id === trust)?.label ?? "custom";

  return (
    <Panel title={title} right={help} className={p.card}>
      <p className={p.who}>{WHO[view]}</p>

      {full ? (
        <>
          <div className={p.compare} style={{ "--chars": chars } as CSSProperties}>
            <div className={`${p.tile} ${p.sell}`}>
              <span className={p.kicker}>
                <i aria-hidden="true" />
                Sell now
              </span>
              <Ticker className={p.big} value={tokens(v.fairValue)} decimals={2} roll={2} />
              <span className={p.unit}>{m.token} today</span>
            </div>
            <div className={`${p.tile} ${p.wait}`}>
              <span className={p.kicker}>
                <i aria-hidden="true" />
                Wait
              </span>
              <Ticker className={p.big} value={tokens(w.value)} decimals={2} roll={2} />
              <span className={p.unit}>
                {m.token} on {endLabel}
              </span>
            </div>
            <span className={p.gap} aria-label={`Selling now costs ${u(shownGap)}, ${pct(w.gapPct)}`}>
              −{gapAmt(shownGap === 0n ? w.gap : shownGap)} {m.token} <span>· {pct(w.gapPct)}</span>
            </span>
          </div>
          <p className={p.gapCaption}>the price of getting it today</p>
          {nothingEarned && (
            <p className={p.status}>
              <span>
                <b>Nothing earned yet</b> — all of the value is in the future, so the gap is bigger.
              </span>
            </p>
          )}
          <ValueLine stream={m} now={now} v={v} a={a} endLabel={endLabel} />
          <div className={p.trust}>
            <div className={p.trustHead} id={`${ids}-trust`}>
              {TRUST_Q[view]}
            </div>
            <TrustChips labelledBy={`${ids}-trust`} value={trust} onChange={(h) => setHazard(Math.round(h * 100))} />
            <p className={p.hint}>
              {trust ? `Assumes ${TRUST_PRESETS.find((t) => t.id === trust)!.hint}.` : `Custom: ${hazard}% a year chance they stop it.`}
            </p>
            <details className={`${p.disclosure} ${p.adv}`}>
              <summary>Advanced</summary>
              <div className={p.sliders}>
                <Slider label="Waiting cost" value={rate} max={30} onChange={setRate} suffix="/yr" />
                <Slider label="Stop risk" value={hazard} max={60} onChange={setHazard} suffix="/yr" />
              </div>
            </details>
          </div>
        </>
      ) : (
        <>
          <div className={p.compare} style={{ "--chars": formatTicker(tokens(v.fairValue)).length, gridTemplateColumns: "1fr", marginBottom: 0 } as CSSProperties}>
            <div className={`${p.tile} ${p.sell} ${p.single}`}>
              <span className={p.kicker}>
                <i aria-hidden="true" />
                Worth now
              </span>
              <Ticker className={p.big} value={tokens(v.fairValue)} decimals={2} roll={2} />
              <span className={p.unit}>{m.token}, already earned and safe</span>
            </div>
          </div>
          <p className={p.status}>
            <span>
              {v.basis === "accruedOnly" ? (
                <>
                  <b>Paused</b> — valued at what&apos;s already earned.
                  {w.onHold > 0n && ` Another ${u(w.onHold)} streams again if the sender resumes.`}
                </>
              ) : v.state === "cancelled" ? (
                <>
                  <b>Cancelled</b> — only what&apos;s already earned remains, ready to withdraw.
                </>
              ) : (
                <>
                  <b>Finished</b> — what&apos;s left is earned and ready to withdraw.
                </>
              )}
            </span>
          </p>
        </>
      )}

      <details className={`${p.disclosure} ${p.mathWrap}`}>
        <summary>See the math</summary>
        <dl className={p.math}>
          <dt>Already earned · safe</dt>
          <dd>{amt(w.earned, "headline")}</dd>
          {full && (
            <>
              <dt>Still to come</dt>
              <dd>{amt(cents(w.value) - cents(w.earned), "headline")}</dd>
              <dt className={p.total}>If you wait until {endLabel}</dt>
              <dd className={p.total}>{amt(w.value, "headline")}</dd>
              <dt>Waiting cost · {rate}%/yr</dt>
              <dd className={p.minus}>−{amt(shownTime, "headline")}</dd>
              <dt>
                Stop risk · {trustLabel}, {hazard}%/yr
              </dt>
              <dd className={p.minus}>−{amt(shownRisk, "headline")}</dd>
              <dt className={p.total}>Sell now</dt>
              <dd className={p.total}>{amt(v.fairValue, "headline")}</dd>
            </>
          )}
          {v.basis === "accruedOnly" && w.onHold > 0n && (
            <>
              <dt>On hold, if resumed · not counted</dt>
              <dd className={p.muted}>{amt(w.onHold, "headline")}</dd>
            </>
          )}
        </dl>
        <p className={p.foot}>
          All in {m.token}. The 1% fee ({u(w.fee)}) is paid either way, so it&apos;s already taken out of both sides.
          {full && ` Before fees: ${u(v.faceValue)}.`}
        </p>
      </details>

      {view === "holder" && (
        <div className={p.actions}>
          <button type="button" className={p.pill} disabled>
            List for sale <span className={p.tag}>Later</span>
          </button>
          <Tip id={`${ids}-v2`} label="About selling your stream" mark="i" up>
            Your Stream NFT is the right to the rest of this stream. Selling it or borrowing against it is planned for a later version.
          </Tip>
        </div>
      )}
    </Panel>
  );
}

const gapAmt = (x: bigint) => (x > 0n && x < 10_000n ? "<0.01" : amt(x, "headline"));
const pct = (x: number) => `${x < 1 ? x.toFixed(2) : x.toFixed(1)}%`;

/**
 * What it would sell for on each day from now to the end, if the sender keeps paying: rising to the wait amount (the
 * dashed line). The yellow gap between them is the price of selling early, shrinking to nothing at the end. The scale
 * is fixed to at least 30% below the wait amount, so a 2-day stream's sliver reads calm and a year-long one dramatic.
 */
function ValueLine({ stream: m, now, v, a, endLabel }: { stream: Stream; now: number; v: Valuation; a: { rate: number; hazard: number }; endLabel: string }) {
  const pts = valueSeries(m, now, a, 40);
  if (pts.length < 2 || v.until === null) return null;
  const top = Number(v.wait.value);
  if (top <= 0) return null;
  // The drop is to scale: a ≥12% gap uses the full 76px, a tiny one a calm 28px strip with an almost flat line.
  const g = v.wait.gapPct / 100;
  const span = Math.max(g, 0.12) * 1.1;
  const plotH = Math.round(28 + 48 * Math.min(1, g / 0.12));
  const lo = top * (1 - span);
  const W = 300;
  const H = 76;
  const X0 = 6;
  const X1 = W - 6;
  const Y0 = 8;
  const Y1 = H - 6;
  const x = (t: number) => X0 + ((t - now) / (v.until! - now)) * (X1 - X0);
  const y = (val: bigint) => Y0 + (1 - Math.min(1, Math.max(0, (Number(val) - lo) / (top - lo)))) * (Y1 - Y0);
  const line = pts.map((q, i) => `${i ? "L" : "M"}${x(q.t).toFixed(2)},${y(q.value).toFixed(2)}`).join(" ");
  const area = `${line} L${X1},${Y0} L${X0},${Y0} Z`;
  const pathStyle = (d: string) => ({ d: `path("${d}")` }) as CSSProperties;
  const y0pct = (y(pts[0]!.value) / H) * 100;

  return (
    <figure className={p.chart} style={{ margin: 0 }} aria-label={`Value rises from ${amt(v.fairValue, "headline")} today to ${amt(v.wait.value, "headline")} ${m.token} on ${endLabel}, if the sender keeps paying.`}>
      <div className={p.plot} style={{ height: plotH }}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          <path className={p.area} d={area} style={pathStyle(area)} />
          <line className={p.target} x1={X0} x2={X1} y1={Y0} y2={Y0} vectorEffect="non-scaling-stroke" />
          <path className={p.line} d={line} style={pathStyle(line)} pathLength={1} vectorEffect="non-scaling-stroke" />
        </svg>
        <span className={p.now} style={{ left: `${(X0 / W) * 100}%`, top: `${y0pct}%` }} aria-hidden="true" />
        <span className={p.end} style={{ left: `${(X1 / W) * 100}%`, top: `${(Y0 / H) * 100}%` }} aria-hidden="true" />
      </div>
      <figcaption className={p.axis}>
        <b>Today</b>
        <span className={p.key}>sell-early gap</span>
        <b>{endLabel}</b>
      </figcaption>
    </figure>
  );
}

/** "Trusted / Normal / Unknown": a radiogroup of three chips; arrow keys move between them. */
function TrustChips({ labelledBy, value, onChange }: { labelledBy: string; value: string | null; onChange: (hazard: number) => void }) {
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const i = Math.max(0, TRUST_PRESETS.findIndex((t) => t.id === value));
    const step = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1;
    const next = TRUST_PRESETS[(i + step + TRUST_PRESETS.length) % TRUST_PRESETS.length]!;
    onChange(next.hazard);
    const btn = e.currentTarget.querySelector<HTMLButtonElement>(`[data-trust="${next.id}"]`);
    btn?.focus();
  };
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className={p.chips} onKeyDown={onKey}>
      {TRUST_PRESETS.map((t, i) => {
        const on = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on || (value === null && i === 1) ? 0 : -1}
            data-trust={t.id}
            className={p.chip}
            title={`Assumes ${t.hint}`}
            onClick={() => onChange(t.hazard)}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

function Tip({ id, label, mark, up = false, children }: { id: string; label: string; mark: string; up?: boolean; children: ReactNode }) {
  return (
    <span className={p.help}>
      <button type="button" className={p.helpBtn} aria-describedby={id} aria-label={label}>
        {mark}
      </button>
      <span role="tooltip" id={id} className={`${p.tip} ${up ? p.tipUp : ""}`}>
        {children}
      </span>
    </span>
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
