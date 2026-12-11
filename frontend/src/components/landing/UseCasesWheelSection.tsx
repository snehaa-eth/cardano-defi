"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { LandingRole } from "./types";

interface VerticalItem {
  id: string;
  label: string;
  color: string;
  sample: string;
  glyph: "code" | "pen" | "shield" | "layers" | "cpu" | "grid" | "box" | "star" | "scale" | "globe";
  /** Related search terms. Matched by the search box after the label. */
  keywords: string[];
}

const VERTICALS: VerticalItem[] = [
  {
    id: "payroll",
    label: "Payroll",
    color: "#FBE74E",
    sample: "5 salaries in 1 tx -> each paid in USDCx by the second",
    glyph: "layers",
    keywords: [
      "salary",
      "salaries",
      "wages",
      "employees",
      "staff",
      "batch",
      "batch payroll",
      "bulk payments",
      "multi-stream",
      "one transaction",
      "payday",
      "real-time pay",
      "earned wage access",
      "stablecoin payroll",
      "usdcx",
      "usdm",
    ],
  },
  {
    id: "contractors",
    label: "Contractors",
    color: "#E2F2E5",
    sample: "$4,000 contract -> earned daily, withdrawn whenever",
    glyph: "code",
    keywords: [
      "freelancers",
      "freelance",
      "gig work",
      "developers",
      "invoices",
      "milestones",
      "fixed-term contract",
      "hourly",
      "withdraw anytime",
      "pay as you go",
      "consultants",
    ],
  },
  {
    id: "design",
    label: "Design Retainers",
    color: "#9DC4F5",
    sample: "$2,500 / month retainer -> paid as the work happens",
    glyph: "pen",
    keywords: [
      "retainer",
      "agency",
      "creative",
      "designers",
      "studio",
      "monthly fee",
      "ongoing work",
      "client payments",
      "services",
    ],
  },
  {
    id: "vesting",
    label: "Token Vesting",
    color: "#FFCADC",
    sample: "12-month vesting, 30-day cliff -> nothing before, linear after",
    glyph: "shield",
    keywords: [
      "vesting schedule",
      "cliff",
      "linear unlock",
      "token unlock",
      "lockup",
      "team tokens",
      "investors",
      "founders",
      "token allocation",
      "tokenomics",
      "time lock",
      "equity",
    ],
  },
  {
    id: "grants",
    label: "Grants",
    color: "#FBE74E",
    sample: "$20,000 grant -> streamed over 6 months, pausable if work slips",
    glyph: "star",
    keywords: [
      "funding",
      "ecosystem fund",
      "catalyst",
      "treasury",
      "bounties",
      "hackathon prizes",
      "accountability",
      "pause",
      "resume",
      "public goods",
      "research",
      "open source",
    ],
  },
  {
    id: "daos",
    label: "DAO Contributors",
    color: "#ECEFEC",
    sample: "Monthly USDM stream -> the DAO can pause, resume or cancel",
    glyph: "grid",
    keywords: [
      "dao",
      "multisig",
      "governance",
      "treasury",
      "core contributors",
      "community",
      "workstreams",
      "on-chain organization",
      "cancel",
      "pause",
      "resume",
    ],
  },
  {
    id: "subscriptions",
    label: "Subscriptions",
    color: "#9DC4F5",
    sample: "$30 / month in iUSD -> paid by the second, stop any time",
    glyph: "cpu",
    keywords: [
      "recurring payments",
      "saas",
      "membership",
      "pay per second",
      "pay per use",
      "metered billing",
      "streaming payments",
      "cancel anytime",
      "api access",
      "services",
      "iusd",
    ],
  },
  {
    id: "rent",
    label: "Rent & Leases",
    color: "#FFCADC",
    sample: "$1,200 / month -> landlord withdraws daily, tenant can cancel",
    glyph: "box",
    keywords: [
      "rent",
      "lease",
      "landlord",
      "tenant",
      "real estate",
      "property",
      "rental",
      "equipment lease",
      "office space",
      "deposit",
    ],
  },
  {
    id: "advisors",
    label: "Advisors",
    color: "#E2F2E5",
    sample: "Advisory fee in DJED -> stream NFT passed to their company wallet",
    glyph: "scale",
    keywords: [
      "advisory",
      "board",
      "mentors",
      "consulting",
      "stream nft",
      "cip-68",
      "transferable stream",
      "nft transfer",
      "company wallet",
      "djed",
    ],
  },
  {
    id: "global-teams",
    label: "Global Teams",
    color: "#9DC4F5",
    sample: "Cross-border pay in stablecoins -> settled on Cardano in seconds",
    glyph: "globe",
    keywords: [
      "cross-border",
      "international",
      "remote teams",
      "remittance",
      "borderless",
      "stablecoins",
      "cardano",
      "ada",
      "low fees",
      "worldwide",
      "distributed teams",
    ],
  },
];

/**
 * Finds the best vertical for a search query.
 * Priority: label starts with query > label contains query >
 * exact keyword > keyword starts with query > keyword contains query.
 */
function findVerticalIndex(query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return -1;

  let bestIdx = -1;
  let bestScore = 0;

  VERTICALS.forEach((v, idx) => {
    const label = v.label.toLowerCase();
    let score = 0;

    if (label.startsWith(q)) score = 5;
    else if (label.includes(q)) score = 4;
    else {
      for (const raw of v.keywords) {
        const k = raw.toLowerCase();
        if (k === q) score = Math.max(score, 3);
        else if (k.startsWith(q)) score = Math.max(score, 2);
        else if (k.includes(q)) score = Math.max(score, 1);
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  });

  return bestIdx;
}

function VerticalGlyph({ glyph }: { glyph: VerticalItem["glyph"] }) {
  switch (glyph) {
    case "code":
      return (
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
          <path d="M9 18L3 12L9 6M15 6L21 12L15 18" stroke="#0F0F0F" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "pen":
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
          <path d="M12 19L19 12L22 15L15 22L12 19ZM18 13L16.5 5.5L2 2L5.5 16.5L13 18" stroke="#0F0F0F" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "shield":
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
          <path d="M12 3L4 6.5V12C4 16.8 7.4 20.6 12 22C16.6 20.6 20 16.8 20 12V6.5L12 3Z" stroke="#0F0F0F" strokeWidth="2.1" strokeLinejoin="round" />
        </svg>
      );
    case "layers":
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
          <path d="M12 3L21 8L12 13L3 8L12 3ZM3 12.5L12 17.5L21 12.5M3 16.5L12 21.5L21 16.5" stroke="#0F0F0F" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "cpu":
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
          <rect x="6" y="6" width="12" height="12" rx="2" stroke="#0F0F0F" strokeWidth="2.1" />
          <path d="M9 2V6M15 2V6M9 18V22M15 18V22M2 9H6M2 15H6M18 9H22M18 15H22" stroke="#0F0F0F" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case "grid":
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
          <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" stroke="#0F0F0F" strokeWidth="2" />
          <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" stroke="#0F0F0F" strokeWidth="2" />
          <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" stroke="#0F0F0F" strokeWidth="2" />
          <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" stroke="#0F0F0F" strokeWidth="2" />
        </svg>
      );
    case "box":
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
          <path d="M12 2L20 6.5V17.5L12 22L4 17.5V6.5L12 2Z" stroke="#0F0F0F" strokeWidth="2" strokeLinejoin="round" />
          <path d="M4 6.5L12 11L20 6.5M12 11V22" stroke="#0F0F0F" strokeWidth="2" />
        </svg>
      );
    case "star":
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
          <path d="M12 3L14.7 8.8L21 9.6L16.3 14L17.5 20.3L12 17.2L6.5 20.3L7.7 14L3 9.6L9.3 8.8L12 3Z" stroke="#0F0F0F" strokeWidth="2" strokeLinejoin="round" />
        </svg>
      );
    case "scale":
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
          <path d="M12 4V20M7 20H17M5 8H19M5 8L3 14H7L5 8ZM19 8L17 14H21L19 8Z" stroke="#0F0F0F" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    default:
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="12" r="9" stroke="#0F0F0F" strokeWidth="2" />
          <path d="M3.5 12H20.5M12 3C14.8 6 14.8 18 12 21M12 3C9.2 6 9.2 18 12 21" stroke="#0F0F0F" strokeWidth="1.9" />
        </svg>
      );
  }
}

export function UseCasesWheelSection({
  onGetStarted,
}: {
  onGetStarted: (role?: LandingRole, initialQuery?: string) => void;
}) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const offsetRef = useRef<number>(4.0);
  const velocityRef = useRef<number>(0);
  const targetOffsetRef = useRef<number | null>(null);
  const lastScrollYRef = useRef<number>(0);
  const pausedHoverRef = useRef<boolean>(false);

  const [query, setQuery] = useState("");
  const [centeredIdx, setCenteredIdx] = useState(4);

  useEffect(() => {
    const sectionEl = sectionRef.current;
    if (!sectionEl) return;

    lastScrollYRef.current = window.scrollY;
    let isVisible = true;
    let rafId = 0;

    const n = VERTICALS.length;
    const wrapRel = (v: number) => {
      let r = ((v % n) + n) % n;
      if (r >= n / 2) r -= n;
      return r;
    };

    const applyLayout = () => {
      const base = offsetRef.current;
      let closestIdx = 0;
      let closestDist = Infinity;

      for (let i = 0; i < n; i++) {
        const el = itemRefs.current[i];
        if (!el) continue;

        const relPos = wrapRel(i - base);
        const absRel = Math.abs(relPos);
        if (absRel < closestDist) {
          closestDist = absRel;
          closestIdx = i;
        }

        const yPx = relPos * 74;
        // Zig-zag S-arc combined with a parabolic curve
        const xPx =
          Math.pow(absRel, 1.55) * 16 + Math.sin(relPos * 1.45) * 28;
        const opacity = Math.max(0.08, 1 - Math.pow(absRel / 4.2, 1.3));
        const scale = Math.max(0.86, 1 - absRel * 0.025);
        const z = Math.round(50 - absRel * 5);

        el.style.transform = `translate3d(${xPx.toFixed(1)}px, calc(-50% + ${yPx.toFixed(
          1
        )}px), 0) scale(${scale.toFixed(3)})`;
        el.style.opacity = opacity.toFixed(3);
        el.style.zIndex = String(z);
      }

      setCenteredIdx((prev) => (prev === closestIdx ? prev : closestIdx));
    };

    const onScroll = () => {
      const y = window.scrollY;
      const dy = y - lastScrollYRef.current;
      lastScrollYRef.current = y;
      if (!isVisible) return;
      targetOffsetRef.current = null;
      velocityRef.current += dy * 0.0046;
    };

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    const tick = () => {
      if (targetOffsetRef.current !== null) {
        const diff = wrapRel(targetOffsetRef.current - offsetRef.current);
        offsetRef.current += diff * 0.14;
        if (Math.abs(diff) < 0.003) {
          offsetRef.current = targetOffsetRef.current;
          targetOffsetRef.current = null;
        }
      } else if (!reducedMotion) {
        if (!pausedHoverRef.current) {
          offsetRef.current += 0.0028;
        }
        offsetRef.current += velocityRef.current;
        velocityRef.current *= 0.88;
        if (Math.abs(velocityRef.current) < 0.0001) {
          velocityRef.current = 0;
        }
      }

      applyLayout();

      if (isVisible) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        isVisible = Boolean(entries[0]?.isIntersecting);
        window.cancelAnimationFrame(rafId);
        if (isVisible) {
          lastScrollYRef.current = window.scrollY;
          rafId = window.requestAnimationFrame(tick);
        }
      },
      { threshold: 0.02 }
    );

    observer.observe(sectionEl);
    window.addEventListener("scroll", onScroll, { passive: true });
    applyLayout();
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
      observer.disconnect();
    };
  }, []);

  const handleSearchChange = (val: string) => {
    setQuery(val);
    if (!val.trim()) {
      targetOffsetRef.current = null;
      return;
    }
    const idx = findVerticalIndex(val);
    if (idx !== -1) {
      targetOffsetRef.current = idx;
    }
  };

  const activeVertical = VERTICALS[centeredIdx] ?? VERTICALS[0];

  return (
    <section id="scenarios" ref={sectionRef} className="accord-wheel-section">
      <div className="accord-wheel-grid">
        {/* Left Column */}
        <div className="accord-wheel-left">
          <h2 className="accord-wheel-title">
            Every payment.
            <br />
            One stream.
          </h2>
          <p className="accord-wheel-subtitle">
            Hyperfluid streams stablecoins by the second for payroll, vesting, grants and anything else paid over time, on Cardano.
          </p>

          <div className="accord-wheel-search">
            <label htmlFor="vertical-search" className="u-sr-only">
              Search use cases
            </label>
            <input
              id="vertical-search"
              type="text"
              value={query}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Search: salary, vesting, DAO, rent..."
              className="accord-wheel-search__input"
            />
            <span className="accord-wheel-search__icon" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                <circle cx="11" cy="11" r="7" stroke="#5A585A" strokeWidth="2" />
                <path d="M20 20L16.2 16.2" stroke="#5A585A" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </span>
          </div>

          <div className="accord-wheel-preview">
            <div className="accord-wheel-preview__row">
              <span
                className="accord-wheel-preview__dot"
                style={{ backgroundColor: activeVertical.color }}
              />
              <strong>{activeVertical.label}</strong>
            </div>
            <p className="accord-wheel-preview__sample">{activeVertical.sample}</p>
            <div className="accord-wheel-preview__actions">
              <button
                type="button"
                className="accord-wheel-preview__link"
                onClick={() => onGetStarted(activeVertical.id === "payroll" ? "payroll" : "sender", activeVertical.label)}
              >
                Start with {activeVertical.label} -&gt;
              </button>
              <Link href="/create" className="accord-wheel-preview__demo">
                Create Stream
              </Link>
            </div>
          </div>
        </div>

        {/* Right Column: Curved Zig-Zag Wheel */}
        <div
          className="accord-wheel-right"
          onMouseEnter={() => {
            pausedHoverRef.current = true;
          }}
          onMouseLeave={() => {
            pausedHoverRef.current = false;
          }}
        >
          {VERTICALS.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              onClick={() => {
                targetOffsetRef.current = idx;
              }}
              className={`accord-wheel-item ${
                centeredIdx === idx ? "is-centered" : ""
              }`}
            >
              <span
                className="accord-wheel-item__circle"
                style={{ backgroundColor: item.color }}
              >
                <VerticalGlyph glyph={item.glyph} />
              </span>
              <span className="accord-wheel-item__label">{item.label}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}