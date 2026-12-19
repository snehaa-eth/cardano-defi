"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { shortHash } from "@/lib/format";
import { txUrl } from "@/lib/networks";
import { useStore } from "@/lib/store";
import { nftLabel } from "@/lib/stream";
import { prefersReducedMotion } from "./hooks";
import { Water } from "./Water";
import s from "./Celebrate.module.css";

/** The event the create and payroll screens dispatch once their transaction has landed. */
export const STREAMS_CREATED = "hf:streams-created";
export interface StreamsCreatedDetail {
  ids: string[];
  txHash?: string;
  token: string;
  amount: string;
  /** Other words than "Stream live": a team's stream is approved now and starts later. */
  headline?: string;
  sub?: string;
  /** Over the tank, instead of "Locking <amount> <token>": a team's payment locks nothing. */
  lead?: string;
  /** The card's label and foot, instead of "Stream NFT · CIP-68" and "Held by the recipient", and its tag instead of the NFT's id. */
  cardLabel?: string;
  cardFoot?: string;
  tag?: string;
}

const FILL_MS = 1600;
/** On screen after the card lands, before it closes by itself (about 3.4 s in all). */
const LIFE_MS = 1800;
const REDUCED_MS = 1500;
const OUT_MS = 320;

function isDetail(d: unknown): d is StreamsCreatedDetail {
  const x = d as StreamsCreatedDetail | null;
  return !!x && Array.isArray(x.ids) && x.ids.length > 0 && x.ids.every((i) => typeof i === "string") && typeof x.token === "string" && typeof x.amount === "string";
}

/**
 * "Sign → fill the tank". Listens on window for `hf:streams-created` ({ ids, txHash?, token, amount }) and plays a
 * full-screen moment over everything: a tank fills in ~1.6 s, "Stream live" (or "3 streams live") lands, then the
 * Stream NFT card drops in and its #NEW tag turns into the real id. Closes by itself, on any click or on Escape; hover
 * or focus holds it open. A dialog with focus kept inside; the outcome is announced. With reduced motion the end state
 * shows for 1.5 s. Mounted once, in the app layout, so it survives the navigation that follows a create.
 */
export function Celebrate() {
  const [shown, setShown] = useState<{ key: number; detail: StreamsCreatedDetail } | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<unknown>).detail;
      if (isDetail(d)) setShown({ key: Date.now(), detail: d });
    };
    window.addEventListener(STREAMS_CREATED, on);
    return () => window.removeEventListener(STREAMS_CREATED, on);
  }, []);
  const close = useCallback(() => setShown(null), []);
  if (!shown) return null;
  return createPortal(<Moment key={shown.key} detail={shown.detail} onDone={close} />, document.body);
}

function Moment({ detail, onDone }: { detail: StreamsCreatedDetail; onDone: () => void }) {
  const { network } = useStore();
  const [reduced] = useState(prefersReducedMotion);
  const [level, setLevel] = useState(reduced ? 100 : 0);
  const [filled, setFilled] = useState(reduced);
  const [dropped, setDropped] = useState(reduced);
  const [morphed, setMorphed] = useState(reduced);
  const [leaving, setLeaving] = useState(false);
  const [held, setHeld] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const opener = useRef<Element | null>(null);
  const life = reduced ? REDUCED_MS : LIFE_MS;

  const n = detail.ids.length;
  const headline = detail.headline ?? (n === 1 ? "Stream live" : `${n} streams live`);
  const cards = detail.ids.slice(0, 3);

  const gone = useRef(false);
  const dismiss = useCallback(() => {
    if (gone.current) return;
    gone.current = true;
    setLeaving(true);
    window.setTimeout(onDone, reduced ? 0 : OUT_MS);
  }, [onDone, reduced]);

  // The timeline: fill, headline, card, id.
  useEffect(() => {
    opener.current = document.activeElement;
    closeBtn.current?.focus({ preventScroll: true });
    if (reduced) return;
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setLevel(100)));
    const t = [window.setTimeout(() => setFilled(true), FILL_MS - 150), window.setTimeout(() => setDropped(true), FILL_MS + 50), window.setTimeout(() => setMorphed(true), FILL_MS + 550)];
    return () => {
      cancelAnimationFrame(raf);
      t.forEach(clearTimeout);
    };
  }, [reduced]);

  // Closes by itself once the card is down, unless the pointer or focus is holding it; the countdown then restarts.
  const left = useRef(life);
  useEffect(() => {
    if (!dropped || held || leaving) return;
    const t0 = performance.now();
    const t = window.setTimeout(dismiss, left.current);
    return () => {
      clearTimeout(t);
      left.current = Math.max(600, left.current - (performance.now() - t0));
    };
  }, [dropped, held, leaving, dismiss]);

  // Escape closes; Tab stays inside; focus goes back to where it was (if that is still on the page).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        dismiss();
      } else if (e.key === "Tab" && dialog.current) {
        // Someone moving through it by keyboard: hold it open until they choose Continue or Escape.
        setHeld(true);
        const f = [...dialog.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled])")];
        if (f.length === 0) return;
        const i = f.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length]!.focus();
      }
    };
    window.addEventListener("keydown", key);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const back = opener;
    return () => {
      window.removeEventListener("keydown", key);
      document.body.style.overflow = overflow;
      const el = back.current;
      if (el instanceof HTMLElement && el.isConnected) el.focus({ preventScroll: true });
    };
  }, [dismiss]);

  const cls = [s.overlay, leaving && s.leaving, filled && s.filled, dropped && s.dropped, morphed && s.morphed, held && s.paused].filter(Boolean).join(" ");

  return (
    <div
      ref={dialog}
      className={cls}
      role="dialog"
      aria-modal="true"
      aria-label={headline}
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest("a")) dismiss();
      }}
    >
      <p className={s.sr} role="status" aria-live="polite">
        {filled ? (detail.cardLabel ? `${headline}. ${detail.sub ?? ""}` : `${headline}. ${n === 1 ? "Stream NFT" : `${n} Stream NFTs`} minted${n === 1 ? `, ${nftLabel(detail.ids[0]!)}` : ""}.`) : ""}
      </p>
      <div
        className={s.stage}
        onPointerEnter={() => setHeld(true)}
        onPointerLeave={() => setHeld(false)}
      >
        <span className={s.kicker}>Signed · on chain</span>
        <div className={s.tank}>
          <Water level={level} fillMs={FILL_MS} fast={!filled} ease="cubic-bezier(0.45, 0, 0.35, 1)" />
          <div className={s.tankText}>
            <span className={s.pct} aria-hidden="true">
              {detail.lead ?? `Locking ${detail.amount} ${detail.token}`}
            </span>
            <span className={`${s.headline} ah-display`} aria-hidden="true">
              {headline}
            </span>
            <span className={s.sub} aria-hidden="true">
              {detail.sub ?? (n === 1 ? "NFT minted · streaming by the second" : `${n} NFTs minted in one transaction`)}
            </span>
          </div>
        </div>

        <div className={s.cards}>
          {[...cards].reverse().map((id) => (
            <div key={id} className={s.card} aria-hidden={id !== cards[0] || undefined}>
              <div className={s.cardTop}>
                <span className={s.cardLabel}>{detail.cardLabel ?? "Stream NFT · CIP-68"}</span>
                <span className={s.tag}>
                  <span className={s.tagNew}>#NEW</span>
                  <span className={s.tagId}>{detail.tag ?? nftLabel(id)}</span>
                </span>
              </div>
              <span className={s.cardAmount}>
                {detail.amount}
                <small>{detail.token}</small>
              </span>
              <div className={s.cardFoot}>
                <span>{detail.cardFoot ?? (n === 1 ? "Held by the recipient" : `${n} recipients`)}</span>
                {detail.txHash && id === cards[0] && (
                  <a className={s.tx} href={txUrl(network, detail.txHash)} target="_blank" rel="noreferrer" aria-label={`Transaction ${shortHash(detail.txHash)} on the explorer`}>
                    tx {shortHash(detail.txHash)} ↗
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className={s.actions}>
          <button ref={closeBtn} type="button" className={s.close} onClick={dismiss}>
            Continue
          </button>
          <span className={s.hint}>or press Esc</span>
        </div>
        <div className={s.timer} aria-hidden="true">
          {dropped && <span style={{ "--life": `${life}ms` } as CSSProperties} />}
        </div>
      </div>
    </div>
  );
}
