"use client";

import React, { useEffect, useState } from "react";
import { ThreeCirclesBadge } from "./HyperfluidMark";

type ButtonMode = "at-top" | "floating" | "at-footer";

export function FloatingGetStartedButton({
  onGetStarted,
}: {
  onGetStarted: () => void;
}) {
  const [mode, setMode] = useState<ButtonMode>("at-top");
  const [hovered, setHovered] = useState(false);
  const [heroY, setHeroY] = useState<number>(420);
  const [bottomY, setBottomY] = useState<number>(640);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const measureAndUpdate = () => {
      const vh = window.innerHeight || 800;
      const scrollY = window.scrollY;
      const docHeight = document.documentElement.scrollHeight;
      const maxScroll = Math.max(0, docHeight - vh);
      const anchor = document.getElementById("accord-hero-btn-anchor");

      if (anchor) {
        const rect = anchor.getBoundingClientRect();
        const docAnchorTop = rect.top + scrollY;
        setHeroY(Math.max(160, Math.min(vh * 0.72, docAnchorTop)));
      } else {
        setHeroY(Math.round(vh * 0.56));
      }

      setBottomY(Math.max(vh - 84, 180));

      if (scrollY < 20) {
        setMode("at-top");
      } else if (maxScroll > 200 && scrollY >= maxScroll - 140) {
        setMode("at-footer");
      } else {
        setMode("floating");
      }
      setReady(true);
    };

    measureAndUpdate();
    const raf1 = window.requestAnimationFrame(measureAndUpdate);
    window.addEventListener("scroll", measureAndUpdate, { passive: true });
    window.addEventListener("resize", measureAndUpdate, { passive: true });

    return () => {
      window.cancelAnimationFrame(raf1);
      window.removeEventListener("scroll", measureAndUpdate);
      window.removeEventListener("resize", measureAndUpdate);
    };
  }, []);

  const isExpanded = mode !== "floating" || hovered;
  const translateY = mode === "at-top" ? heroY : bottomY;

  return (
    <div
      className="accord-float-cta-layer"
      style={{ opacity: ready ? 1 : 0 }}
    >
      <button
        type="button"
        onClick={onGetStarted}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        className={`accord-float-cta ${
          isExpanded ? "is-expanded" : "is-compact"
        } ${mode === "floating" ? "is-floating" : ""}`}
        style={{
          transform: `translate3d(-50%, ${translateY}px, 0)`,
        }}
        aria-label="Get Started — open Hyperfluid"
      >
        <span className="accord-float-cta__bg" aria-hidden="true" />
        <span className="accord-float-cta__inner">
          <span className="accord-float-cta__icon">
            <ThreeCirclesBadge />
          </span>
          <span className="accord-float-cta__label">Get Started</span>
        </span>
      </button>
    </div>
  );
}
