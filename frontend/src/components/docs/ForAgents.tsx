"use client";

import { useEffect, useState } from "react";
import s from "./Docs.module.css";

/** Where an agent reads the docs. The deployed address, since an agent can't open this page's localhost. */
const FULL = "https://hyperfluid-app.vercel.app/llms-full.txt";
const PROMPT = `Read ${FULL} and help me add Hyperfluid payment streams on Cardano to my app. Follow its rules and start on the Preview network.`;

/** The docs for an AI agent: copy them whole, or open an assistant that reads them. Built by scripts/build-llms.mjs. */
export function ForAgents() {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const t = setTimeout(() => setState("idle"), 2400);
    return () => clearTimeout(t);
  }, [state]);

  const copy = async () => {
    try {
      const res = await fetch("/llms-full.txt");
      if (!res.ok) throw new Error(String(res.status));
      await navigator.clipboard.writeText(await res.text());
      setState("copied");
    } catch {
      setState("failed");
    }
  };

  return (
    <div className={s.agents}>
      <div className={s.agentsText}>
        <b>Building with an AI agent?</b>
        <span>Give it the whole guide in one file: the API, examples and the rules that keep payments safe.</span>
      </div>
      <div className={s.agentsActions}>
        <button type="button" className={s.headLinkPrimary} onClick={() => void copy()}>
          {state === "copied" ? "Copied ✓" : state === "failed" ? "Couldn't copy: open llms-full.txt" : "Copy docs for AI"}
        </button>
        <a className={s.headLink} href={`https://claude.ai/new?q=${encodeURIComponent(PROMPT)}`} target="_blank" rel="noreferrer">
          Open in Claude ↗
        </a>
        <a className={s.headLink} href={`https://chatgpt.com/?q=${encodeURIComponent(PROMPT)}`} target="_blank" rel="noreferrer">
          Open in ChatGPT ↗
        </a>
        <a className={s.agentsRaw} href="/llms-full.txt" target="_blank" rel="noreferrer">
          llms-full.txt
        </a>
      </div>
      <span className={s.srOnly} role="status">
        {state === "copied" ? "Docs copied" : state === "failed" ? "Couldn't copy the docs" : ""}
      </span>
    </div>
  );
}
