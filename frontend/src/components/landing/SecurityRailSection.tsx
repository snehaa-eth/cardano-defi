"use client";

import React, { useEffect, useRef, useState } from "react";
import { HyperfluidMark } from "./HyperfluidMark";
import { InlineHeadlineSticker } from "./AnimatedPopArtAssets";

export function SecurityRailSection() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [progress, setProgress] = useState(0);
  const [maxShift, setMaxShift] = useState(0);
  const [isDesktop, setIsDesktop] = useState(true);

  useEffect(() => {
    const measureAndSync = () => {
      const desktop = window.innerWidth >= 900;
      setIsDesktop(desktop);

      const track = trackRef.current;
      if (track) {
        const shift = Math.max(0, track.scrollWidth - window.innerWidth + 140);
        setMaxShift(shift);
      }

      const el = sectionRef.current;
      if (!el || !desktop) {
        setProgress(0);
        return;
      }

      const rect = el.getBoundingClientRect();
      const total = Math.max(1, el.offsetHeight - window.innerHeight);
      const raw = -rect.top / total;
      setProgress(Math.min(1, Math.max(0, raw)));
    };

    measureAndSync();
    window.addEventListener("scroll", measureAndSync, { passive: true });
    window.addEventListener("resize", measureAndSync, { passive: true });
    return () => {
      window.removeEventListener("scroll", measureAndSync);
      window.removeEventListener("resize", measureAndSync);
    };
  }, []);

  const headFactor = isDesktop ? Math.min(1, progress / 0.28) : 0;
  const slideFactor = isDesktop
    ? Math.min(1, Math.max(0, (progress - 0.15) / 0.85))
    : 0;

  const headOpacity = isDesktop ? Math.max(0, 1 - headFactor * 1.15) : 1;
  const headScale = isDesktop ? 1 - headFactor * 0.16 : 1;
  const trackLiftY = isDesktop ? 88 - headFactor * 124 : 0;
  const trackSlideX = isDesktop ? -slideFactor * maxShift : 0;

  return (
    <section id="security" ref={sectionRef} className="accord-hscroll-section">
      <div className="accord-hscroll-sticky">
        {/* Monumental Section Header (Image 12) */}
        <div
          className="accord-hscroll-head ctrl-wrap-1160"
          style={{
            opacity: headOpacity,
            transform: `scale(${headScale.toFixed(4)})`,
            pointerEvents: headOpacity < 0.08 ? "none" : "auto",
          }}
        >
          <div className="accord-surtitle accord-surtitle--security">
            <span className="accord-surtitle__dot" style={{ background: "#05C92F" }} />
            <span>Non-custodial &amp; enforced</span>
          </div>

          <h2 className="accord-security-headline">
            <span>
              The Secure way <InlineHeadlineSticker variant="shield" />
            </span>
            <br />
            to Stream
          </h2>
        </div>

        {/* Horizontal Sideways Track Wrapper (Image 13) */}
        <div
          className="accord-hscroll-track-wrap"
          style={{
            transform: `translate3d(0, ${trackLiftY.toFixed(1)}px, 0)`,
          }}
        >
          <div
            ref={trackRef}
            className="accord-hscroll-track"
            style={{
              transform: `translate3d(${trackSlideX.toFixed(1)}px, 0, 0)`,
            }}
          >
            {/* Card 1: Live balance overview */}
            <article className="accord-sec-card">
              <div className="accord-sec-card__head">
                <h3>Live balance overview</h3>
                <p>
                  Every stream is read straight from its on-chain record: what has accrued, what was withdrawn and what is still locked in the contract.
                </p>
              </div>
              <div className="accord-sec-card__art">
                <div className="accord-mini-phone">
                  <div className="accord-mini-phone__cap">Stream #1</div>
                  <div className="accord-mini-phone__val">1,000.00 USDCx</div>
                  <div className="accord-mini-phone__rows">
                    <div>
                      <span>Claimable now</span>
                      <strong style={{ color: "#04A126" }}>130.00 USDCx</strong>
                    </div>
                    <div>
                      <span>Withdrawn</span>
                      <strong>250.00 USDCx</strong>
                    </div>
                    <div>
                      <span>Still locked</span>
                      <strong style={{ color: "#2A5CD3" }}>620.00 USDCx</strong>
                    </div>
                  </div>
                </div>
              </div>
            </article>

            {/* Card 2: Non-custodial keys */}
            <article className="accord-sec-card">
              <div className="accord-sec-card__head">
                <h3>Non-custodial keys</h3>
                <p>
                  Funds sit in the stream contract, never with us. Your wallet signs every action, and a sender can be a single key, a multisig or a DAO script.
                </p>
              </div>
              <div className="accord-sec-card__art">
                <div className="accord-vault-pair">
                  <div className="accord-vault-tile accord-vault-tile--logo">
                    <HyperfluidMark size={74} />
                  </div>
                  <div className="accord-vault-tile accord-vault-tile--key">
                    <svg width="46" height="46" viewBox="0 0 48 48" fill="none">
                      <rect
                        x="14"
                        y="22"
                        width="20"
                        height="16"
                        rx="4"
                        fill="#FFFFFF"
                        stroke="#0F0F0F"
                        strokeWidth="2.8"
                      />
                      <path
                        d="M18 22V16C18 12.7 20.7 10 24 10C27.3 10 30 12.7 30 16V22"
                        stroke="#0F0F0F"
                        strokeWidth="3"
                        strokeLinecap="round"
                      />
                      <circle cx="24" cy="30" r="2.6" fill="#0F0F0F" />
                    </svg>
                  </div>
                </div>
              </div>
            </article>

            {/* Card 3: Unauthorized spends refused */}
            <article className="accord-sec-card">
              <div className="accord-sec-card__head">
                <h3>Unauthorized spends refused</h3>
                <p>
                  Only the holder of the stream NFT can withdraw, and only the sender can pause, resume or cancel. Any other attempt fails on-chain validation.
                </p>
              </div>
              <div className="accord-sec-card__art">
                <div className="accord-mini-phone">
                  <div className="accord-mini-phone__cap">Stream Validator</div>
                  <div className="accord-mini-alert ctrl-mono">
                    Withdraw without NFT · Rejected On-Chain
                  </div>
                  <a href="#how-it-works" className="accord-mini-btn-dark">
                    <span className="accord-mini-btn-dot" />
                    <span>How It Works</span>
                  </a>
                </div>
              </div>
            </article>

            {/* Card 4: Clean stream outputs (4 dark stacked pills from Image 13) */}
            <article className="accord-sec-card">
              <div className="accord-sec-card__head">
                <h3>Clean stream outputs</h3>
                <p>
                  Each stream UTxO holds one streamed asset, its own CIP-68 reference NFT and its minimum ada. Any other token is refused, and streams can never be merged.
                </p>
              </div>
              <div className="accord-sec-card__art accord-sec-card__art--pills">
                {[
                  { color: "#FBE74E", offset: "-10px" },
                  { color: "#9DC4F5", offset: "14px" },
                  { color: "#FF5A4D", offset: "-4px" },
                  { color: "#05C92F", offset: "10px" },
                ].map((pill, i) => (
                  <div
                    key={i}
                    className="accord-masked-pill"
                    style={{ transform: `translateX(${pill.offset})` }}
                  >
                    <span
                      className="accord-masked-pill__badge"
                      style={{ backgroundColor: pill.color }}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
                        <circle cx="12" cy="8.5" r="3.5" stroke="#0F0F0F" strokeWidth="2" />
                        <path
                          d="M5.5 19.5C6.5 16.2 9 14.5 12 14.5C15 14.5 17.5 16.2 18.5 19.5"
                          stroke="#0F0F0F"
                          strokeWidth="2"
                          strokeLinecap="round"
                        />
                      </svg>
                    </span>
                    <span className="accord-masked-pill__stars">* * * * *</span>
                  </div>
                ))}
              </div>
            </article>

            {/* Card 5: Fixed fee & rules */}
            <article className="accord-sec-card">
              <div className="accord-sec-card__head">
                <h3>Fixed fee &amp; rules</h3>
                <p>
                  The 1% fee and the treasury address are fixed in the contract at deployment. Cancelling is free, never takes back what was earned, and there is no admin key.
                </p>
              </div>
              <div className="accord-sec-card__art">
                <div className="accord-mini-phone">
                  <div className="accord-mini-phone__cap">Protocol Bounds</div>
                  <div className="accord-mini-phone__rows">
                    <div>
                      <span>Protocol fee</span>
                      <strong>1% on withdraw</strong>
                    </div>
                    <div>
                      <span>Cancel fee</span>
                      <strong style={{ color: "#04A126" }}>Free</strong>
                    </div>
                    <div>
                      <span>Admin keys</span>
                      <strong style={{ color: "#2A5CD3" }}>None</strong>
                    </div>
                  </div>
                </div>
              </div>
            </article>
          </div>
        </div>
      </div>
    </section>
  );
}