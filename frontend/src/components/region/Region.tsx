import type { ReactNode } from "react";
import s from "./Region.module.css";

/** A panel: surface, radius 20, a two-digit index before the title, an optional label on the right. */
export function Panel({ index, title, right, children, className }: { index?: string; title?: string; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`${s.panel} ${className ?? ""}`} aria-label={title}>
      {title && (
        <header className={s.panelHead}>
          <h2 className={s.panelTitle}>
            {index && <span className={s.index}>{index}</span>}
            {title}
          </h2>
          {right && <span className="ah-label">{right}</span>}
        </header>
      )}
      {children}
    </section>
  );
}

/** Loading: the region keeps its final geometry, with dithered blocks at the real sizes. No shimmer, no spinner. */
export function Loading({ heights }: { heights: number[] }) {
  return (
    <div className={s.loading} aria-busy="true">
      {heights.map((h, i) => (
        <div key={i} className={s.block} style={{ height: h }} />
      ))}
      <span className={s.reading}>Reading the mock ledger</span>
    </div>
  );
}

/** A refusal or failure inside the region it concerns: a hatch swatch and what happened. Never a toast. */
export function Notice({ children }: { children: ReactNode }) {
  return (
    <div className={s.error} role="alert">
      <span className={s.hatch} aria-hidden="true" />
      <span className={s.errorWhat}>{children}</span>
    </div>
  );
}

/** Empty: a teaching sentence and at most one action. */
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className={s.empty}>
      <p className={s.teach}>{children}</p>
      {action}
    </div>
  );
}
