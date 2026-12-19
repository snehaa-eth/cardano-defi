"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import s from "./Modal.module.css";

/**
 * A modal: a white card with an ink outline, centred over the dimmed page. Escape and the backdrop close it; focus
 * moves into it on open and the page behind stops scrolling. Rendered into <body>, so no animated or clipped parent
 * (the page's rise-in wrapper, a card) can trap it. One label line, one title, then the body.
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
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // The parent passes a fresh onClose each render: keep it in a ref, so the effect below runs once when the modal opens.
  // Re-running it moved focus back to the first control (the close button) on every keystroke.
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    if (!mounted) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    window.addEventListener("keydown", key);
    (panel.current?.querySelector<HTMLElement>("input, select, textarea") ?? panel.current?.querySelector<HTMLElement>("button"))?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", key);
      document.body.style.overflow = overflow;
    };
  }, [mounted]);
  if (!mounted) return null;
  return createPortal(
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
    </div>,
    document.body,
  );
}

/** A breakdown as ledger rows; the last row is drawn as the total, unless `total` is false. */
export function Breakdown({ rows, total = true }: { rows: [string, string][]; total?: boolean }) {
  return (
    <dl className={s.sum}>
      {rows.map(([k, v], i) => (
        <div key={k} className={`${s.sumRow} ${total && i === rows.length - 1 ? s.sumTotal : ""}`}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export { s as modalStyles };
