"use client";

import Link from "next/link";
import { type CSSProperties, type PointerEvent, type RefObject, useEffect, useRef, useState } from "react";
import { TokenIcon } from "@/components/ahead/TokenIcon";
import { Ticker, useNow } from "@/components/motion/Ticker";
import dash from "@/components/dashboard/Dashboard.module.css";
import tank from "@/components/motion/Tank.module.css";
import r from "@/components/region/Region.module.css";
import { PageHead } from "@/components/region/PageHead";
import { dayMonthYear } from "@/lib/format";
import { TEMPLATES, type Template, type TemplateCategory, templateDates, templateHref, templateLength, templatePerSecond, templateRate } from "@/lib/templates";
import { morphName, TemplateMorph } from "./TemplateMorph";
import t from "./Templates.module.css";

/** The page frame from the dashboard; the tank, water and flow card from the shared motion styles. */
const d: Record<string, string> = { ...dash, ...tank };

/** The dashboard's pastel tile colours, by category. */
const TILE: Partial<Record<TemplateCategory, string>> = {
  Vesting: "#C8EBCF",
  Grant: "#FFCADC",
  Contractor: "#FFD0C9",
  Advisor: "#9DC4F5",
};

const DAY_MS = 86_400_000;
const number = (n: number, digits = 0) => n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const day = (ymd: string) => dayMonthYear(Math.floor(Date.parse(`${ymd}T00:00:00Z`) / 1000));
const dayAt = (ms: number) => dayMonthYear(Math.floor(ms / 1000));
const rateText = (tpl: Template) => {
  const rate = templateRate(tpl);
  return `≈ ${number(rate.value, rate.value < 1000 ? 2 : 0)} ${tpl.token} / ${rate.per}`;
};
const cliffText = (tpl: Template) => (tpl.cliff === 0 ? "No cliff" : `${tpl.cliff}-day cliff`);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/**
 * What a template would have unlocked a share `f` of the way through it: nothing inside the cliff, then linear
 * (the contract's accrual: floor(amount × elapsed / length), here in whole tokens for a preview).
 */
function unlockedAt(tpl: Template, f: number) {
  const elapsedDays = f * tpl.days;
  const inCliff = elapsedDays < tpl.cliff;
  return { elapsedDays, inCliff, amount: inCliff ? 0 : Number(tpl.amount) * f };
}

/** Autoplay: one pass through the stream takes PLAY_MS (eased), holds at the end for HOLD_MS, then starts over. */
const PLAY_MS = 6_000;
const HOLD_MS = 900;
/** Each card starts this much after the one before, so they don't move in lockstep. */
const STAGGER_MS = 1_200;
const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);

/**
 * Autoplay for an idle card: it scrubs slowly through its own stream on a loop, so the page shows what each template
 * does before anyone touches it. Only while the card is on screen (IntersectionObserver) and the tab is visible, never
 * under reduced motion, and never while `paused` (the pointer is scrubbing). Returns the point in the stream, 0..1,
 * or null when not playing.
 */
function useAutoplay(ref: RefObject<HTMLElement | null>, index: number, paused: boolean): number | null {
  const [at, setAt] = useState<number | null>(null);
  const [visible, setVisible] = useState(false);
  const [still, setStill] = useState(true);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setStill(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setVisible(Boolean(e?.isIntersecting)), { threshold: 0.25 });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);

  const play = visible && !still && !paused;
  useEffect(() => {
    if (!play) {
      setAt(null);
      return;
    }
    let raf = 0;
    let last = -1;
    // The loop's clock only runs while the tab is visible: hidden time is skipped, not caught up.
    let elapsed = -index * STAGGER_MS;
    let prev = performance.now();
    const frame = (ts: number) => {
      const dt = Math.min(100, ts - prev);
      prev = ts;
      if (document.visibilityState === "visible") elapsed += dt;
      const phase = elapsed < 0 ? 0 : elapsed % (PLAY_MS + HOLD_MS);
      const v = elapsed < 0 ? 0 : phase >= PLAY_MS ? 1 : easeInOut(phase / PLAY_MS);
      // Only re-render on a visible step (about 1/400 of the stream).
      if (Math.abs(v - last) > 0.0025 || (v === 0) !== (last === 0)) {
        last = v;
        setAt(v);
      }
      raf = requestAnimationFrame(frame);
    };
    const onVisibility = () => {
      prev = performance.now();
    };
    document.addEventListener("visibilitychange", onVisibility);
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [play, index]);

  return play ? at : null;
}

/**
 * The cards' interaction: a 3D tilt and a glare that follow the pointer (CSS variables, no re-render), and the
 * pointer's horizontal position as a point in the stream's life (`scrub`, 0..1) to preview what has unlocked then.
 * With no pointer on it the card autoplays (useAutoplay); the pointer takes over, and leaving hands back.
 */
function useScrub(index: number) {
  const ref = useRef<HTMLAnchorElement | null>(null);
  const [pointer, setPointer] = useState<number | null>(null);
  const [still, setStill] = useState(false);
  useEffect(() => setStill(window.matchMedia("(prefers-reduced-motion: reduce)").matches), []);
  const auto = useAutoplay(ref, index, pointer !== null);

  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    // Touch: a tap opens the template; only a hovering pointer scrubs.
    if (e.pointerType === "touch") return;
    const el = e.currentTarget;
    const box = el.getBoundingClientRect();
    const x = (e.clientX - box.left) / box.width;
    const y = (e.clientY - box.top) / box.height;
    el.style.setProperty("--mx", `${x * 100}%`);
    el.style.setProperty("--my", `${y * 100}%`);
    if (!still) {
      el.style.setProperty("--ry", `${(x - 0.5) * 9}deg`);
      el.style.setProperty("--rx", `${(0.5 - y) * 9}deg`);
    }
    // The card's inner width maps to the stream's whole life, start to end.
    setPointer(clamp01((x - 0.07) / 0.86));
  };
  const onPointerLeave = (e: PointerEvent<HTMLElement>) => {
    const el = e.currentTarget;
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
    setPointer(null);
  };
  return { ref, scrub: pointer ?? auto, auto: pointer === null && auto !== null, handlers: { onPointerMove, onPointerLeave } };
}

/** The "▶ preview" chip on a card that is autoplaying. */
function PreviewChip({ on, dark }: { on: boolean; dark?: boolean }) {
  return (
    <span className={`${t.previewChip} ${dark ? t.previewDark : ""} ${on ? t.previewOn : ""}`} aria-hidden="true">
      <span className={t.previewIcon}>▶</span> preview
    </span>
  );
}

/**
 * A tile's live rate: the template's real per-second rate, and what it has streamed since the page opened, ticking.
 * Both come from templatePerSecond (the contract's rate, rounded down), not a counter.
 */
function LiveRate({ tpl }: { tpl: Template }) {
  const now = useNow(250);
  const opened = useRef<number | null>(null);
  if (now !== null && opened.current === null) opened.current = now;
  const perSecond = templatePerSecond(tpl);
  const since = now !== null && opened.current !== null ? Math.floor(now - opened.current) * perSecond : 0;
  return (
    <span className={t.liveRate}>
      <span className={t.liveDot} aria-hidden="true" />
      <Ticker value={perSecond} decimals={6} roll={0} prefix="+" className={t.liveNum} />
      <span className={t.liveUnit}>/s</span>
      <span className={t.liveSince}>
        · <Ticker value={since} decimals={6} roll={4} className={t.liveNum} /> since you opened this
      </span>
    </span>
  );
}

/**
 * Stream templates, laid out like the dashboard: the most common stream (a salary) as the dark hero with the water,
 * batch payroll as the yellow flow card, and the rest as pastel tiles. Hovering a card scrubs through its stream.
 * Each opens /create or /payroll pre-filled, dates counted from today; nothing is signed until the user reviews.
 */
export function TemplatesView() {
  // The client's clock, so the dates are today's and server and browser render the same.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(Date.now()), []);

  const salary = TEMPLATES.find((x) => x.category === "Salary");
  const payroll = TEMPLATES.find((x) => x.kind === "payroll");
  const rest = TEMPLATES.filter((x) => x !== salary && x !== payroll);
  const notes = TEMPLATES.filter((x) => x.note);

  return (
    <main className={`${r.page} ${d.page}`}>
      <PageHead
        kicker={`${TEMPLATES.length} ready-made streams`}
        title="Templates"
        sub={
          <>
            <span className={t.onHover}>Each card plays its stream forward in time; move across one to scrub it yourself. Click to use it: add the recipient, review, sign.</span>
            <span className={t.onTouch}>Tap a card to use it: add the recipient, review, sign.</span>
          </>
        }
        actions={
          <Link href="/create" className={t.headLink}>
            Start from scratch →
          </Link>
        }
      />

      <div className={d.heroRow}>
        {salary && <HeroCard tpl={salary} now={now} />}
        {payroll && <PayrollCard tpl={payroll} now={now} />}
      </div>

      <div className={t.tiles}>
        {rest.map((tpl, i) => (
          <TileCard key={tpl.id} tpl={tpl} now={now} index={i} />
        ))}
      </div>

      <div className={t.notes}>
        {notes.map((tpl) => (
          <p key={tpl.id}>
            <sup>*</sup> {tpl.name}: {tpl.note}
          </p>
        ))}
      </div>
    </main>
  );
}

function Go({ label, dark }: { label: string; dark?: boolean }) {
  return (
    <span className={`${t.go} ${dark ? t.goDark : ""}`}>
      {label}
      <span className={t.goArrow} aria-hidden="true">
        <span className="ah-glyph">→</span>
      </span>
    </span>
  );
}

/** The water's range while scrubbing: from WATER_MIN% at day 0 to WATER_MAX% at the end, so it never drowns the text. */
const WATER_MIN = 8;
const WATER_MAX = 55;

/**
 * The salary: the dashboard's dark tank. Scrubbing fills the water with the month's pay as it unlocks, up to just over
 * half the card, against a Day 0 / middle / end gauge on the right. The text is drawn twice: white on the dark tank,
 * and an ink copy clipped to the water, so whatever the water covers turns ink and stays readable on the green.
 */
function HeroCard({ tpl, now }: { tpl: Template; now: number | null }) {
  const { ref, scrub, auto, handlers } = useScrub(0);
  const dates = now === null ? null : templateDates(tpl, now);
  const at = scrub === null ? null : unlockedAt(tpl, scrub);
  const level = scrub === null ? 30 : WATER_MIN + scrub * (WATER_MAX - WATER_MIN);

  const text = (
    <>
      <span className={d.kicker}>{at ? `Day ${Math.ceil(at.elapsedDays)} of ${tpl.days}` : `${tpl.category} · most used`}</span>
      <span className={t.heroName}>{tpl.name}</span>
      <span className={`${d.tankTotal} ah-display ${t.num}`}>
        {number(at ? at.amount : Number(tpl.amount), at ? 2 : 0)}
        <span className={t.heroUnit}>{at ? `of ${number(Number(tpl.amount))} ${tpl.token}` : tpl.token}</span>
      </span>
      <span className={d.tankLive}>
        <span className={d.liveDot} aria-hidden="true" />
        {at ? `unlocked by ${now ? dayAt(now + at.elapsedDays * DAY_MS) : "then"} · withdraw any second` : `${rateText(tpl)} · ${templateLength(tpl.days)} · ${cliffText(tpl).toLowerCase()}`}
      </span>
    </>
  );
  const side = (
    <>
      <span className={d.tankBadge}>
        <TokenIcon token={tpl.token} size={30} />
        <span>{dates ? `${day(dates.start)} → ${day(dates.end)}` : `Today → +${templateLength(tpl.days)}`}</span>
      </span>
      <Go label="Use template" />
    </>
  );

  return (
    <TemplateMorph name={morphName(tpl.id)}>
      <Link
        ref={ref}
        href={templateHref(tpl, now)}
        className={`${d.tank} ${t.hero} ${t.interactive}${auto ? ` ${t.autoplay}` : ""}`}
        style={{ "--level": `${level}%` } as CSSProperties}
        aria-label={`Use the ${tpl.name} template`}
        {...handlers}
      >
        <div className={d.tankText}>{text}</div>
        <div className={t.heroSide}>{side}</div>
        <div className={`${d.water} ${t.heroWater}`} aria-hidden="true">
          <span className={d.waveBack} />
          <span className={d.waveFront} />
          <span className={`${d.bubble} ${d.b1}`} />
          <span className={`${d.bubble} ${d.b2}`} />
          <span className={`${d.bubble} ${d.b3}`} />
        </div>
        <div className={t.inkLayer} aria-hidden="true">
          <div className={d.tankText}>{text}</div>
          <div className={`${t.heroSide} ${t.ghost}`}>{side}</div>
        </div>
        <div className={t.gauge} aria-hidden="true">
          {[0, 0.5, 1].map((f) => (
            <span key={f} style={{ bottom: `${WATER_MIN + f * (WATER_MAX - WATER_MIN)}%` }}>
              Day {Math.round(f * tpl.days)}
            </span>
          ))}
        </div>
        <PreviewChip on={auto} />
        <span className={t.glare} aria-hidden="true" />
      </Link>
    </TemplateMorph>
  );
}

/** Batch payroll: the yellow flow card, one striped pipe per person, filling as you scrub. */
function PayrollCard({ tpl, now }: { tpl: Template; now: number | null }) {
  const { ref, scrub, auto, handlers } = useScrub(1);
  const people = tpl.kind === "payroll" ? tpl.lines : 1;
  const at = scrub === null ? null : unlockedAt(tpl, scrub);

  return (
    <TemplateMorph name={morphName(tpl.id)}>
      <Link
        ref={ref}
        href={templateHref(tpl, now)}
        className={`${d.flow} ${t.flowCard} ${t.interactive}${auto ? ` ${t.autoplay}` : ""}`}
        aria-label={`Use the ${tpl.name} template`}
        {...handlers}
      >
        <div className={t.flowTop}>
          <span className={d.kickerDark}>{at ? `Day ${Math.ceil(at.elapsedDays)} of ${tpl.days}` : "Batch payroll · one signature"}</span>
          <span className={t.iconBox}>
            <TokenIcon token={tpl.token} size={22} />
          </span>
        </div>
        <span className={t.flowName}>{tpl.name}</span>
        <span className={`${d.flowBig} ah-display ${t.num}`}>
          {at ? number(at.amount * people, 2) : `${people} × ${number(Number(tpl.amount))}`}
        </span>
        <span className={d.flowUnit}>
          {at ? `${tpl.token} paid out across ${people} people` : `${tpl.token} each · ${templateLength(tpl.days)} · up to 5 people`}
        </span>
        <ul className={t.people} aria-hidden="true">
          {Array.from({ length: people }, (_, i) => {
            const fill = scrub === null ? 100 : Math.max(scrub * 100, 3);
            return (
              <li key={i} className={t.person}>
                <span className={t.personName}>Person {i + 1}</span>
                <span className={t.personTrack}>
                  <span className={t.personFill} style={{ width: `${fill}%` }}>
                    <span className={t.personHead} />
                  </span>
                </span>
                <span className={`${t.personAmt} ${t.num}`}>{number(at ? at.amount : Number(tpl.amount), 0)}</span>
              </li>
            );
          })}
        </ul>
        <Go label="Use template" dark />
        <PreviewChip on={auto} dark />
        <span className={t.glare} aria-hidden="true" />
      </Link>
    </TemplateMorph>
  );
}

/** Every other template: a pastel tile with the stream's timeline; scrubbing moves a marker along it. */
function TileCard({ tpl, now, index }: { tpl: Template; now: number | null; index: number }) {
  const { ref, scrub, auto, handlers } = useScrub(index + 2);
  const dates = now === null ? null : templateDates(tpl, now);
  const at = scrub === null ? null : unlockedAt(tpl, scrub);
  // A 30-day cliff on a 4-year stream is still drawn wide enough to see.
  const cliffShare = tpl.cliff === 0 ? 0 : Math.max((tpl.cliff / tpl.days) * 100, 6);

  return (
    <TemplateMorph name={morphName(tpl.id)}>
      <Link
        ref={ref}
        href={templateHref(tpl, now)}
        className={`${t.tile} ${t.interactive}${auto ? ` ${t.autoplay}` : ""}`}
        style={{ background: TILE[tpl.category] ?? "#f3f4f0", animationDelay: `${0.25 + index * 0.07}s` } as CSSProperties}
        aria-label={`Use the ${tpl.name} template`}
        {...handlers}
      >
        <div className={t.tileTop}>
          <span className={t.tileLabel}>{at ? `Day ${Math.ceil(at.elapsedDays)}` : tpl.category}</span>
          <span className={t.iconBox}>
            <TokenIcon token={tpl.token} size={22} />
          </span>
        </div>

        <div>
          <span className={t.tileName}>{tpl.name}</span>
          <p className={t.tileDesc}>{tpl.description}</p>
        </div>

        <div className={t.tileFigure}>
          <span className={`${t.tileValue} ah-display ${t.num}`}>
            {number(at ? at.amount : Number(tpl.amount), at && at.amount < 1000 ? 2 : 0)}
            <span className={t.tileUnit}>{at ? `of ${number(Number(tpl.amount))}` : tpl.token}</span>
          </span>
          <span className={t.tileNote}>
            {at ? (at.inCliff ? `In the cliff: nothing unlocked yet` : `unlocked by ${now ? dayAt(now + at.elapsedDays * DAY_MS) : "then"}`) : rateText(tpl)}
          </span>
          <LiveRate tpl={tpl} />
        </div>

        <div className={t.timeline}>
          <div
            className={t.track}
            role="img"
            aria-label={tpl.cliff ? `Nothing unlocks for ${tpl.cliff} days, then it streams until the end` : "Streams from the first second to the end"}
          >
            <span className={t.fill} style={{ width: `${scrub === null ? 100 : Math.max(scrub * 100, 2)}%` }}>
              <span className={t.personHead} />
            </span>
            {cliffShare > 0 && <span className={t.cliff} style={{ width: `${cliffShare}%` }} />}
          </div>
          <div className={t.ends}>
            <span>{dates ? day(dates.start) : "Today"}</span>
            <span>{dates ? day(dates.end) : `+${templateLength(tpl.days)}`}</span>
          </div>
        </div>

        <div className={t.tileFoot}>
          <span className={t.facts}>
            {templateLength(tpl.days)} · {cliffText(tpl)}
            {tpl.note && <sup>*</sup>}
          </span>
          <span className={t.arrow} aria-hidden="true">
            <span className="ah-glyph">→</span>
          </span>
        </div>
        <PreviewChip on={auto} />
        <span className={t.glare} aria-hidden="true" />
      </Link>
    </TemplateMorph>
  );
}
