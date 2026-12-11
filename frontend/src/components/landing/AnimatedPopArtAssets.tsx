"use client";

import React, { useEffect, useRef } from "react";
import { HyperfluidMark } from "./HyperfluidMark";

function useCanvasLoop(
  canvasRef: React.RefObject<HTMLCanvasElement | null>,
  drawFrame: (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    timeSeconds: number
  ) => void
) {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let isVisible = true;
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const size = Math.max(220, Math.round(rect.width || 360));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = size * dpr;
      canvas.height = size * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return size;
    };

    let logicalSize = resize();
    const start = performance.now();

    const render = (now: number) => {
      const elapsed = reducedMotion ? 0.65 : (now - start) / 1000;
      ctx.clearRect(0, 0, logicalSize, logicalSize);
      drawFrame(ctx, logicalSize, logicalSize, elapsed);
      if (!reducedMotion && isVisible) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        isVisible = Boolean(entry?.isIntersecting);
        window.cancelAnimationFrame(rafId);
        if (isVisible) {
          logicalSize = resize();
          rafId = window.requestAnimationFrame(render);
        }
      },
      { threshold: 0.05 }
    );

    observer.observe(canvas);
    window.addEventListener("resize", resize, { passive: true });
    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      observer.disconnect();
    };
  }, [canvasRef, drawFrame]);
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/* ============================================================================
   1. HeroFrameFloatingStickers (Image 2 peeking frame scene)
   ============================================================================ */
export function HeroFrameFloatingStickers() {
  return (
    <div className="accord-hero-stickers" aria-hidden="true">
      {/* Top-left tilted lemonade yellow card */}
      <div className="accord-sticker-card">
        <span>PAID</span>
        <span>PER</span>
        <span>SECOND</span>
      </div>

      {/* Center-top subtle sky pill */}
      <div className="accord-sticker-pill">
        <span className="accord-sticker-pill__dot" />
        <span>LIVE ON CARDANO</span>
      </div>

      {/* Bottom-center large baby-pink circle with a bold heart mark */}
      <div className="accord-sticker-heart">
        <svg width="56" height="56" viewBox="0 0 64 64" fill="none">
          <path
            d="M32 52.5C32 52.5 11.5 39.2 11.5 24.4C11.5 17.6 16.8 12.5 23.1 12.5C27.2 12.5 30.6 14.8 32 17.9C33.4 14.8 36.8 12.5 40.9 12.5C47.2 12.5 52.5 17.6 52.5 24.4C52.5 39.2 32 52.5 32 52.5Z"
            stroke="#0F0F0F"
            strokeWidth="4.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>

      {/* Right-edge peeking royal blue coin */}
      <div className="accord-sticker-coin">
        <span>USDCx</span>
      </div>
    </div>
  );
}

/* ============================================================================
   2. OrbitingCoinsCanvas (Image 9 top - 6 extruded 2.5D pastel discs)
   ============================================================================ */
const COIN_SPECS = [
  { color: "#9DC4F5", rim: "#75A8EA", angleOffset: 0.25, tilt: -0.45, spinSpeed: 1.55, r: 34 },
  { color: "#FFCADC", rim: "#F09FBB", angleOffset: 1.32, tilt: 0.42, spinSpeed: -1.35, r: 28 },
  { color: "#FBE74E", rim: "#DFC827", angleOffset: 2.38, tilt: -0.35, spinSpeed: 1.75, r: 31 },
  { color: "#FBE74E", rim: "#DFC827", angleOffset: 3.44, tilt: 0.65, spinSpeed: 1.45, r: 35 },
  { color: "#2A5CD3", rim: "#1C43A4", angleOffset: 4.35, tilt: -0.52, spinSpeed: -1.6, r: 26 },
  { color: "#05C92F", rim: "#039B24", angleOffset: 5.15, tilt: 0.12, spinSpeed: 1.25, r: 30 },
  { color: "#FF5A4D", rim: "#D93D31", angleOffset: 5.88, tilt: 0.85, spinSpeed: -1.7, r: 28 },
];

export function OrbitingCoinsCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const drawFrame = useRef(
    (ctx: CanvasRenderingContext2D, width: number, height: number, t: number) => {
      const cx = width / 2;
      const cy = height / 2;
      const orbitRx = width * 0.295;
      const orbitRy = height * 0.285;

      const positioned = COIN_SPECS.map((spec, idx) => {
        const theta = spec.angleOffset + t * 0.48;
        const x = cx + Math.cos(theta) * orbitRx;
        const y = cy + Math.sin(theta) * orbitRy + Math.sin(t * 1.4 + idx) * 6;
        const spinPhase = t * spec.spinSpeed + idx * 0.9;
        const flatness = 0.24 + Math.abs(Math.cos(spinPhase)) * 0.72;
        const thickness = (1 - flatness) * 10 + 4.5;
        return {
          ...spec,
          x,
          y,
          flatness,
          thickness,
          zDepth: Math.sin(theta),
          spinPhase,
        };
      }).sort((a, b) => a.zDepth - b.zDepth);

      for (const coin of positioned) {
        ctx.save();
        ctx.translate(coin.x, coin.y);
        ctx.rotate(coin.tilt + Math.sin(t * 0.9 + coin.angleOffset) * 0.22);

        const rx = coin.r * coin.flatness;
        const ry = coin.r;
        const dx = Math.cos(coin.spinPhase) >= 0 ? -coin.thickness : coin.thickness;

        // Extruded 2.5D edge cylinder
        ctx.fillStyle = coin.rim;
        ctx.strokeStyle = "#0F0F0F";
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        ctx.ellipse(dx, 0, Math.max(4.5, rx), ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Bridge rectangle hiding seam
        ctx.fillRect(Math.min(0, dx), -ry, Math.abs(dx), ry * 2);
        ctx.beginPath();
        ctx.moveTo(0, -ry);
        ctx.lineTo(dx, -ry);
        ctx.moveTo(0, ry);
        ctx.lineTo(dx, ry);
        ctx.stroke();

        // Front coin face
        ctx.fillStyle = coin.color;
        ctx.beginPath();
        ctx.ellipse(0, 0, Math.max(4.5, rx), ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Inner mint/grooved detail
        if (rx > 8) {
          ctx.strokeStyle = "rgba(15, 15, 15, 0.55)";
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.ellipse(0, 0, rx * 0.62, ry * 0.62, 0, 0, Math.PI * 2);
          ctx.stroke();
        }

        ctx.restore();
      }
    }
  );

  useCanvasLoop(canvasRef, drawFrame.current);

  return (
    <canvas
      ref={canvasRef}
      className="accord-pop-canvas"
      aria-label="Orbiting 2.5D stablecoins animation"
    />
  );
}

/* ============================================================================
   3. CascadingTogglesArt (Image 9 bottom - brand mark + 5 staggered toggles)
   ============================================================================ */
const TOGGLE_ROWS = [
  { width: 96, dotSize: 18, color: "#FFCADC", duration: "3.1s", delay: "0s" },
  { width: 124, dotSize: 26, color: "#FF5A4D", duration: "3.1s", delay: "0.28s" },
  { width: 162, dotSize: 34, color: "#05C92F", duration: "3.1s", delay: "0.56s" },
  { width: 128, dotSize: 24, color: "#9DC4F5", duration: "3.1s", delay: "0.84s" },
  { width: 112, dotSize: 20, color: "#FBE74E", duration: "3.1s", delay: "1.12s" },
];

export function CascadingTogglesArt() {
  return (
    <div className="accord-toggles-art" aria-hidden="true">
      <div className="accord-toggles-art__mark">
        <HyperfluidMark size={74} />
      </div>
      <div className="accord-toggles-art__stack">
        {TOGGLE_ROWS.map((row, idx) => (
          <div
            key={idx}
            className="accord-toggle-pill"
            style={{ width: `${row.width}px` }}
          >
            <span
              className="accord-toggle-pill__knob"
              style={
                {
                  width: `${row.dotSize}px`,
                  height: `${row.dotSize}px`,
                  backgroundColor: row.color,
                  animationDuration: row.duration,
                  animationDelay: row.delay,
                  "--travel": `${row.width - row.dotSize - 18}px`,
                } as React.CSSProperties
              }
            />
          </div>
        ))}
      </div>
    </div>
  );
}

/* ============================================================================
   4. RevolvingTilesCanvas (Image 10 - 7 extruded 2.5D rounded-square tiles)
   ============================================================================ */
const TILE_SPECS = [
  { bg: "#FBE74E", side: "#D6C023", accent: "#05C92F", glyph: "triangle" as const },
  { bg: "#05C92F", side: "#049B24", accent: "#FFFFFF", glyph: "circle" as const },
  { bg: "#14371F", side: "#081C0E", accent: "#FBE74E", glyph: "burst" as const },
  { bg: "#2A5CD3", side: "#1A3FA0", accent: "#FFCADC", glyph: "oval" as const },
  { bg: "#FFCADC", side: "#E598B3", accent: "#FBE74E", glyph: "sun" as const },
  { bg: "#FF5A4D", side: "#CF372C", accent: "#9DC4F5", glyph: "hex" as const },
  { bg: "#9DC4F5", side: "#6B9EE1", accent: "#FFCADC", glyph: "arch" as const },
];

function drawTileGlyph(
  ctx: CanvasRenderingContext2D,
  glyph: (typeof TILE_SPECS)[number]["glyph"],
  color: string,
  w: number,
  h: number
) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = "#0F0F0F";
  ctx.lineWidth = 1.6;
  const s = Math.min(w, h) * 0.28;

  if (glyph === "triangle") {
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.lineTo(s * 0.92, s * 0.85);
    ctx.lineTo(-s * 0.92, s * 0.85);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (glyph === "circle") {
    ctx.beginPath();
    ctx.ellipse(0, 0, w * 0.26, h * 0.26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (glyph === "oval") {
    ctx.beginPath();
    ctx.ellipse(0, 0, w * 0.2, h * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (glyph === "arch") {
    ctx.beginPath();
    ctx.arc(0, s * 0.25, s * 0.88, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (glyph === "hex") {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const px = Math.cos(a) * w * 0.26;
      const py = Math.sin(a) * h * 0.26;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    const spikes = glyph === "burst" ? 8 : 10;
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const rad = i % 2 === 0 ? s * 1.15 : s * 0.56;
      const a = (i / (spikes * 2)) * Math.PI * 2;
      const px = Math.cos(a) * (w / 52) * rad;
      const py = Math.sin(a) * (h / 52) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

export function RevolvingTilesCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const drawFrame = useRef(
    (ctx: CanvasRenderingContext2D, width: number, height: number, t: number) => {
      const cx = width / 2;
      const cy = height / 2;
      const rx = width * 0.32;
      const ry = height * 0.24;

      const items = TILE_SPECS.map((spec, idx) => {
        const theta = (idx / TILE_SPECS.length) * Math.PI * 2 + t * 0.52;
        const depth = (Math.sin(theta) + 1) / 2; // 0 (back) -> 1 (front)
        const scale = 0.62 + depth * 0.44;
        const x = cx + Math.cos(theta) * rx;
        const y = cy + Math.sin(theta) * ry + Math.cos(theta * 2) * 8;
        const w = (36 + 34 * Math.abs(Math.sin(theta))) * scale;
        const h = 68 * scale;
        const tilt = Math.cos(theta) * 0.14;
        return { ...spec, x, y, w, h, scale, depth, tilt, theta };
      }).sort((a, b) => a.depth - b.depth);

      for (const tile of items) {
        ctx.save();
        ctx.translate(tile.x, tile.y);
        ctx.rotate(tile.tilt);

        const x0 = -tile.w / 2;
        const y0 = -tile.h / 2;
        const depthOffset = Math.cos(tile.theta) >= 0 ? -9 * tile.scale : 9 * tile.scale;

        // 2.5D extruded side block
        ctx.fillStyle = tile.side;
        ctx.strokeStyle = "#0F0F0F";
        ctx.lineWidth = 2;
        drawRoundedRectPath(ctx, x0 + depthOffset, y0 + 2, tile.w, tile.h, 11 * tile.scale);
        ctx.fill();
        ctx.stroke();

        // Front rounded tile face
        ctx.fillStyle = tile.bg;
        drawRoundedRectPath(ctx, x0, y0, tile.w, tile.h, 11 * tile.scale);
        ctx.fill();
        ctx.stroke();

        // Geometric symbol in front
        if (tile.w > 20) {
          drawTileGlyph(ctx, tile.glyph, tile.accent, tile.w, tile.h);
        }

        ctx.restore();
      }
    }
  );

  useCanvasLoop(canvasRef, drawFrame.current);

  return (
    <canvas
      ref={canvasRef}
      className="accord-pop-canvas"
      aria-label="Revolving 2.5D receipt proof tiles animation"
    />
  );
}

/* ============================================================================
   5. InlineHeadlineSticker (Images 8 & 12)
   ============================================================================ */
export function InlineHeadlineSticker({
  variant,
}: {
  variant: "coins" | "shield";
}) {
  if (variant === "coins") {
    return (
      <span className="accord-inline-sticker accord-inline-sticker--coins" aria-hidden="true">
        <span className="accord-inline-coin accord-inline-coin--1" />
        <span className="accord-inline-coin accord-inline-coin--2" />
        <span className="accord-inline-coin accord-inline-coin--3" />
      </span>
    );
  }

  return (
    <span className="accord-inline-sticker accord-inline-sticker--shield" aria-hidden="true">
      <svg viewBox="0 0 64 64" fill="none">
        <rect
          x="6"
          y="6"
          width="52"
          height="52"
          rx="16"
          fill="#05C92F"
          stroke="#0F0F0F"
          strokeWidth="3.5"
        />
        <rect
          x="18"
          y="29"
          width="28"
          height="20"
          rx="6"
          fill="#FFFFFF"
          stroke="#0F0F0F"
          strokeWidth="3"
        />
        <path
          d="M23 29V22C23 17.03 27.03 13 32 13C36.97 13 41 17.03 41 22V29"
          stroke="#0F0F0F"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <circle cx="32" cy="39" r="3" fill="#0F0F0F" />
      </svg>
    </span>
  );
}

/* ============================================================================
   6. RightBoxAnimatedSticker (Images 4, 5, 6 bottom-left card sticker)
   ============================================================================ */
export function RightBoxAnimatedSticker({ stage }: { stage: 0 | 1 | 2 }) {
  if (stage === 0) {
    return (
      <div className="accord-stage-sticker" aria-hidden="true">
        <div className="accord-stage-sticker__badge" style={{ background: "#9DC4F5" }}>
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none">
            <path
              d="M13 2L4 14H11L10 22L20 10H13L13 2Z"
              fill="#FBE74E"
              stroke="#0F0F0F"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <span className="accord-stage-sticker__label">Instant Setup</span>
      </div>
    );
  }

  if (stage === 1) {
    return (
      <div className="accord-stage-sticker" aria-hidden="true">
        <div className="accord-stage-sticker__badge" style={{ background: "#05C92F" }}>
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none">
            <rect x="4" y="4" width="11" height="16" rx="3" fill="#FFFFFF" stroke="#0F0F0F" strokeWidth="2" />
            <rect x="14" y="10" width="6" height="10" rx="2.5" fill="#FBE74E" stroke="#0F0F0F" strokeWidth="2" />
          </svg>
        </div>
        <span className="accord-stage-sticker__label">Live Accrual</span>
      </div>
    );
  }

  return (
    <div className="accord-stage-sticker" aria-hidden="true">
      <div className="accord-stage-sticker__badge" style={{ background: "#FFCADC" }}>
        <svg width="34" height="34" viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="12" r="9" fill="#FFFFFF" stroke="#0F0F0F" strokeWidth="2" />
          <path
            d="M8.5 12.2L11 14.7L15.8 9.8"
            stroke="#05C92F"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <span className="accord-stage-sticker__label">On-Chain Proof</span>
    </div>
  );
}
