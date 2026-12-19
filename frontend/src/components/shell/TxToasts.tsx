"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CopyButton } from "@/components/ahead/CopyButton";
import { shortHash } from "@/lib/format";
import { NETWORKS, txUrl } from "@/lib/networks";
import { type Message, onMessage } from "@/lib/notify";
import { type LastTx, useStore } from "@/lib/store";
import s from "./TxToasts.module.css";

/** How long a confirmed toast stays before it leaves by itself. Pending and unconfirmed ones wait to be closed. */
const CONFIRMED_MS = 9_000;
/** The most toasts on screen; older ones give way. */
const MAX = 4;

type Toast = LastTx & { leaving?: boolean };

const TEXT: Record<LastTx["state"], { title: string; note: string }> = {
  pending: { title: "Sent", note: "Confirming. This usually takes under a minute." },
  confirmed: { title: "Confirmed", note: "All done." },
  timeout: { title: "Not confirmed yet", note: "It may still go through. Check the explorer link." },
};

/**
 * Bottom-right toasts for every transaction the app signs (create, batch, withdraw, cancel, pause, resume, faucet):
 * one per hash, updated as it goes from submitted to confirmed, each with its explorer link and a copy button.
 * Fed by the store's lastTx, so any new transaction path shows up here without wiring.
 */
export function TxToasts() {
  return <TxToastStack lastTx={useStore().lastTx} />;
}

/** The stack itself, fed one transaction update at a time. */
export function TxToastStack({ lastTx }: { lastTx: LastTx | null }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [messages, setMessages] = useState<(Message & { leaving?: boolean })[]>([]);

  // Errors and notes from anywhere in the app (notify()), in the same corner. Errors wait to be closed; notes leave.
  useEffect(
    () =>
      onMessage((m) => {
        setMessages((ms) => [...ms, m].slice(-MAX));
        if (m.kind !== "error") setTimeout(() => dismiss(m.id), CONFIRMED_MS);
      }),
    [],
  );
  const dismiss = (id: number) => {
    setMessages((ms) => ms.map((m) => (m.id === id ? { ...m, leaving: true } : m)));
    setTimeout(() => setMessages((ms) => ms.filter((m) => m.id !== id)), 260);
  };
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const close = (hash: string) => {
    setToasts((ts) => ts.map((t) => (t.hash === hash ? { ...t, leaving: true } : t)));
    setTimeout(() => setToasts((ts) => ts.filter((t) => t.hash !== hash)), 260);
  };

  useEffect(() => {
    if (!lastTx) return;
    setToasts((ts) => {
      const rest = ts.filter((t) => t.hash !== lastTx.hash);
      return [...rest, { ...lastTx }].slice(-MAX);
    });
    const old = timers.current.get(lastTx.hash);
    if (old) clearTimeout(old);
    if (lastTx.state === "confirmed")
      timers.current.set(
        lastTx.hash,
        setTimeout(() => close(lastTx.hash), CONFIRMED_MS),
      );
  }, [lastTx]);

  useEffect(() => {
    const all = timers.current;
    return () => all.forEach(clearTimeout);
  }, []);

  // Into <body>, so no transformed or clipped ancestor can move the fixed corner.
  if ((toasts.length === 0 && messages.length === 0) || typeof document === "undefined") return null;
  return createPortal(
    <div className={s.stack} role="region" aria-label="Notifications">
      {messages.map((m) => (
        <div
          key={`m${m.id}`}
          className={s.toast}
          data-state={m.kind === "error" ? "error" : m.kind === "success" ? "confirmed" : "info"}
          data-leaving={m.leaving || undefined}
          role={m.kind === "error" ? "alert" : "status"}
          aria-live={m.kind === "error" ? "assertive" : "polite"}
        >
          <span className={s.badge} aria-hidden="true">
            {m.kind === "error" ? "!" : m.kind === "success" ? "✓" : "i"}
          </span>
          <div className={s.body}>
            <div className={s.title}>{m.title ?? (m.kind === "error" ? "Something went wrong" : m.kind === "success" ? "Done" : "Note")}</div>
            <div className={s.note}>{m.text}</div>
          </div>
          <button type="button" className={s.close} onClick={() => dismiss(m.id)} aria-label="Dismiss">
            ×
          </button>
        </div>
      ))}
      {toasts.map((t) => {
        const text = TEXT[t.state];
        return (
          <div key={t.hash} className={s.toast} data-state={t.state} data-leaving={t.leaving || undefined} role="status" aria-live="polite">
            <span className={s.badge} aria-hidden="true">
              {t.state === "pending" ? <span className={s.spinner} /> : t.state === "confirmed" ? "✓" : "!"}
            </span>
            <div className={s.body}>
              <div className={s.title}>
                {t.label} · {text.title}
              </div>
              <div className={s.note}>{text.note}</div>
              <div className={s.links}>
                <a className={s.link} href={txUrl(t.network, t.hash)} target="_blank" rel="noreferrer" title={t.hash}>
                  {shortHash(t.hash)} on {NETWORKS[t.network].label} ↗
                </a>
                <CopyButton value={t.hash} label="Copy transaction hash" />
              </div>
            </div>
            <button type="button" className={s.close} onClick={() => close(t.hash)} aria-label="Dismiss">
              ×
            </button>
            {t.state === "confirmed" && <span className={s.timer} style={{ animationDuration: `${CONFIRMED_MS}ms` }} aria-hidden="true" />}
          </div>
        );
      })}
    </div>,
    document.body,
  );
}
