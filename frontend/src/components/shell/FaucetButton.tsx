"use client";

import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import s from "./Shell.module.css";

type Phase = "idle" | "sending" | "sent" | "error";

/**
 * The navbar's test-token faucet: sends the connected wallet test USDC (tUSDCx), plus as much tUSDM, so anyone can try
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
    const t = setTimeout(() => {
      setPhase("idle");
      setMessage(null);
    }, phase === "sent" ? 6_000 : 8_000);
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
      setMessage(`${faucetAmount} tUSDCx and ${faucetAmount} tUSDM are in your wallet.`);
    } catch (e) {
      setPhase("error");
      setMessage(e instanceof Error ? e.message : String(e));
    }
  };

  const label = sending ? "Sending…" : phase === "sent" ? "Received ✓" : `Get ${faucetAmount} USDC`;

  return (
    <span className={s.faucetWrap}>
      <button
        type="button"
        className={s.faucetBtn}
        data-phase={phase}
        onClick={claim}
        disabled={sending}
        aria-busy={sending}
        title={me ? `Claim ${faucetAmount} test USDC (and ${faucetAmount} tUSDM) to try streaming` : "Connect a wallet to claim test USDC"}
      >
        <span className={s.faucetDrop} aria-hidden="true" />
        <span className={s.faucetLabel}>{label}</span>
      </button>
      {message && (
        <span className={s.faucetNote} role={phase === "error" ? "alert" : "status"} data-phase={phase}>
          {message}
        </span>
      )}
    </span>
  );
}
