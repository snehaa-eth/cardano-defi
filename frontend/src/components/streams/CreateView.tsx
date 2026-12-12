"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ahead/Button";
import { Breakdown, Modal, modalStyles as ms } from "@/components/modal/Modal";
import { StreamNft } from "@/components/nft/StreamNft";
import f from "@/components/form/Form.module.css";
import { TokenPicker } from "@/components/form/TokenPicker";
import { TokenIcon } from "@/components/ahead/TokenIcon";
import r from "@/components/region/Region.module.css";
import { Panel } from "@/components/region/Region";
import { amt, dayMonthYear, looksLikeAddress, shortAddress, tryRaw, withUnit } from "@/lib/format";
import { NETWORKS } from "@/lib/networks";
import { useStore } from "@/lib/store";
import { feeOn, type Stream, type StreamToken } from "@/lib/stream";
import { type StreamTemplate, spanLabel, templateById, TEMPLATES } from "@/lib/templates";
import { testTicker } from "@/lib/tokens";
import s from "./Streams.module.css";

const DAY = 86_400;
const CLIFFS = [0, 7, 30];
/** "None", "7d", "6mo", "1y". */
const cliffLabel = (d: number) => (d === 0 ? "None" : d >= 365 && d % 365 === 0 ? `${d / 365}y` : d >= 90 ? `${Math.round(d / 30.4)}mo` : `${d}d`);

const toInput = (unix: number) => new Date(unix * 1000).toISOString().slice(0, 10);
/** A date input's day at 00:00 UTC. */
const fromInput = (v: string) => Math.floor(Date.parse(`${v}T00:00:00Z`) / 1000);

/**
 * Screen 3 · Create Stream. Name, recipient address, token, amount, start and end dates, an optional cliff. The preview
 * shows the rate per day and per second, the total fee (1%, taken at withdraw) and the Stream NFT the recipient will
 * hold. Review and Sign opens the summary; signing locks the deposit at the stream script and mints the NFT pair.
 */
export function CreateView() {
  const router = useRouter();
  const params = useSearchParams();
  const { me, balances, busy, create, openWallet, network, script } = useStore();
  const [title, setTitle] = useState("");
  const [recipient, setRecipient] = useState("");
  const [token, setToken] = useState<StreamToken>("USDCx");
  const [amount, setAmount] = useState("1000");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [cliffDays, setCliffDays] = useState<number>(0);
  const [review, setReview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [template, setTemplate] = useState<StreamTemplate | null>(null);

  /** One click fills the form with a template's terms, starting today. Everything stays editable. */
  const applyTemplate = (t: StreamTemplate) => {
    const now = Math.floor(Date.now() / 1000);
    setTemplate(t);
    setTitle(t.name);
    setToken(t.token);
    setAmount(t.amount);
    setStartDate(toInput(now));
    setEndDate(toInput(now + t.days * DAY));
    setCliffDays(t.cliffDays);
  };

  // Dates default to today → today + 30, set on the client so server and browser agree; ?template=… fills the rest.
  useEffect(() => {
    const t = templateById(params.get("template"));
    if (t) return applyTemplate(t);
    const today = Math.floor(Date.now() / 1000);
    setStartDate(toInput(today));
    setEndDate(toInput(today + 30 * DAY));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);
  const cliffs = CLIFFS.includes(cliffDays) ? CLIFFS : [...CLIFFS, cliffDays].sort((a, b) => a - b);

  const raw = tryRaw(amount);
  // A stream that starts today starts now, not at midnight: otherwise part of it would be accrued on creation.
  const today = Math.floor(Date.now() / 1000);
  const start = !startDate ? 0 : startDate === toInput(today) ? today : fromInput(startDate);
  const end = endDate ? fromInput(endDate) : 0;
  const span = end - start;
  const days = Math.round(span / DAY);
  const fee = raw ? feeOn(raw) : 0n;
  const perDay = raw && span > 0 ? (raw * BigInt(DAY)) / BigInt(span) : 0n;
  const perSecond = raw && span > 0 ? raw / BigInt(span) : 0n;
  const name = title.trim() || `${token} stream · ${shortAddress(recipient || "addr_test1…")}`;

  const problem =
    !me ? "Connect a wallet to sign." :
    script === null ? "The stream contract isn't built (blueprint/plutus.json is missing)." :
    raw === null || raw === 0n ? "Enter an amount above zero." :
    raw > balances[token] ? `More than your ${withUnit(amt(balances[token], "headline"), testTicker(token))}.` :
    !looksLikeAddress(recipient) ? `The recipient must be a ${NETWORKS[network].label} address (addr_test1…).` :
    new TextEncoder().encode(name).length > 60 ? "Keep the name under 60 bytes." :
    !startDate || !endDate || span <= 0 ? "The end date must be after the start date." :
    end <= today ? "The end date must be in the future." :
    cliffDays * DAY >= span ? "The cliff must end before the stream does." : null;

  const preview: Stream = {
    id: "",
    name,
    sender: me ?? "",
    recipient,
    token,
    deposit: raw ?? 0n,
    start,
    end,
    cliff: start + cliffDays * DAY,
    withdrawn: 0n,
    pausedAt: null,
    cancelledAt: null,
    nft: { policyId: script?.hash ?? "", assetName: "", burned: false },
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

      <section className={s.tplStrip} aria-label="Start from a template">
        <span className={s.tplStripLabel}>Start from a template</span>
        <div className={s.tplChips}>
          {TEMPLATES.map((t) => (
            <button
              key={t.id}
              type="button"
              className={s.tplChip}
              style={{ ["--tint" as string]: t.tint }}
              aria-pressed={template?.id === t.id}
              onClick={() => applyTemplate(t)}
              title={`${t.amount} ${t.token} over ${spanLabel(t.days)}${t.cliffDays ? `, ${spanLabel(t.cliffDays)} cliff` : ""}`}
            >
              {t.title}
            </button>
          ))}
          <Link href="/templates" className={s.tplAll}>
            All templates →
          </Link>
        </div>
        {template && (
          <p className={s.tplNote} role="status">
            Filled from <b>{template.title}</b>: {Number(template.amount).toLocaleString("en-US")} {template.token} over {spanLabel(template.days)}
            {template.cliffDays ? `, ${spanLabel(template.cliffDays)} cliff` : ", no cliff"}. Add the recipient and change anything before you sign.
          </p>
        )}
      </section>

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
              <label className={f.field}>
                <span className="ah-label">Name · on the NFT</span>
                <input className={s.input} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={name} maxLength={60} />
              </label>

              <label className={f.field}>
                <span className="ah-label">Recipient</span>
                <input
                  className={`${s.input} ${s.mono}`}
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value.trim())}
                  placeholder="addr_test1…"
                  spellCheck={false}
                />
                <span className={f.fieldFoot}>
                  <span className={f.help}>Gets the Stream NFT; whoever holds it withdraws.</span>
                  {me && (
                    <button type="button" className={f.textAction} onClick={() => setRecipient(me)}>
                      Send to myself
                    </button>
                  )}
                </span>
              </label>

              <div className={f.field}>
                <span className="ah-label">Token</span>
                <TokenPicker value={token} onChange={setToken} balances={me ? balances : undefined} />
              </div>

              <label className={f.field}>
                <span className="ah-label">Amount</span>
                <span className={f.amountBox}>
                  <input className={f.amountInput} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
                  <span className={`${f.amountUnit} ${f.amountUnitIcon}`}>
                    <TokenIcon token={token} size={18} />
                    {token}
                  </span>
                </span>
                <span className={f.fieldFoot}>
                  <span className={f.help}>Balance {withUnit(amt(balances[token], "headline"), testTicker(token))}</span>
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
                  {cliffs.map((d) => (
                    <Button key={d} size="small" kind={cliffDays === d ? "ticket" : "outline"} aria-pressed={cliffDays === d} onClick={() => setCliffDays(d)}>
                      {cliffLabel(d)}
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
              ["Network", NETWORKS[network].label],
              ["Recipient", recipient === me ? "You" : shortAddress(recipient)],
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
            <Button size="small" glyph="→" busy={busy === "create"} disabled={busy !== null} onClick={() => void sign()}>
              {busy === "create" ? "Sign in wallet, then wait for a block…" : "Sign and lock"}
            </Button>
          </div>
        </Modal>
      )}
    </main>
  );
}
