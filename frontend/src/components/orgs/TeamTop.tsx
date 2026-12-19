"use client";

import type { CSSProperties } from "react";
import d from "@/components/dashboard/Dashboard.module.css";
import { flowPerDay } from "@/components/dashboard/dashMath";
import h from "@/components/dashboard/Hero.module.css";
import { NetCard } from "@/components/dashboard/NetCard";
import { useCountUp } from "@/components/motion/hooks";
import { Ticker, tokens } from "@/components/motion/Ticker";
import { Water } from "@/components/motion/Water";
import { amt } from "@/lib/format";
import { NETWORKS } from "@/lib/networks";
import type { OrgView } from "@/lib/orgClient";
import { finished, locked, type Stream, type Token } from "@/lib/stream";
import { TOKEN_INFO } from "@/lib/tokens";
import o from "./Orgs.module.css";

/** The water never quite empties or fills, so the waves always show and the words stay on dark (as on the dashboard). */
const levelOf = (share: number) => 6 + Math.min(1, Math.max(0, share)) * 14;

/**
 * The top of a team's page, a sibling of the dashboard's: the treasury as a tank (what it holds in dollars, the water at
 * the share already committed to streams), the admins as faces, and the yellow card with what flows out each day.
 */
export function TeamTop({
  org,
  balances,
  streams,
  now,
  me,
  canAct,
  busy,
  onNew,
  onSend,
  onFund,
}: {
  org: OrgView;
  /** What the treasury holds, by token; null while it is read. */
  balances: Record<Token, bigint> | null;
  /** The team's streams (the store's, with recipients and rates). */
  streams: Stream[];
  now: number;
  me: string | null;
  canAct: boolean;
  busy: boolean;
  onNew: () => void;
  onSend: () => void;
  onFund: () => void;
}) {
  const stable = balances ? (Object.entries(balances) as [Token, bigint][]).filter(([t]) => TOKEN_INFO[t].stable).reduce((t, [, q]) => t + q, 0n) : 0n;
  const ada = balances?.ADA ?? 0n;
  const live = streams.filter((m) => !finished(m, now) && m.token !== "ADA");
  const committed = live.reduce((t, m) => t + locked(m), 0n);
  const share = stable + committed > 0n ? Number((committed * 1000n) / (stable + committed)) / 1000 : 0;
  const shown = useCountUp(tokens(stable), 900);
  const empty = balances !== null && stable === 0n && ada === 0n;
  const joined = org.admins.filter((a) => a.joined).length;

  return (
    <div className={d.hero}>
      <section className={`${h.tank} ${h.personal} ${o.teamTank}`} aria-label={`${org.name} treasury`} style={{ "--level": `${levelOf(share)}%` } as CSSProperties}>
        <div className={h.text}>
          <span className={h.kicker}>
            <span className={h.liveDot} aria-hidden="true" />
            {org.name} · {org.threshold} of {org.admins.length} · {NETWORKS[org.network].label}
          </span>
          <span className={`${h.total} ah-display`}>{balances === null ? "···" : <Ticker value={shown} decimals={2} roll={2} prefix="$" />}</span>
          <span className={h.note}>
            {empty ? (
              "Add funds to start paying people."
            ) : (
              <>
                in the treasury · <b>{amt(ada, "headline")}</b> ada
                {committed > 0n && (
                  <>
                    {" "}
                    · <b>${amt(committed, "headline")}</b> streaming
                  </>
                )}
              </>
            )}
          </span>
          <span className={o.tankFaces} aria-label={`${joined} of ${org.admins.length} admins joined`}>
            {org.admins.map((a, i) => (
              <span key={a.keyHash} className={`${o.tankFace} ${a.joined ? o.tankFaceOn : ""}`} style={{ "--i": i } as CSSProperties} title={`${a.label || "Admin"}${a.joined ? "" : " · invited"}`}>
                {a.keyHash === me ? "You" : (a.label || "·").slice(0, 1).toUpperCase()}
              </span>
            ))}
            <span className={o.tankFacesText}>
              {org.threshold} of {org.admins.length} approve each payment
            </span>
          </span>
          {canAct && (
            <span className={h.ctas}>
              <button type="button" className={d.faucetQuiet} onClick={onFund}>
                + Add funds
              </button>
              {!empty && (
                <button type="button" className={d.faucetQuiet} onClick={onSend} disabled={busy}>
                  Send
                </button>
              )}
            </span>
          )}
        </div>
        <Water level={levelOf(share)} />
        {canAct && !empty && (
          <div className={h.surface}>
            <button type="button" className={`${h.claim} ${o.floatBtn}`} onClick={onNew} disabled={busy}>
              New stream
              <span className={h.claimArrow} aria-hidden="true">
                <span className="ah-glyph">→</span>
              </span>
            </button>
          </div>
        )}
        {canAct && empty && (
          <div className={h.surface}>
            <button type="button" className={`${h.claim} ${o.floatBtn}`} onClick={onFund}>
              Add funds
              <span className={h.claimArrow} aria-hidden="true">
                <span className="ah-glyph">→</span>
              </span>
            </button>
          </div>
        )}
      </section>
      <NetCard flow={flowPerDay(streams, org.address, now)} />
    </div>
  );
}
