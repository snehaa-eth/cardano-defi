"use client";

import { TokenChip } from "@/components/ahead/Chip";
import { amt, dayMonthYear } from "@/lib/format";
import { contactName } from "@/lib/contacts";
import { hashBits, nftLabel, state, streamed, type Stream } from "@/lib/stream";
import s from "./StreamNft.module.css";

const STATUS = { scheduled: "Scheduled", cliff: "Before cliff", streaming: "Streaming", paused: "Paused", done: "Streamed", cancelled: "Cancelled" } as const;

/**
 * The Stream NFT as the wallet will show it: its CIP-68 image, drawn from the reference token's datum. Serial,
 * token, deposit, sender → owner, window, a ten-cell progress strip and the barcode of its minting transaction.
 * Burned (finished or cancelled), it is hatched over.
 */
export function StreamNft({ stream: m, now, small, preview }: { stream: Stream; now: number | null; small?: boolean; preview?: boolean }) {
  const st = now === null ? "scheduled" : state(m, now);
  const done = now === null || preview ? 0n : streamed(m, now);
  const on = m.deposit > 0n ? Number((done * 10n) / m.deposit) : 0;
  const frozen = st === "paused" || st === "cancelled";
  const owner = (m.recipient && contactName(m.recipient)) || "Holder";
  const from = (m.sender && contactName(m.sender)) || "Sender";
  // Unminted, there is no tx yet: the policy and the id fill the 64 hex digits instead of zero padding.
  const bits = hashBits(m.events[0]?.txHash ?? (m.nft.policyId + m.id).padEnd(64, "0"));
  const cls = [s.card, small && s.small, m.nft.burned && s.burned].filter(Boolean).join(" ");
  return (
    <figure className={cls} aria-label={`Stream NFT ${preview ? "preview" : nftLabel(m.id)}`}>
      <div className={s.top}>
        <div className={s.row}>
          <span className={s.label}>Stream NFT · CIP-68</span>
          <TokenChip token={m.token} />
        </div>
        <span className={`${s.no} ah-display`}>{preview ? "#NEW" : nftLabel(m.id)}</span>
        <span className={`${s.amount} ah-display`}>
          {amt(m.deposit, "headline")}
          <span className={s.unit}>{m.token}</span>
        </span>
        <span className={s.route}>
          {from} <span className="ah-glyph">→</span> {owner}
        </span>
        <span className={s.spacer} />
        <div className={s.cells} aria-hidden="true">
          {Array.from({ length: 10 }, (_, i) => (
            <span key={i} className={`${s.cell} ${i < on ? s.cellOn : frozen ? s.cellFrozen : ""}`} />
          ))}
        </div>
        <div className={s.row}>
          <span className={s.label}>{dayMonthYear(m.start)}</span>
          <span className={s.label}>{dayMonthYear(m.end)}</span>
        </div>
      </div>
      <div className={s.perf} aria-hidden="true">
        <i />
      </div>
      <div className={s.bottom}>
        <div className={s.row}>
          <span className={`${s.stamp} ${!m.nft.burned && !preview && (st === "streaming" || st === "cliff") ? s.stampLive : ""}`}>
            {preview ? "Unminted" : m.nft.burned ? "Burned" : STATUS[st]}
          </span>
          <span className={s.label}>(222) user token</span>
        </div>
        <svg className={s.bars} viewBox="0 0 528 24" preserveAspectRatio="none" aria-hidden="true" focusable="false">
          {bits.map((b, i) => (b ? <rect key={i} x={8 + i * 2} y={0} width={1.5} height={24} fill="currentColor" /> : null))}
        </svg>
      </div>
    </figure>
  );
}
