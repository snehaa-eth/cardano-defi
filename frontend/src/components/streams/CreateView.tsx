"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ExplainStream } from "@/components/ai/Explain";
import { type AiFill, SentenceFill } from "@/components/ai/SentenceFill";
import { Button } from "@/components/ahead/Button";
import btn from "@/components/ahead/Button.module.css";
import { Breakdown, Modal, modalStyles as ms } from "@/components/modal/Modal";
import { StreamNft } from "@/components/nft/StreamNft";
import f from "@/components/form/Form.module.css";
import { TokenPicker } from "@/components/form/TokenPicker";
import { TokenIcon } from "@/components/ahead/TokenIcon";
import { PayFrom } from "@/components/team/PayFrom";
import { when } from "@/components/team/bits";
import { ask, asked, HOUR, isRegistered, nowMs, teamError, useTeam } from "@/components/team/useTeam";
import { morphName, TemplateMorph } from "@/components/templates/TemplateMorph";
import r from "@/components/region/Region.module.css";
import { amt, dayMonthYear, looksLikeAddress, shortAddress, tryRaw, withUnit } from "@/lib/format";
import { NETWORKS } from "@/lib/networks";
import { type CreatePrefill, readCreatePrefill } from "@/lib/prefill";
import { useStore } from "@/lib/store";
import { feeOn, type Stream, type StreamToken } from "@/lib/stream";
import { TEMPLATES, templateHref } from "@/lib/templates";
import { testTicker, TOKEN_INFO, tokenOn, tokenUnit } from "@/lib/tokens";
import c from "./Create.module.css";

const DAY = 86_400;
const CLIFFS = [0, 7, 30] as const;

const toInput = (unix: number) => new Date(unix * 1000).toISOString().slice(0, 10);
/** A date input's day at 00:00 UTC. */
const fromInput = (v: string) => Math.floor(Date.parse(`${v}T00:00:00Z`) / 1000);

type FieldKey = keyof CreatePrefill;

/**
 * Screen 3 · Create Stream. The AI command bar and the templates start it; then recipient, token and amount, dates and
 * an optional cliff, with the NFT's name under More options. The sticky summary on the right shows the Stream NFT the
 * recipient will hold and the rate per day and per second, the cliff and the fee (1%, taken at withdraw). Review and
 * Sign opens the summary; signing locks the deposit at the stream script and mints the NFT pair.
 *
 * The form can be pre-filled from the query string (lib/prefill: templates, the AI bar). It reads the query with
 * useSearchParams, so it sits in a Suspense boundary: a static prerender shows the bare page until the client renders.
 */
export function CreateView() {
  return (
    <Suspense fallback={<CreateShell />}>
      <CreateForm />
    </Suspense>
  );
}

/** The page header. `morph` names it after the template that opened it, so that template's card morphs into it. */
function CreateHead({ morph }: { morph?: string | null }) {
  const { network } = useStore();
  return (
    <TemplateMorph name={morph}>
      <header className={`${r.head} ${c.head}`}>
        <div className={r.headText}>
          <span className={c.kickerPill}>
            <span className={c.liveDot} aria-hidden="true" />
            New stream · Cardano {NETWORKS[network].label}
          </span>
          <h1 className={`${c.h1} ah-display`}>Create stream</h1>
          <p className={c.sub}>Lock a deposit once; it streams to the recipient every second.</p>
        </div>
        <div className={r.headEnd}>
          <Link href="/split" className={`${btn.button} ${btn.outline} ${c.headLink} ${c.phoneOnly}`}>
            <span className={btn.label}>Split →</span>
          </Link>
          <Link href="/payroll" className={`${btn.button} ${btn.outline} ${c.headLink}`}>
            <span className={btn.label}>Batch payroll →</span>
          </Link>
        </div>
      </header>
    </TemplateMorph>
  );
}

function CreateShell() {
  return (
    <main className={`${r.page} ${c.page}`}>
      <CreateHead />
    </main>
  );
}

/** The short name a template goes by in the chip row. */
const chipName = (name: string, category: string) => (category === "Contractor" || category === "Advisor" ? category : name);

function CreateForm() {
  const router = useRouter();
  const query = useSearchParams().toString();
  const { me, wallet, balances: myBalances, busy, create, openWallet, network, script, lastTx } = useStore();
  // Who pays: the connected wallet, or a team whose members then approve.
  const [teamId, setTeamId] = useState<string | null>(null);
  const { data: team } = useTeam(teamId);
  const [step, setStep] = useState<string | null>(null);
  const balances = teamId ? (team?.balances ?? myBalances) : myBalances;
  // The latest transaction, read after `create` resolves (the closure's copy would be the one before signing).
  const lastTxRef = useRef(lastTx);
  lastTxRef.current = lastTx;
  // The template this page was opened from (its title is in the query), for the card → header morph.
  const fromTemplate = useMemo(() => {
    const title = new URLSearchParams(query).get("title");
    return TEMPLATES.find((t) => t.kind === "create" && t.title === title)?.id ?? null;
  }, [query]);
  const [title, setTitle] = useState("");
  const [recipient, setRecipient] = useState("");
  const [token, setToken] = useState<StreamToken>("USDCx");
  const [amount, setAmount] = useState("1000");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [cliffDays, setCliffDays] = useState<number>(0);
  const [review, setReview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The client's clock, for the template links' dates (unset on the server, so both renders agree).
  const [now, setNow] = useState<number | null>(null);
  // Fields a pre-fill just set: they pulse mint once. And whether the AI asked for the recipient.
  const [pulse, setPulse] = useState<Set<FieldKey>>(() => new Set());
  const [wantRecipient, setWantRecipient] = useState(false);
  const pulseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recipientRef = useRef<HTMLInputElement>(null);

  // Dates default to today → today + 30, set on the client so server and browser agree.
  useEffect(() => {
    const today = Math.floor(Date.now() / 1000);
    setStartDate(toInput(today));
    setEndDate(toInput(today + 30 * DAY));
    setNow(today * 1000);
  }, []);

  useEffect(() => () => {
    if (pulseTimer.current) clearTimeout(pulseTimer.current);
  }, []);

  // A pre-fill sets only the fields it carries; the rest keep what the form has. It never submits: any open review is
  // closed, so the user always reviews the new terms before signing.
  const apply = useCallback((p: CreatePrefill) => {
    if (p.title !== undefined) setTitle(p.title);
    if (p.recipient !== undefined) setRecipient(p.recipient.trim());
    if (p.token !== undefined) setToken(p.token);
    if (p.amount !== undefined) setAmount(p.amount);
    if (p.start !== undefined) setStartDate(p.start);
    if (p.end !== undefined) setEndDate(p.end);
    if (p.cliff !== undefined) setCliffDays(p.cliff);
    setReview(false);
    setError(null);
    const keys = (Object.keys(p) as FieldKey[]).filter((k) => p[k] !== undefined);
    if (keys.length) {
      setPulse(new Set(keys));
      if (pulseTimer.current) clearTimeout(pulseTimer.current);
      pulseTimer.current = setTimeout(() => setPulse(new Set()), 950);
    }
  }, []);

  // Re-applied whenever the query string changes, not only on mount: the AI bar pushes a new /create?… while the page
  // is open. Declared after the date defaults, so on mount the pre-filled dates win.
  useEffect(() => {
    if (!query) return;
    const q = new URLSearchParams(query);
    const t = q.get("team");
    if (t) setTeamId(t);
    apply(readCreatePrefill(q));
  }, [query, apply]);

  // The AI read everything but the recipient: point at the one field left.
  const onFill = useCallback((fill: AiFill) => {
    if (fill.missing.some((m) => /recipient/i.test(m))) {
      setWantRecipient(true);
      setTimeout(() => recipientRef.current?.focus({ preventScroll: false }), 120);
    } else setWantRecipient(false);
  }, []);

  const waitingFor = teamId ? team?.requests.find((x) => x.state === "open" || x.state === "ready") : undefined;
  const raw = tryRaw(amount);
  // A stream that starts today starts now, not at midnight: otherwise part of it would be accrued on creation.
  const today = Math.floor(Date.now() / 1000);
  // A team's stream starts when its approvals close, so a late approval never back-dates the pay.
  const approveBy = today + 24 * 3600;
  const picked = !startDate ? 0 : startDate === toInput(today) ? today : fromInput(startDate);
  const start = teamId && picked ? Math.max(picked, approveBy) : picked;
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
    !tokenOn(token, network) ? `${TOKEN_INFO[token].name} is only on Preprod: pick another token.` :
    teamId && !team ? "Reading the team's balance…" :
    waitingFor ? "Finish the open request first." :
    teamId && !title.trim() ? "Say who this is for." :
    raw === null || raw === 0n ? "Enter an amount above zero." :
    raw > balances[token] ? `More than ${teamId ? `${team?.team.name}'s` : "your"} ${withUnit(amt(balances[token], "headline"), testTicker(token, network))}.` :
    !looksLikeAddress(recipient, network === "mainnet") ? `The recipient must be a ${NETWORKS[network].label} address (${network === "mainnet" ? "addr1" : "addr_test1"}…).` :
    new TextEncoder().encode(name).length > 60 ? "Keep the name under 60 bytes." :
    !startDate || !endDate || span <= 0 ? "The end date must be after the start date." :
    end <= today ? "The end date must be in the future." :
    cliffDays * DAY >= span ? "The cliff must end before the stream does." : null;

  const preview: Stream = {
    id: "",
    name,
    sender: team?.address ?? me ?? "",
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
    group: null,
    shareBps: 10_000,
    events: [],
  };

  const sign = async () => {
    if (problem || raw === null) return;
    setError(null);
    try {
      const ids = await create([{ name, recipient, token, deposit: raw, start, end, cliff: start + cliffDays * DAY }]);
      setReview(false);
      // The celebration overlay and the "new stream" banner listen for this (components/motion).
      const tx = lastTxRef.current;
      window.dispatchEvent(
        new CustomEvent("hf:streams-created", {
          detail: { ids, ...(tx && tx.label.startsWith("Create") ? { txHash: tx.hash } : {}), token, amount: amt(raw, "headline") },
        }),
      );
      router.push(`/streams/${ids[0]}?new=1`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const askTeam = async () => {
    if (problem || raw === null || !team || !wallet) return;
    setError(null);
    const deadline = nowMs() + 24 * HOUR;
    const begins = Math.max(start * 1000, deadline);
    const unit = tokenUnit(token, network);
    try {
      const x = await ask(
        team.team,
        wallet.id,
        { kind: "create", title: `${withUnit(amt(raw, "headline").replace(/\.00$/, ""), token)} to ${title.trim()}`, deadline },
        async (t, from) => {
          const { built, ids } = await t.create(
            from,
            [{ recipient, label: name, tokenPolicy: unit.policy, tokenName: unit.name, amount: raw, startTime: begins, cliffTime: begins + cliffDays * DAY * 1000, endTime: end * 1000 }],
            { register: !(await isRegistered(t, team.team)), until: deadline },
          );
          return asked(built, ids);
        },
        setStep,
      );
      router.push(`/r/${x.id}`);
    } catch (e) {
      setError(teamError(e));
      setStep(null);
    }
  };

  const pf = (k: FieldKey) => (pulse.has(k) ? ` ${c.pulse}` : "");

  return (
    <main className={`${r.page} ${c.page}`}>
      <CreateHead morph={fromTemplate ? morphName(fromTemplate) : null} />

      {teamId && (
        <div className={c.payer}>
          <PayFrom value={teamId} onChange={setTeamId} />
          {waitingFor && (
            <Link href={`/r/${waitingFor.id}`} className={c.waiting}>
              <span>Finish {team!.team.name}&apos;s open request first.</span>
              <b>Open →</b>
            </Link>
          )}
        </div>
      )}

      <section className={c.start} aria-label="Start">
        <SentenceFill kind="create" onFill={onFill} />
        <div className={c.from}>
          <span className={c.fromLabel}>or start from:</span>
          <div className={c.chips}>
            {TEMPLATES.filter((t) => t.kind === "create").map((t) => {
              const href = templateHref(t, now);
              return (
                <Link
                  key={t.id}
                  href={href}
                  scroll={false}
                  className={c.tpl}
                  // Clicking the template already in the URL doesn't change the query: apply it here as well.
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey) apply(readCreatePrefill(new URLSearchParams(href.split("?")[1])));
                  }}
                >
                  <TokenIcon token={t.token} size={16} />
                  {chipName(t.name, t.category)}
                </Link>
              );
            })}
            <Link href="/templates" className={c.seeAll}>
              See all templates →
            </Link>
          </div>
        </div>
      </section>

      <div className={c.cols}>
        <div className={c.col}>
          <section className={c.card} aria-labelledby="create-terms">
            <div className={c.cardHead}>
              <h2 id="create-terms" className={c.cardTitle}>
                Terms
              </h2>
              <span className={c.cardMeta}>Nothing is signed until you review</span>
            </div>
            <form
              id="create-form"
              className={c.form}
              onSubmit={(e) => {
                e.preventDefault();
                if (!problem) setReview(true);
              }}
            >
              {!teamId && <PayFrom value={teamId} onChange={setTeamId} />}
              {teamId && (
                <label className={c.field}>
                  <span className="ah-label">For</span>
                  <input className={c.input} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Maya, design" maxLength={60} />
                  <span className={f.help}>Your team sees this, and so can anyone on chain.</span>
                </label>
              )}

              <label className={`${c.field}${pf("recipient")}`}>
                <span className="ah-label">Recipient</span>
                <input
                  ref={recipientRef}
                  className={`${c.input} ${c.mono}${wantRecipient && !recipient ? ` ${c.want}` : ""}`}
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value.trim())}
                  placeholder={network === "mainnet" ? "addr1…" : "addr_test1…"}
                  spellCheck={false}
                  aria-invalid={wantRecipient && !recipient ? true : undefined}
                />
                <span className={f.fieldFoot}>
                  <span className={f.help}>
                    {wantRecipient && !recipient ? "The sentence had no address: paste the recipient's." : "Gets the Stream NFT; whoever holds it withdraws."}
                  </span>
                  {me && (
                    <button type="button" className={f.textAction} onClick={() => setRecipient(me)}>
                      Send to myself
                    </button>
                  )}
                </span>
              </label>

              <div className={`${c.field}${pf("token")}`}>
                <span className="ah-label">Token</span>
                <TokenPicker network={network} value={token} onChange={setToken} balances={me ? balances : undefined} />
              </div>

              <label className={`${c.field}${pf("amount")}`}>
                <span className="ah-label">Amount</span>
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
                <label className={`${c.field}${pf("start")}`}>
                  <span className="ah-label">{teamId ? "Starts when approval closes" : "Start"}</span>
                  {teamId && picked <= approveBy ? (
                    <span className={`${c.input} ${c.fixed}`}>{when(approveBy * 1000)}</span>
                  ) : (
                    <input type="date" className={c.input} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                  )}
                </label>
                <label className={`${c.field}${pf("end")}`}>
                  <span className="ah-label">End</span>
                  <input type="date" className={c.input} value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} />
                </label>
              </div>

              <div className={`${c.field}${pf("cliff")}`}>
                <span className="ah-label">Cliff</span>
                <div className={f.segment} role="group" aria-label="Cliff">
                  {CLIFFS.map((d) => (
                    <Button key={d} size="small" kind={cliffDays === d ? "ticket" : "outline"} aria-pressed={cliffDays === d} onClick={() => setCliffDays(d)}>
                      {d === 0 ? "None" : `${d} days`}
                    </Button>
                  ))}
                </div>
              </div>

              {!teamId && <details className={`${c.more}${pf("title")}`}>
                <summary>
                  <span className={c.chev} aria-hidden="true">
                    ›
                  </span>
                  More options
                  <span className={c.moreValue}>Name: {name}</span>
                </summary>
                <label className={c.moreBody}>
                  <span className="ah-label">Name · on the NFT</span>
                  <input className={c.input} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={name} maxLength={60} />
                </label>
              </details>}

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
                  {teamId ? "Review" : "Review and Sign"}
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
            {start > 0 && end > 0 ? <StreamNft stream={preview} now={null} small preview /> : <div className={c.nftEmpty}>Pick dates to see the NFT</div>}
            <dl className={c.rows}>
              <div className={c.row}>
                <dt>Per day</dt>
                <dd>{raw ? withUnit(amt(perDay, "headline"), token) : "·"}</dd>
              </div>
              <div className={c.row}>
                <dt>Per second</dt>
                <dd>{raw ? withUnit(amt(perSecond, "exact"), token) : "·"}</dd>
              </div>
              <div className={c.row}>
                <dt>Cliff</dt>
                <dd>{cliffDays === 0 ? "None" : start ? dayMonthYear(start + cliffDays * DAY) : "·"}</dd>
              </div>
              <div className={c.row}>
                <dt>Fee · 1%, at withdraw</dt>
                <dd>{raw ? withUnit(amt(fee, "headline"), token) : "·"}</dd>
              </div>
              <div className={`${c.row} ${c.rowTotal}`}>
                <dt>{team ? `${team.team.name} locks` : "You lock"}</dt>
                <dd>{raw ? withUnit(amt(raw, "headline"), token) : "·"}</dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>

      {/* The phone bar is fixed to the viewport: the shell's page frame is transformed (its entrance), which would pin a
          fixed child to the frame instead, so it is portalled to <body>. */}
      {now !== null &&
        createPortal(
          <div className={c.mobileBar}>
            <span className={c.mobileRate}>
              {raw && perDay > 0n ? `${withUnit(amt(perDay, "headline"), token)}/day` : "·"}
              {days > 0 && <small> · {days} days</small>}
            </span>
            {!me ? (
              <button type="button" className={c.mobileGo} onClick={openWallet}>
                <span className={c.mobileStub} aria-hidden="true">→</span>
                Connect wallet
              </button>
            ) : (
              <button type="submit" form="create-form" className={c.mobileGo} disabled={Boolean(problem)} title={problem ?? undefined}>
                <span className={c.mobileStub} aria-hidden="true">→</span>
                Review
              </button>
            )}
          </div>,
          document.body,
        )}

      {review && raw !== null && (
        <Modal label="Review" title={team ? `Ask ${team.team.name}` : "Lock and stream"} onClose={() => setReview(false)}>
          {team ? (
            <>
              <Breakdown
                total={false}
                rows={[
                  ["To", title.trim()],
                  ["Amount", withUnit(amt(raw, "headline"), token)],
                  ["Per day", withUnit(amt(perDay, "headline"), token)],
                  ["Starts", when(start * 1000)],
                ]}
              />
              <p className={ms.note}>
                {team.team.required === 1 ? "Your approval is enough." : `${team.team.required! - 1} more must approve by ${when(approveBy * 1000)}.`} The first time, your wallet may also ask to set
                aside 5 ADA. It stays yours.
              </p>
            </>
          ) : (
            <>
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
          <ExplainStream stream={preview} />
            </>
          )}
          {error && <p className={ms.note}>{error}</p>}
          <div className={ms.actions}>
            <Button kind="outline" size="small" onClick={() => setReview(false)}>
              Edit
            </Button>
            {team ? (
              <Button size="small" glyph="→" busy={step !== null} onClick={() => void askTeam()}>
                {step ?? "Approve and ask"}
              </Button>
            ) : (
            <Button size="small" glyph="→" busy={busy === "create"} disabled={busy !== null} onClick={() => void sign()}>
              {busy === "create" ? "Sign in wallet, then wait for a block…" : "Sign and lock"}
            </Button>
            )}
          </div>
        </Modal>
      )}
    </main>
  );
}
