"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ahead/Button";
import { Breakdown, Modal, modalStyles as ms } from "@/components/modal/Modal";
import { StreamNft } from "@/components/nft/StreamNft";
import f from "@/components/form/Form.module.css";
import r from "@/components/region/Region.module.css";
import { Panel } from "@/components/region/Region";
import { Select } from "@/components/form/Select";
import { amt, dayMonthYear, shortAddress, tryRaw, withUnit } from "@/lib/format";
import { CONTACTS, ME, nftAssetName, NFT_POLICY } from "@/lib/mock";
import { useStore } from "@/lib/store";
import { feeOn, TOKENS, type Stream, type Token } from "@/lib/stream";
import s from "./Streams.module.css";

const DAY = 86_400;
const CLIFFS = [0, 7, 30] as const;
const PEOPLE = Object.entries(CONTACTS).filter(([a, c]) => a !== ME && c.role !== "Fees");

const toInput = (unix: number) => new Date(unix * 1000).toISOString().slice(0, 10);
/** A date input's day at 00:00 UTC. */
const fromInput = (v: string) => Math.floor(Date.parse(`${v}T00:00:00Z`) / 1000);

/**
 * Screen 3 · Create Stream. Recipient, token, amount, start and end dates, an optional cliff. The preview shows the
 * rate per day and per second, the total fee (1%, taken at withdraw) and the Stream NFT the recipient will hold.
 * Review and Sign opens the summary; signing locks the deposit and mints the NFT.
 */
export function CreateView() {
  const router = useRouter();
  const { me, balances, busy, create, openWallet } = useStore();
  const [recipient, setRecipient] = useState(PEOPLE[0]![0]);
  const [pasting, setPasting] = useState(false);
  const [token, setToken] = useState<Token>("USDM");
  const [amount, setAmount] = useState("1000");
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
  const start = startDate ? fromInput(startDate) : 0;
  const end = endDate ? fromInput(endDate) : 0;
  const span = end - start;
  const days = Math.round(span / DAY);
  const fee = raw ? feeOn(raw) : 0n;
  const perDay = raw && span > 0 ? (raw * BigInt(DAY)) / BigInt(span) : 0n;
  const perSecond = raw && span > 0 ? raw / BigInt(span) : 0n;
  const name = `${(CONTACTS[recipient]?.name ?? "Stream")} · ${token} stream`;

  const problem =
    !me ? "Connect a wallet to sign." :
    raw === null || raw === 0n ? "Enter an amount above zero." :
    raw > balances[token] ? `More than your ${withUnit(amt(balances[token], "headline"), `t${token}`)}.` :
    !/^addr(_test)?1[0-9a-z]{20,}$/.test(recipient) ? "The recipient must be a Cardano address (addr_test1…)." :
    !startDate || !endDate || span <= 0 ? "The end date must be after the start date." :
    cliffDays * DAY >= span ? "The cliff must end before the stream does." : null;

  const preview: Stream = {
    id: "S-new",
    name,
    sender: me ?? ME,
    recipient,
    token,
    deposit: raw ?? 0n,
    base: 0n,
    start,
    end,
    cliff: start + cliffDays * DAY,
    withdrawn: 0n,
    pausedAt: null,
    cancelledAt: null,
    settled: null,
    nft: { no: 0, policyId: NFT_POLICY, assetName: nftAssetName("S-new"), burned: false },
    batch: null,
    events: [],
  };

  const sign = async () => {
    if (problem || raw === null) return;
    setError(null);
    try {
      const [id] = await create([{ name, recipient, token, deposit: raw, start, end, cliff: start + cliffDays * DAY }]);
      setReview(false);
      router.push(`/streams/${id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <main className={r.page}>
      <header className={r.head}>
        <div className={r.headText}>
          <h1 className={`${r.title} ah-display`}>Create stream</h1>
        </div>
      </header>

      <div className={r.cols}>
        <div className={r.col}>
          <Panel index="01" title="Terms">
            <form
              className={f.form}
              onSubmit={(e) => {
                e.preventDefault();
                if (!problem) setReview(true);
              }}
            >
              <div className={f.field}>
                <span className="ah-label">Recipient</span>
                <Select
                  label="Recipient"
                  value={pasting ? "paste" : recipient}
                  onChange={(v) => {
                    if (v === "paste") {
                      setPasting(true);
                      setRecipient("");
                    } else {
                      setPasting(false);
                      setRecipient(v);
                    }
                  }}
                  options={[
                    ...PEOPLE.map(([a, c]) => ({ value: a, label: c.name, sub: `${c.role} · ${shortAddress(a)}` })),
                    { value: "paste", label: "Other address", sub: "Paste addr_test1…", mark: "+", owed: true },
                  ]}
                />
                {pasting && (
                  <input
                    className={`${s.input} ${s.mono}`}
                    value={recipient}
                    onChange={(e) => setRecipient(e.target.value.trim())}
                    placeholder="addr_test1…"
                    aria-label="Recipient address"
                    spellCheck={false}
                    autoFocus
                  />
                )}
              </div>

              <div className={f.field}>
                <span className="ah-label">Token</span>
                <div className={f.segment} role="group" aria-label="Token">
                  {TOKENS.map((t) => (
                    <Button key={t} size="small" kind={token === t ? "ticket" : "outline"} aria-pressed={token === t} onClick={() => setToken(t)}>
                      {t}
                    </Button>
                  ))}
                </div>
              </div>

              <label className={f.field}>
                <span className="ah-label">Amount</span>
                <span className={f.amountBox}>
                  <input className={f.amountInput} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
                  <span className={f.amountUnit}>{token}</span>
                </span>
                <span className={f.fieldFoot}>
                  <span className={f.help}>Balance {withUnit(amt(balances[token], "headline"), `t${token}`)}</span>
                  <button type="button" className={f.textAction} onClick={() => setAmount(amt(balances[token], "headline").replace(/,/g, ""))}>
                    Max
                  </button>
                </span>
              </label>

              <div className={s.fieldRow}>
                <label className={f.field}>
                  <span className="ah-label">Start</span>
                  <input type="date" className={s.input} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                </label>
                <label className={f.field}>
                  <span className="ah-label">End</span>
                  <input type="date" className={s.input} value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} />
                </label>
              </div>

              <div className={f.field}>
                <span className="ah-label">Cliff</span>
                <div className={f.segment} role="group" aria-label="Cliff">
                  {CLIFFS.map((d) => (
                    <Button key={d} size="small" kind={cliffDays === d ? "ticket" : "outline"} aria-pressed={cliffDays === d} onClick={() => setCliffDays(d)}>
                      {d === 0 ? "None" : `${d}d`}
                    </Button>
                  ))}
                </div>
              </div>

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
          </Panel>
        </div>

        <div className={r.col}>
          <Panel index="02" title="Preview" right={days > 0 ? `${days} days` : undefined}>
            <Breakdown
              rows={[
                ["Per day", raw ? withUnit(amt(perDay, "headline"), token) : "·"],
                ["Per second", raw ? withUnit(amt(perSecond, "exact"), token) : "·"],
                ["Cliff", cliffDays === 0 ? "None" : start ? dayMonthYear(start + cliffDays * DAY) : "·"],
                ["Fee · 1%", raw ? withUnit(amt(fee, "headline"), token) : "·"],
              ]}
            />
          </Panel>
          <Panel index="03" title="Stream NFT">
            {start > 0 && end > 0 ? <StreamNft stream={preview} now={null} small preview /> : null}
          </Panel>
        </div>
      </div>

      {review && raw !== null && (
        <Modal label="Review" title="Lock and stream" onClose={() => setReview(false)}>
          <Breakdown
            rows={[
              ["Recipient", CONTACTS[recipient]?.name ?? `${recipient.slice(0, 14)}…`],
              ["Window", `${dayMonthYear(start)} → ${dayMonthYear(end)}`],
              ["Cliff", cliffDays === 0 ? "None" : `${cliffDays} days`],
              ["Rate", `${withUnit(amt(perDay, "headline"), token)} / day`],
              ["Fee · 1% on withdraw", withUnit(amt(fee, "headline"), token)],
              ["You lock now", withUnit(amt(raw, "headline"), token)],
            ]}
          />
          {error && <p className={ms.note}>{error}</p>}
          <div className={ms.actions}>
            <Button kind="outline" size="small" onClick={() => setReview(false)}>
              Edit
            </Button>
            <Button size="small" glyph="→" busy={busy === "create"} onClick={() => void sign()}>
              {busy === "create" ? "Signing…" : "Sign and lock"}
            </Button>
          </div>
        </Modal>
      )}
    </main>
  );
}
