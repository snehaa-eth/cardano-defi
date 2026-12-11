"use client";

import { Button } from "@/components/ahead/Button";
import { shortHash } from "@/lib/format";
import { NETWORKS, txUrl } from "@/lib/networks";
import { useStore } from "@/lib/store";
import s from "./Shell.module.css";

/**
 * Under the navbar, only when something needs saying: the wallet is on the other testnet, the contract isn't built,
 * the chain can't be read, or a transaction is on its way (with its explorer link).
 */
export function StatusBar() {
  const { network, setNetwork, wallet, walletNetwork, script, chainError, lastTx, dismissTx } = useStore();
  const lines: React.ReactNode[] = [];

  if (wallet && walletNetwork && walletNetwork !== network) {
    lines.push(
      <div key="net" className={s.status} data-tone="warn" role="alert">
        <span>
          {wallet.name} is on <b>{NETWORKS[walletNetwork].label}</b>; the app is on <b>{NETWORKS[network].label}</b>. Signing needs both on the
          same testnet.
        </span>
        <Button size="small" kind="outline" onClick={() => setNetwork(walletNetwork)}>
          Use {NETWORKS[walletNetwork].label}
        </Button>
      </div>,
    );
  }
  if (script === null) {
    lines.push(
      <div key="bp" className={s.status} data-tone="warn" role="alert">
        <span>
          The stream contract isn&apos;t built: <code>blueprint/plutus.json</code> is missing. Run <code>just build</code> at the repo root.
        </span>
      </div>,
    );
  }
  if (chainError) {
    lines.push(
      <div key="chain" className={s.status} data-tone="warn" role="alert">
        <span>{chainError}</span>
      </div>,
    );
  }
  if (lastTx) {
    const what =
      lastTx.state === "pending" ? "submitted, waiting for a block…" : lastTx.state === "confirmed" ? "confirmed on chain." : "not seen on chain yet. It may still land.";
    lines.push(
      <div key="tx" className={s.status} data-tone={lastTx.state === "confirmed" ? "ok" : "info"} role="status">
        <span>
          {lastTx.label} · {what}{" "}
          <a href={txUrl(lastTx.network, lastTx.hash)} target="_blank" rel="noreferrer">
            {shortHash(lastTx.hash)} on {NETWORKS[lastTx.network].label} ↗
          </a>
        </span>
        {lastTx.state !== "pending" && (
          <button type="button" className={s.statusClose} onClick={dismissTx} aria-label="Dismiss">
            ×
          </button>
        )}
      </div>,
    );
  }
  if (lines.length === 0) return null;
  return <div className={s.statusBar}>{lines}</div>;
}
