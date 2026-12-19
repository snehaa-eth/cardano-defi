"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { pastHorizon } from "@/lib/deadlines";
import { requireSignedBy } from "@/lib/witness";
import { Button } from "@/components/ahead/Button";
import { Modal, modalStyles as ms } from "@/components/modal/Modal";
import { QrCode } from "@/components/public/QrCode";
import r from "@/components/region/Region.module.css";
import { Empty, Notice } from "@/components/region/Region";
import c from "@/components/streams/Create.module.css";
import type { StreamUtxo } from "@/lib/contract";
import { amt, countdown, dayMonthYear, looksLikeAddress, shortAddress, tryRaw } from "@/lib/format";
import { createOrg as createOrgPure, MAX_ADMINS, MIN_ADMINS, warnings } from "@/lib/org";
import { NETWORKS, txUrl } from "@/lib/networks";
import { checkOrgTx } from "@/lib/orgCheck";
import { actionFromParams, buildAction, describeAction, orgStreams, type Built, type OrgAction } from "@/lib/orgActions";
import {
  getOrg,
  inviteLink,
  newInvite,
  propose,
  proposals as listProposals,
  rebuildProposal,
  signProposal,
  submitProposal,
  type OrgView,
  type ProposalView,
  closeProposal,
  declineProposal,
  proposalLink,
} from "@/lib/orgClient";
import { useNow, useStore, type WalletTools } from "@/lib/store";
import { StreamRow } from "@/components/streams/StreamList";
import sl from "@/components/streams/Streams.module.css";
import { testTicker, tokenOf, type Token } from "@/lib/tokens";
import { NewStreamForm, treasuryBalances } from "./NewStreamForm";
import o from "./Orgs.module.css";
import { WARNING_TEXT } from "./NewOrgView";
import { SignInCard } from "./OrgsView";
import { TeamDetailsCard, TeamLogo } from "./TeamDetails";
import { useOrgSession } from "./useOrgSession";

const TABS = ["Proposals", "Treasury", "Streams", "New stream", "History"] as const;
type Tab = (typeof TABS)[number];

const KIND_TITLE: Record<ProposalView["kind"], string> = {
  create: "New stream",
  batch: "Batch of streams",
  split: "Split stream",
  pause: "Pause",
  resume: "Resume",
  cancel: "Cancel",
  withdraw: "Withdraw to the treasury",
  transfer: "Send from the treasury",
  migrate: "Change admins",
};
const STATUS: Record<ProposalView["status"], [string, string]> = {
  awaiting_signatures: ["Awaiting signatures", o.chipWarn],
  ready: ["Ready to submit", o.chipReady],
  submitting: ["Submitting", o.chipWarn],
  submitted: ["Submitted", o.chipDone],
  confirmed: ["Confirmed", o.chipDone],
  expired: ["Expired · rebuild", o.chipBad],
  stale: ["Stale · rebuild", o.chipBad],
  rebuilt: ["Rebuilt", ""],
  declined: ["Declined", o.chipBad],
  closed: ["Closed", ""],
};
const OPEN = ["awaiting_signatures", "ready"];
const DONE = ["submitted", "confirmed"];
/** The History tab: proposals that are over, whether or not they went on chain. */
const HISTORY = [...DONE, "declined", "closed", "rebuilt"];

/** A token's ticker from its policy and hex name, the hex when it isn't one the app knows. */
export function tickerOf(policy: string, name: string, network: OrgView["network"]): string {
  if (!policy) return "ada";
  const t = tokenOf(policy, name);
  return t ? testTicker(t, network) : `${name.slice(0, 8)}…`;
}

type Balances = { list: [string, bigint][] | null; error: string | null };

/**
 * What the treasury holds, read through the chain proxy (no wallet needed) and again every 30 s. An address nothing was
 * ever sent to is a 404 there: an empty treasury, not an error.
 */
function useTreasuryBalance(org: OrgView | null): Balances {
  const [state, setState] = useState<Balances>({ list: null, error: null });
  useEffect(() => {
    if (!org) return;
    let live = true;
    const read = async () => {
      try {
        const res = await fetch(`/api/chain/${org.network}/addresses/${org.address}`, { cache: "no-store" });
        if (res.status === 404) return live && setState({ list: [], error: null });
        if (!res.ok) throw new Error(`The chain provider answered ${res.status}.`);
        const body = (await res.json()) as { amount?: { unit: string; quantity: string }[] };
        const list = (body.amount ?? []).map((a) => [a.unit, BigInt(a.quantity)] as [string, bigint]).filter(([, q]) => q > 0n);
        list.sort(([a], [b]) => (a === "lovelace" ? -1 : b === "lovelace" ? 1 : a.localeCompare(b)));
        if (live) setState({ list, error: null });
      } catch (e) {
        if (live) setState((x) => ({ list: x.list, error: msg(e) }));
      }
    };
    void read();
    const t = setInterval(() => void read(), 30_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [org?.address, org?.network]);
  return state;
}

/** A balance line's label: ada, a token the app knows, or null for anything else (a Stream NFT, say). */
function balanceLabel(unit: string, network: OrgView["network"]): string | null {
  if (unit === "lovelace") return "ada";
  const t = tokenOf(unit.slice(0, 56), unit.slice(56));
  return t ? testTicker(t, network) : null;
}

/**
 * The proposal's kind as its action (the params every admin's browser checks the transaction against) says, not as
 * the server's field says.
 */
function kindOf(p: ProposalView): ProposalView["kind"] {
  try {
    const a = actionFromParams(p.params);
    return a.kind === "create" && a.streams.length > 1 ? "batch" : a.kind;
  } catch {
    return p.kind;
  }
}

/** What a proposal does, written from its checked action. The proposer's own text is never shown as fact. */
function describe(p: ProposalView, org: OrgView): string {
  try {
    return describeAction(actionFromParams(p.params), org);
  } catch {
    return "This proposal wasn't made in the app, so it can't be described or checked. Don't sign it.";
  }
}

/** Error text from anything thrown. */
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * A team's workspace. Every action is a proposal: one admin builds the transaction in their browser (the
 * treasury pays; their wallet puts up the collateral), reads the summary, and signs; the others sign in turn; once M
 * have, anyone submits. A proposal whose deadline passed, or whose inputs were spent by another, is rebuilt from its
 * stored parameters and signed again.
 */
export function OrgWorkspace({ id }: { id: string }) {
  const { walletTools, wallet } = useStore();
  const session = useOrgSession();
  const [org, setOrg] = useState<OrgView | null>(null);
  const [list, setList] = useState<ProposalView[]>([]);
  const askedTab = useSearchParams().get("tab");
  const [tab, setTab] = useState<Tab>(TABS.find((t) => t === askedTab) ?? "Proposals");
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [review, setReview] = useState<{ built: Built; rebuild?: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [streams, setStreams] = useState<{ sent: StreamUtxo[]; received: StreamUtxo[] } | null>(null);
  const balance = useTreasuryBalance(org);
  const tokenBalances = useMemo(() => (org ? treasuryBalances(balance.list, org.network) : null), [balance.list, org?.network]);
  /** Each open proposal's transaction, read from its bytes and checked against its action: "ok" or why not. */
  const [checks, setChecks] = useState<Record<string, string>>({});
  /** A proposal opened from a shared link (?p=): shown first and highlighted. */
  const focus = useSearchParams().get("p");
  /** The proposal open in the modal: picked from the grid, or the one a shared link (?p=) names. */
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = useRef(false);
  useEffect(() => {
    if (focus && !opened.current && list.some((p) => p.id === focus)) {
      opened.current = true;
      setOpenId(focus);
    }
  }, [focus, list]);
  const selected = openId ? (list.find((p) => p.id === openId) ?? null) : null;

  const signedIn = Boolean(session.mine);
  const reload = useCallback(async () => {
    try {
      const [g, p] = await Promise.all([getOrg(id), listProposals(id)]);
      setOrg(g);
      setList(p);
    } catch (e) {
      setError(msg(e));
    }
  }, [id]);

  useEffect(() => {
    if (!signedIn) return;
    void reload();
    const t = setInterval(() => void reload(), 20_000);
    return () => clearInterval(t);
  }, [signedIn, reload]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const tools: WalletTools | null = wallet ? walletTools() : null;
  /** The connected wallet's admin entry; it can act (sign, decline, propose) only once that admin has joined. */
  const admin = org?.admins.find((a) => a.keyHash === tools?.keyHash) ?? null;
  const me = admin?.joined ? admin : null;
  const joinedNames = org?.admins.filter((a) => a.joined).map((a) => a.label || shortAddress(a.address)) ?? [];
  const wrongNetwork = org && tools && tools.network !== org.network;

  const loadStreams = useCallback(async () => {
    if (!org || !tools || wrongNetwork) return;
    try {
      setStreams(await orgStreams(org, await tools.contract()));
    } catch (e) {
      setError(msg(e));
    }
  }, [org, tools?.keyHash, wrongNetwork]);
  useEffect(() => {
    if (tab === "Streams") void loadStreams();
  }, [tab, loadStreams]);

  /** Read a proposal's transaction and check it is the action it says it is; throws why not. */
  const verify = useCallback(
    async (unsignedTx: string, params: Record<string, unknown>, proposer: string, proposedAt = Date.now()) => {
      if (!org || !tools) throw new Error("Connect a wallet first.");
      const contract = await tools.contract();
      // The inputs and collateral, read from the chain: only the treasury, the named streams, and the proposer's own collateral.
      const resolve = async (refs: { txHash: string; outputIndex: number }[]) => {
        const byTx = await Promise.all([...new Set(refs.map((r) => r.txHash))].map((h) => contract.input.provider.fetchUTxOs(h).catch(() => [])));
        return byTx.flat();
      };
      await checkOrgTx(contract, org, org.network, unsignedTx, actionFromParams(params), Date.now(), { proposer, resolve, proposedAt });
    },
    [org, tools?.keyHash],
  );
  useEffect(() => {
    if (!org || !tools || wrongNetwork) return;
    for (const p of list) {
      if (!OPEN.includes(p.status) || !p.unsignedTx || checks[p.id]) continue;
      verify(p.unsignedTx, p.params, p.createdBy, Date.parse(p.createdAt)).then(
        () => setChecks((x) => ({ ...x, [p.id]: "ok" })),
        (e) => setChecks((x) => ({ ...x, [p.id]: msg(e) })),
      );
    }
  }, [list, org, tools?.keyHash, wrongNetwork, verify]);

  /** Build an action (nothing signed yet) and open the review. */
  const build = async (action: OrgAction, rebuild?: string) => {
    if (!org || !tools) return;
    setError(null);
    setBusy("build");
    try {
      const all = streams ? [...streams.sent, ...streams.received] : undefined;
      setReview({ built: await buildAction(org, tools, action, all), rebuild });
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(null);
    }
  };

  /** The proposer signs the reviewed transaction and posts it (or posts it as the rebuild of an old one). */
  const signAndPropose = async () => {
    if (!org || !tools || !review) return;
    setBusy("propose");
    setError(null);
    try {
      const { built, rebuild } = review;
      await verify(built.unsignedTx, built.params as Record<string, unknown>, tools.keyHash);
      const signed = await tools.signTx(built.unsignedTx);
      await requireSignedBy(org, built.unsignedTx, signed, tools.keyHash);
      if (rebuild) await rebuildProposal(org.id, rebuild, { unsignedTx: built.unsignedTx, summary: built.summary, signed });
      else await propose(org.id, { kind: built.kind, params: built.params, unsignedTx: built.unsignedTx, summary: built.summary, signed });
      setReview(null);
      setTab("Proposals");
      await reload();
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(null);
    }
  };

  const act = async (key: string, f: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    try {
      await f();
      await reload();
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(null);
    }
  };

  const open = list.filter((p) => OPEN.includes(p.status) || p.status === "submitting" || p.status === "expired" || p.status === "stale");

  if (session.keys === undefined) return <main className={r.page} />;
  if (!session.mine)
    return (
      <main className={`${r.page} ${c.page}`}>
        <SignInCard session={session} why="Only the team's admins can see it." />
      </main>
    );

  return (
    <main className={`${r.page} ${c.page}`}>
      <header className={`${r.head} ${c.head}`}>
        <div className={r.headText}>
          <span className={c.kickerPill}>
            <span className={c.liveDot} aria-hidden="true" />
            Team{org ? ` · ${org.threshold} of ${org.admins.length} · Cardano ${NETWORKS[org.network].label}` : ""}
          </span>
          <h1 className={`${c.h1} ah-display ${o.logoRow}`}>
            {org && <TeamLogo name={org.name} logo={org.logo} size={52} />}
            {org?.name ?? "…"}
          </h1>
          {org?.description && <p className={c.sub}>{org.description}</p>}
          {org && (
            <div className={o.headMeta}>
              <TreasuryAddress address={org.address} />
              <BalanceChips org={org} balance={balance} />
            </div>
          )}
        </div>
      </header>

      {org?.movedTo && (
        <section className={o.moved}>
          <span>
            <b>This team moved to a new treasury</b> when its admins changed. Its money and its streams are there now.
          </span>
          <Link href={`/teams/${org.movedTo}`} className={o.movedGo}>
            Open the new team →
          </Link>
        </section>
      )}
      {org?.movedFrom && !org.movedTo && (
        <p className={o.muted}>
          This team took over from <Link href={`/teams/${org.movedFrom}`}>its earlier treasury</Link> when its admins changed.
        </p>
      )}
      {error && <Notice>{error}</Notice>}
      {org && wrongNetwork && <Notice>This team is on {NETWORKS[org.network].label}: switch the app (and your wallet) to it to build or sign.</Notice>}
      {org && tools && !admin && <Notice>The connected wallet isn't one of this team's admins: you can look, but not propose or sign.</Notice>}
      {org && admin && !admin.joined && (
        <Notice>
          You&apos;re listed as an admin ({admin.label || shortAddress(admin.address)}) but haven&apos;t joined {org.name} yet, so you can&apos;t
          sign, decline or propose. Ask an admin who has joined ({joinedNames.join(", ")}) for your invite link (Treasury tab, Admins,
          Invite) and open it with this wallet.
        </Notice>
      )}

      <div className={o.tabs} role="tablist">
        {TABS.filter((t) => !(org?.movedTo && t === "New stream")).map((t) => (
          <button key={t} type="button" role="tab" className={o.tab} aria-selected={tab === t} onClick={() => setTab(t)}>
            {t}
            {t === "Proposals" && open.length > 0 && <span className={o.count}>{open.length}</span>}
          </button>
        ))}
      </div>

      {org && tab === "Proposals" && (
        <div className={o.proposalGrid}>
          {open.length === 0 && <Empty>No open proposals. Start one from New stream, or from a stream in Streams.</Empty>}
          {open.map((p) => (
            <ProposalTile key={p.id} p={p} org={org} now={now} mine={me?.keyHash ?? null} onOpen={() => setOpenId(p.id)} />
          ))}
        </div>
      )}

      {org && selected && (
        <Modal label="Proposal" title={KIND_TITLE[kindOf(selected)]} wide onClose={() => setOpenId(null)}>
          {error && <Notice>{error}</Notice>}
          <ProposalCard
            p={selected}
            org={org}
            now={now}
            mine={me?.keyHash ?? null}
            check={checks[selected.id]}
            busy={busy}
            onSign={() =>
              act(`sign:${selected.id}`, async () => {
                if (!tools || !selected.unsignedTx) return;
                // Never sign on the summary's word: the transaction itself must be the action.
                await verify(selected.unsignedTx, selected.params, selected.createdBy, Date.parse(selected.createdAt));
                const signed = await tools.signTx(selected.unsignedTx);
                await requireSignedBy(org, selected.unsignedTx, signed, tools.keyHash);
                await signProposal(org.id, selected.id, signed);
              })
            }
            onSubmit={() => act(`submit:${selected.id}`, () => submitProposal(org.id, selected.id))}
            onDecline={() => act(`decline:${selected.id}`, () => declineProposal(org.id, selected.id))}
            onClose={() => {
              const signedBy = selected.signedBy.length;
              if (signedBy > 0 && !window.confirm(`Withdraw this proposal? Its ${signedBy} signature${signedBy > 1 ? "s" : ""} will be thrown away, and it can't be sent.`)) return;
              void act(`close:${selected.id}`, () => closeProposal(org.id, selected.id));
            }}
            onRebuild={() => {
              setOpenId(null);
              void build(actionFromParams(selected.params), selected.id);
            }}
          />
        </Modal>
      )}

      {org && tab === "Treasury" && (
        <>
          <TreasuryTab org={org} balance={balance} canAct={Boolean(me && !wrongNetwork)} busy={busy === "build"} onPropose={(a) => void build(a)} />
          <TeamDetailsCard org={org} canEdit={Boolean(session.mine && org.admins.some((a) => session.keys?.some((k) => k.keyHash === a.keyHash)))} onSaved={setOrg} />
        </>
      )}

      {org && tab === "Streams" && (
        <StreamsTab org={org} streams={streams} canAct={Boolean(me && !wrongNetwork)} busy={busy === "build"} onReload={() => void loadStreams()} onPropose={(a) => void build(a)} />
      )}

      {org && !org.movedTo && tab === "New stream" &&
        (me && !wrongNetwork ? (
          <NewStreamForm org={org} tools={tools!} busy={busy === "build"} balances={tokenBalances} onPropose={(a) => void build(a)} />
        ) : (
          <Notice>Connect one of the admins' wallets, on {NETWORKS[org.network].label}, to propose a stream.</Notice>
        ))}

      {org && tab === "History" && <HistoryTab org={org} list={list} />}

      {review && (
        <Modal label="Review" title={review.rebuild ? "Rebuild and sign" : "Review and sign"} onClose={() => setReview(null)}>
          {error && <Notice>{error}</Notice>}
          <pre className={o.summary}>{review.built.summary}</pre>
          <p className={ms.note}>
            Your wallet signs as one of the {org?.threshold} admins needed.
            {review.built.kind === "transfer" || (review.built.kind === "migrate" && !(review.built.params as { ids?: string[] }).ids?.length)
              ? ""
              : " It also puts up a 5-ada collateral, taken only if the transaction failed on chain, which the app checks first."}{" "}
            The others then sign from their own browsers.
          </p>
          <div className={ms.actions}>
            <Button kind="outline" size="small" onClick={() => setReview(null)}>
              Back
            </Button>
            <Button size="small" glyph="→" busy={busy === "propose"} disabled={busy !== null} onClick={() => void signAndPropose()}>
              {busy === "propose" ? "Sign in your wallet…" : review.rebuild ? "Sign the rebuild" : "Sign and propose"}
            </Button>
          </div>
        </Modal>
      )}
    </main>
  );
}

/** Initials for an admin's avatar: from their label, or "·" for an address alone. */
const adminInitials = (label: string | null | undefined) =>
  (label ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "·";

/**
 * How far a proposal is from passing: one slot per signature the team needs, filled as admins sign, and each admin's
 * answer. It can still pass while the admins who haven't declined are at least the threshold.
 */
function Approvals({ p, org, mine }: { p: ProposalView; org: OrgView; mine: string | null }) {
  const signed = new Set(p.signedBy);
  const declined = new Set(p.declinedBy ?? []);
  const need = org.threshold;
  const have = Math.min(p.signedBy.length, need);
  const more = need - have;
  const slack = org.admins.length - need - declined.size;
  const open = OPEN.includes(p.status);
  const done = DONE.includes(p.status) || p.status === "submitting";
  const headline =
    p.status === "declined" ? "Declined: too few admins left to approve it" :
    done ? `Approved by ${p.signedBy.length} of ${org.admins.length} admins` :
    more <= 0 ? "Enough signatures: ready to submit" :
    `${more} more signature${more > 1 ? "s" : ""} needed`;
  const sub =
    !open ? `Needed ${need} of ${org.admins.length} admins.` :
    more <= 0 ? "Anyone on the team can submit it now." :
    slack > 0 ? `Needs ${need} of ${org.admins.length} admins. It fails if ${slack + 1} more decline.` :
    `Needs ${need} of ${org.admins.length} admins. One more decline and it fails.`;
  // The admins in the order that tells the story: signed, then waiting, then declined.
  const rank = (k: string) => (signed.has(k) ? 0 : declined.has(k) ? 2 : 1);
  const admins = [...org.admins].sort((a, b) => rank(a.keyHash) - rank(b.keyHash));
  return (
    <section className={o.approvals} aria-label="Approvals">
      <div className={o.approvalsHead}>
        <div>
          <div className={o.approvalsTitle}>{headline}</div>
          <div className={o.muted}>{sub}</div>
        </div>
        <div className={o.approvalsCount} aria-label={`${have} of ${need} signatures`}>
          <strong>{have}</strong>
          <span>/ {need}</span>
        </div>
      </div>
      <div className={o.approvalsBar} role="progressbar" aria-valuemin={0} aria-valuemax={need} aria-valuenow={have}>
        {Array.from({ length: need }, (_, i) => (
          <span key={i} className={`${o.approvalsSeg} ${i < have ? (p.status === "declined" ? o.approvalsSegOff : o.approvalsSegOn) : ""}`} />
        ))}
      </div>
      <ul className={o.approvers}>
        {admins.map((a) => {
          const state = signed.has(a.keyHash) ? "signed" : declined.has(a.keyHash) ? "declined" : !open ? "no answer" : more <= 0 ? "not needed" : "waiting";
          const roles = [a.keyHash === mine && "you", a.keyHash === p.createdBy && "proposer"].filter(Boolean).join(" · ");
          return (
            <li key={a.keyHash} className={`${o.approver} ${o[`approver_${state.replace(" ", "")}`] ?? ""}`} title={a.address}>
              <span className={o.approverAvatar} aria-hidden="true">
                {state === "signed" ? "✓" : state === "declined" ? "✕" : adminInitials(a.label)}
              </span>
              <span className={o.approverWho}>
                <span className={o.approverName}>{a.label || shortAddress(a.address)}</span>
                <span className={o.approverRole}>
                  {a.label && <span className={o.approverAddr}>{shortAddress(a.address)}</span>}
                  {a.label && roles && " · "}
                  {roles}
                </span>
              </span>
              <span className={o.approverState}>{state === "waiting" && a.keyHash === mine ? "Your signature" : state[0]!.toUpperCase() + state.slice(1)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** A ring that fills as admins sign, with "signed / needed" in its centre. */
function SignatureRing({ have, need, tone, size = 72 }: { have: number; need: number; tone: "on" | "ready" | "bad" | "idle"; size?: number }) {
  const stroke = 7;
  const r = (size - stroke) / 2;
  const len = 2 * Math.PI * r;
  const frac = need > 0 ? Math.min(have / need, 1) : 0;
  // One gap per signature slot, so the ring reads as "3 to collect", not a percentage.
  const gap = need > 1 ? 4 : 0;
  const slot = len / need;
  return (
    <span className={`${o.ring} ${o[`ring_${tone}`]}`} style={{ width: size, height: size }} role="img" aria-label={`${have} of ${need} signatures`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className={o.ringTrack} cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} strokeDasharray={`${slot - gap} ${gap}`} />
        <circle
          className={o.ringFill}
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          strokeDasharray={`${len * frac} ${len}`}
          strokeLinecap={frac > 0 && frac < 1 ? "round" : "butt"}
        />
      </svg>
      <span className={o.ringText}>
        <strong>{Math.min(have, need)}</strong>
        <span>/{need}</span>
      </span>
    </span>
  );
}

/** What a proposal does, in one line: its first bullet (who gets what), or its first sentence. */
function gist(summary: string): { line: string; more: number } {
  const lines = summary.split("\n");
  const bullets = lines.filter((l) => l.startsWith("•"));
  if (bullets.length) return { line: bullets[0]!.replace(/^•\s*/, ""), more: bullets.length - 1 };
  return { line: (lines[0] ?? "").replace(/[:.]\s.*$|:$/, ""), more: 0 };
}

/** A proposal in the grid: its progress at a glance. Opens the whole proposal in a modal. */
function ProposalTile({ p, org, now, mine, onOpen }: { p: ProposalView; org: OrgView; now: number; mine: string | null; onOpen: () => void }) {
  const [label, cls] = STATUS[p.status];
  const signed = new Set(p.signedBy);
  const declined = new Set(p.declinedBy ?? []);
  const openNow = OPEN.includes(p.status);
  const left = (Date.parse(p.validUntil) - now) / 1000;
  const yourTurn = openNow && mine !== null && org.admins.some((a) => a.keyHash === mine) && !signed.has(mine) && !declined.has(mine);
  const tone = p.status === "ready" ? "ready" : p.status === "awaiting_signatures" || p.status === "submitting" ? "on" : p.status === "declined" || p.status === "expired" || p.status === "stale" ? "bad" : "idle";
  const { line, more } = gist(describe(p, org));
  return (
    <button type="button" className={`${o.tile} ${yourTurn ? o.tileYou : ""}`} onClick={onOpen}>
      <span className={o.tileTop}>
        <SignatureRing have={p.signedBy.length} need={org.threshold} tone={tone} />
        <span className={o.tileHead}>
          <span className={o.tileKind}>{KIND_TITLE[kindOf(p)]}</span>
          <span className={`${o.chip} ${cls}`}>{label}</span>
        </span>
      </span>
      <span className={o.tileGist}>
        {line}
        {more > 0 && <span className={o.muted}> + {more} more</span>}
      </span>
      <span className={o.tileFoot}>
        <span className={o.faces} aria-label="Admins">
          {org.admins.map((a) => (
            <span
              key={a.keyHash}
              className={`${o.face} ${signed.has(a.keyHash) ? o.faceOn : declined.has(a.keyHash) ? o.faceOff : ""}`}
              title={`${a.label || shortAddress(a.address)}: ${signed.has(a.keyHash) ? "signed" : declined.has(a.keyHash) ? "declined" : "not yet"}`}
            >
              {adminInitials(a.label)}
            </span>
          ))}
        </span>
        <span className={o.tileMeta}>{yourTurn ? <strong className={o.tileYourTurn}>Your signature</strong> : openNow ? (left > 0 ? `${countdown(left)} left` : "Expired") : null}</span>
      </span>
    </button>
  );
}

function ProposalCard({
  p,
  org,
  now,
  mine,
  check,
  busy,
  onSign,
  onSubmit,
  onDecline,
  onClose,
  onRebuild,
}: {
  p: ProposalView;
  org: OrgView;
  now: number;
  mine: string | null;
  check?: string;
  busy: string | null;
  onSign: () => void;
  onSubmit: () => void;
  onDecline: () => void;
  onClose: () => void;
  onRebuild: () => void;
}) {
  const [label, cls] = STATUS[p.status];
  const left = (Date.parse(p.validUntil) - now) / 1000;
  const signed = new Set(p.signedBy);
  const openNow = OPEN.includes(p.status);
  const declined = new Set(p.declinedBy ?? []);
  const answered = mine !== null && (signed.has(mine) || declined.has(mine));
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(proposalLink(org.id, p.id));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <article className={o.proposalDetail}>
      <div className={o.proposalHead}>
        <span className={o.actions}>
          <span className={`${o.chip} ${cls}`}>{label}</span>
          {openNow && <span className={o.chip}>{left > 0 ? `Expires in ${countdown(left)}` : "Expired"}</span>}
        </span>
      </div>
      <pre className={o.summary}>{describe(p, org)}</pre>
      {openNow && check && (
        <p className={check === "ok" ? o.checkOk : o.checkBad} role={check === "ok" ? undefined : "alert"}>
          {check === "ok" ? "✓ Checked: the transaction itself does what this summary says, and nothing else." : `⚠ ${check}`}
        </p>
      )}
      <Approvals p={p} org={org} mine={mine} />
      <div className={o.actions}>
        {openNow && mine && !answered && check === "ok" && (
          <Button size="small" busy={busy === `sign:${p.id}`} disabled={busy !== null} onClick={onSign}>
            Sign
          </Button>
        )}
        {openNow && mine && !answered && p.createdBy !== mine && (
          <Button size="small" kind="outline" busy={busy === `decline:${p.id}`} disabled={busy !== null} onClick={onDecline}>
            Decline
          </Button>
        )}
        {(openNow || p.status === "expired" || p.status === "stale") && mine === p.createdBy && (
          <Button size="small" kind="outline" busy={busy === `close:${p.id}`} disabled={busy !== null} onClick={onClose}>
            Withdraw proposal
          </Button>
        )}
        {openNow && (
          <Button size="small" kind="outline" onClick={() => void copy()}>
            {copied ? "Link copied" : "Copy link"}
          </Button>
        )}
        {p.status === "ready" && (
          <Button size="small" glyph="→" busy={busy === `submit:${p.id}`} disabled={busy !== null} onClick={onSubmit}>
            Submit
          </Button>
        )}
        {(p.status === "expired" || p.status === "stale") && mine && (
          <Button size="small" kind="outline" busy={busy === "build"} disabled={busy !== null} onClick={onRebuild}>
            Rebuild
          </Button>
        )}
        {p.status === "stale" && (
          <span className={o.muted}>
            {pastHorizon(Date.parse(p.validUntil), org.network, now)
              ? "Its deadline is too far ahead for the chain to read, so it can't land. Rebuild it: the new one has a nearer deadline, and the admins sign again."
              : "A UTxO it spends was spent by another transaction."}
          </span>
        )}
        {p.submittedTxHash && (
          <a href={txUrl(org.network, p.submittedTxHash)} target="_blank" rel="noreferrer">
            View transaction ↗
          </a>
        )}
        <span className={o.muted}>
          Proposed {dayMonthYear(Math.floor(Date.parse(p.createdAt) / 1000))} by {org.admins.find((a) => a.keyHash === p.createdBy)?.label || shortAddress(org.admins.find((a) => a.keyHash === p.createdBy)?.address ?? p.createdBy)}
        </span>
      </div>
    </article>
  );
}

function TreasuryTab({ org, balance, canAct, busy, onPropose }: { org: OrgView; balance: Balances; canAct: boolean; busy: boolean; onPropose: (a: OrgAction) => void }) {
  const [modal, setModal] = useState<"send" | "admins" | null>(null);
  const [invite, setInvite] = useState<Record<string, string>>({});
  const balances = balance.list;
  const err = balances ? null : balance.error;
  const [inviteErr, setErr] = useState<string | null>(null);

  return (
    <section className={c.card}>
      <div className={o.treasury}>
        <QrCode value={org.address} size={168} badge={false} label="Treasury address" />
        <div className={c.col}>
          <div>
            <span className="ah-label">Treasury address · anyone can fund it</span>
            <p className={o.mono}>{org.address}</p>
            <Button size="small" kind="outline" onClick={() => void navigator.clipboard.writeText(org.address)}>
              Copy address
            </Button>
          </div>
          <div className={o.balances}>
            {err && <span className={o.error}>{err}</span>}
            {!balances && !err && <span className={o.muted}>Reading balances…</span>}
            {balances?.length === 0 && <span className={o.muted}>Empty. Send ada and tokens to the address to fund it.</span>}
            {balances?.map(([unit, q]) =>
              balanceLabel(unit, org.network) ? (
                <span key={unit} className={o.balance}>
                  <b>{amt(q, "headline")}</b>
                  <span className={o.muted}>{balanceLabel(unit, org.network)}</span>
                </span>
              ) : null,
            )}
            {balances && balances.some(([u]) => !balanceLabel(u, org.network)) && (
              <span className={o.muted}>
                + {balances.filter(([u]) => !balanceLabel(u, org.network)).length} other asset(s), such as Stream NFTs the team holds
              </span>
            )}
          </div>
          {org.warnings.map((w) => (
            <p key={w} className={o.warn}>
              {WARNING_TEXT[w]}
            </p>
          ))}
          {canAct && (
            <div className={o.actions}>
              <Button size="small" glyph="→" disabled={busy || !balances?.length} onClick={() => setModal("send")}>
                Send money
              </Button>
              {!org.movedTo && (
                <Button size="small" kind="outline" disabled={busy} onClick={() => setModal("admins")}>
                  Change admins
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
      {modal === "send" && balances && (
        <SendMoney
          org={org}
          balances={balances}
          busy={busy}
          onClose={() => setModal(null)}
          onPropose={(a) => {
            setModal(null);
            onPropose(a);
          }}
        />
      )}
      {modal === "admins" && (
        <ChangeAdmins
          org={org}
          busy={busy}
          onClose={() => setModal(null)}
          onPropose={(a) => {
            setModal(null);
            onPropose(a);
          }}
        />
      )}
      <div className={o.tableWrap}>
        <table className={o.table}>
          <thead>
            <tr>
              <th>Admin</th>
              <th>Address</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {org.admins.map((a) => (
              <tr key={a.keyHash}>
                <td>{a.label || "Admin"}</td>
                <td className={o.mono}>{shortAddress(a.address)}</td>
                <td>{a.joined ? <span className={`${o.chip} ${o.chipReady}`}>Joined</span> : <span className={`${o.chip} ${o.chipWarn}`}>Invited</span>}</td>
                <td>
                  {!a.joined &&
                    !org.movedTo &&
                    (invite[a.keyHash] ? (
                      <Button size="small" kind="outline" onClick={() => void navigator.clipboard.writeText(invite[a.keyHash]!)}>
                        Copy new link
                      </Button>
                    ) : (
                      <Button
                        size="small"
                        kind="outline"
                        onClick={() =>
                          void newInvite(org.id, a.keyHash)
                            .then((t) => setInvite((m) => ({ ...m, [a.keyHash]: inviteLink(t) })))
                            .catch((e: unknown) => setErr(msg(e)))
                        }
                      >
                        New invite link
                      </Button>
                    ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={o.muted}>
        Unjoined admins still count toward the signatures (their keys are in the script); they just can't sign through the app until they join.
      </p>
      {inviteErr && <p className={o.error}>{inviteErr}</p>}
    </section>
  );
}

function StreamsTab({
  org,
  streams,
  canAct,
  busy,
  onReload,
  onPropose,
}: {
  org: OrgView;
  streams: { sent: StreamUtxo[]; received: StreamUtxo[] } | null;
  canAct: boolean;
  busy: boolean;
  onReload: () => void;
  onPropose: (a: OrgAction) => void;
}) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const { streams: mineStreams, protocol, me: wallet } = useStore();
  const clock = useNow(250);
  // The rows of /streams: the wallet's view of each stream (with its recipient and history) when the store has it,
  // else the plain one every stream at the script has.
  const byId = useMemo(() => new Map([...(protocol?.streams ?? []), ...mineStreams].map((x) => [x.id, x])), [protocol, mineStreams]);
  const now = BigInt(Date.now());
  // Split members next to each other, biggest share first.
  const sent = useMemo(
    () => [...(streams?.sent ?? [])].sort((a, b) => (a.stream.group ?? a.stream.nft).localeCompare(b.stream.group ?? b.stream.nft) || b.stream.shareBps - a.stream.shareBps),
    [streams],
  );
  if (!streams) return <p className={o.muted}>Reading the team's streams…</p>;
  const pickedSent = sent.filter((s) => picked.has(s.stream.nft));
  const pickedIn = streams.received.filter((s) => picked.has(s.stream.nft));
  const toggle = (ids: string[], on: boolean) => setPicked((p) => new Set(on ? [...p, ...ids] : [...p].filter((x) => !ids.includes(x))));
  const state = (s: StreamUtxo) => (s.stream.pausedAt !== null ? "Paused" : s.stream.endTime <= now ? "Ended" : s.stream.startTime > now ? "Not started" : "Streaming");
  const ids = (l: StreamUtxo[]) => l.map((s) => s.stream.nft);

  const row = (u: StreamUtxo) => {
    const m = byId.get(u.stream.nft);
    return (
      <div key={u.stream.nft} className={sl.teamRow} data-group={u.stream.group ?? undefined}>
        <input type="checkbox" checked={picked.has(u.stream.nft)} onChange={(e) => toggle([u.stream.nft], e.target.checked)} aria-label={`Select ${m?.name ?? u.stream.nft}`} />
        {m && clock !== null ? (
          <StreamRow stream={m} me={wallet} now={clock} />
        ) : (
          <Link href={`/streams/${u.stream.nft}`} className={sl.row}>
            <span className={sl.rowName}>
              <span className={sl.rowTitle}>{u.stream.nft.slice(0, 10)}…</span>
              <span className={sl.rowWho}>
                {amt(u.stream.amount, "headline")} {tickerOf(u.stream.tokenPolicy, u.stream.tokenName, org.network)} · {state(u)}
              </span>
            </span>
          </Link>
        )}
      </div>
    );
  };

  return (
    <div className={c.col}>
      <section className={c.card}>
        <div className={c.cardHead}>
          <h2 className={c.cardTitle}>Sent by the team</h2>
          <button type="button" className={o.tab} onClick={onReload}>
            Refresh
          </button>
        </div>
        {sent.length === 0 ? (
          <p className={o.muted}>None yet: propose one from New stream.</p>
        ) : (
          <div className={sl.list}>{sent.map(row)}</div>
        )}
        {[...new Set(sent.map((s) => s.stream.group).filter(Boolean))].map((g) => {
          const members = ids(sent.filter((s) => s.stream.group === g));
          return (
            <button key={g} type="button" className={o.tab} onClick={() => toggle(members, !members.every((m) => picked.has(m)))}>
              {members.every((m) => picked.has(m)) ? "Unselect" : "Select"} split {g!.slice(0, 8)}… ({members.length})
            </button>
          );
        })}
        {canAct && pickedSent.length > 0 && (
          <div className={o.actions}>
            <span className={o.muted}>{pickedSent.length} selected:</span>
            {pickedSent.every((s) => s.stream.pausedAt === null) && (
              <Button size="small" kind="outline" disabled={busy} onClick={() => onPropose({ kind: "pause", ids: ids(pickedSent) })}>
                Propose pause
              </Button>
            )}
            {pickedSent.every((s) => s.stream.pausedAt !== null) && (
              <Button size="small" kind="outline" disabled={busy} onClick={() => onPropose({ kind: "resume", ids: ids(pickedSent) })}>
                Propose resume
              </Button>
            )}
            <Button size="small" kind="outline" disabled={busy} onClick={() => onPropose({ kind: "cancel", ids: ids(pickedSent) })}>
              Propose cancel
            </Button>
          </div>
        )}
      </section>

      <section className={c.card}>
        <div className={c.cardHead}>
          <h2 className={c.cardTitle}>Paid to the team</h2>
          <span className={c.cardMeta}>The treasury holds these streams' NFTs</span>
        </div>
        {streams.received.length === 0 ? (
          <p className={o.muted}>None. Anyone can stream to the treasury address; its NFT lands here.</p>
        ) : (
          <div className={sl.list}>{streams.received.map(row)}</div>
        )}
        {canAct && pickedIn.length > 0 && (
          <div className={o.actions}>
            <Button size="small" kind="outline" disabled={busy} onClick={() => onPropose({ kind: "withdraw", ids: ids(pickedIn) })}>
              Propose withdraw ({pickedIn.length})
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}

/** CSV-safe: quoted, inner quotes doubled. */
const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;

function HistoryTab({ org, list }: { org: OrgView; list: ProposalView[] }) {
  // Everything that's over: what went on chain, and what was declined, closed or replaced by a rebuild. Newest first.
  const done = list.filter((p) => HISTORY.includes(p.status)).sort((x, y) => Date.parse(y.createdAt) - Date.parse(x.createdAt));
  const name = (k: string) => {
    const a = org.admins.find((x) => x.keyHash === k);
    return a ? a.label || shortAddress(a.address) : `${k.slice(0, 8)}…`;
  };
  const outcome = (p: ProposalView) =>
    p.status === "declined" ? `Declined by ${p.declinedBy.map(name).join(", ")}` :
    p.status === "closed" ? `Closed by ${name(p.createdBy)} (proposer)` :
    p.status === "rebuilt" ? "Replaced by a rebuilt proposal" : null;
  const exportCsv = () => {
    const lines = [
      ["date", "kind", "status", "signed_by", "declined_by", "tx_hash", "explorer", "summary"].join(","),
      ...done.map((p) =>
        [
          p.createdAt,
          p.kind,
          p.status,
          p.signedBy.map((k) => org.admins.find((a) => a.keyHash === k)?.address ?? k).join(" "),
          p.declinedBy.map((k) => org.admins.find((a) => a.keyHash === k)?.address ?? k).join(" "),
          p.submittedTxHash ?? "",
          p.submittedTxHash ? txUrl(org.network, p.submittedTxHash) : "",
          describe(p, org),
        ]
          .map(cell)
          .join(","),
      ),
    ];
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `${org.name.replace(/[^\w-]+/g, "-")}-history.csv` });
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <section className={c.card}>
      <div className={c.cardHead}>
        <h2 className={c.cardTitle}>History</h2>
        <Button size="small" kind="outline" disabled={done.length === 0} onClick={exportCsv}>
          Export CSV
        </Button>
      </div>
      {done.length === 0 ? (
        <p className={o.muted}>Nothing yet: proposals land here once they go on chain, or are declined or closed.</p>
      ) : (
        <div className={o.tableWrap}>
          <table className={o.table}>
            <thead>
              <tr>
                <th>Date</th>
                <th>Action</th>
                <th>What</th>
                <th>Signatures</th>
                <th>Status</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {done.map((p) => (
                <tr key={p.id}>
                  <td>{dayMonthYear(Math.floor(Date.parse(p.createdAt) / 1000))}</td>
                  <td>{KIND_TITLE[p.kind]}</td>
                  <td title={describe(p, org)}>
                    {gist(describe(p, org)).line}
                    {gist(describe(p, org)).more > 0 && <span className={o.muted}> + {gist(describe(p, org)).more} more</span>}
                  </td>
                  <td className={o.mono}>
                    {p.signedBy.length}/{org.threshold}
                  </td>
                  <td>
                    <span className={`${o.chip} ${STATUS[p.status][1]}`}>{STATUS[p.status][0]}</span>
                  </td>
                  <td>
                    {p.submittedTxHash ? (
                      <a href={txUrl(org.network, p.submittedTxHash)} target="_blank" rel="noreferrer" className={o.mono}>
                        {p.submittedTxHash.slice(0, 12)}… ↗
                      </a>
                    ) : (
                      <span className={o.muted}>{outcome(p)}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** The treasury address, shortened (the whole of it on hover and in the copy), with a Copy button. */
function TreasuryAddress({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    await navigator.clipboard.writeText(address);
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  };
  return (
    <span className={o.addressChip}>
      <span className={o.addressLabel}>Treasury</span>
      <span className={o.mono} title={address}>
        {address.slice(0, 14)}…{address.slice(-6)}
      </span>
      <button type="button" className={o.copyBtn} onClick={() => void copy()} aria-label={copied ? "Treasury address copied" : "Copy the treasury address"}>
        {copied ? (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m5 12 5 5 9-10" />
          </svg>
        ) : (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="9" y="9" width="12" height="12" rx="2" />
            <path d="M5 15V5a2 2 0 0 1 2-2h10" />
          </svg>
        )}
        <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
      </button>
    </span>
  );
}

/** The treasury's balance under the team's name: ada and the tokens the app knows, on every tab. */
function BalanceChips({ org, balance }: { org: OrgView; balance: Balances }) {
  const { list, error } = balance;
  if (!list) return <span className={o.balanceChip}>{error ? "Balance unavailable" : "Reading balance…"}</span>;
  const shown = list.filter(([u]) => balanceLabel(u, org.network));
  const ada = shown.find(([u]) => u === "lovelace")?.[1] ?? 0n;
  const tokens = shown.filter(([u]) => u !== "lovelace");
  return (
    <span className={o.balanceChip} aria-label="Treasury balance">
      <span className={o.addressLabel}>Balance</span>
      <b>{amt(ada, "headline")}</b> ada
      {tokens.map(([u, q]) => (
        <span key={u} className={o.balanceToken}>
          <b>{amt(q, "headline")}</b> {balanceLabel(u, org.network)}
        </span>
      ))}
      {list.length === 0 && <span className={o.muted}>· empty, fund it from Treasury</span>}
    </span>
  );
}

/** Money out of the treasury: to whom, which token, how much. Becomes a proposal like any other. */
function SendMoney({ org, balances, busy, onClose, onPropose }: { org: OrgView; balances: [string, bigint][]; busy: boolean; onClose: () => void; onPropose: (a: OrgAction) => void }) {
  const choices = balances.flatMap(([unit, q]) => {
    const t = unit === "lovelace" ? ("ADA" as Token) : tokenOf(unit.slice(0, 56), unit.slice(56));
    return t ? [{ t, q }] : [];
  });
  const [token, setToken] = useState<Token>(choices.find((x) => x.t !== "ADA")?.t ?? "ADA");
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const raw = tryRaw(amount);
  const have = choices.find((x) => x.t === token)?.q ?? 0n;
  const problem =
    !looksLikeAddress(to, org.network === "mainnet") ? `Paste a ${NETWORKS[org.network].label} wallet address.` :
    to === org.address ? "That's the treasury itself." :
    raw === null || raw <= 0n ? "Enter an amount." :
    raw > have ? `The treasury has ${amt(have, "headline")} ${token === "ADA" ? "ada" : testTicker(token, org.network)}.` : null;
  return (
    <Modal label={org.name} title="Send money" onClose={onClose}>
      <label className={c.field}>
        <span className="ah-label">To</span>
        <input className={`${c.input} ${c.mono}`} value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="addr_test1…" spellCheck={false} />
      </label>
      <div className={o.threshold} role="group" aria-label="Token">
        {choices.map(({ t, q }) => (
          <Button key={t} size="small" kind={token === t ? "ticket" : "outline"} aria-pressed={token === t} onClick={() => setToken(t)}>
            {t === "ADA" ? "ada" : testTicker(t, org.network)} · {amt(q, "headline")}
          </Button>
        ))}
      </div>
      <label className={c.field}>
        <span className="ah-label">Amount</span>
        <input className={c.input} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
      </label>
      <p className={o.muted}>
        {org.threshold} of {org.admins.length} admins must sign before it leaves.
        {token !== "ADA" && " About 1.5 ada goes with a token, as Cardano requires."}
      </p>
      {problem && (to || amount) && <p className={o.error}>{problem}</p>}
      <div className={ms.actions}>
        <Button glyph="→" busy={busy} disabled={Boolean(problem) || busy} onClick={() => raw && onPropose({ kind: "transfer", to, token, amount: raw })}>
          Review
        </Button>
      </div>
    </Modal>
  );
}

/**
 * New admins or a new threshold. On Cardano the admins are the treasury's address, so this moves everything to a new
 * treasury: one proposal the current admins sign.
 */
function ChangeAdmins({ org, busy, onClose, onPropose }: { org: OrgView; busy: boolean; onClose: () => void; onPropose: (a: OrgAction) => void }) {
  const [admins, setAdmins] = useState(org.admins.map((a) => ({ address: a.address, label: a.label ?? "" })));
  const [threshold, setThreshold] = useState(org.threshold);
  const n = admins.length;
  const m = Math.min(threshold, n);
  let problem: string | null = null;
  let next: string | null = null;
  try {
    const made = createOrgPure({ name: org.name, admins: admins.map((a) => a.address), threshold: m, network: org.network });
    next = made.address;
    if (next === org.address) problem = "Nothing changes yet: add or remove someone, or change the number.";
  } catch (e) {
    problem = msg(e);
  }
  const warn = warnings(m, n);
  const set = (i: number, patch: Partial<{ address: string; label: string }>) => setAdmins((rows) => rows.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  return (
    <Modal label={org.name} title="Change admins" wide onClose={onClose}>
      <div className={c.field}>
        {admins.map((a, i) => (
          <div key={i} className={o.adminRow}>
            <input className={`${c.input} ${c.mono}`} value={a.address} onChange={(e) => set(i, { address: e.target.value.trim() })} placeholder="addr_test1…" spellCheck={false} aria-label={`Admin ${i + 1} address`} />
            <input className={c.input} value={a.label} onChange={(e) => set(i, { label: e.target.value })} placeholder="Name" aria-label={`Admin ${i + 1} name`} />
            <button type="button" className={c.splitRemove} onClick={() => setAdmins((rows) => rows.filter((_, j) => j !== i))} disabled={n <= MIN_ADMINS} aria-label={`Remove admin ${i + 1}`}>
              ×
            </button>
          </div>
        ))}
        {n < MAX_ADMINS && (
          <button type="button" className={o.tab} style={{ alignSelf: "flex-start" }} onClick={() => setAdmins((rows) => [...rows, { address: "", label: "" }])}>
            + Add admin
          </button>
        )}
      </div>
      <div className={o.threshold} role="group" aria-label="Signatures needed">
        {Array.from({ length: n }, (_, i) => i + 1).map((k) => (
          <Button key={k} size="small" kind={m === k ? "ticket" : "outline"} aria-pressed={m === k} onClick={() => setThreshold(k)}>
            {k} of {n}
          </Button>
        ))}
      </div>
      {warn.map((w) => (
        <p key={w} className={o.warn}>
          {WARNING_TEXT[w]}
        </p>
      ))}
      <p className={o.warn}>
        On Cardano the admins are part of the treasury&apos;s address, so this moves the money and every stream the team sends to a new treasury. Streams keep
        their amounts, recipients and dates; the new admins can pause and cancel them. {org.threshold} of {org.admins.length} current admins sign it. New
        admins then join from their Teams page.
      </p>
      {problem && <p className={o.error}>{problem}</p>}
      <div className={ms.actions}>
        <Button
          glyph="→"
          busy={busy}
          disabled={Boolean(problem) || busy}
          onClick={() => onPropose({ kind: "migrate", admins: admins.map((a) => ({ address: a.address, ...(a.label.trim() ? { label: a.label.trim().slice(0, 40) } : {}) })), threshold: m, keep: 0n })}
        >
          Review
        </Button>
      </div>
    </Modal>
  );
}
