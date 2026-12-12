/**
 * QR geometry, pure: the dark modules of a QR matrix as one SVG path (horizontal runs merged, so a phone camera sees
 * crisp edges and the markup stays small), with a quiet zone, and the centre square a badge may cover.
 *
 * The matrix itself comes from the `qrcode` package (QrCode.tsx); this file has no imports so `node --test` covers it.
 */

/** The standard quiet zone: 4 modules of white on every side. */
export const QUIET = 4;

/**
 * The dark modules as an SVG path in a (size + 2·quiet)² viewBox. `hole` leaves a centred square of cells empty (for a
 * badge); only safe with error correction H.
 */
export function qrPath(size: number, dark: (row: number, col: number) => boolean, quiet = QUIET, hole?: { from: number; to: number }): string {
  const inHole = (r: number, c: number) => hole !== undefined && r >= hole.from && r < hole.to && c >= hole.from && c < hole.to;
  let d = "";
  for (let r = 0; r < size; r++) {
    let c = 0;
    while (c < size) {
      if (!dark(r, c) || inHole(r, c)) {
        c++;
        continue;
      }
      const start = c;
      while (c < size && dark(r, c) && !inHole(r, c)) c++;
      d += `M${start + quiet} ${r + quiet}h${c - start}v1h${start - c}z`;
    }
  }
  return d;
}

/**
 * The centred square of cells a badge covers: about a fifth of the symbol's width (≈ 4% of its area, well inside the
 * 30% that level H recovers), odd-sized so it sits on the middle module, and never over the finder patterns.
 */
export function badgeHole(size: number): { from: number; to: number } {
  let n = Math.round(size * 0.2);
  if (n % 2 === 0) n += 1;
  n = Math.max(5, Math.min(n, size - 18));
  const from = Math.floor((size - n) / 2);
  return { from, to: from + n };
}
