"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ahead/Button";
import { CopyButton } from "@/components/ahead/CopyButton";
import { TokenIcon } from "@/components/ahead/TokenIcon";
import { amt, shortAddress } from "@/lib/format";
import { addressUrl, NETWORKS } from "@/lib/networks";
import { useStore } from "@/lib/store";
import { ADA_SIGN, TOKEN_INFO, tokensOn } from "@/lib/tokens";
import { detectWallets, KNOWN_WALLETS, type DetectedWallet } from "@/lib/wallet";
import { Modal, modalStyles as s } from "./Modal";

/**
 * The CIP-30 connect modal, through MeshJS. Disconnected: the five named wallets (with the extension's icon when it's
 * installed, an install link when not) and any other CIP-30 wallet found in this browser. Connected: the account,
 * which testnet it is on, its balances re-read on open, test tokens, and Disconnect.
 */
export function WalletModal() {
  const { walletOpen, closeWallet, me, wallet, walletNetwork, network, balances, connect, connecting, walletError, disconnect, refreshBalances, faucet, requestTokens, busy } =
    useStore();
  const [found, setFound] = useState<DetectedWallet[] | null>(null);
  const [faucetError, setFaucetError] = useState<string | null>(null);

  useEffect(() => {
    if (!walletOpen) return;
    setFaucetError(null);
    if (wallet) {
      void refreshBalances();
      return;
    }
    let live = true;
    detectWallets().then(
      (w) => live && setFound(w),
      () => live && setFound([]),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletOpen, Boolean(wallet)]);

  if (!walletOpen) return null;

  if (me && wallet) {
    const on = walletNetwork ? NETWORKS[walletNetwork].label : "Unknown until it holds funds";
    const empty = balances.ADA === 0n;
    return (
      <Modal label={`Wallet · ${NETWORKS[network].label}`} title="Your wallet" onClose={closeWallet}>
        <div className={s.account}>
          <div className={s.accountHead}>
            {wallet.icon && <img src={wallet.icon} alt="" />}
            <span className={s.accountLabel}>{wallet.name} · connected</span>
          </div>
          <span className={s.accountAddr}>
            {shortAddress(me)} <CopyButton value={me} label="Copy address" />
          </span>
          <span className={s.accountLabel}>Test ada · {on}</span>
          <span className={`${s.accountBig} ${s.accountAda} ah-display`}>
            <TokenIcon token="ADA" size={28} label="ada" />
            {ADA_SIGN} {amt(balances.ADA, "headline")}
          </span>
          <dl className={s.accountTokens}>
            {tokensOn(network).map((t) => (
              <div key={t}>
                <dt className={s.accountLabel}>
                  <TokenIcon token={t} size={16} />
                  {TOKEN_INFO[t].testName}
                  {TOKEN_INFO[t].issuer && ` · ${TOKEN_INFO[t].issuer}`}
                </dt>
                <dd>{amt(balances[t], "headline")}</dd>
              </div>
            ))}
          </dl>
        </div>
        {empty && network !== "mainnet" && (
          <p className={s.note}>
            No test ada yet. Get free test ada for {NETWORKS[network].label} from the{" "}
            <a href={NETWORKS[network].faucet} target="_blank" rel="noreferrer">
              Cardano faucet ↗
            </a>
            , then reopen this. You need a little ada for network fees.
          </p>
        )}
        <p className={s.note}>
          <a href={addressUrl(network, me)} target="_blank" rel="noreferrer">
            View on {NETWORKS[network].label} explorer ↗
          </a>
        </p>
        {walletError && <p className={s.error} role="alert">{walletError}</p>}
        {faucetError && <p className={s.error} role="alert">{faucetError}</p>}
        <div className={s.actions}>
          {faucet && (
            <Button
              kind="outline"
              size="small"
              busy={busy === "faucet"}
              disabled={busy !== null}
              onClick={() => {
                setFaucetError(null);
                requestTokens().catch((e: unknown) => setFaucetError(e instanceof Error ? e.message : String(e)));
              }}
            >
              {busy === "faucet" ? "Sending…" : "Get test dollars"}
            </Button>
          )}
          <Button kind="outline" size="small" onClick={disconnect}>
            Disconnect
          </Button>
          <Button size="small" onClick={closeWallet}>
            Done
          </Button>
        </div>
      </Modal>
    );
  }

  const installed = found ?? [];
  const named = KNOWN_WALLETS.map((k) => ({ ...k, ext: installed.find((w) => (k.ids as readonly string[]).includes(w.id)) }));
  const others = installed.filter((w) => !KNOWN_WALLETS.some((k) => (k.ids as readonly string[]).includes(w.id)));

  const row = (key: string, name: string, ext: DetectedWallet | undefined, url?: string) =>
    ext ? (
      <li key={key}>
        <button
          type="button"
          className={s.walletBtn}
          aria-busy={connecting === ext.id || undefined}
          disabled={connecting !== null && connecting !== ext.id}
          onClick={() => void connect(ext.id)}
        >
          {ext.icon ? <img className={s.walletIcon} src={ext.icon} alt="" /> : <span className={s.walletMark} aria-hidden="true">{name[0]}</span>}
          <span className={s.walletName}>{name}</span>
          <span className="ah-label">{connecting === ext.id ? "Waiting for your wallet…" : "Installed"}</span>
        </button>
      </li>
    ) : (
      <li key={key} className={s.walletRow}>
        <span className={s.walletMark} aria-hidden="true">
          {name[0]}
        </span>
        <span className={s.walletName}>{name}</span>
        {url ? (
          <a className={s.install} href={url} target="_blank" rel="noreferrer">
            Install ↗
          </a>
        ) : (
          <span className="ah-label">Not installed</span>
        )}
      </li>
    );

  return (
    <Modal label={`Wallet · ${NETWORKS[network].label}`} title="Connect a wallet" onClose={closeWallet}>
      {found === null ? (
        <p className={s.note}>Looking for wallets…</p>
      ) : (
        <ul className={s.wallets}>
          {named.map((n) => row(n.name, n.name, n.ext, n.url))}
          {others.map((w) => row(w.id, w.name, w))}
        </ul>
      )}
      {walletError && <p className={s.error} role="alert">{walletError}</p>}
      <p className={s.note}>
        Use a test network in your wallet (Preview or Preprod). The app switches to match it.
      </p>
    </Modal>
  );
}
