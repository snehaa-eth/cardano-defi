"use client";

import { useEffect, useState } from "react";
import type { Stream } from "@/lib/stream";
import { createFacts, fallbackExplain } from "./explainFacts";
import s from "./Explain.module.css";

/** How long the review waits for the model before showing the deterministic summary. */
const TIMEOUT_MS = 4_000;

type Answer = { source: "model" | "fallback"; text: string };

/**
 * "Explain before you sign": two or three plain sentences about the stream in the review modal. The numbers are this
 * browser's (createFacts → lib/stream), fixed when the review opens; /api/ai/explain only words them, and anything
 * slow, failing or off-script becomes the deterministic summary. Purely informational: signing never waits on it.
 */
export function ExplainStream({ stream }: { stream: Stream }) {
  // The terms as the review opened: the preview's start is "now" and would otherwise move every render.
  const [facts] = useState(() => createFacts(stream));
  const [answer, setAnswer] = useState<Answer | null>(null);

  useEffect(() => {
    const ctl = new AbortController();
    let settled = false;
    const settle = (a: Answer) => {
      if (settled) return;
      settled = true;
      setAnswer(a);
    };
    const fallback = () => settle({ source: "fallback", text: fallbackExplain(facts) });
    const timer = setTimeout(() => {
      fallback();
      ctl.abort();
    }, TIMEOUT_MS);
    fetch("/api/ai/explain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ facts }),
      signal: ctl.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { source?: string; text?: unknown } | null) => {
        if (body && typeof body.text === "string" && body.text.trim()) settle({ source: body.source === "model" ? "model" : "fallback", text: body.text });
        else fallback();
      })
      .catch(fallback)
      .finally(() => clearTimeout(timer));
    return () => {
      settled = true;
      clearTimeout(timer);
      ctl.abort();
    };
  }, [facts]);

  return (
    <section className={s.box} aria-live="polite" aria-busy={answer === null || undefined}>
      <span className={s.label}>
        {answer?.source === "model" ? (
          <>
            <span className={s.spark} aria-hidden="true">✦</span> Explained by Claude
          </>
        ) : answer ? (
          "Summary"
        ) : (
          <>
            <span className={s.spark} aria-hidden="true">✦</span> Explaining…
          </>
        )}
      </span>
      {answer ? (
        <p className={s.text}>{answer.text}</p>
      ) : (
        <div className={s.lines} aria-hidden="true">
          <span className={s.line} />
          <span className={s.line} />
          <span className={s.line} />
        </div>
      )}
    </section>
  );
}
