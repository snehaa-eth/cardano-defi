/**
 * The app shell's footer line ("Hyperfluid · Cardano Preview · Streams settle per second, on-chain · MIT") was removed:
 * it repeated what the sidebar's network note already says. Kept as an empty component so the (app) layout, which
 * renders it, needs no change.
 */
export function AppFooter() {
  return null;
}
