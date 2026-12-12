import type { ReactNode } from "react";
import { TOKEN_INFO, type Token } from "@/lib/tokens";
import { TokenIcon } from "./TokenIcon";
import s from "./Chip.module.css";

/** The four stream states, plus resting for plain facts, each a pastel pill. Repaid is the only green-family chip. */
export type ChipVariant = "resting" | "owed" | "pending" | "repaid" | "blocked";
export type ChipTone = "pink" | "blue" | "mint" | "yellow" | "salmon" | "green";
const TONE: Record<ChipTone, string> = { pink: s.tonePink, blue: s.toneBlue, mint: s.toneMint, yellow: s.toneYellow, salmon: s.toneSalmon, green: s.toneGreen };

export function Chip({ variant = "resting", tone, children }: { variant?: ChipVariant; tone?: ChipTone; children: ReactNode }) {
  const swatch = variant === "pending" || variant === "blocked";
  return (
    <span className={`${s.chip} ${variant === "resting" ? "" : s[variant]} ${tone ? TONE[tone] : ""}`}>
      {swatch && <span className={s.swatch} aria-hidden="true" />}
      <span className={s.text}>{children}</span>
    </span>
  );
}

/** A tier, in its own ink: filled, with --ah-on-tier text. Not a ledger state, so never lime. */
export function TierChip({ tier, children }: { tier: string; children?: ReactNode }) {
  return (
    <span className={`${s.chip} ${s.tier}`} data-tier={tier}>
      <span className={s.text}>{children ?? `Tier ${tier}`}</span>
    </span>
  );
}

/** An agent decline, in the decline ink: filled, hatched swatch, --ah-on-tier text. Only for declines. */
export function DeclinedChip({ children }: { children?: ReactNode }) {
  return (
    <span className={`${s.chip} ${s.declined}`}>
      <span className={s.swatch} aria-hidden="true" />
      <span className={s.text}>{children ?? "Declined"}</span>
    </span>
  );
}

/** A stream's token, filled in its ledger ink (./tokens) with its mark, so the asset reads at a glance. Never lime. */
export function TokenChip({ token }: { token: Token }) {
  return (
    <span className={`${s.chip} ${s.tier} ${s.withIcon}`} data-tier={TOKEN_INFO[token].ink} title={TOKEN_INFO[token].name}>
      <TokenIcon token={token} size={14} bare />
      <span className={`${s.text} ${s.keepCase}`}>{token}</span>
    </span>
  );
}
