"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ahead/Button";
import { Chip, TokenChip } from "@/components/ahead/Chip";
import { StreamTicket } from "@/components/ahead/StreamTicket";
import { TxRef } from "@/components/ahead/TxRef";
import { Breakdown, Modal, modalStyles as ms } from "@/components/modal/Modal";
import { StreamNft } from "@/components/nft/StreamNft";
import r from "@/components/region/Region.module.css";
import { Empty, Loading, Notice, Panel } from "@/components/region/Region";
import { amt, clock, ratePerDay, weekdayDayMonth, withUnit } from "@/lib/format";
import { useNow, useStore } from "@/lib/store";
import { dayOf, feeOn, locked, nftLabel, ratePerDayRaw, role, state, unstreamed, withdrawable, type Stream } from "@/lib/stream";
import { STATE_CHIP } from "./StreamList";
import s from "./Streams.module.css";

/** Screen 4 · Stream Detail, the most important screen. */
export function StreamDetail({ id }: { id: string }) {
  const { ready, streams } = useStore();
  const m = streams.find((x) => x.id === id);
  if (!ready) {
    return (
      <main className={r.page}>
        <Loading heights={[360, 160]} />
      </main>
    );
  }
  if (!m) {
    return (
      <main className={r.page}>
        <Panel title="Stream not found">
          <Empty action={<Link href="/streams">My streams →</Link>}>
            No stream {nftLabel(id)} for this wallet on this network. Streams show to their sender and to whoever holds
            their NFT; check the wallet and the network switch.
          </Empty>
        </Panel>
      </main>
    );
  }
  return <Detail m={m} />;
}

function Detail({ m }: { m: Stream }) {
  const { me, busy } = useStore();
  const now = useNow(100);
  const who = role(m, me);
  const st = now === null ? null : state(m, now);
  const [variant, label] = st ? STATE_CHIP[st] : (["resting", "···"] as const);

  return (
    <main className={r.page}>
      <header className={r.head}>
        <div className={r.headText}>
          <span className="ah-label">
            <Link href="/streams">← My streams</Link>
          </span>
          <h1 className={`${r.title} ah-display`}>{m.name}</h1>
        </div>
        <div className={s.headEnd}>
          <Chip variant={variant}>{label}</Chip>
          <TokenChip token={m.token} />
          {who !== "viewer" && <Chip>{who === "sender" ? "Sender" : "Recipient"}</Chip>}
        </div>
      </header>

      <div className={r.cols}>
        <div className={r.col}>
          <StreamTicket stream={m} busy={busy === m.id} actions={<Actions m={m} />} />
          <Ledger m={m} />
        </div>
        <div className={r.col}>
          <Figures m={m} now={now} />
          <Panel index="02" title="Stream NFT" right={<Link href={`/streams/${m.id}/nft`}>Open →</Link>}>
            <Link href={`/streams/${m.id}/nft`} aria-label={`Open Stream NFT ${nftLabel(m.id)}`} className={s.nftLink}>
              <StreamNft stream={m} now={now} small />
            </Link>
          </Panel>
        </div>
      </div>
    </main>
  );
}

/** The claim, worked through at this second: accrued, fee, what the recipient receives, what stays locked. */
function Figures({ m, now }: { m: Stream; now: number | null }) {
  if (now === null) return null;
  const free = withdrawable(m, now);
  const fee = feeOn(free);
  const { day, total } = dayOf(m, now);
  const u = (x: bigint) => withUnit(amt(x, "headline"), m.token);
  return (
    <Panel index="01" title="If withdrawn now" right={day === 0 ? "Not started" : `Day ${day} of ${total}`}>
      <Breakdown
        rows={[
          ["Rate", `${ratePerDay(ratePerDayRaw(m, now))} ${m.token} / day`],
          ["Withdrawable", u(free)],
          ["Fee · 1%", `− ${u(fee)}`],
          ["Remaining locked", u(locked(m) - free)],
          ["You receive", u(free - fee)],
        ]}
      />
    </Panel>
  );
}

/**
 * Withdraw, Pause, Cancel: always shown, each enabled only for the party the validator allows. Withdraw and Cancel
 * open a confirm with the figures; Pause opens the Admin screen on this stream.
 */
function Actions({ m }: { m: Stream }) {
  const router = useRouter();
  const { me, busy, withdraw, cancel, openWallet } = useStore();
  const now = useNow(250);
  const [modal, setModal] = useState<"withdraw" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (now === null) return null;
  const who = role(m, me);
  const st = state(m, now);
  const free = withdrawable(m, now);
  const isBusy = busy === m.id;
  const ended = st === "cancelled" || st === "done" || m.nft.burned;
  const go = (fn: () => Promise<void>) => {
    setModal(null);
    setError(null);
    fn().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  };
  const u = (x: bigint) => withUnit(amt(x, "ledger"), m.token);

  if (!me) {
    return (
      <Button kind="outline" onClick={openWallet}>
        Connect wallet to act
      </Button>
    );
  }

  const withdrawLabel =
    who !== "recipient" ? "Withdraw · recipient only" :
    isBusy ? "Confirming…" :
    free > 0n ? `Withdraw ${withUnit(amt(free, "headline"), m.token)}` :
    st === "cliff" ? "Locked until cliff" :
    st === "paused" ? "Paused" : "Nothing to withdraw";

  return (
    <>
      {error && <Notice>{error}</Notice>}
      <Button kind="outline" disabled={who !== "sender" || ended || busy !== null} onClick={() => router.push(`/admin?stream=${m.id}&action=${st === "paused" ? "resume" : "pause"}`)}>
        {who !== "sender" ? "Pause · sender only" : st === "paused" ? "Resume" : "Pause"}
      </Button>
      <Button kind="outline" disabled={who !== "sender" || ended || busy !== null} onClick={() => setModal("cancel")}>
        {who !== "sender" ? "Cancel · sender only" : "Cancel"}
      </Button>
      <Button glyph="→" busy={isBusy && who === "recipient"} disabled={who !== "recipient" || free <= 0n || busy !== null} onClick={() => setModal("withdraw")}>
        {withdrawLabel}
      </Button>

      {modal === "withdraw" && (
        <Modal label={`Stream NFT ${nftLabel(m.id)}`} title="Withdraw accrued" onClose={() => setModal(null)}>
          <Breakdown
            rows={[
              ["Accrued", u(free)],
              ["Fee · 1% to treasury", `− ${u(feeOn(free))}`],
              ["You receive", u(free - feeOn(free))],
            ]}
          />
          <p className={ms.note}>
            {locked(m) - free > 0n ? `${u(locked(m) - free)} keeps streaming.` : "This is the last withdrawal: the Stream NFT is burned."} The
            amount is what accrued a minute before signing, the earliest moment the transaction can land.
          </p>
          <div className={ms.actions}>
            <Button kind="outline" size="small" onClick={() => setModal(null)}>
              Not now
            </Button>
            <Button size="small" glyph="→" onClick={() => go(() => withdraw(m.id))}>
              Sign and withdraw
            </Button>
          </div>
        </Modal>
      )}

      {modal === "cancel" && (
        <Modal label={`Stream NFT ${nftLabel(m.id)}`} title="Cancel this stream" onClose={() => setModal(null)}>
          <Breakdown
            rows={[
              ["Recipient keeps (earned, stays claimable)", u(free)],
              ["Back to you (unstreamed)", u(unstreamed(m, now))],
            ]}
          />
          <p className={ms.note}>
            The schedule ends now. The earned share stays locked for the NFT holder to withdraw (1% fee then); with nothing
            earned the stream closes. Figures move by up to two minutes of accrual: the validator stops the stream at the
            latest moment the transaction can land.
          </p>
          <div className={ms.actions}>
            <Button kind="outline" size="small" onClick={() => setModal(null)}>
              Keep streaming
            </Button>
            <Button size="small" glyph="→" onClick={() => go(() => cancel(m.id))}>
              Sign cancel
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}

/** Every settlement on this stream, newest first, as ledger rows. */
function Ledger({ m }: { m: Stream }) {
  const rows = [...m.events].reverse();
  return (
    <Panel index="03" title="Ledger" right={rows.length === 0 ? undefined : `${rows.length} tx`}>
      {rows.length === 0 && <Empty>No transactions read yet.</Empty>}
      <div className={r.rows}>
        {rows.map((e, i) => (
          <div key={`${e.txHash}:${i}`} className={r.row}>
            <span className={r.time}>
              {weekdayDayMonth(e.time)}
              <br />
              {clock(e.time)}
            </span>
            <span className={r.desc} title={e.note}>
              {e.kind[0]!.toUpperCase() + e.kind.slice(1)} · {e.note}
            </span>
            <span className={r.amount}>{e.amount !== null ? amt(e.amount, "headline") : "·"}</span>
            <span className={r.back}>
              {e.kind === "withdraw" && e.amount !== null ? (
                <Chip variant="repaid">+{amt(e.amount - (e.fee ?? 0n), "headline")} out</Chip>
              ) : e.kind === "created" ? (
                <span className="ah-label">Locked</span>
              ) : e.kind === "cancel" ? (
                <span className="ah-label">Refunded</span>
              ) : e.kind === "update" ? (
                <span className="ah-label">On chain</span>
              ) : null}
            </span>
            <span className={r.link}>
              <TxRef hash={e.txHash} compact />
            </span>
          </div>
        ))}
      </div>
    </Panel>
  );
}
