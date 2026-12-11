"use client";

import { NETWORK_IDS, NETWORKS } from "@/lib/networks";
import { useStore } from "@/lib/store";
import s from "./Shell.module.css";

/**
 * The network switch: Preview and Preprod, the selected one with a live dot while its provider answers and the tip
 * block beside it. Switching re-reads every stream from that chain; the wallet must be on the same testnet to sign.
 */
/** `compact` leaves the block height to the tooltip, for narrow places like the sidebar. */
export function ChainStatus({ compact = false }: { compact?: boolean }) {
  const { network, setNetwork, tip, busy } = useStore();
  const state = tip === undefined ? "wait" : tip ? "up" : "down";
  return (
    <div className={s.netSwitch} role="radiogroup" aria-label="Network">
      {NETWORK_IDS.map((n) => {
        const on = n === network;
        const title = on
          ? tip
            ? `${NETWORKS[n].label} · block ${tip.height.toLocaleString()} · epoch ${tip.epoch}`
            : tip === null
              ? `${NETWORKS[n].label} · provider not reachable`
              : NETWORKS[n].label
          : `Switch to ${NETWORKS[n].label}`;
        return (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={on}
            className={s.netOption}
            data-state={on ? state : undefined}
            title={title}
            disabled={busy !== null && !on}
            onClick={() => setNetwork(n)}
          >
            {on && <span className={s.netDot} aria-hidden="true" />}
            {NETWORKS[n].label}
            {on && tip && !compact && <span className={s.netTip}>#{tip.height.toLocaleString()}</span>}
          </button>
        );
      })}
    </div>
  );
}
