"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import k from "./Dock.module.css";
import { PENDING_KEY } from "@/components/ai/SentenceFill";

const ACTIONS = [
  { href: "/create", label: "New stream", glyph: "+" },
  { href: "/payroll", label: "Payroll", glyph: "≡" },
  { href: "/claim", label: "Claim", glyph: "↓" },
  { href: "/templates", label: "Templates", glyph: "◇" },
] as const;

/**
 * Quick actions: the four places a session usually goes next, and a compact "describe a stream" field that opens
 * /create, where the AI bar picks the sentence up (sessionStorage, PENDING_KEY) and fills the form from it.
 */
export function Dock() {
  const router = useRouter();
  const [text, setText] = useState("");
  const go = (e: FormEvent) => {
    e.preventDefault();
    const sentence = text.trim().slice(0, 500);
    if (sentence) {
      try {
        sessionStorage.setItem(PENDING_KEY, sentence);
      } catch {
        /* storage off: the bar just opens empty */
      }
    }
    router.push("/create");
  };
  return (
    <nav className={k.dock} aria-label="Quick actions">
      <form className={k.ask} onSubmit={go} role="search">
        <span className={k.spark} aria-hidden="true">
          ✦
        </span>
        <input
          className={k.input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Describe a stream…"
          aria-label="Describe a stream, then press Enter to open the form"
          enterKeyHint="go"
        />
        <kbd className={k.kbd} aria-hidden="true">
          ↵
        </kbd>
      </form>
      <ul className={k.pills}>
        {ACTIONS.map((a, i) => (
          <li key={a.href}>
            <Link href={a.href} className={`${k.pill} ${i === 0 ? k.primary : ""}`}>
              <span className={k.glyph} aria-hidden="true">
                {a.glyph}
              </span>
              {a.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
