"use client";

import React, { useEffect, useState } from "react";
import { HyperfluidMark } from "./HyperfluidMark";
import { LiquidWaves } from "./LiquidWaves";

export function LandingHero() {
  const [scrollFactor, setScrollFactor] = useState(0);

  useEffect(() => {
    const onScroll = () => {
      const vh = Math.max(window.innerHeight || 800, 480);
      const progress = Math.min(1, Math.max(0, window.scrollY / (vh * 0.42)));
      setScrollFactor(progress);
    };

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const titleScale = 1 - scrollFactor * 0.16;
  const titleOpacity = Math.max(0, 1 - scrollFactor * 1.18);

  return (
    <section className="accord-hero">
      <LiquidWaves variant="hero" />
      <div className="accord-hero__sticky">
        <div
          className="accord-hero__content"
          style={{
            transform: `scale(${titleScale.toFixed(4)}) translate3d(0, ${
              -scrollFactor * 24
            }px, 0)`,
            opacity: titleOpacity,
          }}
        >
          <p className="accord-hero__surtitle">
            Get paid by the second.
            <br />
            Stream what’s owed.
          </p>

          <h1 className="accord-hero__title">
            <span className="accord-hero__word accord-hero__word--left">
              Use
            </span>
            <span className="accord-hero__mark">
              <HyperfluidMark size={112} animated className="accord-hero__mark-svg" />
            </span>
            <span className="accord-hero__word accord-hero__word--right accord-hf-liquid-text">
              Hyperfluid
              <span className="accord-hero__dot">.</span>
            </span>
          </h1>

          {/* Exact position reference for FloatingGetStartedButton when scrollY = 0 */}
          <div id="accord-hero-btn-anchor" className="accord-hero__anchor" />
        </div>
      </div>
    </section>
  );
}
