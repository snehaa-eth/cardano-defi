"use client";

import { amt } from "@/lib/format";
import { useStore } from "@/lib/store";
import { ADA_SIGN } from "@/lib/tokens";
import s from "./Shell.module.css";

/** The navbar's wallet button. Opens the CIP-30 modal: the wallet list, or the account when connected. */
export function ConnectControl() {
  const { ready, me, wallet, balances, openWallet } = useStore();
  if (!ready) return <span className={s.walletBtn} aria-hidden="true" />;

  if (!me) {
    return (
      <button type="button" className={`${s.walletBtn} ${s.walletConnect}`} onClick={openWallet}>
        Connect wallet
      </button>
    );
  }

  return (
    <button type="button" className={s.walletBtn} onClick={openWallet} aria-label={`Wallet ${me}. Open the wallet menu.`}>
      <span className={s.walletBal} title="Test ada (tADA)">
        {`${ADA_SIGN} ${amt(balances.ADA, "headline")}`}
      </span>
      <span className={s.walletAddr}>
        {wallet?.icon ? (
          <img className={s.walletIcon} src={wallet.icon} alt="" />
        ) : (
          <span className={s.walletDot} aria-hidden="true" />
        )}
        {me.slice(0, 10)}…{me.slice(-4)}
      </span>
    </button>
  );
}
