"use client";

import React from "react";
import Link from "next/link";
import { HyperfluidMark } from "./HyperfluidMark";

export function LandingHeader({
  onGetStarted,
}: {
  onGetStarted: () => void;
}) {
  return (
    <header className="accord-header">
      <div className="accord-header__inner">
        <Link href="/" className="accord-header__brand">
          <HyperfluidMark size={38} animated />
          <span>Hyperfluid</span>
        </Link>

        <div className="accord-header__right">
          {/* SDK docs hidden for now: put this link back (and SHOW_DOCS in app/(docs)/docs/page.tsx) to show them.
          <Link href="/docs" className="accord-header__cta accord-header__cta--ghost">
            <span>SDK docs</span>
          </Link>
          */}
          <button
            type="button"
            onClick={onGetStarted}
            className="accord-header__cta"
          >
            <span>Get Started</span>
          </button>
        </div>
      </div>
    </header>
  );
}
