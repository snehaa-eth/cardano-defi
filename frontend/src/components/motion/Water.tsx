import type { CSSProperties } from "react";
import s from "./Water.module.css";

/**
 * Green water with moving waves and bubbles, for a dark tank. Place it inside a `position: relative; overflow: hidden`
 * card, under the card's text (give the text `position: relative; z-index: 1`). `level` is 0–100 (% of the card's
 * height); changes glide over `fillMs`. `fast` makes the waves churn (while filling or draining).
 */
export function Water({ level, fillMs = 1200, fast, className, bubbles = true, ease }: { level: number; fillMs?: number; fast?: boolean; className?: string; bubbles?: boolean; ease?: string }) {
  const pct = Math.max(0, Math.min(100, level));
  return (
    <div
      className={`${s.water} ${fast ? s.fast : ""} ${className ?? ""}`}
      style={{ "--level": `${pct}%`, "--fill-ms": `${fillMs}ms`, ...(ease ? { "--fill-ease": ease } : {}) } as CSSProperties}
      aria-hidden="true"
    >
      <span className={s.waveBack} />
      <span className={s.waveFront} />
      {bubbles && (
        <>
          <span className={`${s.bubble} ${s.b1}`} />
          <span className={`${s.bubble} ${s.b2}`} />
          <span className={`${s.bubble} ${s.b3}`} />
          <span className={`${s.bubble} ${s.b4}`} />
        </>
      )}
    </div>
  );
}
