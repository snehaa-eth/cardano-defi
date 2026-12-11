"use client";

import Link from "next/link";
import { Button } from "@/components/ahead/Button";
import { Chip, TokenChip } from "@/components/ahead/Chip";
import r from "@/components/region/Region.module.css";
import { Empty, Loading, Panel } from "@/components/region/Region";
import s from "@/components/streams/Streams.module.css";
import { STATE_CHIP } from "@/components/streams/StreamList";
import { amt, dayMonthYear, shortAddress, withUnit } from "@/lib/format";
import { contactName } from "@/lib/mock";
import { useNow, useStore } from "@/lib/store";
import { nftLabel, state, type Stream } from "@/lib/stream";
import n from "./StreamNft.module.css";
import { StreamNft } from "./StreamNft";

/**
 * Screen 7 · Stream NFT. The receipt as the wallet shows it, beside its CIP-68 metadata: the reference token (100)
 * carries the datum, the user token (222) sits with the recipient. Burned when the stream finishes or is cancelled.
 * Transfer is Phase 2 (whoever holds it becomes the recipient, so future salary can be sold), disabled here.
 */
export function NftView({ id }: { id: string }) {
  const { ready, streams } = useStore();
  const now = useNow(250);
  const m = streams.find((x) => x.id === id);
  if (!ready) return <main className={r.page}><Loading heights={[480]} /></main>;
  if (!m) {
    return (
      <main className={r.page}>
        <Panel title="Stream NFT not found">
          <Empty action={<Link href="/streams">My streams →</Link>}>There is no stream {id} in this demo.</Empty>
        </Panel>
      </main>
    );
  }
  return <View m={m} now={now} />;
}

function View({ m, now }: { m: Stream; now: number | null }) {
  const st = now === null ? null : state(m, now);
  const [variant, label] = m.nft.burned ? (["blocked", "Burned"] as const) : st ? STATE_CHIP[st] : (["resting", "···"] as const);
  const ref = `000643b0${m.nft.assetName.slice(8)}`;
  const kv: [string, string][] = [
    ["name", `Stream NFT ${nftLabel(m.nft.no)}`],
    ["amount", withUnit(amt(m.deposit, "headline"), m.token)],
    ["start", dayMonthYear(m.start)],
    ["end", dayMonthYear(m.end)],
    ["cliff", m.cliff > m.start ? dayMonthYear(m.cliff) : "None"],
    ["sender", contactName(m.sender) ?? shortAddress(m.sender)],
    ["owner", m.nft.burned ? "None, burned" : `${contactName(m.recipient) ?? ""} ${shortAddress(m.recipient)}`.trim()],
    ["status", m.nft.burned ? "Burned" : label],
    ["policy", `${m.nft.policyId.slice(0, 10)}…${m.nft.policyId.slice(-6)}`],
    ["(222) user", m.nft.assetName],
    ["(100) ref", ref],
  ];
  return (
    <main className={r.page}>
      <header className={r.head}>
        <div className={r.headText}>
          <span className="ah-label">
            <Link href={`/streams/${m.id}`}>← {m.name}</Link>
          </span>
          <h1 className={`${r.title} ah-display`}>Stream NFT {nftLabel(m.nft.no)}</h1>
        </div>
        <div className={s.headEnd}>
          <Chip variant={variant}>{label}</Chip>
          <TokenChip token={m.token} />
        </div>
      </header>

      <div className={r.cols}>
        <div className={`${r.col} ${n.stage}`}>
          <StreamNft stream={m} now={now} />
        </div>
        <div className={r.col}>
          <Panel index="01" title="Metadata" right="CIP-68">
            <dl className={s.kv}>
              {kv.map(([k, v]) => (
                <div key={k} className={s.kvRow}>
                  <dt className="ah-label">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </Panel>
          <div className={n.actions}>
            <Button kind="outline" disabled title="Whoever holds the NFT becomes the recipient">
              Transfer · Phase 2, sell future salary
            </Button>
            <Link href={`/streams/${m.id}`}>View stream →</Link>
          </div>
          <p className={s.ruleNote}>{m.nft.burned ? "Burned when the stream ended." : "Burned on finish or cancel."}</p>
        </div>
      </div>
    </main>
  );
}
