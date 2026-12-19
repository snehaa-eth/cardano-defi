"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { TokenIcon } from "@/components/ahead/TokenIcon";
import { useStore } from "@/lib/store";
import type { StreamToken } from "@/lib/tokens";
import s from "./SentenceFill.module.css";

/** Where another page leaves a sentence for the bar to read on arrival (see dashboard/Dock). */
export const PENDING_KEY = "hf.ai.pending";

/**
 * The AI command bar: "describe the stream in a sentence". The server (/api/ai) reads the sentence into form fields and
 * returns a /create or /payroll link carrying them (lib/prefill.ts); the bar navigates there and the form fills itself.
 * It never signs, submits or opens the wallet: the user reviews the filled form and signs as usual.
 */

type Kind = "create" | "payroll";

export interface AiFill {
  source: "model" | "fallback";
  model?: string;
  kind: Kind;
  href: string;
  filled: string[];
  missing: string[];
  notes: string[];
  fallbackReason?: string;
}

interface Example {
  /** What the pill and the bar show: plain words, no raw addresses. */
  label: string;
  /** What is sent: may carry real addresses. */
  text: string;
  token: StreamToken;
}

// Two valid preview/preprod enterprise addresses with no known keys, for the examples. Streams sent there can't be
// withdrawn, so the single-stream example uses the connected wallet instead when there is one.
const SAMPLE_A = "addr_test1vrzlzg387rgt5u7kj2t7gfcppxjp3rd5j34k5kgk0pfeneqw7meq3";
const SAMPLE_B = "addr_test1vqwn6njk7k6yvpzw29ggkwqdfs3rhu5ukmcarqelcsq5unsrl2alc";

/** Kept for one navigation, so the summary survives a switch from /create to /payroll (or back). */
const KEY = "hyperfluid.ai-fill";

const todayUtc = () => new Date().toISOString().slice(0, 10);

function examplesFor(kind: Kind, me: string | null): Example[] {
  if (kind === "payroll")
    return [
      { label: "Pay two people 1,200 and 900 USDCx", text: `Payroll: ${SAMPLE_A} 1200, ${SAMPLE_B} 900 USDCx`, token: "USDCx" },
      { label: "Split 3,000 USDM between two wallets", text: `Payroll: ${SAMPLE_A} 1500, ${SAMPLE_B} 1500 USDM`, token: "USDM" },
      { label: "Me and a teammate, 2,000 DJED each", text: `Payroll: ${me ?? SAMPLE_A} 2000, ${SAMPLE_B} 2000 DJED`, token: "DJED" },
    ];
  return [
    {
      label: `Pay ${me ? "my wallet" : "a test wallet"} 3,000 USDM over 6 months, 30-day cliff`,
      text: `Pay ${me ?? SAMPLE_A} 3000 USDM over 6 months with a 30-day cliff`,
      token: "USDM",
    },
    { label: "Stream 500 DJED for 2 weeks, 'Design sprint'", text: `Stream 500 DJED for 2 weeks, "Design sprint"`, token: "DJED" },
    { label: "12-week grant of 12,000 iUSD, 7-day cliff", text: "12-week grant of 12000 iUSD with a 7-day cliff", token: "iUSD" },
  ];
}

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ----- Turning the API's "Label: value" lines into short pills -----

const num = (n: string) => (/^\d+(\.\d+)?$/.test(n) ? Number(n).toLocaleString("en-US", { maximumFractionDigits: 6 }) : n);
const dayMon = (ymd: string) =>
  new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function length(days: number): string {
  const months = Math.round(days / 30.44);
  if (days >= 56 && Math.abs(days - months * 30.44) <= 3) {
    if (months % 12 === 0) return months === 12 ? "1 year" : `${months / 12} years`;
    return months === 1 ? "1 month" : `${months} months`;
  }
  if (days % 7 === 0) return days === 7 ? "1 week" : `${days / 7} weeks`;
  return days === 1 ? "1 day" : `${days} days`;
}

/** Short pills for what was read, in the order a person says it: amount, length, cliff, then the rest. */
export function fillPills(filled: string[]): string[] {
  const kv = new Map<string, string>();
  const lines: string[] = [];
  for (const f of filled) {
    const i = f.indexOf(": ");
    if (i < 0) lines.push(f);
    else if (/^Line \d+/.test(f.slice(0, i))) {
      // "Line 1: addr_test1…abcd · 1200 USDCx" → "Line 1 · 1,200 USDCx": the address is already in the row below.
      const amount = f.slice(i + 2).split(" · ")[1];
      lines.push(`${f.slice(0, i)} · ${amount ? amount.replace(/^(\d+(?:\.\d+)?)/, (m) => num(m)) : "address"}`);
    }
    else kv.set(f.slice(0, i), f.slice(i + 2));
  }
  const out: string[] = [];
  const token = kv.get("Token")?.replace(/\s*\(.*\)$/, "").replace(/^t(?=[A-Z])/, "");
  const amount = kv.get("Amount");
  if (amount) {
    const [n, ...rest] = amount.split(" ");
    out.push(`${num(n)} ${rest.join(" ") || token || ""}`.trim());
  } else if (token) out.push(token);
  const start = kv.get("Start");
  const end = kv.get("End");
  if (start && end) {
    const days = Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000);
    if (days > 0) out.push(length(days));
    if (start !== todayUtc()) out.push(`from ${dayMon(start)}`);
  } else {
    if (start) out.push(`starts ${dayMon(start)}`);
    if (end) out.push(`ends ${dayMon(end)}`);
  }
  const cliff = kv.get("Cliff");
  if (cliff !== undefined) out.push(cliff.startsWith("0") ? "no cliff" : `${parseInt(cliff, 10)}-day cliff`);
  const name = kv.get("Name");
  if (name) out.push(`“${name}”`);
  const to = kv.get("Recipient");
  if (to) out.push(`to ${to}`);
  return [...out, ...lines];
}

const MISSING: Record<string, string> = {
  "recipient address": "Recipient",
  "recipient addresses": "Recipients",
  "end date or duration": "End date",
  amount: "Amount",
  token: "Token",
};
const missingLabel = (m: string) => MISSING[m] ?? m.charAt(0).toUpperCase() + m.slice(1);
const missingShort = (m: string) => (MISSING[m] ?? m).toLowerCase();

const Wave = () => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path d="M2 8c2.2-2.4 4.4-2.4 6.6 0s4.4 2.4 6.6 0 2.8-1.6 2.8-1.6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <path d="M2 13c2.2-2.4 4.4-2.4 6.6 0s4.4 2.4 6.6 0 2.8-1.6 2.8-1.6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity="0.55" />
  </svg>
);

type Phase = "idle" | "thinking" | "filled" | "error";

export function SentenceFill({ kind, onFill }: { kind: Kind; onFill?: (fill: AiFill) => void }) {
  const router = useRouter();
  const { me } = useStore();
  const [text, setText] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [fill, setFill] = useState<AiFill | null>(null);
  const [asked, setAsked] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const [flash, setFlash] = useState(false);
  const [focused, setFocused] = useState(false);
  const [ph, setPh] = useState("");
  // Read on the client only, so the server and the first client render agree.
  const [reduce, setReduce] = useState(false);
  useEffect(() => setReduce(reducedMotion()), []);
  const inputRef = useRef<HTMLInputElement>(null);
  const typingRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const collapseRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onFillRef = useRef(onFill);
  useEffect(() => {
    onFillRef.current = onFill;
  }, [onFill]);

  const examples = examplesFor(kind, me);
  const busy = phase === "thinking";
  const fallbackPh = kind === "payroll" ? "Payroll: two people, 1,200 and 900 USDCx" : "Pay my wallet 3,000 USDM over 6 months";

  // Show the pills, then fold them into the one-line receipt.
  const showFilled = useCallback((f: AiFill, sentence: string) => {
    setFill(f);
    setAsked(sentence);
    setPhase("filled");
    setCollapsed(false);
    if (!reducedMotion()) {
      setFlash(true);
      setTimeout(() => setFlash(false), 420);
    }
    if (collapseRef.current) clearTimeout(collapseRef.current);
    collapseRef.current = setTimeout(() => setCollapsed(true), 5000);
  }, []);

  useEffect(
    () => () => {
      if (collapseRef.current) clearTimeout(collapseRef.current);
      if (typingRef.current) clearTimeout(typingRef.current);
    },
    [],
  );

  // Pick up the summary left by a fill that switched pages.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(KEY);
      if (!raw) return;
      sessionStorage.removeItem(KEY);
      const saved = JSON.parse(raw) as { text: string; fill: AiFill };
      if (saved.fill.kind === kind) {
        setText(saved.text);
        showFilled(saved.fill, saved.text);
        onFillRef.current?.(saved.fill);
      }
    } catch {
      /* storage off or stale: no summary */
    }
  }, [kind, showFilled]);

  // Idle: the placeholder types out the page's examples, one after another. Stops once the bar is focused or has text.
  const labels = examples.map((e) => e.label).join("\n");
  const animatePh = !focused && !text && phase !== "thinking";
  useEffect(() => {
    if (!animatePh || reduce) {
      setPh("");
      return;
    }
    const list = labels.split("\n");
    let ex = 0;
    let ch = 0;
    let t: ReturnType<typeof setTimeout>;
    const tick = () => {
      const target = list[ex];
      ch += 1;
      setPh(target.slice(0, ch));
      if (ch >= target.length) {
        t = setTimeout(() => {
          ex = (ex + 1) % list.length;
          ch = 0;
          tick();
        }, 3000);
      } else t = setTimeout(tick, 40);
    };
    t = setTimeout(tick, 600);
    return () => clearTimeout(t);
  }, [animatePh, labels, reduce]);

  async function run(sentence: string, shown = sentence) {
    const t = sentence.trim();
    if (!t || busy) return;
    setPhase("thinking");
    setFill(null);
    setCollapsed(false);
    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: t, kind, today: todayUtc() }),
      });
      const data = (await res.json().catch(() => null)) as (AiFill & { error?: string }) | null;
      // Nothing usable read: an error, and the form stays as it is.
      if (!res.ok || !data || data.error || !data.filled.length) {
        setPhase("error");
        return;
      }
      if (data.kind !== kind) {
        try {
          sessionStorage.setItem(KEY, JSON.stringify({ text: shown, fill: data }));
        } catch {
          /* the next page just won't show the summary */
        }
      } else {
        showFilled(data, shown);
      }
      // Fills the form through the query string; the form re-reads it on every change. Nothing is signed here.
      router.push(data.href, { scroll: false });
      if (data.kind === kind) onFillRef.current?.(data);
    } catch {
      setPhase("error");
    }
  }

  // An example types itself into the bar, then is sent. The bar shows the plain words; the real sentence is sent.
  function pickExample(ex: Example) {
    if (busy) return;
    if (typingRef.current) clearTimeout(typingRef.current);
    setPhase("idle");
    if (reducedMotion()) {
      setText(ex.label);
      void run(ex.text, ex.label);
      return;
    }
    let i = 0;
    const step = () => {
      i += 2;
      setText(ex.label.slice(0, i));
      if (i < ex.label.length) typingRef.current = setTimeout(step, 16);
      else typingRef.current = setTimeout(() => void run(ex.text, ex.label), 160);
    };
    step();
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    // If the bar still shows an example's words, send its real sentence.
    const ex = examples.find((x) => x.label === text.trim());
    void run(ex ? ex.text : text, text.trim());
  };

  // A sentence typed elsewhere (the dashboard's "Describe a stream…" field) waits in sessionStorage: run it once here.
  const pendingRan = useRef(false);
  useEffect(() => {
    if (pendingRan.current) return;
    pendingRan.current = true;
    try {
      const pending = sessionStorage.getItem(PENDING_KEY);
      if (!pending) return;
      sessionStorage.removeItem(PENDING_KEY);
      setText(pending);
      void run(pending, pending);
    } catch {
      /* storage off: nothing waiting */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const edit = () => {
    if (collapseRef.current) clearTimeout(collapseRef.current);
    setCollapsed(false);
    setPhase("idle");
    setFill(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const pills = fill ? fillPills(fill.filled) : [];
  const showReceipt = phase === "filled" && fill && collapsed;
  const barCls = [
    s.bar,
    text.trim() && phase !== "error" && s.typing,
    phase === "thinking" && s.thinking,
    phase === "error" && s.error,
    flash && s.flash,
  ]
    .filter(Boolean)
    .join(" ");
  const errorExample = kind === "payroll" ? "Payroll: X 1200, Y 900 USDCx" : "Pay X 500 USDM over 2 weeks";

  return (
    <section className={s.wrap} aria-label="Describe it in a sentence">
      <span className={s.kicker}>
        <span className={s.star} aria-hidden="true">
          ✦
        </span>
        Describe it · we fill the form, you review
      </span>

      {showReceipt ? (
        <div className={s.receipt} role="status">
          <span className={s.receiptText} title={asked}>
            <span className={s.star} aria-hidden="true">
              ✦{" "}
            </span>
            Filled<span className={s.receiptFrom}> from <strong>“{asked}”</strong></span> · {fill.filled.length} field{fill.filled.length === 1 ? "" : "s"}
            {fill.missing.length > 0 && (
              <>
                {" · "}
                <span className={s.receiptMissing}>missing: {fill.missing.map(missingShort).join(", ")}</span>
              </>
            )}
          </span>
          <button type="button" className={s.edit} onClick={edit}>
            Edit
          </button>
        </div>
      ) : (
        <form onSubmit={submit}>
          <div className={barCls}>
            <span className={s.glyph} aria-hidden="true">
              <Wave />
            </span>
            <input
              ref={inputRef}
              className={s.input}
              value={text}
              onChange={(e) => {
                if (typingRef.current) clearTimeout(typingRef.current);
                setText(e.target.value);
                if (phase === "error" || phase === "filled") setPhase("idle");
              }}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              maxLength={500}
              placeholder={ph || (animatePh && !reduce ? "" : fallbackPh)}
              aria-label="Describe the stream in a sentence"
              aria-invalid={phase === "error" || undefined}
              aria-describedby={phase === "error" ? "ai-fill-error" : undefined}
              readOnly={busy}
              enterKeyHint="go"
              autoComplete="off"
            />
            <button type="submit" className={s.go} disabled={busy || !text.trim()} aria-busy={busy || undefined}>
              <span className={s.stub} aria-hidden="true">
                {busy ? <span className={s.spinner} /> : "→"}
              </span>
              <span className={s.goLabel}>{busy ? "Reading…" : "Fill form"}</span>
            </button>
            {busy && <span className={s.stripe} aria-hidden="true" />}
          </div>
        </form>
      )}

      {phase === "error" && (
        <p id="ai-fill-error" className={s.errorLine} role="alert">
          <span className={s.errorDot} aria-hidden="true" />
          Couldn&apos;t read that — try &lsquo;{errorExample}&rsquo;
        </p>
      )}

      {phase === "filled" && fill && !collapsed && (
        <ul className={s.pills} role="status" aria-label="Read from your sentence">
          {pills.map((p, i) => (
            <li key={`f${i}`} className={s.pill} style={{ "--i": i } as CSSProperties}>
              <span className={s.tick} aria-hidden="true">
                ✓
              </span>
              {p}
            </li>
          ))}
          {fill.missing.map((m, i) => (
            <li key={`m${i}`} className={`${s.pill} ${s.pillMissing}`} style={{ "--i": pills.length + i } as CSSProperties}>
              {missingLabel(m)}?
            </li>
          ))}
        </ul>
      )}

      {phase === "filled" && fill && (fill.notes.length > 0 || (fill.source === "fallback" && fill.fallbackReason)) && (
        <div className={s.notes}>
          {fill.notes.map((n) => (
            <span key={n}>{n}</span>
          ))}
          {fill.source === "fallback" && fill.fallbackReason && <span>{fill.fallbackReason}</span>}
        </div>
      )}

      {!(phase === "filled" && fill) && (
        <div className={s.examples} aria-label="Examples">
          {examples.map((ex) => (
            <button key={ex.label} type="button" className={s.example} disabled={busy} onClick={() => pickExample(ex)}>
              <TokenIcon token={ex.token} size={16} />
              {ex.label}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
