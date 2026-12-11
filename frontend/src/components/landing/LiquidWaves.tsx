import React from "react";
import "./liquid.css";

/**
 * Flowing water: three wave layers sliding at different speeds, with a few bubbles rising
 * out of them. Pure CSS (see .accord-hf-waves in landing.css); purely decorative.
 */
export function LiquidWaves({ variant = "hero" }: { variant?: "hero" | "band" | "side" }) {
  return (
    <div className={`accord-hf-waves accord-hf-waves--${variant}`} aria-hidden="true">
      <span className="accord-hf-waves__layer accord-hf-waves__layer--1" />
      <span className="accord-hf-waves__layer accord-hf-waves__layer--2" />
      <span className="accord-hf-waves__layer accord-hf-waves__layer--3" />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={`accord-hf-waves__bubble accord-hf-waves__bubble--${i}`} />
      ))}
    </div>
  );
}
