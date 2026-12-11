import type { ButtonHTMLAttributes, ReactNode } from "react";
import s from "./Button.module.css";

interface Props extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  children: ReactNode;
  /** Ticket (primary, one per region: it moves money or signs) or outline (secondary). */
  kind?: "ticket" | "outline";
  size?: "default" | "small";
  /** A single glyph in the stub left of the dashed rule: `→` or `+`. */
  glyph?: "→" | "+";
  /** Waiting for a block: the label is the pending copy and a small spinner replaces the glyph. */
  busy?: boolean;
}

/** The app's button, in the landing page's style: a black pill (ticket, primary) or a grey pill (outline, secondary). */
export function Button({ children, kind = "ticket", size = "default", glyph, busy, disabled, className, ...rest }: Props) {
  const off = disabled && !busy;
  const cls = [s.button, kind === "outline" && s.outline, size === "small" && s.small, off && s.disabled, busy && s.busy, className]
    .filter(Boolean)
    .join(" ");
  return (
    <button type="button" {...rest} className={cls} disabled={disabled || busy} aria-busy={busy || undefined}>
      {(glyph || busy) && (
        <span className={s.stub} aria-hidden="true">
          {busy ? <span className={s.swatch} /> : glyph}
        </span>
      )}
      <span className={s.label}>{children}</span>
    </button>
  );
}
