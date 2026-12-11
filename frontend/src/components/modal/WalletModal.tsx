"use client";

import { CopyButton } from "@/components/ahead/CopyButton";
import { Button } from "@/components/ahead/Button";
import { amt, shortAddress } from "@/lib/format";
import { WALLETS } from "@/lib/mock";
import { useStore } from "@/lib/store";
import { Modal, modalStyles as s } from "./Modal";

/**
 * The CIP-30 connect modal. Disconnected: the wallet list (Eternl, Lace, Nami, Flint, Typhon), with the ones not
 * detected drawn owed. Connected: the account (address, network, tUSDM balance) and Disconnect. Mock: no extension
 * is asked; choosing a detected wallet connects the demo address.
 */
export function WalletModal() {
  const { walletOpen, closeWallet, me, wallet, balances, connect, disconnect, reset } = useStore();
  if (!walletOpen) return null;
  const current = WALLETS.find((w) => w.key === wallet);

  if (me && current) {
    return (
      <Modal label="CIP-30 · Preprod" title="Your wallet" onClose={closeWallet}>
        <div className={s.account}>
          <span className={s.accountLabel}>{current.name} · connected</span>
          <span className={s.accountAddr}>
            {shortAddress(me)} <CopyButton value={me} label="Copy address" />
          </span>
          <span className={s.accountLabel}>tUSDM balance</span>
          <span className={`${s.accountBig} ah-display`}>{amt(balances.USDM, "headline")}</span>
          <dl className={s.accountRow}>
            <div>
              <dt className={s.accountLabel}>Network</dt>
              <dd>Preprod</dd>
            </div>
            <div>
              <dt className={s.accountLabel}>tUSDCx</dt>
              <dd>{amt(balances.USDCx, "headline")}</dd>
            </div>
            <div>
              <dt className={s.accountLabel}>tADA</dt>
              <dd>{amt(balances.ADA, "headline")}</dd>
            </div>
          </dl>
        </div>
        <div className={s.actions}>
          <Button kind="outline" size="small" onClick={() => { reset(); closeWallet(); }}>
            Reset demo
          </Button>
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

  return (
    <Modal label="CIP-30 · Preprod" title="Connect a wallet" onClose={closeWallet}>
      <ul className={s.wallets}>
        {WALLETS.map((w) => (
          <li key={w.key}>
            <button
              type="button"
              className={s.walletBtn}
              disabled={!w.installed}
              onClick={() => {
                connect(w.key);
                closeWallet();
              }}
            >
              <span className={s.walletMark} aria-hidden="true">
                {w.name[0]}
              </span>
              <span className={s.walletName}>{w.name}</span>
              <span className="ah-label">{w.installed ? "Detected" : "Not installed"}</span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
