"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { Button } from "@/components/ahead/Button";
import btn from "@/components/ahead/Button.module.css";
import { Chip, TokenChip } from "@/components/ahead/Chip";
import { StreamTicket } from "@/components/ahead/StreamTicket";
import { TxRef } from "@/components/ahead/TxRef";
import { Breakdown, Modal, modalStyles as ms } from "@/components/modal/Modal";
import { StreamNft } from "@/components/nft/StreamNft";
import r from "@/components/region/Region.module.css";
import { Empty, Loading, Notice, Panel } from "@/components/region/Region";
import { PageHead } from "@/components/region/PageHead";
import lf from "@/components/motion/LiveFigures.module.css";
import { NewStreamBanner } from "@/components/motion/NewStreamBanner";
import { Ticker, tokens } from "@/components/motion/Ticker";
import { amt, clock, dayMonthYear, ratePerDay, weekdayDayMonth, withUnit } from "@/lib/format";
import { useNow, useStore } from "@/lib/store";
import { dayOf, feeOn, locked, nftLabel, ratePerDayRaw, role, roles, state, streamed, unstreamed, withdrawable, type Stream } from "@/lib/stream";
import { PriceCard } from "./PriceCard";
import { SplitGroup } from "./SplitGroup";
import { STATE_CHIP } from "./StreamList";
import s from "./Streams.module.css";
import { ShareStream } from "@/components/public/ShareStream";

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
        <Suspense>
          <NewStreamBanner />
        </Suspense>
        <Panel title="Stream not found">
          <Empty action={<Link href="/streams">My streams →</Link>}>
            No stream {nftLabel(id)} for this wallet on this network. Streams show to their sender, to whoever holds their
            NFT, and to the admins of the team that sent them (signed in to Team Streams); check the wallet and the network
            switch.
          </Empty>
        </Panel>
      </main>
    );
  }
  return <Detail m={m} />;
}

function Detail({ m }: { m: Stream }) {
  const { me, busy, network } = useStore();
  const now = useNow(100);
  const who = role(m, me);
  const can = roles(m, me);
  const st = now === null ? null : state(m, now);
  const [variant, label] = st ? STATE_CHIP[st] : (["resting", "···"] as const);
  const createdTx = m.events.find((e) => e.kind === "created")?.txHash;

  return (
    <main className={r.page}>
      <Suspense>
        <NewStreamBanner txHash={createdTx} />
      </Suspense>
      <PageHead
        back={["/streams", "My streams"]}
        title={m.name}
        sub={`Stream NFT ${nftLabel(m.id)} · ${withUnit(amt(m.deposit, "headline"), m.token)} from ${dayMonthYear(m.start)} to ${dayMonthYear(m.end)}`}
        actions={
          <>
            <Chip variant={variant}>{label}</Chip>
            <TokenChip token={m.token} />
            <ShareStream id={m.id} network={network} />
            {m.team ? (
              <Link href={`/teams/${m.team.id}`}>
                <Chip tone="blue">Team · {m.team.name}</Chip>
              </Link>
            ) : m.senderScript ? (
              <Chip tone="blue">Multisig sender</Chip>
            ) : null}
            {can.sender && can.recipient ? (
              <Chip tone="mint">You send &amp; receive</Chip>
            ) : (
              who !== "viewer" && <Chip tone={who === "sender" ? "blue" : "mint"}>{who === "sender" ? "You send" : "You receive"}</Chip>
            )}
          </>
        }
      />

      <div className={r.cols}>
        <div className={r.col}>
          <StreamTicket stream={m} busy={busy === m.id} actions={<Actions m={m} />} />
          {m.group && <SplitGroup m={m} />}
          <Ledger m={m} />
        </div>
        <div className={r.col}>
          <Figures m={m} now={now} />
          <PriceCard stream={m} view={can.recipient ? "holder" : can.sender ? "sender" : "viewer"} />
          <Panel title="Stream NFT" right={<Link href={`/streams/${m.id}/nft`}>Open →</Link>}>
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
    <Panel title="If withdrawn now" right={day === 0 ? "Not started" : `Day ${day} of ${total}`}>
      <div className={lf.figs}>
        <div className={lf.fig}>
          <span className={lf.label}>Streamed so far</span>
          <Ticker className={lf.value} value={tokens(streamed(m, now))} decimals={6} roll={4} unit={m.token} />
        </div>
        <div className={lf.fig}>
          <span className={lf.label}>Withdrawable now</span>
          <Ticker className={lf.value} value={tokens(free)} decimals={6} roll={4} unit={m.token} />
        </div>
      </div>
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

const DAY = 86_400;

/**
 * Withdraw, Pause / Resume, Cancel: always shown, each enabled only for the party the validator allows. Each opens a
 * confirm with the figures; Pause and Resume sign the same Pause / Resume as the Admin screen (store pause / resume),
 * here for this one stream.
 */
function Actions({ m }: { m: Stream }) {
  const { me, busy, withdraw, cancel, pause, resume, openWallet } = useStore();
  const now = useNow(250);
  const [modal, setModal] = useState<"withdraw" | "cancel" | "pause" | "resume" | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (now === null) return null;
  // Permissions by `roles`: a stream to your own wallet makes you both sender and recipient.
  const can = roles(m, me);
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
    !can.recipient ? "Withdraw · recipient only" :
    isBusy ? "Confirming…" :
    free > 0n ? `Withdraw ${withUnit(amt(free, "headline"), m.token)}` :
    st === "cliff" ? "Locked until cliff" :
    st === "paused" ? "Paused" : "Nothing to withdraw";

  return (
    <>
      {error && <Notice>{error}</Notice>}
      {m.team ? (
        // The team's treasury is the sender: pause, resume and cancel are proposals its admins sign.
        <Link href={`/teams/${m.team.id}?tab=Streams`} className={`${btn.button} ${btn.outline} ${s.linkButton}`}>
          <span className={btn.label}>{ended ? `Sent by ${m.team.name}` : `Pause or cancel in ${m.team.name} →`}</span>
        </Link>
      ) : (
        <>
      <Button
        kind="outline"
        busy={busy === "admin" && can.sender}
        disabled={!can.sender || ended || busy !== null}
        onClick={() => setModal(m.pausedAt !== null ? "resume" : "pause")}
      >
        {!can.sender ? (m.senderScript ? "Pause · team only" : "Pause · sender only") : busy === "admin" ? "Confirming…" : m.pausedAt !== null ? "Resume" : "Pause"}
      </Button>
      <Button kind="outline" disabled={!can.sender || ended || busy !== null} onClick={() => setModal("cancel")}>
        {!can.sender ? (m.senderScript ? "Cancel · team only" : "Cancel · sender only") : "Cancel"}
      </Button>
        </>
      )}
      <Button glyph="→" busy={isBusy && can.recipient} disabled={!can.recipient || free <= 0n || busy !== null} onClick={() => setModal("withdraw")}>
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

      {modal === "pause" && (
        <Modal label={`Stream NFT ${nftLabel(m.id)}`} title="Pause this stream" onClose={() => setModal(null)}>
          <Breakdown
            rows={[
              ["Accrued frozen at", u(streamed(m, now))],
              ["Unstreamed · refundable on cancel", u(m.deposit - streamed(m, now))],
            ]}
          />
          <p className={ms.note}>
            Accrual stops now. What has accrued stays the recipient&apos;s to withdraw; nothing more accrues until you resume, and the end then moves
            out by however long the stream was paused. Only the sender can pause or resume.
          </p>
          <div className={ms.actions}>
            <Button kind="outline" size="small" onClick={() => setModal(null)}>
              Keep streaming
            </Button>
            <Button size="small" glyph="→" onClick={() => go(() => pause([m.id]))}>
              Sign pause
            </Button>
          </div>
        </Modal>
      )}

      {modal === "resume" && (
        <Modal label={`Stream NFT ${nftLabel(m.id)}`} title="Resume this stream" onClose={() => setModal(null)}>
          <Breakdown
            rows={[
              ["Frozen since", m.pausedAt !== null ? dayMonthYear(m.pausedAt) : "·"],
              ["Accrued, held", u(streamed(m, now))],
              ["End moves out", m.pausedAt !== null ? `${Math.max(0, Math.round((now - m.pausedAt) / DAY))} days` : "·"],
            ]}
          />
          <p className={ms.note}>
            Accrual restarts from where it froze, at the same rate. The schedule shifts by the time spent paused, so the stream now ends that much later.
          </p>
          <div className={ms.actions}>
            <Button kind="outline" size="small" onClick={() => setModal(null)}>
              Not now
            </Button>
            <Button size="small" glyph="→" onClick={() => go(() => resume([m.id]))}>
              Sign resume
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
    <Panel title="Ledger" right={rows.length === 0 ? undefined : `${rows.length} tx`}>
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
