"use client";

import { useEffect, useRef, type ReactNode } from "react";
import s from "./Modal.module.css";

/**
 * A modal: the surface panel with an ink outline, over the ground dimmed to 80%. Escape and the backdrop close it;
 * focus moves into it on open. One label line, one title, then the body.
 */
export function Modal({
  label,
  title,
  onClose,
  wide,
  children,
}: {
  label?: string;
  title: string;
  onClose: () => void;
  wide?: boolean;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    panel.current?.querySelector<HTMLElement>("button, input, select, textarea")?.focus();
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className={s.backdrop} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} className={`${s.panel} ${wide ? s.wide : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className={s.head}>
          <div className={s.headText}>
            {label && <span className="ah-label">{label}</span>}
            <h2 className={s.title}>{title}</h2>
          </div>
          <button type="button" className={s.close} onClick={onClose} aria-label="Close">
            <span className="ah-glyph">×</span>
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

/** A breakdown as ledger rows; the last row is drawn as the total. */
export function Breakdown({ rows }: { rows: [string, string][] }) {
  return (
    <dl className={s.sum}>
      {rows.map(([k, v], i) => (
        <div key={k} className={`${s.sumRow} ${i === rows.length - 1 ? s.sumTotal : ""}`}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export { s as modalStyles };
