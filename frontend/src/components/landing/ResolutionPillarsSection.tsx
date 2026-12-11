"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  CascadingTogglesArt,
  InlineHeadlineSticker,
  OrbitingCoinsCanvas,
  RevolvingTilesCanvas,
} from "./AnimatedPopArtAssets";

function RevealCard({
  children,
}: {
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { threshold: 0.12 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <article
      ref={ref}
      className={`accord-vcard ${visible ? "is-revealed" : ""}`}
    >
      {children}
    </article>
  );
}

export function ResolutionPillarsSection() {
  return (
    <section id="pillars" className="accord-pillars-section">
      <div className="ctrl-wrap-1330">
        {/* Monumental Head (Image 8) */}
        <div className="accord-pillars-head">
          <div className="accord-surtitle accord-surtitle--pillars">
            <span className="accord-surtitle__dot" style={{ background: "#05C92F" }} />
            <span>Per-second streams, NFT-owned</span>
          </div>

          <h2 className="accord-monumental-h2">
            Unlock every streamed
            <br />
            <span>
              dollar <InlineHeadlineSticker variant="coins" /> the
            </span>
            <br />
            second it’s earned.
          </h2>
        </div>

        {/* 3 Stacked Wide Cards */}
        <div className="accord-vcard-stack">
          {/* Card 1 */}
          <RevealCard>
            <div className="accord-vcard__content">
              <h3 className="accord-vcard__title">
                Earned money is yours to withdraw
              </h3>
              <p className="accord-vcard__desc">
                The full amount is locked in the stream contract up front and accrues every second. The recipient withdraws whatever has accrued, whenever they like; 1% of each withdrawal goes to the protocol treasury.
              </p>

              <Link href="/create" className="accord-vcard__link">
                -&gt; <strong>Create a Stream</strong>
              </Link>
            </div>

            <div className="accord-vcard__visual">
              <OrbitingCoinsCanvas />
            </div>
          </RevealCard>

          {/* Card 2 */}
          <RevealCard>
            <div className="accord-vcard__content">
              <h3 className="accord-vcard__title">
                Pause, resume or cancel, fairly
              </h3>
              <p className="accord-vcard__desc">
                The sender can pause a stream and resume it later without changing the rate. Cancelling keeps everything the recipient has earned for them and returns only the rest. With a cliff, nothing is withdrawable before it.
              </p>

              <a href="#security" className="accord-vcard__link">
                -&gt; <strong>See what the contract enforces</strong>
              </a>
            </div>

            <div className="accord-vcard__visual">
              <CascadingTogglesArt />
            </div>
          </RevealCard>

          {/* Card 3 */}
          <RevealCard>
            <div className="accord-vcard__content">
              <h3 className="accord-vcard__title">
                Every payment is on-chain
              </h3>
              <p className="accord-vcard__desc">
                Every stream, withdrawal, pause and cancel is a Cardano transaction checked by one Aiken validator. Anyone can follow it on the explorer, linked from each stream’s history.
              </p>

              <Link href="/dashboard" className="accord-vcard__link">
                -&gt; <strong>Get Started</strong>
              </Link>
            </div>

            <div className="accord-vcard__visual">
              <RevolvingTilesCanvas />
            </div>
          </RevealCard>
        </div>
      </div>
    </section>
  );
}
