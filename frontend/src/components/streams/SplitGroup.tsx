"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ahead/Button";
import { Breakdown, Modal, modalStyles as ms } from "@/components/modal/Modal";
import r from "@/components/region/Region.module.css";
import { Notice, Panel } from "@/components/region/Region";
import { amt, shortAddress, withUnit } from "@/lib/format";
import { bpsToPercent } from "@/lib/split";
import { useNow, useStore } from "@/lib/store";
import { nftLabel, roles, state, streamed, unstreamed, withdrawable, type Stream } from "@/lib/stream";

/**
 * A split stream: one payment shared between up to 3 recipients, each with their own stream and NFT. The sender sees
 * every member, its share and progress, and acts on the whole group in one transaction. A recipient sees only their
 * own share (the other members are other people's streams).
 */
export function SplitGroup({ m, title }: { m: Stream; title?: string }) {
  const { me, busy, streams, pause, resume, cancel } = useStore();
  const now = useNow(1000);
  const [modal, setModal] = useState<"pause" | "resume" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (now === null) return null;
  const members = streams.filter((x) => x.group === m.group).sort((a, b) => b.shareBps - a.shareBps);
  const sender = roles(m, me).sender;
  const live = members.filter((x) => !x.nft.burned && state(x, now) !== "done" && state(x, now) !== "cancelled");
  const streaming = live.filter((x) => x.pausedAt === null && state(x, now) !== "cancelled");
  const paused = live.filter((x) => x.pausedAt !== null);
  const total = members.reduce((t, x) => t + x.deposit, 0n);
  const u = (x: bigint) => withUnit(amt(x, "headline"), m.token);
  const go = (fn: () => Promise<void>) => {
    setModal(null);
    setError(null);
    fn().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  };

  if (!sender) {
    return (
      <Panel title="Split stream" right={`${bpsToPercent(m.shareBps)}% share`}>
        <p className={ms.note}>
          This stream is your {bpsToPercent(m.shareBps)}% share of a payment split between several recipients. Your share streams and
          withdraws on its own: nobody else in the split can touch it.
        </p>
      </Panel>
    );
  }

  return (
    <Panel title={title ?? `Split · ${members.length} recipients`} right={u(total)}>
      {error && <Notice>{error}</Notice>}
      <div className={r.rows}>
        {members.map((x) => {
          const done = streamed(x, now);
          return (
            <div key={x.id} className={r.row}>
              <span className={r.time}>{bpsToPercent(x.shareBps)}%</span>
              <span className={r.desc}>
                <Link href={`/streams/${x.id}`}>{x.recipient ? (x.recipient === me ? "You" : shortAddress(x.recipient)) : nftLabel(x.id)}</Link>
                {x.id === m.id && " · this stream"}
              </span>
              <span className={r.amount}>
                {amt(done, "headline")} / {amt(x.deposit, "headline")}
              </span>
              <span className={r.back}>
                <span className="ah-label">{x.nft.burned ? "Closed" : x.pausedAt !== null ? "Paused" : `${amt(x.withdrawn, "headline")} out`}</span>
              </span>
            </div>
          );
        })}
      </div>
      <div className={ms.actions}>
        <Button kind="outline" size="small" disabled={paused.length === 0 || busy !== null} onClick={() => setModal("resume")}>
          Resume all
        </Button>
        <Button kind="outline" size="small" disabled={streaming.length === 0 || busy !== null} onClick={() => setModal("pause")}>
          Pause all
        </Button>
        <Button kind="outline" size="small" busy={busy === "admin"} disabled={live.length === 0 || busy !== null} onClick={() => setModal("cancel")}>
          Cancel all
        </Button>
      </div>

      {modal === "pause" && (
        <Modal label="Split stream" title={`Pause ${streaming.length} streams`} onClose={() => setModal(null)}>
          <Breakdown rows={streaming.map((x): [string, string] => [`${bpsToPercent(x.shareBps)}% · accrued, frozen`, u(streamed(x, now))])} />
          <p className={ms.note}>One transaction pauses every recipient&apos;s stream. Each keeps what has accrued.</p>
          <div className={ms.actions}>
            <Button kind="outline" size="small" onClick={() => setModal(null)}>Keep streaming</Button>
            <Button size="small" glyph="→" onClick={() => go(() => pause(streaming.map((x) => x.id)))}>Sign pause</Button>
          </div>
        </Modal>
      )}
      {modal === "resume" && (
        <Modal label="Split stream" title={`Resume ${paused.length} streams`} onClose={() => setModal(null)}>
          <p className={ms.note}>One transaction restarts every paused share at the same rate; each schedule moves out by the time paused.</p>
          <div className={ms.actions}>
            <Button kind="outline" size="small" onClick={() => setModal(null)}>Not now</Button>
            <Button size="small" glyph="→" onClick={() => go(() => resume(paused.map((x) => x.id)))}>Sign resume</Button>
          </div>
        </Modal>
      )}
      {modal === "cancel" && (
        <Modal label="Split stream" title={`Cancel ${live.length} streams`} onClose={() => setModal(null)}>
          <Breakdown
            rows={[
              ...live.map((x): [string, string] => [`${bpsToPercent(x.shareBps)}% keeps (earned, stays claimable)`, u(withdrawable(x, now))]),
              ["Back to you (unstreamed)", u(live.reduce((t, x) => t + unstreamed(x, now), 0n))],
            ]}
          />
          <p className={ms.note}>
            One transaction stops every share. Each recipient keeps exactly what they earned, locked for them to withdraw;
            you get the rest.
          </p>
          <div className={ms.actions}>
            <Button kind="outline" size="small" onClick={() => setModal(null)}>Keep streaming</Button>
            <Button size="small" glyph="→" onClick={() => go(() => cancel(live.map((x) => x.id)))}>Sign cancel</Button>
          </div>
        </Modal>
      )}
    </Panel>
  );
}

