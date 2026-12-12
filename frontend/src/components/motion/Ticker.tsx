"use client";

import type { CSSProperties } from "react";
import s from "./Ticker.module.css";

/**
 * The clock the live figures tick on. Re-exported from the store so every ticker shares one definition: the browser
 * clock in fractional unix SECONDS, updated every `everyMs` (default 100), and null until mounted so the server render
 * and the first paint agree.
 */
export { useNow } from "@/lib/store";

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

/** `value` en-US at `decimals` places, rounded DOWN like every streamed amount (src/lib/format.ts). */
export function formatTicker(value: number, decimals = 2): string {
  const f = 10 ** decimals;
  // The tiny nudge keeps 0.29 × 100 = 28.999… from flooring a cent away.
  const floored = Number.isFinite(value)
    ? Math.floor(Math.max(0, value) * f + 1e-7) / f
    : 0;
  return floored.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/**
 * A live money figure: `value` formatted en-US with `decimals` places (tabular numbers), its last `roll` digits drawn
 * as vertical strips that roll (translateY, ~200ms ease-out) when they change. Screen readers get the whole value once,
 * from the aria-label; nothing is announced as it ticks. `prefix` (e.g. "$") and `unit` (e.g. "USDM") sit either side.
 */
export function Ticker({
  value,
  decimals = 2,
  roll = 4,
  className,
  unit,
  prefix,
  rollClassName,
}: {
  value: number;
  decimals?: number;
  roll?: number;
  className?: string;
  unit?: string;
  prefix?: string;
  /** Optional class for the group of rolling digits (e.g. smaller, green micro-units). */
  rollClassName?: string;
}) {
  const text = formatTicker(value, decimals);
  // Index (from the left) where the rolling digits begin: the `roll`-th digit counted from the right.
  let start = text.length;
  for (let i = text.length - 1, seen = 0; i >= 0 && seen < roll; i--) {
    if (text[i]! >= "0" && text[i]! <= "9") {
      seen++;
      start = i;
    }
  }
  const head = text.slice(0, start);
  const tail = text.slice(start).split("");
  const label = `${prefix ?? ""}${text}${unit ? ` ${unit}` : ""}`;

  return (
    <span
      className={`${s.ticker} ${className ?? ""}`}
      role="img"
      aria-label={label}
      aria-live="off"
    >
      <span className={s.num} aria-hidden="true">
        {prefix}
        {head}
        <span className={rollClassName}>
          {tail.map((ch, i) => {
            // Keyed from the right, so a slot keeps its strip (and its transition) when the number grows a digit.
            const key = tail.length - i;
            if (ch < "0" || ch > "9") return <span key={key}>{ch}</span>;
            return (
              <span key={key} className={s.slot}>
                <span className={s.ghost}>{ch}</span>
                <span
                  className={s.column}
                  style={{ "--d": ch } as CSSProperties}
                >
                  {DIGITS.map((d) => (
                    <span key={d}>{d}</span>
                  ))}
                </span>
              </span>
            );
          })}
        </span>
      </span>
      {unit && (
        <span className={s.unit} aria-hidden="true">
          {unit}
        </span>
      )}
    </span>
  );
}

/** Raw 6-decimal token units as the number a Ticker takes. */
export const tokens = (raw: bigint) => Number(raw) / 1e6;
