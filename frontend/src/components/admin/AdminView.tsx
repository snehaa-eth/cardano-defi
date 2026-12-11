"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ahead/Button";
import { Chip, TokenChip } from "@/components/ahead/Chip";
import { Breakdown } from "@/components/modal/Modal";
import f from "@/components/form/Form.module.css";
import r from "@/components/region/Region.module.css";
import { Empty, Loading, Notice, Panel } from "@/components/region/Region";
import { StreamBar } from "@/components/streams/StreamList";
import s from "@/components/streams/Streams.module.css";
import { amt, dayMonthYear, ratePerDay, withUnit } from "@/lib/format";
import { contactName } from "@/lib/mock";
import { Select, type SelectOption } from "@/components/form/Select";
import { useNow, useStore } from "@/lib/store";
import { finished, nftLabel, ratePerDayRaw, state, streamed, withdrawable, type Stream } from "@/lib/stream";

type Action = "pause" | "resume" | "rebalance" | "clawback";
const ACTIONS: [Action, string][] = [
  ["pause", "Pause"],
  ["resume", "Resume"],
  ["rebalance", "Rebalance"],
  ["clawback", "Clawback · DAO vote"],
];
const DAY = 86_400;
const toInput = (unix: number) => new Date(unix * 1000).toISOString().slice(0, 10);

/**
 * Screen 8 · Admin. Pause, resume, rebalance, or propose a clawback, on one stream or a whole payroll batch. Each is a
 * Settings datum update signed by the sender (the DAO in phase 2). Shows what freezes and what is refundable first.
 */
export function AdminView() {
  const params = useSearchParams();
  const { ready, streams, me, busy, pause, resume, rebalance, openWallet } = useStore();
  const now = useNow(100);
  const t = now ?? 0;

  const mine = streams.filter((x) => x.sender === me && !finished(x, t) && x.cancelledAt === null && state(x, t) !== "done");
  const batches = [...new Set(mine.map((x) => x.batch).filter((b): b is string => b !== null))];
  const options: SelectOption[] = [
    ...batches.map((b) => {
      const n = mine.filter((x) => x.batch === b).length;
      return { value: `batch:${b}`, label: "Whole payroll batch", sub: `${n} streams · one transaction`, mark: String(n), end: <Chip>Batch</Chip> };
    }),
    ...mine.map((x) => ({
      value: x.id,
      label: contactName(x.recipient) ?? x.name,
      sub: `${nftLabel(x.nft.no)} · ${x.batch ? "Payroll" : x.name}`,
      end: (
        <>
          <TokenChip token={x.token} />
          {x.pausedAt !== null && <Chip variant="blocked">Paused</Chip>}
        </>
      ),
    })),
  ];

  const [target, setTarget] = useState("");
  const [action, setAction] = useState<Action>("pause");
  const [reason, setReason] = useState("");
  const [end, setEnd] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Preselect from the stream detail's Pause / Resume button (?stream=…&action=…).
  useEffect(() => {
    if (!ready) return;
    const id = params.get("stream");
    const a = params.get("action") as Action | null;
    setTarget((cur) => cur || (id && mine.some((x) => x.id === id) ? id : (options[0]?.value ?? "")));
    if (a && ACTIONS.some(([k]) => k === a)) setAction(a);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, params]);

  const picked: Stream[] = target.startsWith("batch:") ? mine.filter((x) => x.batch === target.slice(6)) : mine.filter((x) => x.id === target);
  const one = picked.length === 1 ? picked[0]! : null;
  useEffect(() => {
    if (one) setEnd(toInput(one.end + 7 * DAY));
  }, [one?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const running = picked.filter((x) => x.pausedAt === null);
  const paused = picked.filter((x) => x.pausedAt !== null);
  const token = picked[0]?.token ?? "USDM";
  const frozenSince = paused.reduce<number | null>((a, x) => (x.pausedAt !== null && (a === null || x.pausedAt < a) ? x.pausedAt : a), null);
  const sum = (fn: (x: Stream) => bigint, list = picked) => list.reduce((a, x) => a + fn(x), 0n);
  const u = (x: bigint) => withUnit(amt(x, "headline"), token);
  const newEnd = end ? Math.floor(Date.parse(`${end}T00:00:00Z`) / 1000) + 12 * 3600 : 0;

  const blocked =
    !me ? "Connect the sender's wallet." :
    picked.length === 0 ? "Pick a stream." :
    action === "pause" && running.length === 0 ? "Everything picked is already paused." :
    action === "resume" && paused.length === 0 ? "Nothing picked is paused." :
    action === "rebalance" && !one ? "Rebalance one stream at a time." :
    action === "rebalance" && one?.pausedAt !== null ? "Resume the stream before rebalancing." :
    action === "rebalance" && newEnd <= t ? "Pick a new end date in the future." :
    (action === "pause" || action === "clawback") && reason.trim() === "" ? "Add a reason." : null;

  const sign = () => {
    setError(null);
    setDone(null);
    const ids = (action === "resume" ? paused : running).map((x) => x.id);
    const p =
      action === "pause" ? pause(ids, reason) :
      action === "resume" ? resume(ids, reason) :
      action === "rebalance" ? rebalance(one!.id, newEnd, reason) :
      Promise.resolve();
    p.then(() => {
      setDone(
        action === "clawback"
          ? `Clawback proposal opened (mock). When 2 of 3 DAO signers approve, it executes as a cancel: the recipient keeps what was earned, the rest returns to the treasury.`
          : `${ACTIONS.find(([k]) => k === action)![1]} signed for ${ids.length} ${ids.length === 1 ? "stream" : "streams"}.`,
      );
      setReason("");
    }).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  };

  let rows: [string, string][] = [];
  if (now !== null && picked.length > 0) {
    if (action === "pause")
      rows = [
        ["Streams", String(running.length)],
        ["Accrued frozen at", u(sum((x) => streamed(x, now), running))],
                ["Unstreamed · refundable", u(sum((x) => x.deposit - streamed(x, now), running))],
      ];
    else if (action === "resume")
      rows = [
        ["Streams", String(paused.length)],
        ["Frozen since", frozenSince !== null ? dayMonthYear(frozenSince) : "·"],
        ["Accrued, held", u(sum((x) => streamed(x, now), paused))],
        ["End moves out", frozenSince !== null ? `${Math.max(0, Math.round((now - frozenSince) / DAY))} days` : "·"],
      ];
    else if (action === "rebalance" && one) {
      const left = one.deposit - streamed(one, now);
      const span = newEnd - Math.max(now, one.start);
      rows = [
        ["Current rate", `${ratePerDay(ratePerDayRaw(one, now))} / day`],
        ["Streamed, kept", u(streamed(one, now))],
        ["Left to stream", u(left)],
        ["New rate", span > 0 ? `${ratePerDay((left * BigInt(DAY)) / BigInt(span))} / day` : "·"],
      ];
    } else if (action === "clawback")
      rows = [
        ["DAO vote", "0 of 3"],
        ["Recipient keeps", u(sum((x) => withdrawable(x, now)))],
        ["Back to treasury", u(sum((x) => x.deposit - streamed(x, now)))],
              ];
  }

  const cta =
    busy === "admin" ? "Signing…" :
    action === "clawback" ? "Propose clawback" :
    `Sign ${ACTIONS.find(([k]) => k === action)![1]}`;

  return (
    <main className={r.page}>
      <header className={r.head}>
        <div className={r.headText}>
          <h1 className={`${r.title} ah-display`}>Admin</h1>
        </div>
        <Chip variant="owed">Sender or DAO only</Chip>
      </header>

      <div className={r.cols}>
        <div className={r.col}>
          <Panel index="01" title="Change">
            {!ready || now === null ? (
              <Loading heights={[240]} />
            ) : !me ? (
              <Empty
                action={
                  <button type="button" className={f.textAction} onClick={openWallet}>
                    Connect wallet
                  </button>
                }
              >
                Connect the sender&apos;s wallet.
              </Empty>
            ) : options.length === 0 ? (
              <Empty action={<Link href="/create">Create Stream →</Link>}>No running streams to manage.</Empty>
            ) : (
              <div className={f.form}>
                <div className={f.field}>
                  <span className="ah-label">Stream</span>
                  <Select label="Stream" value={target} onChange={setTarget} options={options} />
                </div>

                <div className={f.field}>
                  <span className="ah-label">Action</span>
                  <div className={f.segment} role="group" aria-label="Action">
                    {ACTIONS.map(([k, l]) => (
                      <Button key={k} size="small" kind={action === k ? "ticket" : "outline"} aria-pressed={action === k} onClick={() => setAction(k)}>
                        {l}
                      </Button>
                    ))}
                  </div>
                </div>

                {action === "rebalance" && (
                  <label className={f.field}>
                    <span className="ah-label">New end date</span>
                    <input type="date" className={s.input} value={end} min={toInput(t + DAY)} onChange={(e) => setEnd(e.target.value)} />
                  </label>
                )}

                <label className={f.field}>
                  <span className="ah-label">Reason {action === "pause" || action === "clawback" ? "" : "· optional"}</span>
                  <textarea
                    className={`${s.input} ${s.textarea}`}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    maxLength={140}
                    placeholder={action === "clawback" ? "Milestone missed for six weeks" : "Builder on leave until January"}
                  />
                </label>

                {rows.length > 0 && <Breakdown rows={rows} />}

                {blocked && (
                  <span className={`${f.help} ${f.helpError}`} role="alert">
                    <span className={f.swatch} aria-hidden="true" />
                    {blocked}
                  </span>
                )}
                {error && <Notice>{error}</Notice>}
                {done && <p className={f.note}>{done}</p>}
                <Button glyph="→" className={f.wide} busy={busy === "admin"} disabled={Boolean(blocked)} onClick={sign}>
                  {cta}
                </Button>
              </div>
            )}
          </Panel>
        </div>

        <div className={r.col}>
          <Panel index="02" title="Picked" right={picked.length > 1 ? `${picked.length} streams` : undefined}>
            {now === null || picked.length === 0 ? (
              <Empty>Nothing picked.</Empty>
            ) : (
              <div className={s.settingsList}>
                {picked.map((x) => (
                  <div key={x.id} className={s.settingsCard}>
                    <div className={s.settingsHead}>
                      <Link href={`/streams/${x.id}`} className={s.settingsName}>
                        {contactName(x.recipient) ?? x.name}
                      </Link>
                      <span className={s.headEnd}>
                        <TokenChip token={x.token} />
                        <Chip variant={x.pausedAt !== null ? "blocked" : "resting"}>{x.pausedAt !== null ? "Paused" : "Streaming"}</Chip>
                      </span>
                    </div>
                    <StreamBar stream={x} now={now} />
                    <span className="ah-label">ends {dayMonthYear(x.end)}</span>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </main>
  );
}
