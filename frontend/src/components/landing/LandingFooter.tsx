"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { HyperfluidMark } from "./HyperfluidMark";
import type { LandingRole } from "./types";

const ROTATING_TITLES = [
  "Get paid",
  "Stream fair",
  "Level up",
  "Use Hyperfluid",
];

function AppFooterTitles() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const measureRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const [idx, setIdx] = useState(0);
  const [reveal, setReveal] = useState(1);
  const [phraseWidth, setPhraseWidth] = useState(420);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateWidth = (activeIndex: number) => {
      const target = measureRefs.current[activeIndex];
      if (target) {
        setPhraseWidth(target.getBoundingClientRect().width);
      }
    };

    updateWidth(0);

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (reducedMotion) return;

    let rafId = 0;
    let isVisible = true;
    let currentIndex = 0;
    let phase: "hold" | "close" | "gap" | "open" = "hold";
    let phaseStart = performance.now();

    const easeInOutCubic = (t: number) =>
      t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

    const backOut = (t: number) => {
      const c1 = 1.45;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    };

    const tick = (now: number) => {
      const elapsed = now - phaseStart;

      if (phase === "hold") {
        setReveal(1);
        if (elapsed >= 1900) {
          phase = "close";
          phaseStart = now;
        }
      } else if (phase === "close") {
        const p = Math.min(1, elapsed / 850);
        setReveal(1 - easeInOutCubic(p));
        if (p >= 1) {
          phase = "gap";
          phaseStart = now;
        }
      } else if (phase === "gap") {
        setReveal(0);
        if (elapsed >= 220) {
          currentIndex = (currentIndex + 1) % ROTATING_TITLES.length;
          setIdx(currentIndex);
          updateWidth(currentIndex);
          phase = "open";
          phaseStart = now;
        }
      } else if (phase === "open") {
        const p = Math.min(1, elapsed / 1050);
        setReveal(Math.max(0, Math.min(1.03, backOut(p))));
        if (p >= 1) {
          phase = "hold";
          phaseStart = now;
        }
      }

      if (isVisible) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onResize = () => updateWidth(currentIndex);
    window.addEventListener("resize", onResize, { passive: true });

    const obs = new IntersectionObserver(
      (entries) => {
        isVisible = Boolean(entries[0]?.isIntersecting);
        window.cancelAnimationFrame(rafId);
        if (isVisible) {
          phaseStart = performance.now();
          rafId = window.requestAnimationFrame(tick);
        }
      },
      { threshold: 0.05 }
    );
    obs.observe(el);

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onResize);
      obs.disconnect();
    };
  }, []);

  const clampedReveal = Math.max(0, Math.min(1, reveal));
  const rightInset = (1 - clampedReveal) * 100;
  const dotX = Math.max(0, reveal) * phraseWidth;

  return (
    <div ref={containerRef} className="accord-footer-titles">
      <div className="accord-footer-titles__measurer" aria-hidden="true">
        {ROTATING_TITLES.map((phrase, i) => (
          <span
            key={phrase}
            ref={(el) => {
              measureRefs.current[i] = el;
            }}
          >
            {phrase}
          </span>
        ))}
      </div>

      <div
        className="accord-footer-titles__phrase"
        style={{
          clipPath: `inset(-30% ${rightInset.toFixed(2)}% -30% 0%)`,
        }}
      >
        {ROTATING_TITLES[idx]}
      </div>

      <span
        className="accord-footer-titles__dot"
        style={{
          transform: `translate3d(${dotX.toFixed(1)}px, 0, 0)`,
        }}
        aria-hidden="true"
      >
        .
      </span>
    </div>
  );
}

export function LandingFooter({
  onGetStarted,
}: {
  onGetStarted: (role?: LandingRole, initialQuery?: string) => void;
}) {
  const [inputVal, setInputVal] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onGetStarted("sender", inputVal.trim());
  };

  return (
    <footer className="accord-footer">
      <div className="ctrl-wrap-1600">
        {/* Top Quick-Start Form */}
        <div className="accord-footer-launcher">
          <div className="accord-footer-launcher__head">
            <h3 className="accord-footer-launcher__title">Get Started</h3>
            <p className="accord-footer-launcher__sub">
              Name your first stream and start paying by the second.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="accord-footer-launcher__form">
            <label htmlFor="accord-footer-input" className="u-sr-only">
              Stream name
            </label>
            <input
              id="accord-footer-input"
              type="text"
              value={inputVal}
              onChange={(e) => setInputVal(e.target.value)}
              placeholder="Your stream's name (e.g. March payroll)"
              className="accord-footer-launcher__input"
            />
            <div className="accord-footer-launcher__btn-row">
              <button type="submit" className="accord-footer-launcher__submit">
                Get Started
              </button>
            </div>
          </form>
        </div>

        {/* Monumental Sweeping Dot-Wipe Title */}
        <AppFooterTitles />

        {/* Bottom Footer Columns */}
        <div className="accord-footer-bottom">
          <div className="accord-footer-socials">
            <a
              href="https://preview.cardanoscan.io"
              target="_blank"
              rel="noreferrer"
              className="accord-footer-social-btn"
              title="Cardano Preview Explorer"
              aria-label="Cardano Preview Explorer"
            >
              EXP
            </a>
            <a
              href="https://docs.cardano.org/cardano-testnets/tools/faucet"
              target="_blank"
              rel="noreferrer"
              className="accord-footer-social-btn"
              title="Cardano Testnet Faucet"
              aria-label="Cardano Testnet Faucet"
            >
              FCT
            </a>
            <a
              href="#security"
              className="accord-footer-social-btn"
              title="Security"
              aria-label="Security"
            >
              SEC
            </a>
            <a
              href="https://cips.cardano.org/cip/CIP-68"
              target="_blank"
              rel="noreferrer"
              className="accord-footer-social-btn"
              title="CIP-68 NFTs"
              aria-label="CIP-68 NFTs"
            >
              CIP
            </a>
          </div>

          <div className="accord-footer-cols">
            <div>
              <h4>Product</h4>
              <ul>
                <li>
                  <button
                    type="button"
                    className="accord-footer-link-btn"
                    onClick={() => onGetStarted("sender")}
                  >
                    Create Stream
                  </button>
                </li>
                <li>
                  <Link href="/payroll">Batch payroll</Link>
                </li>
                <li>
                  <Link href="/dashboard">Dashboard</Link>
                </li>
                <li>
                  <a href="#security">Security</a>
                </li>
              </ul>
            </div>

            <div>
              <h4>Legal</h4>
              <ul>
                <li>
                  <a href="https://opensource.org/license/mit" target="_blank" rel="noreferrer">
                    MIT License
                  </a>
                </li>
                <li>
                  <a href="https://github.com/Temitope15/Accord" target="_blank" rel="noreferrer">
                    Landing design: Accord (MIT)
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <h4>Resources</h4>
              <ul>
                <li>
                  <a
                    href="https://preview.cardanoscan.io"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Cardanoscan Preview
                  </a>
                </li>
                <li>
                  <a
                    href="https://docs.cardano.org/cardano-testnets/tools/faucet"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Test ada faucet
                  </a>
                </li>
                <li>
                  <a
                    href="https://aiken-lang.org"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Aiken
                  </a>
                </li>
              </ul>
            </div>

            <div className="accord-footer-network-col">
              <div className="accord-footer-network-pill">
                <HyperfluidMark size={20} />
                <span>Cardano Preview</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
