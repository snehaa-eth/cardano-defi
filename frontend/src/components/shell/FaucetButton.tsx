"use client";

import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { FAUCET_TOKENS, TOKEN_INFO } from "@/lib/tokens";
import s from "./Shell.module.css";

type Phase = "idle" | "sending" | "sent" | "error";

/**
 * The navbar's test-token faucet: sends the connected wallet 500 of every test stablecoin (lib/tokens), so anyone can try
 * a stream. Shown only when the server has a faucet key. Without a wallet it opens the wallet picker first. The
 * server allows one claim per address and network every 10 minutes.
 */
export function FaucetButton() {
  const { ready, faucet, faucetAmount, me, openWallet, requestTokens, busy } = useStore();
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState<string | null>(null);

  // A result shows for a few seconds, then the button is ready again.
  useEffect(() => {
    if (phase !== "sent" && phase !== "error") return;
    const t = setTimeout(
      () => {
        setPhase("idle");
        setMessage(null);
      },
      phase === "sent" ? 6_000 : 8_000,
    );
    return () => clearTimeout(t);
  }, [phase]);

  if (!ready || !faucet) return null;

  const sending = phase === "sending" || busy === "faucet";
  const claim = async () => {
    if (!me) {
      openWallet();
      return;
    }
    setPhase("sending");
    setMessage(null);
    try {
      await requestTokens();
      setPhase("sent");
      setMessage(`${faucetAmount} each of ${FAUCET_TOKENS.map((t) => TOKEN_INFO[t].testName).join(", ")} are in your wallet.`);
    } catch (e) {
      setPhase("error");
      setMessage(e instanceof Error ? e.message : String(e));
    }
  };

  const label = sending ? "Sending…" : phase === "sent" ? "Received ✓" : `Get ${faucetAmount} test dollars`;
  // Phones: the same button, with a short label so it never collapses to an unlabeled dot.
  const short = sending ? "…" : phase === "sent" ? "✓" : `${faucetAmount}`;

  return (
    <span className={s.faucetWrap}>
      <button
        type="button"
        className={s.faucetBtn}
        data-phase={phase}
        onClick={claim}
        disabled={sending}
        aria-busy={sending}
        aria-label={label}
        title={
          me
            ? `Free test money: ${faucetAmount} of each test stablecoin (${FAUCET_TOKENS.join(", ")}), to try a stream`
            : "Connect a wallet to get test dollars"
        }
      >
        <span className={s.faucetDrop} aria-hidden="true" />
        <span className={s.faucetLabel}>{label}</span>
        <span className={s.faucetShort} aria-hidden="true">
          {short}
        </span>
      </button>
      {message && (
        <span className={s.faucetNote} role={phase === "error" ? "alert" : "status"} data-phase={phase}>
          {message}
        </span>
      )}
    </span>
  );
}
