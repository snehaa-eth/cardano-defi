"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import t from "./InfoTip.module.css";

/**
 * A small round "i" next to a label, with an explanation in a dark bubble. Opens on hover, on keyboard focus and on a
 * tap (phones have no hover); Escape or a tap elsewhere closes it.
 */
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <span ref={box} className={`${t.wrap} ${open ? t.open : ""}`}>
      <button
        type="button"
        className={t.btn}
        aria-label={label}
        aria-describedby={id}
        aria-expanded={open}
        onClick={(e) => {
          e.preventDefault();
          setOpen((x) => !x);
        }}
      >
        i
      </button>
      <span role="tooltip" id={id} className={t.tip}>
        {children}
      </span>
    </span>
  );
}

/** A form label with an info button after it. */
export function LabelWithInfo({ text, info, infoLabel }: { text: string; info: ReactNode; infoLabel: string }) {
  return (
    <span className={t.labelRow}>
      <span className="ah-label">{text}</span>
      <InfoTip label={infoLabel}>{info}</InfoTip>
    </span>
  );
}

/** What a cliff does, for every form that offers one. */
export function CliffInfo() {
  return (
    <>
      <strong className={t.title}>What&apos;s a cliff?</strong>
      A waiting period at the start. The stream earns from its start date, but nothing can be withdrawn until the cliff
      ends; then everything earned so far unlocks at once, and the rest keeps flowing every second.
      <span className={t.example}>
        3,000 over 30 days with a 7-day cliff: nothing for 6 days, 700 unlocks on day 7, then 100 a day.
      </span>
      <span className={t.point}>
        <b>Cancel before the cliff</b> and the whole deposit comes back to the sender: a trial period for a new hire or
        contractor. Pick <b>None</b> to pay from the first second.
      </span>
    </>
  );
}
