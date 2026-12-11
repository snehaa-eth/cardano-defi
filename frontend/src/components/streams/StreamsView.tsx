"use client";

import Link from "next/link";
import { useState } from "react";
import btn from "@/components/ahead/Button.module.css";
import { Button } from "@/components/ahead/Button";
import { Breakdown, Modal, modalStyles as ms } from "@/components/modal/Modal";
import f from "@/components/form/Form.module.css";
import r from "@/components/region/Region.module.css";
import { Empty, Loading, Notice, Panel } from "@/components/region/Region";
import { amt, withUnit } from "@/lib/format";
import { useNow, useStore } from "@/lib/store";
import { feeOn, finished, withdrawable, type Stream, type Token } from "@/lib/stream";
import { TOKENS } from "@/lib/tokens";
import { StreamRow } from "./StreamList";
import s from "./Streams.module.css";

type Tab = "received" | "sent" | "finished";

/**
 * Screen 5 · My Streams. Received, Sent and Finished, as ledger rows: name, amount, Day X of Y, claimable now, cliff
 * status. Withdraw All claims every received stream in one transaction, after a confirm that shows the fee.
 */
export function StreamsView() {
  const { ready, streams, me, busy, withdrawAll, openWallet } = useStore();
  const now = useNow(100);
  const [tab, setTab] = useState<Tab>("received");
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const t = now ?? 0;
  const mine = streams.filter((x) => x.recipient === me || x.sender === me);
  const received = mine.filter((x) => x.recipient === me && !finished(x, t));
  const sent = mine.filter((x) => x.sender === me && !finished(x, t));
  const done = mine.filter((x) => finished(x, t));
  const rows: Stream[] = tab === "received" ? received : tab === "sent" ? sent : done;

  const claimable = received.filter((x) => withdrawable(x, t) > 0n);
  const byToken = TOKENS.map((tk) => [tk, claimable.filter((x) => x.token === tk).reduce((a, x) => a + withdrawable(x, t), 0n)] as const).filter(([, v]) => v > 0n);

  return (
    <main className={r.page}>
      <header className={r.head}>
        <div className={r.headText}>
          <h1 className={`${r.title} ah-display`}>My streams</h1>
        </div>
        <div className={s.headEnd}>
          <Link href="/create" className={`${btn.button} ${btn.outline} ${btn.small} ${s.linkButton}`}>
            <span className={btn.label}>Create Stream</span>
          </Link>
          <Button glyph="→" disabled={claimable.length === 0 || busy === "all"} busy={busy === "all"} onClick={() => setConfirm(true)}>
            {busy === "all" ? "Withdrawing…" : "Withdraw All"}
          </Button>
        </div>
      </header>

      <Panel>
        <div className={r.ledgerBar}>
          <div className={r.segment} role="tablist" aria-label="Streams">
            {(
              [
                ["received", `Received ${received.length}`],
                ["sent", `Sent ${sent.length}`],
                ["finished", `Finished ${done.length}`],
              ] as const
            ).map(([k, label]) => (
              <Button key={k} size="small" kind={tab === k ? "ticket" : "outline"} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
                {label}
              </Button>
            ))}
          </div>
        </div>
        {error && <Notice>{error}</Notice>}
        {!ready || now === null ? (
          <Loading heights={[64, 64, 64]} />
        ) : !me ? (
          <Empty
            action={
              <button type="button" className={f.textAction} onClick={openWallet}>
                Connect wallet
              </button>
            }
          >
            Connect a wallet to see your streams.
          </Empty>
        ) : rows.length === 0 ? (
          <Empty>{tab === "finished" ? "No finished streams yet." : "No streams here yet."}</Empty>
        ) : (
          <div className={s.list}>
            {rows.map((x) => (
              <StreamRow key={x.id} stream={x} me={me} now={now} />
            ))}
          </div>
        )}
      </Panel>

      {confirm && (
        <Modal label="One transaction" title={`Withdraw from ${claimable.length} streams`} onClose={() => setConfirm(false)}>
          {byToken.map(([tk, gross]) => (
            <Breakdown
              key={tk}
              rows={[
                [`Accrued · ${tk}`, withUnit(amt(gross, "ledger"), tk)],
                ["Fee · 1% to treasury", `− ${withUnit(amt(feeOn(gross), "ledger"), tk)}`],
                ["You receive", withUnit(amt(gross - feeOn(gross), "ledger"), tk as Token)],
              ]}
            />
          ))}
          <div className={ms.actions}>
            <Button kind="outline" size="small" onClick={() => setConfirm(false)}>
              Not now
            </Button>
            <Button
              size="small"
              glyph="→"
              onClick={() => {
                setConfirm(false);
                setError(null);
                withdrawAll(claimable.map((x) => x.id)).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
              }}
            >
              Sign and withdraw
            </Button>
          </div>
        </Modal>
      )}
    </main>
  );
}
