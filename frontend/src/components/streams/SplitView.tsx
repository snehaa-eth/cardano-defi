"use client";

import Link from "next/link";
import { CliffInfo, LabelWithInfo } from "@/components/form/InfoTip";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ahead/Button";
import btn from "@/components/ahead/Button.module.css";
import { TokenIcon } from "@/components/ahead/TokenIcon";
import f from "@/components/form/Form.module.css";
import { TokenPicker } from "@/components/form/TokenPicker";
import { Breakdown, Modal, modalStyles as ms } from "@/components/modal/Modal";
import r from "@/components/region/Region.module.css";
import { Empty, Panel } from "@/components/region/Region";
import { amt, dayMonthYear, looksLikeAddress, shortAddress, tryRaw, withUnit } from "@/lib/format";
import { NETWORKS } from "@/lib/networks";
import { bpsToPercent, evenShares, MAX_SPLIT, percentToBps, splitAmounts } from "@/lib/split";
import { useStore } from "@/lib/store";
import { feeOn, roles, type Stream, type StreamToken } from "@/lib/stream";
import { testTicker, TOKEN_INFO, tokenOn } from "@/lib/tokens";
import c from "./Create.module.css";
import { SplitGroup } from "./SplitGroup";

const DAY = 86_400;
const CLIFFS = [0, 7, 30] as const;

const toInput = (unix: number) => new Date(unix * 1000).toISOString().slice(0, 10);
/** A date input's day at 00:00 UTC. */
const fromInput = (v: string) => Math.floor(Date.parse(`${v}T00:00:00Z`) / 1000);

interface Share {
  address: string;
  percent: string;
}

/**
 * Split Streams: one payment streamed to up to 3 recipients, each with their own share (spec/stream.md, "Split
 * streams"). One transaction locks the total and mints a stream and a Stream NFT per recipient; each recipient then
 * withdraws on their own, and the sender pauses, resumes or cancels the whole split at once. Below the form, the
 * wallet's splits: as sender, every share with the group actions; as recipient, its own share.
 */
export function SplitView() {
  const { network } = useStore();
  return (
    <main className={`${r.page} ${c.page}`}>
      <header className={`${r.head} ${c.head}`}>
        <div className={r.headText}>
          <span className={c.kickerPill}>
            <span className={c.liveDot} aria-hidden="true" />
            Split stream · Cardano {NETWORKS[network].label}
          </span>
          <h1 className={`${c.h1} ah-display`}>Split Streams</h1>
          <p className={c.sub}>One payment, up to {MAX_SPLIT} recipients: each gets their own share, stream and NFT.</p>
        </div>
        <div className={r.headEnd}>
          <Link href="/create" className={`${btn.button} ${btn.outline} ${c.headLink}`}>
            <span className={btn.label}>Single stream →</span>
          </Link>
        </div>
      </header>
      <SplitForm />
      <MySplits />
    </main>
  );
}

function SplitForm() {
  const router = useRouter();
  const { me, balances, busy, createSplit, openWallet, network, script } = useStore();
  const [title, setTitle] = useState("");
  const [token, setToken] = useState<StreamToken>("USDCx");
  const [amount, setAmount] = useState("3000");
  const [shares, setShares] = useState<Share[]>(() => [
    { address: "", percent: "50" },
    { address: "", percent: "30" },
    { address: "", percent: "20" },
  ]);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [cliffDays, setCliffDays] = useState<number>(0);
  const [review, setReview] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Dates default to today → today + 30, set on the client so server and browser agree.
  useEffect(() => {
    const today = Math.floor(Date.now() / 1000);
    setStartDate(toInput(today));
    setEndDate(toInput(today + 30 * DAY));
  }, []);

  const raw = tryRaw(amount);
  // A stream that starts today starts now, not at midnight: otherwise part of it would be accrued on creation.
  const today = Math.floor(Date.now() / 1000);
  const start = !startDate ? 0 : startDate === toInput(today) ? today : fromInput(startDate);
  const end = endDate ? fromInput(endDate) : 0;
  const span = end - start;
  const days = Math.round(span / DAY);
  const name = title.trim() || `${token} split · ${shares.length} ways`;

  // The split, worked out as the validator will: each share's amount, the first taking the rounding remainder.
  const bps = shares.map((s) => percentToBps(s.percent));
  const sumBps = bps.reduce<number>((a, b) => a + (b ?? 0), 0);
  const addrs = shares.map((s) => s.address);
  const badPct = bps.findIndex((b) => b === null || b === 0);
  const badAddr = addrs.findIndex((a) => !looksLikeAddress(a, network === "mainnet"));
  let amounts: bigint[] | null = null;
  let splitProblem: string | null =
    badAddr >= 0 ? `Recipient ${badAddr + 1} must be a ${NETWORKS[network].label} address (${network === "mainnet" ? "addr1" : "addr_test1"}…).` :
    new Set(addrs).size !== addrs.length ? "A recipient appears twice: each gets their own share." :
    badPct >= 0 ? `Recipient ${badPct + 1}'s share must be a percentage above 0, with at most 2 decimals.` :
    sumBps !== 10_000 ? `The shares add up to ${bpsToPercent(sumBps)}%: they must add up to 100%.` : null;
  if (!splitProblem && raw) {
    try {
      amounts = splitAmounts(raw, bps as number[]);
    } catch (e) {
      splitProblem = e instanceof Error ? e.message : String(e);
    }
  }
  // Previews show the amounts as soon as the shares and total work out, even before every address is in.
  const previewAmounts = useMemo(() => {
    if (!raw || badPct >= 0 || sumBps !== 10_000) return null;
    try {
      return splitAmounts(raw, bps as number[]);
    } catch {
      return null;
    }
  }, [raw, badPct, sumBps, bps]);

  const problem =
    !me ? "Connect a wallet to sign." :
    script === null ? "The stream contract isn't built (blueprint/plutus.json is missing)." :
    !tokenOn(token, network) ? `${TOKEN_INFO[token].name} is only on Preprod: pick another token.` :
    raw === null || raw === 0n ? "Enter a total above zero." :
    raw > balances[token] ? `More than your ${withUnit(amt(balances[token], "headline"), testTicker(token, network))}.` :
    splitProblem ? splitProblem :
    new TextEncoder().encode(name).length > 50 ? "Keep the name under 50 bytes." :
    !startDate || !endDate || span <= 0 ? "The end date must be after the start date." :
    end <= today ? "The end date must be in the future." :
    cliffDays * DAY >= span ? "The cliff must end before the stream does." : null;

  const setShare = (i: number, patch: Partial<Share>) => setShares((rows) => rows.map((row, j) => (j === i ? { ...row, ...patch } : row)));
  const perDay = (x: bigint) => (span > 0 ? (x * BigInt(DAY)) / BigInt(span) : 0n);
  const who = (a: string, i: number) => (!a ? `Recipient ${i + 1}` : a === me ? "You" : shortAddress(a));

  const sign = async () => {
    if (problem || raw === null) return;
    setError(null);
    try {
      const ids = await createSplit({
        name,
        token,
        total: raw,
        start,
        end,
        cliff: start + cliffDays * DAY,
        recipients: shares.map((s, i) => ({ address: s.address, shareBps: bps[i]! })),
      });
      setReview(false);
      window.dispatchEvent(new CustomEvent("hf:streams-created", { detail: { ids, token, amount: amt(raw, "headline") } }));
      router.push(`/streams/${ids[0]}?new=1`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className={c.cols}>
      <div className={c.col}>
        <section className={c.card} aria-labelledby="split-terms">
          <div className={c.cardHead}>
            <h2 id="split-terms" className={c.cardTitle}>
              New split
            </h2>
            <span className={c.cardMeta}>Nothing is signed until you review</span>
          </div>
          <form
            id="split-form"
            className={c.form}
            onSubmit={(e) => {
              e.preventDefault();
              if (!problem) setReview(true);
            }}
          >
            <div className={c.field}>
              <span className="ah-label">Recipients · up to {MAX_SPLIT}, shares add up to 100%</span>
              <div className={c.splitRows}>
                {shares.map((row, i) => (
                  <div key={i} className={c.splitRow}>
                    <input
                      className={`${c.input} ${c.mono}`}
                      value={row.address}
                      onChange={(e) => setShare(i, { address: e.target.value.trim() })}
                      placeholder={network === "mainnet" ? "addr1…" : "addr_test1…"}
                      spellCheck={false}
                      aria-label={`Recipient ${i + 1} address`}
                    />
                    <span className={c.pctBox}>
                      <input
                        className={c.pctInput}
                        inputMode="decimal"
                        value={row.percent}
                        onChange={(e) => setShare(i, { percent: e.target.value })}
                        aria-label={`Recipient ${i + 1} share, percent`}
                      />
                      <span aria-hidden="true">%</span>
                    </span>
                    <button
                      type="button"
                      className={c.splitRemove}
                      onClick={() => setShares((rows) => rows.filter((_, j) => j !== i))}
                      disabled={shares.length <= 1}
                      aria-label={`Remove recipient ${i + 1}`}
                    >
                      ×
                    </button>
                    <span className={c.splitFigure}>
                      {previewAmounts
                        ? `${withUnit(amt(previewAmounts[i]!, "headline"), token)}${span > 0 ? ` · ${withUnit(amt(perDay(previewAmounts[i]!), "headline"), token)}/day` : ""}`
                        : "·"}
                    </span>
                  </div>
                ))}
              </div>
              <span className={f.fieldFoot}>
                <span className={`${f.help}${sumBps !== 10_000 ? ` ${f.helpError}` : ""}`}>
                  Total {bpsToPercent(sumBps)}% · each recipient gets their own Stream NFT
                </span>
                <span className={c.splitActions}>
                  {shares.length < MAX_SPLIT && (
                    <button type="button" className={f.textAction} onClick={() => setShares((rows) => [...rows, { address: "", percent: "0" }])}>
                      Add recipient
                    </button>
                  )}
                  <button
                    type="button"
                    className={f.textAction}
                    onClick={() => setShares((rows) => rows.map((row, i) => ({ ...row, percent: evenShares(rows.length)[i]! })))}
                  >
                    Split evenly
                  </button>
                  {me && !shares.some((s) => s.address === me) && (
                    <button
                      type="button"
                      className={f.textAction}
                      onClick={() => {
                        const empty = shares.findIndex((s) => !s.address);
                        setShare(empty >= 0 ? empty : 0, { address: me });
                      }}
                    >
                      Add myself
                    </button>
                  )}
                </span>
              </span>
            </div>

            <div className={c.field}>
              <span className="ah-label">Token</span>
              <TokenPicker network={network} value={token} onChange={setToken} balances={me ? balances : undefined} />
            </div>

            <label className={c.field}>
              <span className="ah-label">Total · split between the recipients</span>
              <span className={`${f.amountBox} ${c.amountBox}`}>
                <input className={f.amountInput} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
                <span className={`${f.amountUnit} ${f.amountUnitIcon}`}>
                  <TokenIcon token={token} size={18} />
                  {token}
                </span>
              </span>
              <span className={f.fieldFoot}>
                <span className={f.help}>Balance {withUnit(amt(balances[token], "headline"), testTicker(token, network))}</span>
                <button type="button" className={f.textAction} onClick={() => setAmount(amt(balances[token], "headline").replace(/,/g, ""))}>
                  Max
                </button>
              </span>
            </label>

            <div className={c.pair}>
              <label className={c.field}>
                <span className="ah-label">Start</span>
                <input type="date" className={c.input} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              </label>
              <label className={c.field}>
                <span className="ah-label">End</span>
                <input type="date" className={c.input} value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} />
              </label>
            </div>

            <div className={c.field}>
              <LabelWithInfo text="Cliff · the same for every recipient" infoLabel="What is a cliff?" info={<CliffInfo />} />
              <div className={f.segment} role="group" aria-label="Cliff">
                {CLIFFS.map((d) => (
                  <Button key={d} size="small" kind={cliffDays === d ? "ticket" : "outline"} aria-pressed={cliffDays === d} onClick={() => setCliffDays(d)}>
                    {d === 0 ? "None" : `${d} days`}
                  </Button>
                ))}
              </div>
            </div>

            <label className={c.field}>
              <span className="ah-label">Name · on each NFT, with the share</span>
              <input className={c.input} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={name} maxLength={50} />
            </label>

            {problem && (
              <span className={`${f.help} ${f.helpError}`} role="alert">
                <span className={f.swatch} aria-hidden="true" />
                {problem}
              </span>
            )}
            {!me ? (
              <Button className={f.wide} onClick={openWallet}>
                Connect wallet
              </Button>
            ) : (
              <Button type="submit" glyph="→" className={f.wide} disabled={Boolean(problem)}>
                Review and Sign
              </Button>
            )}
          </form>
        </section>
      </div>

      <aside className={`${c.col} ${c.side}`} aria-label="Preview">
        <section className={c.card}>
          <div className={c.cardHead}>
            <h2 className={c.cardTitle}>Preview</h2>
            {days > 0 && <span className={c.cardMeta}>{days} days</span>}
          </div>
          <dl className={c.rows}>
            {shares.map((s, i) => (
              <div key={i} className={c.row}>
                <dt>
                  {bpsToPercent(bps[i] ?? 0)}% · {who(s.address, i)}
                </dt>
                <dd>{previewAmounts ? withUnit(amt(previewAmounts[i]!, "headline"), token) : "·"}</dd>
              </div>
            ))}
            <div className={c.row}>
              <dt>Per day, all shares</dt>
              <dd>{raw && span > 0 ? withUnit(amt(perDay(raw), "headline"), token) : "·"}</dd>
            </div>
            <div className={c.row}>
              <dt>Cliff</dt>
              <dd>{cliffDays === 0 ? "None" : start ? dayMonthYear(start + cliffDays * DAY) : "·"}</dd>
            </div>
            <div className={c.row}>
              <dt>Fee · 1%, at withdraw</dt>
              <dd>{raw ? withUnit(amt(feeOn(raw), "headline"), token) : "·"}</dd>
            </div>
            <div className={c.row}>
              <dt>Transactions to sign</dt>
              <dd>1</dd>
            </div>
            <div className={`${c.row} ${c.rowTotal}`}>
              <dt>You lock</dt>
              <dd>{raw ? withUnit(amt(raw, "headline"), token) : "·"}</dd>
            </div>
          </dl>
        </section>
      </aside>

      {review && raw !== null && amounts && (
        <Modal label="Review" title={`Split between ${shares.length}`} onClose={() => setReview(false)}>
          <Breakdown
            rows={[
              ["Network", NETWORKS[network].label],
              ...shares.map((s, i): [string, string] => [
                `${who(s.address, i)} · ${bpsToPercent(bps[i]!)}%`,
                `${withUnit(amt(amounts![i]!, "headline"), token)} · ${withUnit(amt(perDay(amounts![i]!), "headline"), token)}/day`,
              ]),
              ["Window", `${dayMonthYear(start)} → ${dayMonthYear(end)}`],
              ["Cliff", cliffDays === 0 ? "None" : `${cliffDays} days`],
              ["Fee · 1% on withdraw", withUnit(amt(feeOn(raw), "headline"), token)],
              ["You lock now", withUnit(amt(raw, "headline"), token)],
            ]}
          />
          <p className={ms.note}>
            One transaction: each recipient gets their own stream and Stream NFT, and withdraws on their own. You can pause,
            resume or cancel the whole split at once; a cancel leaves each recipient exactly what they earned.
          </p>
          {error && <p className={ms.note}>{error}</p>}
          <div className={ms.actions}>
            <Button kind="outline" size="small" onClick={() => setReview(false)}>
              Edit
            </Button>
            <Button size="small" glyph="→" busy={busy === "create"} disabled={busy !== null} onClick={() => void sign()}>
              {busy === "create" ? "Sign in wallet, then wait for a block…" : "Sign and lock"}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** The split's name: each share's NFT is named "<name> · <share>%". */
const groupName = (s: Stream) => s.name.replace(/ · \d+(\.\d+)?%$/, "");

/** The wallet's split streams, one panel per split: as sender with every share and the group actions. */
function MySplits() {
  const { ready, me, streams } = useStore();
  const groups = useMemo(() => {
    const byGroup = new Map<string, Stream[]>();
    for (const s of streams) {
      if (!s.group || s.nft.burned) continue;
      byGroup.set(s.group, [...(byGroup.get(s.group) ?? []), s]);
    }
    return [...byGroup.values()].map((members) => members.sort((a, b) => b.shareBps - a.shareBps));
  }, [streams]);
  if (!ready) return null;
  const sent = groups.filter((g) => roles(g[0]!, me).sender);
  const received = groups.filter((g) => !roles(g[0]!, me).sender);
  return (
    <section className={c.splitList} aria-label="Your split streams">
      <h2 className={`${c.cardTitle} ${c.splitListTitle}`}>Your split streams</h2>
      {!me && <Empty>Connect a wallet to see the splits you send and receive.</Empty>}
      {me && groups.length === 0 && <Empty>No split streams yet on this network. Create one above.</Empty>}
      {sent.map((g) => (
        <SplitGroup key={g[0]!.group} m={g[0]!} title={`${groupName(g[0]!)} · ${g.length} recipients`} />
      ))}
      {received.map((g) =>
        g.map((s) => (
          <Panel key={s.id} title={groupName(s)} right={<Link href={`/streams/${s.id}`}>Open →</Link>}>
            <p className={ms.note}>
              Your {bpsToPercent(s.shareBps)}% share of a split payment: {withUnit(amt(s.deposit, "headline"), s.token)}. It streams and withdraws on its own.
            </p>
          </Panel>
        )),
      )}
    </section>
  );
}
