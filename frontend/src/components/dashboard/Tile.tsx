import type { ReactNode } from "react";
import d from "./Dashboard.module.css";

const I = (p: ReactNode) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {p}
  </svg>
);

export const TILE_ICON = {
  active: I(<><path d="M3 9c3-3 6 3 9 0s6 3 9 0" /><path d="M3 15c3-3 6 3 9 0s6 3 9 0" /></>),
  accrued: I(<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>),
  free: I(<><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" /></>),
  fees: I(<><path d="M4 7h16v12H4z" /><path d="M4 7l3-4h10l3 4" /><path d="M10 12h4" /></>),
};

/** One protocol figure, as the landing page's pastel card. */
export function Tile({ color, icon, label, value, note }: { color: string; icon: ReactNode; label: string; value: ReactNode; note: string }) {
  return (
    <div className={d.tile} style={{ background: color }}>
      <div className={d.tileTop}>
        <dt className={d.tileLabel}>{label}</dt>
        <span className={d.tileIcon}>{icon}</span>
      </div>
      <dd className={`${d.tileValue} ah-display`}>{value}</dd>
      <span className={d.tileNote}>{note}</span>
    </div>
  );
}
