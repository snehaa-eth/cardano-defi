"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Button } from "@/components/ahead/Button";
import h from "@/components/dashboard/Hero.module.css";
import { Water } from "@/components/motion/Water";
import type { Member, RequestRecord, RequestState } from "@/lib/teams";
import s from "./Team.module.css";

/** `Sat 19 Dec, 15:10`, in the reader's own time. Every team date uses this one clock. */
export const when = (ms: number) => new Date(ms).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const day = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export const STATE: Record<RequestState, string> = { open: "Waiting", ready: "Ready to send", done: "Done", expired: "Expired", outdated: "Out of date", declined: "Declined", closed: "Cancelled" };

const TINTS = ["#9ec5f8", "#ff9dbd", "#8fdc9c", "#ffb1a6", "#f2d51f"];

export function Face({ name, i, request, keyHash }: { name: string; i: number; request?: RequestRecord; keyHash?: string }) {
  const yes = keyHash !== undefined && request?.signed.includes(keyHash);
  const no = keyHash !== undefined && request?.declined.includes(keyHash);
  return (
    <span className={s.face} style={{ "--tint": TINTS[i % TINTS.length] } as CSSProperties} title={name} aria-hidden="true">
      {name[0]!.toUpperCase()}
      {yes && <span className={s.mark}>✓</span>}
      {no && (
        <span className={s.mark} data-no="">
          ✕
        </span>
      )}
    </span>
  );
}

/** A team at a glance: overlapping initials, the first few and how many more. */
export function Faces({ members, request, size, max = 5 }: { members: Member[]; request?: RequestRecord; size?: number; max?: number }) {
  return (
    <span className={s.faces} data-answers={request ? "" : undefined} style={size ? ({ "--face": `${size}px` } as CSSProperties) : undefined}>
      {members.slice(0, max).map((m, i) => (
        <Face key={m.keyHash} name={m.name} i={i} request={request} keyHash={m.keyHash} />
      ))}
      {members.length > max && <span className={`${s.face} ${s.more}`}>+{members.length - max}</span>}
      <span className="ah-sr">{members.map((m) => m.name).join(", ")}</span>
    </span>
  );
}

/** Who has approved, by name. */
export function People({ members, request, myKey }: { members: Member[]; request: RequestRecord; myKey: string | null }) {
  return (
    <div className={s.people} style={{ "--face": "36px" } as CSSProperties}>
      {members.map((m, i) => (
        <span key={m.keyHash} className={s.person}>
          <Face name={m.name} i={i} request={request} keyHash={m.keyHash} />
          {m.keyHash === myKey ? "You" : m.name}
          <span className="ah-sr">{request.signed.includes(m.keyHash) ? "approved" : request.declined.includes(m.keyHash) ? "declined" : "hasn't answered"}</span>
        </span>
      ))}
    </div>
  );
}

const levelOf = (share: number) => 14 + Math.min(1, Math.max(0, share)) * 26;

/** The dashboard's tank, for a team: one fact, the water saying how much of it. */
export function TeamTank({ kicker, tone, level, compact, action, children }: { kicker?: ReactNode; tone?: "pink" | "mint" | "salmon"; /** 0 to 1; no water without it. */ level?: number; compact?: boolean; action?: ReactNode; children: ReactNode }) {
  const pct = compact ? 10 + Math.min(1, level ?? 0) * 12 : levelOf(level ?? 0);
  return (
    <section className={`${h.tank} ${h.personal} ${compact ? s.compact : ""} ${compact && level !== undefined ? s.wet : ""} ${tone ? s[tone] : ""}`} style={{ "--level": `${pct}%` } as CSSProperties}>
      <div className={h.text}>
        {kicker && (
          <span className={h.kicker} data-k="">
            {kicker}
          </span>
        )}
        {children}
      </div>
      {level !== undefined && <Water level={pct} />}
      {action && <div className={h.surface}>{action}</div>}
    </section>
  );
}

/** Send a link to someone: the phone's share sheet where there is one, the clipboard otherwise. */
export function ShareButton({ path, text, label = "Copy link", className, kind }: { path: string; text: string; label?: string; className?: string; kind?: "ticket" | "outline" }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const go = async () => {
    const url = window.location.origin + path;
    if (typeof navigator.share === "function" && window.matchMedia("(pointer: coarse)").matches) return void navigator.share({ text, url }).catch(() => undefined);
    await navigator.clipboard.writeText(url);
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 2000);
  };
  return (
    <Button className={className} kind={kind} onClick={() => void go()}>
      <span aria-live="polite">{copied ? "Copied ✓" : label}</span>
    </Button>
  );
}

export const Problem = ({ children }: { children: ReactNode }) => (
  <p className={s.error} role="alert">
    {children}
  </p>
);

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className={s.field}>
    <span>{label}</span>
    {children}
  </label>
);
