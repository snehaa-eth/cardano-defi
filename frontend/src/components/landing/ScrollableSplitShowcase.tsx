"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { HyperfluidMark } from "./HyperfluidMark";
import { HeroFrameFloatingStickers } from "./AnimatedPopArtAssets";
import type { LandingRole } from "./types";

/**
 * "How it works": a sticky three-column scene. Scrolling walks through the stages: the left stack collapses the stages
 * already seen, the phone frame in the middle swaps to that stage's screen, and the card on the right explains it.
 * Layout and motion are Accord's (MIT); the stages, the screens and the step counter are Hyperfluid's.
 */

interface StageConfig {
  tag: string;
  cardBg: string;
  title: string;
  rightText: string;
  sticker: { bg: string; label: string };
}

const STAGES: StageConfig[] = [
  {
    tag: "Simple",
    cardBg: "#9DC4F5",
    title: "Start a stream in seconds.",
    rightText: "Pick a stablecoin, a recipient and an end date. One signature locks the deposit and mints the stream NFT.",
    sticker: { bg: "#9DC4F5", label: "Instant Setup" },
  },
  {
    tag: "Per second",
    cardBg: "#FBE74E",
    title: "Get paid every second.",
    rightText: "1,000 USDCx over 30 days earns about 0.000386 every second. Withdraw what’s earned whenever you like.",
    sticker: { bg: "#05C92F", label: "Live Accrual" },
  },
  {
    tag: "Vesting",
    cardBg: "#C8EBCF",
    title: "Vest with a cliff.",
    rightText: "Nothing can be withdrawn before the cliff. At the cliff everything accrued so far unlocks at once, then it streams linearly.",
    sticker: { bg: "#FBE74E", label: "Cliff Lock" },
  },
  {
    tag: "Payroll",
    cardBg: "#FFCADC",
    title: "Pay the whole team at once.",
    rightText: "Batch payroll creates up to 5 streams in one transaction: one signature, and one NFT for each person.",
    sticker: { bg: "#9DC4F5", label: "One Signature" },
  },
  {
    tag: "Control",
    cardBg: "#FFD0C9",
    title: "Pause, resume or cancel.",
    rightText: "Pausing freezes the stream and resuming keeps its rate. Cancelling leaves the recipient everything earned and returns only the rest.",
    sticker: { bg: "#FF5A4D", label: "Fair Exits" },
  },
  {
    tag: "NFT-owned",
    cardBg: "#A7CBF6",
    title: "The stream is an NFT you hold.",
    rightText: "Whoever holds the stream NFT withdraws. Hand it to someone else and the payments follow it; it’s burned when the stream ends.",
    sticker: { bg: "#FFCADC", label: "On-Chain Proof" },
  },
];

const N = STAGES.length;
/** Scroll progress where the stages begin; before it the frame shows the stickers, then the logo. */
const STAGES_FROM = 0.2;
const PER_STAGE = (1 - STAGES_FROM) / N;
const stageAt = (progress: number) => Math.min(N - 1, Math.max(0, Math.floor((progress - STAGES_FROM) / PER_STAGE)));
const scrollTargetOf = (i: number) => STAGES_FROM + (i + 0.5) * PER_STAGE;

const HISTORY_ROWS = [
  { badge: "C", color: "#9DC4F5", title: "Created", sub: "Deposit locked · NFT minted", amount: "$1,000.00", status: "+Locked" },
  { badge: "W1", color: "#E2F2E5", title: "Withdraw", sub: "Day 7 · 1% fee to treasury", amount: "$233.33", status: "+Paid" },
  { badge: "P", color: "#FBE74E", title: "Paused", sub: "Day 12 · accrual frozen", amount: "$0.00", status: "+Paused" },
  { badge: "R", color: "#FFCADC", title: "Resumed", sub: "Day 14 · end moved out 2 days", amount: "$0.00", status: "+Resumed" },
  { badge: "W2", color: "#05C92F", title: "Final withdraw", sub: "Day 32 · everything left", amount: "$766.67", status: "+Paid" },
  { badge: "NFT", color: "#0F0F0F", title: "NFT burned", sub: "Stream closed · Cardano Preview", amount: "USDCx", status: "+Verified", darkBadge: true },
];

const TEAM = [
  { initial: "A", color: "#9DC4F5", name: "Ama · Design", addr: "addr_test1qz4…k9m2", amount: "$2,500.00" },
  { initial: "K", color: "#FBE74E", name: "Kofi · Backend", addr: "addr_test1qp8…3vx0", amount: "$3,200.00" },
  { initial: "L", color: "#FFCADC", name: "Lena · Frontend", addr: "addr_test1qr2…7hd5", amount: "$2,800.00" },
  { initial: "R", color: "#05C92F", name: "Ravi · Research", addr: "addr_test1qy9…a1c8", amount: "$2,200.00" },
  { initial: "S", color: "#A7CBF6", name: "Sofía · Ops", addr: "addr_test1qx6…q4e7", amount: "$1,800.00" },
];

const TOKENS = [
  { ticker: "USDCx", color: "#9DC4F5" },
  { ticker: "USDM", color: "#05C92F" },
  { ticker: "DJED", color: "#FBE74E" },
  { ticker: "iUSD", color: "#FFCADC" },
];

const ink = { stroke: "#0F0F0F", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, fill: "none" };

/** The mark for each stage, on its card and in the right-hand sticker. */
function StageIcon({ stage, size = 24 }: { stage: number; size?: number }) {
  const icons: React.ReactNode[] = [
    <path key="0" d="M13 2L4 14H11L10 22L20 10H13L13 2Z" {...ink} />,
    <g key="1" {...ink}>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M12 7V12L15.5 14" />
    </g>,
    <g key="2" {...ink}>
      <rect x="5" y="10.5" width="14" height="10" rx="2.5" />
      <path d="M8.5 10.5V7.5C8.5 5.6 10.1 4 12 4C13.9 4 15.5 5.6 15.5 7.5V10.5" />
    </g>,
    <g key="3" {...ink}>
      <circle cx="8.5" cy="8.5" r="3" />
      <circle cx="16.5" cy="9.5" r="2.4" />
      <path d="M3 19C3.6 15.9 5.8 14 8.5 14C11.2 14 13.4 15.9 14 19M14.5 15C17.6 14.6 20 16.3 21 19" />
    </g>,
    <g key="4" {...ink}>
      <rect x="6" y="5" width="4" height="14" rx="1.5" />
      <rect x="14" y="5" width="4" height="14" rx="1.5" />
    </g>,
    <g key="5" {...ink}>
      <path d="M12 2.8L20 7.4V16.6L12 21.2L4 16.6V7.4L12 2.8Z" />
      <path d="M9 9.5V14.5M9 9.5L15 14.5M15 9.5V14.5" />
    </g>,
  ];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      {icons[stage]}
    </svg>
  );
}

/** The bouncing badge under the right-hand text. Same look as Accord's stage stickers. */
function StageSticker({ stage }: { stage: number }) {
  const { bg, label } = STAGES[stage].sticker;
  return (
    <div className="accord-stage-sticker" aria-hidden="true">
      <div className="accord-stage-sticker__badge" style={{ background: bg }}>
        <StageIcon stage={stage} size={34} />
      </div>
      <span className="accord-stage-sticker__label">{label}</span>
    </div>
  );
}

/**
 * The withdrawable amount on the "per second" screen, counting up at the example's real rate (1,000 over 30 days)
 * while that screen is showing. Six decimals, so the last digits visibly move.
 */
function useLiveAccrual(running: boolean) {
  const [value, setValue] = useState(380);
  useEffect(() => {
    if (!running) return;
    const perSecond = 1000 / (30 * 86_400);
    const t0 = performance.now();
    const base = 380;
    let raf = 0;
    const tick = (now: number) => {
      setValue(base + ((now - t0) / 1000) * perSecond);
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [running]);
  return value;
}

type ControlMode = "streaming" | "paused" | "cancelled";

export function ScrollableSplitShowcase({
  onGetStarted,
}: {
  onGetStarted: (role?: LandingRole) => void;
}) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [progress, setProgress] = useState(0);
  const [mobileStage, setMobileStage] = useState(0);
  const [mobileScrolled, setMobileScrolled] = useState(false);
  const [afterFee, setAfterFee] = useState(false);
  const [historyTab, setHistoryTab] = useState<"history" | "receipt">("history");
  const [control, setControl] = useState<ControlMode>("streaming");
  const [token, setToken] = useState("USDCx");

  useEffect(() => {
    const updateProgress = () => {
      const el = sectionRef.current;
      if (!el) return;
      setMobileScrolled(window.scrollY > 110);
      const rect = el.getBoundingClientRect();
      const totalScrollable = Math.max(1, el.offsetHeight - window.innerHeight);
      const raw = -rect.top / totalScrollable;
      setProgress(Math.min(1, Math.max(0, raw)));
    };

    updateProgress();
    window.addEventListener("scroll", updateProgress, { passive: true });
    window.addEventListener("resize", updateProgress, { passive: true });
    return () => {
      window.removeEventListener("scroll", updateProgress);
      window.removeEventListener("resize", updateProgress);
    };
  }, []);

  const isPhase0A = progress < 0.08;
  const isPhase0B = progress >= 0.08 && progress < STAGES_FROM;
  const isInStages = progress >= STAGES_FROM;
  const activeStage = stageAt(progress);
  const bgIsTinted = progress >= 0.14;

  const live = useLiveAccrual(activeStage === 1 || mobileStage === 1);
  // The 1% fee is taken from each withdrawal, so the recipient receives 99% of what has accrued.
  const shown = afterFee ? live * 0.99 : live;
  const [liveInt, liveFrac] = shown.toFixed(6).split(".");

  const scrollToStage = (stageIdx: number) => {
    const el = sectionRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const docTop = rect.top + window.scrollY;
    const totalScrollable = Math.max(1, el.offsetHeight - window.innerHeight);
    window.scrollTo({ top: docTop + totalScrollable * scrollTargetOf(stageIdx), behavior: "smooth" });
    setMobileStage(stageIdx);
  };

  /** The phone screen for stage i: entering from below, showing, or blurred away above. */
  const screenClass = (i: number) =>
    `accord-frame-screen ${activeStage > i && isInStages ? "is-passed" : isInStages && activeStage === i ? "is-current" : "is-waiting"}`;
  const screenProps = (i: number) => ({
    className: screenClass(i),
    "data-mobile-active": mobileStage === i ? "true" : "false",
  });

  return (
    <section
      ref={sectionRef}
      id="how-it-works"
      className={`accord-showcase accord-hf-showcase ${bgIsTinted ? "is-tinted" : ""}`}
    >
      <div className="accord-showcase__sticky">
        <div className="accord-showcase__grid">
          {/* LEFT COLUMN: the stage stack. Seen stages collapse to a pill, the current one is open. */}
          <div className={`accord-showcase__left ${isInStages ? "is-visible" : ""}`}>
            {STAGES.map((stage, idx) => {
              const isPast = activeStage > idx;
              const isActive = activeStage === idx;
              const isUpcoming = activeStage < idx;
              return (
                <button
                  key={stage.tag}
                  type="button"
                  onClick={() => scrollToStage(idx)}
                  className={`accord-stage-card ${isPast ? "is-collapsed" : ""} ${isActive ? "is-expanded" : ""} ${
                    isUpcoming ? "is-upcoming" : ""
                  }`}
                  style={{ backgroundColor: stage.cardBg }}
                >
                  {isPast ? (
                    <div className="accord-stage-card__collapsed-row">
                      <span className="accord-stage-card__pill" style={{ backgroundColor: "rgba(255, 255, 255, 0.6)" }}>
                        {stage.tag}
                      </span>
                      <StageIcon stage={idx} />
                    </div>
                  ) : (
                    <div className="accord-stage-card__expanded-inner">
                      <div className="accord-stage-card__top-row">
                        <h3 className="accord-stage-card__title">{stage.title}</h3>
                        <span className="accord-stage-card__icon">
                          <StageIcon stage={idx} />
                        </span>
                      </div>
                      <span className="accord-stage-card__pill" style={{ backgroundColor: "rgba(255, 255, 255, 0.6)" }}>
                        {stage.tag}
                      </span>
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* CENTER COLUMN: the phone frame */}
          <div className="accord-showcase__center">
            <div
              className={`accord-app-frame ${isInStages ? "is-app-bg" : "is-white-bg"}`}
              data-mobile-scrolled={mobileScrolled ? "true" : "false"}
            >
              <div className={`accord-frame-layer accord-frame-layer--stickers ${isPhase0A ? "is-active" : "is-exit"}`}>
                <HeroFrameFloatingStickers />
              </div>

              <div
                className={`accord-frame-layer accord-frame-layer--logo ${
                  isPhase0B ? "is-active" : isInStages ? "is-blurred" : "is-hidden"
                }`}
              >
                <div className="accord-splash-logo">
                  <HyperfluidMark size={104} />
                </div>
              </div>

              {/* 1 · Create: the form, filled in */}
              <div {...screenProps(0)}>
                <div className="accord-screen1 accord-hf-create">
                  <div className="accord-screen1__heading">Create a stream</div>

                  <div className="accord-hf-form">
                    <div className="accord-hf-field">
                      <span className="accord-hf-label">Recipient</span>
                      <span className="accord-hf-value ctrl-mono">addr_test1qrcc…ntj47</span>
                    </div>
                    <div className="accord-hf-field">
                      <span className="accord-hf-label">Token</span>
                      <div className="accord-hf-chips">
                        {TOKENS.map((t) => (
                          <button
                            key={t.ticker}
                            type="button"
                            className={`accord-hf-chip ${token === t.ticker ? "is-on" : ""}`}
                            onClick={() => setToken(t.ticker)}
                          >
                            <span className="accord-hf-chip__dot" style={{ background: t.color }} />
                            {t.ticker}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="accord-hf-field-row">
                      <div className="accord-hf-field">
                        <span className="accord-hf-label">Amount</span>
                        <span className="accord-hf-value accord-hf-value--big">
                          1,000.00 <small>{token}</small>
                        </span>
                      </div>
                      <div className="accord-hf-field">
                        <span className="accord-hf-label">Duration</span>
                        <span className="accord-hf-value accord-hf-value--big">
                          30 <small>days</small>
                        </span>
                      </div>
                    </div>
                  </div>

                  <button type="button" onClick={() => onGetStarted("sender")} className="accord-screen1__primary-btn">
                    Stream to a Recipient
                  </button>

                  <div className="accord-screen1__divider">
                    <span />
                    <em>Or set up</em>
                    <span />
                  </div>

                  <div className="accord-screen1__sub-btns">
                    <button type="button" onClick={() => onGetStarted("payroll")} className="accord-screen1__mini-btn">
                      Payroll
                    </button>
                    <button type="button" onClick={() => onGetStarted("sender")} className="accord-screen1__mini-btn">
                      Vesting
                    </button>
                    <Link href="/dashboard" className="accord-screen1__mini-btn">
                      Preview
                    </Link>
                  </div>
                </div>
              </div>

              {/* 2 · Per second: withdraw what has accrued, live, while the rest keeps streaming */}
              <div {...screenProps(1)}>
                <div className="accord-screen2">
                  <div className="accord-screen2__backdrop-top">
                    <div>
                      <div className="accord-screen2__sublabel">Stream Deposit</div>
                      <div className="accord-screen2__bigbalance">
                        $1,000.00 <span className="accord-screen2__pill-badge">+38% Streamed</span>
                      </div>
                    </div>
                    <span className="accord-screen2__vault-chip">$620 Streaming</span>
                  </div>

                  <div className="accord-screen2__modal">
                    <div className="accord-screen2__modal-head">
                      <span className="accord-screen2__info-dot">i</span>
                      <strong>Withdraw</strong>
                      <span className="accord-screen2__close-x">x</span>
                    </div>

                    <div className="accord-screen2__balance-card accord-hf-live-card">
                      <div className="accord-hf-live-top">
                        <div>
                          <div className="accord-screen2__card-caption">
                            <span className="accord-hf-live-dot" /> Withdrawable now
                          </div>
                          <div className="accord-screen2__payout-num accord-hf-live-num">
                            ${liveInt}
                            <span>.{liveFrac}</span>
                          </div>
                        </div>
                        <div className="accord-screen2__canister" aria-hidden="true">
                          <svg width="34" height="38" viewBox="0 0 34 38" fill="none">
                            <rect x="6" y="9" width="22" height="25" rx="5" fill="#05C92F" stroke="#0F0F0F" strokeWidth="2.2" />
                            <path d="M12 9V6.5C12 5.4 12.9 4.5 14 4.5H20C21.1 4.5 22 5.4 22 6.5V9" stroke="#0F0F0F" strokeWidth="2.2" />
                            <rect x="11" y="16" width="12" height="4" rx="2" fill="#FFFFFF" />
                          </svg>
                        </div>
                      </div>
                      <div className="accord-hf-meter" aria-hidden="true">
                        <span style={{ width: `${Math.min(100, live / 10)}%` }} />
                      </div>
                      <div className="accord-hf-meter-legend">
                        <span>+0.000386 USDCx / sec</span>
                        <span>Day 11 of 30</span>
                      </div>
                    </div>

                    <div className="accord-screen2__toggle-row">
                      <div>
                        <div className="accord-screen2__toggle-title">After the 1% fee</div>
                        <div className="accord-screen2__toggle-desc">
                          {afterFee
                            ? "What reaches your wallet: 99% of what has accrued; 1% goes to the treasury."
                            : "Accrued so far. The other 620 keeps flowing until the end date."}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-pressed={afterFee}
                        aria-label="Show the amount after the 1% fee"
                        onClick={() => setAfterFee((v) => !v)}
                        className={`accord-screen2__switch ${afterFee ? "is-on" : ""}`}
                      >
                        <span />
                      </button>
                    </div>

                    <div className="accord-screen2__actions">
                      <Link href="/streams" className="accord-screen2__btn-light">
                        View stream
                      </Link>
                      <Link href="/streams" className="accord-screen2__btn-dark">
                        Withdraw ${liveInt}
                      </Link>
                    </div>
                  </div>

                  <div className="accord-screen2__bottom-bar">
                    <span>Home</span>
                    <span>Streams</span>
                    <span className="accord-screen2__center-hex">H</span>
                    <span>Payroll</span>
                    <span>NFTs</span>
                  </div>
                </div>
              </div>

              {/* 3 · Vesting: locked until the cliff, then what has accrued unlocks at once and streams on */}
              <div {...screenProps(2)}>
                <div className="accord-screen3 accord-hf-screen">
                  <div className="accord-screen3__top">
                    <div>
                      <div className="accord-screen3__kicker">Token vesting · 12 months</div>
                      <div className="accord-screen3__total">
                        $48,000.00 <span className="accord-screen3__settled">3-month cliff</span>
                      </div>
                    </div>
                    <span className="accord-screen3__receipt-chip">USDM</span>
                  </div>

                  <div className="accord-hf-chart">
                    <svg viewBox="0 0 300 170" role="img" aria-label="Withdrawable amount over time: zero until the cliff, then linear">
                      <defs>
                        <pattern id="hf-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                          <line x1="0" y1="0" x2="0" y2="7" stroke="#0F0F0F" strokeWidth="1.4" opacity="0.35" />
                        </pattern>
                      </defs>
                      <rect x="20" y="16" width="65" height="124" fill="url(#hf-hatch)" />
                      <text x="52.5" y="74" textAnchor="middle" className="accord-hf-chart__locked">
                        Locked
                      </text>
                      <line x1="20" y1="140" x2="284" y2="140" stroke="#0F0F0F" strokeWidth="1.6" />
                      <line x1="85" y1="12" x2="85" y2="140" stroke="#0F0F0F" strokeWidth="1.4" strokeDasharray="4 4" />
                      <line x1="20" y1="140" x2="280" y2="20" stroke="#9DC4F5" strokeWidth="2.4" strokeDasharray="5 5" />
                      <path className="accord-hf-chart__path" d="M20 140 H85 V110 L280 20" stroke="#05C92F" strokeWidth="4.5" fill="none" strokeLinejoin="round" strokeLinecap="round" />
                      <circle className="accord-hf-chart__dot" cx="85" cy="110" r="6" fill="#FBE74E" stroke="#0F0F0F" strokeWidth="2" />
                      <text x="20" y="158" className="accord-hf-chart__tick">Start</text>
                      <text x="85" y="158" textAnchor="middle" className="accord-hf-chart__tick">Cliff · 3 mo</text>
                      <text x="284" y="158" textAnchor="end" className="accord-hf-chart__tick">12 mo</text>
                    </svg>
                    <div className="accord-hf-chart__legend">
                      <span><i style={{ background: "#05C92F" }} /> Withdrawable</span>
                      <span><i style={{ background: "#9DC4F5" }} /> Accrued</span>
                    </div>
                  </div>

                  <div className="accord-screen3__list accord-hf-rules">
                    {[
                      ["Before the cliff", "Nothing withdrawable"],
                      ["At the cliff", "≈ $11,967 unlocks at once"],
                      ["After", "≈ $131.51 a day, every second"],
                    ].map(([k, v]) => (
                      <div key={k} className="accord-screen3__row">
                        <span className="accord-screen3__row-title">{k}</span>
                        <span className="accord-screen3__row-sub">{v}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* 4 · Payroll: five streams, one transaction */}
              <div {...screenProps(3)}>
                <div className="accord-screen3 accord-hf-screen">
                  <div className="accord-screen3__top">
                    <div>
                      <div className="accord-screen3__kicker">Batch payroll · March</div>
                      <div className="accord-screen3__total">
                        $12,500.00 <span className="accord-screen3__settled">5 streams</span>
                      </div>
                    </div>
                    <span className="accord-screen3__receipt-chip">USDCx</span>
                  </div>

                  <div className="accord-screen3__list accord-hf-team">
                    {TEAM.map((p) => (
                      <div key={p.name} className="accord-screen3__row">
                        <div className="accord-screen3__row-left">
                          <span className="accord-screen3__row-icon" style={{ backgroundColor: p.color }}>
                            {p.initial}
                          </span>
                          <div>
                            <div className="accord-screen3__row-title">{p.name}</div>
                            <div className="accord-screen3__row-sub ctrl-mono">{p.addr}</div>
                          </div>
                        </div>
                        <div className="accord-screen3__row-right">
                          <div className="accord-screen3__row-amt">{p.amount}</div>
                          <div className="accord-screen3__row-status">+NFT</div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <button type="button" className="accord-screen3__verify-cta accord-hf-sign" onClick={() => onGetStarted("payroll")}>
                    Sign 1 transaction
                  </button>
                  <div className="accord-hf-foot">One signature · 5 NFTs minted · each streams for 30 days</div>
                </div>
              </div>

              {/* 5 · Control: pause, resume or cancel, and what each does to the money */}
              <div {...screenProps(4)}>
                <div className="accord-screen3 accord-hf-screen" data-mode={control}>
                  <div className="accord-screen3__top">
                    <div>
                      <div className="accord-screen3__kicker">Stream #C3394 · you are the sender</div>
                      <div className="accord-screen3__total">
                        $1,000.00{" "}
                        <span className={`accord-screen3__settled accord-hf-state accord-hf-state--${control}`}>
                          {control === "streaming" ? "Streaming" : control === "paused" ? "Paused" : "Cancelled"}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="accord-hf-segment" role="group" aria-label="Sender controls">
                    {(
                      [
                        ["paused", "Pause"],
                        ["streaming", "Resume"],
                        ["cancelled", "Cancel"],
                      ] as const
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={control === mode}
                        className={control === mode ? "is-on" : ""}
                        onClick={() => setControl(mode)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="accord-hf-split">
                    <div className="accord-hf-split__bar">
                      <span className="accord-hf-split__earned" style={{ width: "38%" }} />
                      <span className="accord-hf-split__rest" />
                    </div>
                    <div className="accord-hf-split__labels">
                      <span>
                        <b>$380.00</b> {control === "cancelled" ? "stays for the recipient" : "earned"}
                      </span>
                      <span>
                        <b>$620.00</b>{" "}
                        {control === "cancelled" ? "back to you" : control === "paused" ? "frozen" : "still streaming"}
                      </span>
                    </div>
                  </div>

                  <div className="accord-screen3__list">
                    {[
                      ["Rate", control === "streaming" ? "0.000386 / sec" : control === "paused" ? "Frozen" : "Stopped"],
                      ["End date", control === "paused" ? "Moves out while paused" : control === "cancelled" ? "Now" : "10 Jan 2027"],
                      ["Fee", control === "cancelled" ? "None on cancel" : "1% when withdrawn"],
                    ].map(([k, v]) => (
                      <div key={k} className="accord-screen3__row">
                        <span className="accord-screen3__row-title">{k}</span>
                        <span className="accord-screen3__row-sub">{v}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* 6 · NFT-owned: the stream's history and its final settlement */}
              <div {...screenProps(5)}>
                <div className="accord-screen3">
                  <div className="accord-screen3__top">
                    <div>
                      <div className="accord-screen3__kicker">Stream #C3394</div>
                      <div className="accord-screen3__total">
                        $1,000.00 <span className="accord-screen3__settled">+100% Streamed</span>
                      </div>
                    </div>
                    <Link href="/dashboard" className="accord-screen3__receipt-chip">
                      Ledger
                    </Link>
                  </div>

                  <div className="accord-screen3__tabs">
                    <button type="button" className={historyTab === "history" ? "is-active" : ""} onClick={() => setHistoryTab("history")}>
                      History
                    </button>
                    <button type="button" className={historyTab === "receipt" ? "is-active" : ""} onClick={() => setHistoryTab("receipt")}>
                      Receipt
                    </button>
                  </div>

                  {historyTab === "history" ? (
                    <div className="accord-screen3__list">
                      {HISTORY_ROWS.map((row) => (
                        <div key={row.badge} className="accord-screen3__row">
                          <div className="accord-screen3__row-left">
                            <span
                              className="accord-screen3__row-icon"
                              style={{ backgroundColor: row.color, color: row.darkBadge ? "#FFFFFF" : "#0F0F0F" }}
                            >
                              {row.badge}
                            </span>
                            <div>
                              <div className="accord-screen3__row-title">{row.title}</div>
                              <div className="accord-screen3__row-sub">{row.sub}</div>
                            </div>
                          </div>
                          <div className="accord-screen3__row-right">
                            <div className="accord-screen3__row-amt">{row.amount}</div>
                            <div className="accord-screen3__row-status">{row.status}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="accord-screen3__receipt-card">
                      <div className="accord-screen3__receipt-title">Stream NFT id (CIP-68)</div>
                      <div className="accord-screen3__receipt-hash ctrl-mono">c339463d132294ae7577a3ea4517cd97829cbc46610e311570405b59</div>
                      <div className="accord-screen3__receipt-grid">
                        <div>
                          <span>Recipient Received</span>
                          <strong>990.00 USDCx</strong>
                        </div>
                        <div>
                          <span>Treasury Fee · 1%</span>
                          <strong>10.00 USDCx</strong>
                        </div>
                        <div>
                          <span>Validator</span>
                          <strong>Aiken · Plutus V3</strong>
                        </div>
                        <div>
                          <span>Network</span>
                          <strong>Cardano Preview</strong>
                        </div>
                      </div>
                      <Link href="/dashboard" className="accord-screen3__verify-cta">
                        Open the Dashboard -&gt;
                      </Link>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: what this stage means, with a step counter */}
          <div className={`accord-showcase__right ${isInStages ? "is-visible" : ""}`}>
            <div className="accord-context-card">
              <div className="accord-hf-steps" aria-label={`Step ${activeStage + 1} of ${N}`}>
                <span className="accord-hf-steps__count">
                  {String(activeStage + 1).padStart(2, "0")} / {String(N).padStart(2, "0")}
                </span>
                <span className="accord-hf-steps__dots" aria-hidden="true">
                  {STAGES.map((s, i) => (
                    <button
                      key={s.tag}
                      type="button"
                      tabIndex={-1}
                      className={i === activeStage ? "is-on" : i < activeStage ? "is-done" : ""}
                      onClick={() => scrollToStage(i)}
                    />
                  ))}
                </span>
              </div>
              <p key={activeStage} className="accord-context-card__text accord-hf-fade">
                {STAGES[activeStage].rightText}
              </p>
              <StageSticker stage={activeStage} />
            </div>
          </div>

          {/* Mobile: tabs under the frame pick the screen */}
          <div className="accord-showcase__mobile-tabs">
            {STAGES.map((st, idx) => (
              <button
                key={st.tag}
                type="button"
                onClick={() => {
                  setMobileStage(idx);
                  setMobileScrolled(true);
                }}
                className={`accord-showcase__mobile-tab ${mobileStage === idx ? "is-active" : ""}`}
                style={{ backgroundColor: mobileStage === idx ? st.cardBg : "#ECEFEC" }}
              >
                {st.tag}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
