"use client";

import { ErrorToast } from "@/components/shell/ErrorToast";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState, useCallback } from "react";
import { Button } from "@/components/ahead/Button";
import { Chip, TokenChip } from "@/components/ahead/Chip";
import { Breakdown } from "@/components/modal/Modal";
import f from "@/components/form/Form.module.css";
import r from "@/components/region/Region.module.css";
import { Empty, Loading, Notice, Panel } from "@/components/region/Region";
import { PageHead } from "@/components/region/PageHead";
import { NETWORKS } from "@/lib/networks";
import { StreamBar } from "@/components/streams/StreamList";
import s from "@/components/streams/Streams.module.css";
import { amt, dayMonthYear, shortAddress, withUnit } from "@/lib/format";
import { contactName } from "@/lib/contacts";
import { Select, type SelectOption } from "@/components/form/Select";
import { useNow, useStore } from "@/lib/store";
import { finished, nftLabel, state, streamed, type Stream } from "@/lib/stream";

type Action = "pause" | "resume";
const ACTIONS: [Action, string][] = [
  ["pause", "Pause"],
  ["resume", "Resume"],
];
const DAY = 86_400;

/**
 * Screen 8 · Admin. Pause or resume one stream or a whole payroll batch, in one transaction signed by the sender's
 * key: the validator's Pause and Resume. Shows what freezes, and how far the end moves out, first. (Cancel is on the
 * stream's own screen.)
 */
export function AdminView() {
  const params = useSearchParams();
  const { ready, streams, me, busy, pause, resume, openWallet, network } = useStore();
  const now = useNow(100);
  const t = now ?? 0;

  const mine = streams.filter((x) => x.sender === me && !finished(x, t) && x.cancelledAt === null && (state(x, t) !== "done" || x.pausedAt !== null));
  const batches = [...new Set(mine.map((x) => x.batch).filter((b): b is string => b !== null))];
  const options: SelectOption[] = [
    ...batches.map((b) => {
      const n = mine.filter((x) => x.batch === b).length;
      return { value: `batch:${b}`, label: "Whole payroll batch", sub: `${n} streams at once`, mark: String(n), end: <Chip>Batch</Chip> };
    }),
    ...mine.map((x) => ({
      value: x.id,
      label: x.name,
      sub: `${nftLabel(x.id)} · to ${x.recipient ? (contactName(x.recipient) ?? shortAddress(x.recipient)) : "·"}`,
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
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const clearError = useCallback(() => setError(null), []);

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

  const running = picked.filter((x) => x.pausedAt === null);
  const paused = picked.filter((x) => x.pausedAt !== null);
  const token = picked[0]?.token ?? "USDM";
  const frozenSince = paused.reduce<number | null>((a, x) => (x.pausedAt !== null && (a === null || x.pausedAt < a) ? x.pausedAt : a), null);
  const sum = (fn: (x: Stream) => bigint, list = picked) => list.reduce((a, x) => a + fn(x), 0n);
  const u = (x: bigint) => withUnit(amt(x, "headline"), token);

  const blocked = !me
    ? "Connect the sender's wallet."
    : picked.length === 0
      ? "Pick a stream."
      : action === "pause" && running.length === 0
        ? "Everything picked is already paused."
        : action === "resume" && paused.length === 0
          ? "Nothing picked is paused."
          : busy !== null && busy !== "admin"
            ? "Another transaction is still confirming."
            : null;

  const sign = () => {
    setError(null);
    setDone(null);
    const ids = (action === "resume" ? paused : running).map((x) => x.id);
    (action === "pause" ? pause(ids) : resume(ids))
      .then(() => setDone(`${ACTIONS.find(([k]) => k === action)![1]} confirmed for ${ids.length} ${ids.length === 1 ? "stream" : "streams"}.`))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  };

  let rows: [string, string][] = [];
  if (now !== null && picked.length > 0) {
    if (action === "pause")
      rows = [
        ["Streams", String(running.length)],
        ["Earned so far (kept)", u(sum((x) => streamed(x, now), running))],
        ["Not yet paid · refunded if you cancel", u(sum((x) => x.deposit - streamed(x, now), running))],
      ];
    else if (action === "resume")
      rows = [
        ["Streams", String(paused.length)],
        ["Paused since", frozenSince !== null ? dayMonthYear(frozenSince) : "·"],
        ["Earned so far", u(sum((x) => streamed(x, now), paused))],
        ["End date moves by", frozenSince !== null ? `${Math.max(0, Math.round((now - frozenSince) / DAY))} days` : "·"],
      ];
  }

  const cta = busy === "admin" ? "Waiting for your wallet…" : `Sign ${ACTIONS.find(([k]) => k === action)![1]}`;

  return (
    <main className={r.page}>
      <PageHead
        kicker={`Cardano ${NETWORKS[network].label}`}
        title="Pause or resume"
        sub="Pause or resume one stream, or a whole payroll at once."
        actions={
          <>
            <Chip tone="pink">Sender only</Chip>
            <Link href="/streams" className={s.sideLink}>
              ← My streams
            </Link>
          </>
        }
      />

      <div className={r.cols}>
        <div className={r.col}>
          <Panel title="Change">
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
              <Empty action={<Link href="/create">New stream →</Link>}>No running streams to manage.</Empty>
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

                {rows.length > 0 && <Breakdown rows={rows} />}

                {blocked && (
                  <span className={`${f.help} ${f.helpError}`} role="alert">
                    <span className={f.swatch} aria-hidden="true" />
                    {blocked}
                  </span>
                )}
                <ErrorToast error={error} clear={clearError} />
                {done && <p className={f.note}>{done}</p>}
                <Button glyph="→" className={f.wide} busy={busy === "admin"} disabled={Boolean(blocked)} onClick={sign}>
                  {cta}
                </Button>
              </div>
            )}
          </Panel>
        </div>

        <div className={r.col}>
          <Panel title="Picked" right={picked.length > 1 ? `${picked.length} streams` : undefined}>
            {now === null || picked.length === 0 ? (
              <Empty>Nothing picked.</Empty>
            ) : (
              <div className={s.settingsList}>
                {picked.map((x) => (
                  <div key={x.id} className={s.settingsCard}>
                    <div className={s.settingsHead}>
                      <Link href={`/streams/${x.id}`} className={s.settingsName}>
                        {x.name}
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
