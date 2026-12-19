"use client";

import { Button } from "@/components/ahead/Button";
import { ENABLED_NETWORKS, NETWORKS } from "@/lib/networks";
import { useStore } from "@/lib/store";
import { switchSteps } from "@/lib/wallet";
import s from "./Shell.module.css";

/**
 * Under the navbar, only when something needs saying: the wallet is on the other testnet, the contract isn't built,
 * or the chain can't be read. Transactions show as toasts instead (TxToasts).
 */
export function StatusBar() {
  const { network, setNetwork, wallet, walletNetwork, followed, script, chainError } = useStore();
  const lines: React.ReactNode[] = [];

  if (network === "mainnet") {
    lines.push(
      <div key="main" className={s.status} data-tone="warn" role="alert">
        <span>
          <b>Mainnet beta.</b> Streams here lock real stablecoins in a contract that hasn&apos;t had an external audit yet. Start with small amounts.
        </span>
      </div>,
    );
  }
  if (followed) {
    lines.push(
      <div key="followed" className={s.status} role="status">
        <span>
          Switched to <b>{NETWORKS[followed].label}</b> to match {wallet?.name ?? "your wallet"}.
        </span>
      </div>,
    );
  }
  // Which network the wallet is on: its UTxOs tell Preview from Preprod; CIP-30's id alone tells mainnet from "a testnet".
  const walletOnTestnet = wallet && !walletNetwork && wallet.networkId === 0;
  const mismatch = wallet && ((walletNetwork && walletNetwork !== network) || (walletOnTestnet && network === "mainnet"));
  if (wallet && mismatch) {
    const offered = walletNetwork ? ENABLED_NETWORKS.includes(walletNetwork) : false;
    const on = walletNetwork ? NETWORKS[walletNetwork].label : "a testnet";
    lines.push(
      <div key="net" className={s.status} data-tone="warn" role="alert">
        <span>
          {wallet.name} is on <b>{on}</b> but the app is on <b>{NETWORKS[network].label}</b>. The app can&apos;t change your wallet&apos;s network for you.{" "}
          {switchSteps(wallet.name, NETWORKS[network].label)}
          {offered ? " Or switch the app instead." : ""}
        </span>
        {offered && walletNetwork && (
          <Button size="small" kind="outline" onClick={() => setNetwork(walletNetwork)}>
            Use {NETWORKS[walletNetwork].label}
          </Button>
        )}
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
