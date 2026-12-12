"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Chip, TokenChip } from "@/components/ahead/Chip";
import { CopyButton } from "@/components/ahead/CopyButton";
import tank from "@/components/motion/Tank.module.css";
import { Ticker, tokens } from "@/components/motion/Ticker";
import { Water } from "@/components/motion/Water";
import { STREAM_PARAMS, treasuryOf } from "@/lib/chain";
import { amt, clock, countdown, dayMonthYear, percent, ratePerDay, shortAddress, shortHash, withUnit } from "@/lib/format";
import { addressUrl, NETWORKS, txUrl, type Network } from "@/lib/networks";
import { dayOf, nftLabel } from "@/lib/stream";
import { useNow } from "@/lib/store";
import { CopyField } from "./ShareStream";
import { Mark } from "./Mark";
import { loadPublicStream, publicStreamPath, publicStreamUrl, USER_LABEL, type ChainFetch, type PublicEvent, type PublicResult, type PublicStream } from "./streamData";
import { QrCode } from "./QrCode";
import { progressOf, publicStatus, type PublicStatusKind } from "./status";
import s from "./Public.module.css";

/**
 * The public page of one stream, /s/<id>: for anyone, with no wallet. The server renders the first read; the browser
 * then re-reads the chain through /api/chain every 30 s while the stream is open, and the figures tick every 250 ms
 * from the same maths the validator uses (lib/stream). View only: nothing here builds or signs a transaction.
 */

const POLL_MS = 30_000;
const RETRY_MS = 15_000;

const browserFetch =
  (n: Network): ChainFetch =>
  async (p) => {
    const res = await fetch(`/api/chain/${n}/${p}`, { cache: "no-store" });
    return { status: res.status, body: await res.json().catch(() => null) };
  };

export function PublicStreamView({
  id,
  network,
  initial,
  policyId,
  scriptAddress,
  elsewhere,
  serverNow,
}: {
  id: string;
  network: Network;
  initial: PublicResult;
  policyId: string | null;
  scriptAddress: string | null;
  elsewhere: Network | null;
  /** The server's clock at render, so the first paint matches it before the browser clock takes over. */
  serverNow: number;
}) {
  const [result, setResult] = useState<PublicResult>(initial);
  const [loading, setLoading] = useState(false);
  const running = useRef(false);

  const reload = useCallback(async () => {
    if (!policyId || running.current) return;
    running.current = true;
    setLoading(true);
    try {
      const next = await loadPublicStream(browserFetch(network), { network, policyId, id, treasury: treasuryOf(network), scriptAddress: scriptAddress ?? undefined });
      // A failed poll keeps the stream on screen; only a page with nothing yet shows the error.
      setResult((prev) => (next.kind === "error" && prev.kind === "found" ? prev : next));
    } finally {
      running.current = false;
      setLoading(false);
    }
  }, [id, network, policyId, scriptAddress]);

  const open = result.kind === "found" && result.data.closed === null;
  const failed = result.kind === "error";
  useEffect(() => {
    if (!open && !failed) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void reload();
    }, failed ? RETRY_MS : POLL_MS);
    const vis = () => document.visibilityState === "visible" && void reload();
    document.addEventListener("visibilitychange", vis);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", vis);
    };
  }, [open, failed, reload]);

  return (
    <div className={s.page}>
      <TopBar network={network} verified={result.kind === "found"} />
      {result.kind === "found" ? (
        <Found p={result.data} serverNow={serverNow} />
      ) : result.kind === "missing" ? (
        <Missing id={id} network={network} elsewhere={elsewhere} />
      ) : (
        <ChainDown message={result.message} onRetry={policyId ? reload : undefined} loading={loading} />
      )}
      <Cta network={network} token={result.kind === "found" ? `${NETWORKS[network].explorer}/token/${result.data.policyId}${USER_LABEL}${result.data.id}` : null} />
    </div>
  );
}

/* ---------------------------------------------------------------- frame */

function TopBar({ network, verified }: { network: Network; verified: boolean }) {
  return (
    <header className={s.top}>
      <Link href="/" className={s.brand} aria-label="Hyperfluid home">
        <Mark size={34} />
        <span>Hyperfluid</span>
      </Link>
      <Chip tone={verified ? "mint" : undefined}>
        <span className={s.verified}>
          {verified && (
            <span className="ah-glyph" aria-hidden="true">
              ✓
            </span>
          )}
          {verified ? `Verified on Cardano ${NETWORKS[network].label}` : `Cardano ${NETWORKS[network].label}`}
        </span>
      </Chip>
    </header>
  );
}

function Cta({ network, token }: { network: Network; token: string | null }) {
  return (
    <footer className={s.cta}>
      <div className={s.ctaCard}>
        <span className={s.ctaKicker}>Hyperfluid</span>
        <p className={s.ctaTitle}>Get paid by the second too</p>
        <p className={s.ctaSub}>Stablecoin streams on Cardano. Each stream is an NFT: whoever holds it withdraws.</p>
        <Link href="/" className={s.ctaButton}>
          Start a stream <span className="ah-glyph" aria-hidden="true">→</span>
        </Link>
      </div>
      <p className={s.fine}>
        Read live from Cardano {NETWORKS[network].label}. View only: nothing on this page can move funds.
        {token && (
          <>
            {" "}
            <a href={token} target="_blank" rel="noreferrer">
              View on Cardanoscan <span className="ah-glyph">↗</span>
            </a>
          </>
        )}
      </p>
    </footer>
  );
}

/* ---------------------------------------------------------------- the stream */

const BANNER: Record<PublicStatusKind, string> = {
  scheduled: s.bannerBlue!,
  cliff: s.bannerBlue!,
  streaming: "",
  paused: s.bannerYellow!,
  done: s.bannerMint!,
  cancelled: s.bannerSalmon!,
  completed: s.bannerMint!,
};

function Found({ p, serverNow }: { p: PublicStream; serverNow: number }) {
  const tick = useNow(250);
  const now = tick ?? serverNow;
  const m = p.stream;
  const st = publicStatus(p, now);
  const u = (x: bigint) => withUnit(amt(x, "headline"), m.token);
  const level = m.deposit > 0n ? Number((st.shown * 10_000n) / m.deposit) / 100 : 0;
  const perDay = p.perDay;

  return (
    <main className={s.main}>
      <section className={s.head}>
        <span className={s.kicker}>
          Stream NFT {nftLabel(m.id)} · {u(m.deposit)}
        </span>
        <h1 className={s.title}>{p.name}</h1>
        <div className={s.chips}>
          <Chip variant={st.kind === "streaming" ? "pending" : "resting"} tone={TONE[st.kind]}>
            {st.label}
          </Chip>
          <TokenChip token={m.token} />
        </div>
        <Parties p={p} />
      </section>

      {st.line && (
        <p className={`${s.banner} ${BANNER[st.kind]}`} role="status">
          {st.line}
        </p>
      )}

      <div className={s.grid}>
        <div className={s.col}>
          <section className={`${tank.tank} ${s.tank}`} aria-label="Streamed so far">
            <Water level={Math.max(level, st.kind === "streaming" ? 6 : 3)} />
            <div className={tank.tankText}>
              <span className={tank.kicker}>{KICKER[st.kind]}</span>
              <Ticker className={s.big} value={tokens(st.shown)} decimals={st.live ? 6 : 2} roll={st.live ? 4 : 0} />
              <span className={s.bigUnit}>{m.token}</span>
              <span className={tank.tankLive}>
                {st.live && <span className={tank.liveDot} aria-hidden="true" />}
                {st.countdownTo !== null
                  ? `${st.kind === "cliff" ? "Unlocks" : "Starts"} in ${countdown(st.countdownTo - now)}`
                  : st.live
                    ? `${ratePerDay(perDay)} ${m.token} / day`
                    : st.label}
              </span>
            </div>
            <div className={tank.tankBadge}>
              <b>{percent(st.shown, m.deposit)}</b>
              <span>of {u(m.deposit)}</span>
            </div>
          </section>

          <Progress p={p} now={now} />
          <Facts p={p} perDay={perDay} />
        </div>

        <div className={s.col}>
          <History p={p} />
          <QrCard p={p} />
        </div>
      </div>
    </main>
  );
}

const TONE: Partial<Record<PublicStatusKind, "blue" | "yellow" | "mint" | "salmon">> = {
  scheduled: "blue",
  cliff: "blue",
  paused: "yellow",
  done: "mint",
  cancelled: "salmon",
  completed: "mint",
};

const KICKER: Record<PublicStatusKind, string> = {
  scheduled: "Streamed so far",
  cliff: "Unlocked so far",
  streaming: "Streamed so far",
  paused: "Earned before the pause",
  done: "Streamed in full",
  cancelled: "The recipient keeps",
  completed: "Paid out",
};

function Party({ label, address, network, fallback }: { label: string; address: string | null; network: Network; fallback: string }) {
  return (
    <div className={s.party}>
      <span className={s.partyLabel}>{label}</span>
      {address ? (
        <span className={s.partyValue}>
          <a className="hf-hash" href={addressUrl(network, address)} target="_blank" rel="noreferrer" title={address}>
            {shortAddress(address)}
          </a>
          <CopyButton value={address} label={`Copy the ${label.toLowerCase()} address`} />
        </span>
      ) : (
        <span className={`${s.partyValue} ${s.partyMuted}`}>{fallback}</span>
      )}
    </div>
  );
}

function Parties({ p }: { p: PublicStream }) {
  const self = p.senderAddress !== null && p.senderAddress === p.holder;
  return (
    <div className={s.parties}>
      <Party label="From" address={p.senderAddress} network={p.network} fallback={`key ${shortHash(p.senderKeyHash)}`} />
      <span className={s.arrow} aria-hidden="true">
        →
      </span>
      <Party label={p.closed ? "To (NFT burned)" : "To"} address={p.holder} network={p.network} fallback={p.closed ? "Stream closed" : "Unknown holder"} />
      {self && <span className={s.selfNote}>Same wallet on both ends: a self-stream.</span>}
    </div>
  );
}

function Progress({ p, now }: { p: PublicStream; now: number }) {
  const m = p.stream;
  const { at, cliff } = progressOf(m, now);
  const { day, total } = dayOf(m, now);
  const hasCliff = m.cliff > m.start;
  const ended = p.closed !== null || p.cancelled !== null;
  return (
    <section className={s.card} aria-label="Schedule">
      <div className={s.cardHead}>
        <h2 className={s.cardTitle}>{ended ? "Schedule" : day === 0 ? "Not started" : `Day ${day} of ${total}`}</h2>
        <span className={s.cardRight}>{Math.floor(at * 1000) / 10}% of the time</span>
      </div>
      <div className={s.bar} style={{ "--at": `${at * 100}%`, "--cliff": `${cliff * 100}%` } as CSSProperties} role="img" aria-label={`${Math.round(at * 100)}% of the schedule elapsed${hasCliff ? `, cliff at ${Math.round(cliff * 100)}%` : ""}`}>
        {hasCliff && <span className={s.barCliff} />}
        <span className={s.barFill} />
        <span className={s.barNow} />
      </div>
      <dl className={s.dates}>
        <Moment label="Start" t={m.start} />
        {hasCliff && <Moment label="Cliff" t={m.cliff} />}
        <Moment label={p.cancelled ? "Ended (cancelled)" : "End"} t={m.end} />
      </dl>
      {m.pausedAt !== null && <p className={s.small}>Frozen since {dayMonthYear(m.pausedAt)}, {clock(m.pausedAt)} UTC. Resuming moves the end out by the time paused.</p>}
    </section>
  );
}

function Moment({ label, t }: { label: string; t: number }) {
  return (
    <div className={s.moment}>
      <dt>{label}</dt>
      <dd>
        {dayMonthYear(t)}
        <span>{clock(t).slice(0, 5)} UTC</span>
      </dd>
    </div>
  );
}

function Facts({ p, perDay }: { p: PublicStream; perDay: bigint }) {
  const m = p.stream;
  const u = (x: bigint) => withUnit(amt(x, "headline"), m.token);
  const locked = m.nft.burned ? 0n : m.deposit - m.withdrawn;
  const rows: [string, string][] = [
    ["Rate", `${ratePerDay(perDay)} ${m.token} / day`],
    ["Deposit", u(m.deposit)],
    ["Withdrawn by the recipient", u(m.withdrawn)],
    ["Still locked in the contract", u(locked)],
    ["Fee", "1% of each withdrawal"],
  ];
  return (
    <section className={s.card} aria-label="Figures">
      <dl className={s.facts}>
        {rows.map(([k, v]) => (
          <div key={k} className={s.fact}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const EVENT: Record<PublicEvent["kind"], string> = {
  created: "Created",
  withdraw: "Withdrawn",
  pause: "Paused",
  resume: "Resumed",
  cancel: "Cancelled",
  update: "Updated",
};

function History({ p }: { p: PublicStream }) {
  const m = p.stream;
  const u = (x: bigint) => withUnit(amt(x, "headline"), m.token);
  const rows = [...p.events].reverse();
  const what = (e: PublicEvent) => {
    if (e.kind === "created") return `${u(e.amount ?? m.deposit)} locked · NFT minted`;
    if (e.kind === "withdraw") return `${u(e.amount ?? 0n)}${e.fee ? ` · ${u(e.fee)} fee` : ""}${e.closes ? " · NFT burned" : ""}`;
    if (e.kind === "cancel") return `${u(e.amount ?? 0n)} back to the sender${e.closes ? " · stream closed" : ""}`;
    if (e.kind === "pause") return "Accrual frozen";
    if (e.kind === "resume") return "Accrual restarted";
    return "Changed on chain";
  };
  return (
    <section className={s.card} aria-label="History">
      <div className={s.cardHead}>
        <h2 className={s.cardTitle}>History</h2>
        <span className={s.cardRight}>{p.events.length} on chain</span>
      </div>
      <ol className={s.history}>
        {rows.map((e) => (
          <li key={e.txHash} className={s.event}>
            <span className={`${s.dot} ${s[`dot_${e.kind}`] ?? ""}`} aria-hidden="true" />
            <span className={s.eventText}>
              <b>{EVENT[e.kind]}</b>
              <span>{what(e)}</span>
            </span>
            <a className={s.eventLink} href={txUrl(p.network, e.txHash)} target="_blank" rel="noreferrer" aria-label={`${EVENT[e.kind]} transaction on Cardanoscan`}>
              <span>
                {dayMonthYear(e.time)} · {clock(e.time).slice(0, 5)}
              </span>
              <span className="ah-glyph" aria-hidden="true">
                ↗
              </span>
            </a>
          </li>
        ))}
      </ol>
      {p.truncated && <p className={s.small}>A long history: the first and the latest 29 transactions are shown.</p>}
    </section>
  );
}

function QrCard({ p }: { p: PublicStream }) {
  const [show, setShow] = useState(false);
  const [url, setUrl] = useState(publicStreamPath(p.id, p.network));
  useEffect(() => setUrl(publicStreamUrl(window.location.origin, p.id, p.network)), [p.id, p.network]);
  return (
    <section className={s.card} aria-label="Share">
      <div className={s.cardHead}>
        <h2 className={s.cardTitle}>Share this stream</h2>
        <button type="button" className={s.toggle} aria-expanded={show} onClick={() => setShow((v) => !v)}>
          {show ? "Hide QR" : "Show QR"}
        </button>
      </div>
      <CopyField value={url} />
      {show && (
        <div className={s.qrWrap}>
          <QrCode value={url} size={300} label="QR code of this page" />
          <span className={s.small}>Point a phone camera at it to open this page.</span>
        </div>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------- not found, chain down */

function Missing({ id, network, elsewhere }: { id: string; network: Network; elsewhere: Network | null }) {
  return (
    <main className={`${s.main} ${s.empty}`}>
      <Mark size={72} />
      <h1 className={s.title}>No stream found with this ID</h1>
      <p className={s.emptyText}>
        We looked on Cardano {NETWORKS[network].label} for <span className="hf-hash">{id.length > 16 ? `${id.slice(0, 8)}…${id.slice(-6)}` : id || "(empty)"}</span> and found
        nothing. Check that the link wasn&apos;t cut short.
      </p>
      {elsewhere && (
        <Link className={s.ctaButton} href={publicStreamPath(id, elsewhere)}>
          It&apos;s on {NETWORKS[elsewhere].label}: open it <span className="ah-glyph" aria-hidden="true">→</span>
        </Link>
      )}
    </main>
  );
}

function ChainDown({ message, onRetry, loading }: { message: string; onRetry?: () => void; loading: boolean }) {
  return (
    <main className={`${s.main} ${s.empty}`}>
      <Mark size={72} />
      <h1 className={s.title}>Couldn&apos;t reach the chain</h1>
      <p className={s.emptyText}>This page reads the stream straight from Cardano, and the chain provider didn&apos;t answer. The stream itself is fine.</p>
      <p className={s.small}>{message}</p>
      {onRetry && (
        <button type="button" className={s.ctaButton} onClick={onRetry} disabled={loading} aria-busy={loading}>
          {loading ? "Retrying…" : "Retry"}
        </button>
      )}
    </main>
  );
}

/** The loading state, while the server reads the chain. */
export function PublicSkeleton({ network }: { network: Network }) {
  return (
    <div className={s.page} aria-busy="true">
      <TopBar network={network} verified={false} />
      <main className={s.main}>
        <div className={s.skelLine} />
        <div className={s.skelTitle} />
        <div className={`${tank.tank} ${s.tank}`}>
          <span className={tank.kicker}>Reading the chain…</span>
        </div>
      </main>
    </div>
  );
}
