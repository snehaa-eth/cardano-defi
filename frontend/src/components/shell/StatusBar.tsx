"use client";

import { Button } from "@/components/ahead/Button";
import { NETWORKS } from "@/lib/networks";
import { useStore } from "@/lib/store";
import s from "./Shell.module.css";

/**
 * Under the navbar, only when something needs saying: the wallet is on the other testnet, the contract isn't built,
 * or the chain can't be read. Transactions show as toasts instead (TxToasts).
 */
export function StatusBar() {
  const { network, setNetwork, wallet, walletNetwork, script, chainError } = useStore();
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
  if (lines.length === 0) return null;
  return <div className={s.statusBar}>{lines}</div>;
}
