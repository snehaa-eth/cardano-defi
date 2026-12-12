"use client";

import { create } from "qrcode";
import { useMemo } from "react";
import { badgeHole, qrPath, QUIET } from "./qr";

/**
 * A QR code as crisp SVG: near-black modules on white, a 4-module quiet zone, error correction H. With H (30% of
 * the symbol recoverable) the Hyperfluid mark sits in a small centre badge; the badge covers about 4% of it.
 * `size` is the drawn width in CSS pixels; the symbol scales without blurring.
 */
export function QrCode({ value, size = 240, badge = true, label }: { value: string; size?: number; badge?: boolean; label?: string }) {
  const qr = useMemo(() => {
    try {
      const { modules } = create(value, { errorCorrectionLevel: badge ? "H" : "M" });
      const n = modules.size;
      const hole = badge ? badgeHole(n) : undefined;
      return { n, d: qrPath(n, (r, c) => modules.get(r, c) === 1, QUIET, hole), hole };
    } catch {
      return null;
    }
  }, [value, badge]);
  if (!qr) return null;
  const full = qr.n + QUIET * 2;
  const h = qr.hole;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${full} ${full}`}
      role="img"
      aria-label={label ?? `QR code for ${value}`}
      shapeRendering="crispEdges"
      style={{ display: "block", width: size, height: size, maxWidth: "100%", background: "#ffffff", borderRadius: 12 }}
    >
      <rect width={full} height={full} fill="#ffffff" />
      <path d={qr.d} fill="#0f0f0f" />
      {h && <Badge x={h.from + QUIET} size={h.to - h.from} />}
    </svg>
  );
}

/** The mark, drawn in the hole's cells (inset half a module so it never touches a module). */
function Badge({ x, size }: { x: number; size: number }) {
  const pad = 0.5;
  const s = size - pad * 2;
  const k = s / 96;
  return (
    <g transform={`translate(${x + pad} ${x + pad}) scale(${k})`} shapeRendering="geometricPrecision">
      <rect x="6" y="6" width="84" height="84" rx="24" fill="#FBE74E" stroke="#0F0F0F" strokeWidth="6" />
      <rect x="22" y="22" width="14" height="52" rx="7" fill="#0F0F0F" />
      <rect x="60" y="22" width="14" height="52" rx="7" fill="#0F0F0F" />
      <path d="M30 50 C 40 38, 52 62, 66 46" stroke="#2A5CD3" strokeWidth="10" strokeLinecap="round" fill="none" />
    </g>
  );
}
