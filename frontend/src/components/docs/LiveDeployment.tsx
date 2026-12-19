"use client";

import type { ReactNode } from "react";
import { CopyButton } from "@/components/ahead/CopyButton";
import { addressUrl, NETWORKS } from "@/lib/networks";
import { STREAM_PARAMS } from "@/lib/chain";
import { useStore } from "@/lib/store";
import s from "./Docs.module.css";

const short = (h: string) => `${h.slice(0, 14)}…${h.slice(-8)}`;

/**
 * The deployment `Hyperfluid.connect({ network })` talks to, read live from the chain the app is on: the same
 * script address and NFT policy the SDK ships, and how many streams sit there now.
 */
export function LiveDeployment() {
  const { network, script, protocol } = useStore();
  const net = NETWORKS[network];
  const rows: [string, ReactNode][] =
    script === undefined
      ? [["Script", "Reading the chain…"]]
      : script === null
        ? [["Script", "The validator isn't built here (blueprint/plutus.json is missing)."]]
        : [
            [
              "Script address",
              <span key="a" className={s.liveValue}>
                <a className="hf-hash" href={addressUrl(network, script.address)} target="_blank" rel="noreferrer">
                  {short(script.address)}
                </a>
                <CopyButton value={script.address} label="Copy the script address" />
              </span>,
            ],
            [
              "NFT policy",
              <span key="p" className={s.liveValue}>
                <span className="hf-hash">{short(script.hash)}</span>
                <CopyButton value={script.hash} label="Copy the NFT policy id" />
              </span>,
            ],
            ["Protocol fee", `${STREAM_PARAMS.feeBps / 100}% of each withdrawal`],
            ["Live streams", protocol ? protocol.streams.length.toLocaleString("en-US") : "…"],
          ];
  return (
    <div className={s.live}>
      <div className={s.liveHead}>
        <span className={s.liveDot} aria-hidden="true" />
        <span>
          Live on <b>Cardano {net.label}</b>
        </span>
        <code className={s.inline}>network: &quot;{network}&quot;</code>
      </div>
      <dl className={s.liveGrid}>
        {rows.map(([k, v]) => (
          <div key={k} className={s.liveRow}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <p className={s.liveNote}>Switch networks in the header. The SDK points at the same script on Preview, Preprod and Mainnet.</p>
    </div>
  );
}
