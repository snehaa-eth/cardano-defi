import { TOKEN_INFO, type Token } from "@/lib/tokens";

/**
 * A token's mark: its glyph on a disc of its ledger ink. Drawn as strokes, so it needs no font with ₳ or Ð in it and
 * the colours follow the theme. `bare` draws the glyph alone in the current colour, for use on a filled chip.
 * These are the app's own marks for the test stand-ins, not the issuers' logos.
 */
const GLYPH: Record<Token, React.ReactNode> = {
  // M
  USDM: <path d="M7.5 16.5v-9l4.5 5.5 4.5-5.5v9" />,
  // M over a bar: Moneta's own tUSDM on Preprod, told apart from the faucet's USDM
  tUSDM: (
    <>
      <path d="M7.5 14.5v-8l4.5 5 4.5-5v8" />
      <path d="M7.5 18h9" />
    </>
  ),
  // $
  USDCx: (
    <>
      <path d="M15.2 9.1c-.5-1.1-1.7-1.8-3.2-1.8-1.9 0-3.2 1-3.2 2.3 0 3.1 6.6 1.7 6.6 4.8 0 1.4-1.4 2.4-3.4 2.4-1.6 0-2.9-.7-3.4-1.8" />
      <path d="M12 5.5v13" />
    </>
  ),
  // Ð
  DJED: (
    <>
      <path d="M9.5 7h2.2a5 5 0 0 1 0 10H9.5z" />
      <path d="M7.2 12h4.4" />
    </>
  ),
  // i over a bar
  iUSD: (
    <>
      <path d="M12 10.5v6" />
      <circle cx="12" cy="7.6" r="0.6" />
      <path d="M8.5 16.5h7" />
    </>
  ),
  // ₳
  ADA: (
    <>
      <path d="M7 17.5 12 6l5 11.5" />
      <path d="M8.1 12.6h7.8M7.4 14.9h9.2" />
    </>
  ),
};

export function TokenIcon({ token, size = 20, bare = false, label }: { token: Token; size?: number; bare?: boolean; label?: string }) {
  const info = TOKEN_INFO[token];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      data-tier={info.ink}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{ flex: "0 0 auto", display: "inline-block", verticalAlign: "middle" }}
    >
      {!bare && <circle cx="12" cy="12" r="12" fill="var(--tier)" />}
      <g
        fill="none"
        stroke={bare ? "currentColor" : "var(--ah-on-tier)"}
        strokeWidth={bare ? 2 : 1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {GLYPH[token]}
      </g>
    </svg>
  );
}
