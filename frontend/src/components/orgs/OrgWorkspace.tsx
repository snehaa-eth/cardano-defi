"use client";

import { ErrorToast } from "@/components/shell/ErrorToast";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { laneOf } from "@/components/dashboard/dashMath";
import { TankSkeleton } from "@/components/dashboard/Hero";
import { LaneList } from "@/components/dashboard/Lanes";
import { pastHorizon } from "@/lib/deadlines";
import { requireSignedBy } from "@/lib/witness";
import { Button } from "@/components/ahead/Button";
import { Modal, modalStyles as ms } from "@/components/modal/Modal";
import { QrCode } from "@/components/public/QrCode";
import r from "@/components/region/Region.module.css";
import { Notice } from "@/components/region/Region";
import c from "@/components/streams/Create.module.css";
import type { StreamUtxo } from "@/lib/contract";
import { amt, countdown, dayMonthYear, looksLikeAddress, shortAddress, tryRaw } from "@/lib/format";
import { STREAMS_CREATED, type StreamsCreatedDetail } from "@/components/motion/Celebrate";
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
import { finished, type Stream } from "@/lib/stream";
import { StreamRow } from "@/components/streams/StreamList";
import sl from "@/components/streams/Streams.module.css";
import { testTicker, tokenOf, type Token } from "@/lib/tokens";
import { NewStreamForm, treasuryBalances } from "./NewStreamForm";
import o from "./Orgs.module.css";
import { WARNING_TEXT } from "./NewOrgView";
import { SignInCard } from "./OrgsView";
import { TeamDetailsCard } from "./TeamDetails";
import { TeamTop } from "./TeamTop";
import { useOrgSession } from "./useOrgSession";

const TABS = ["Activity", "Streams", "Admins"] as const;
type Tab = (typeof TABS)[number];
/** Older links (?tab=Proposals, ?tab=Treasury, ...) still land somewhere sensible. */
const OLD_TAB: Record<string, Tab> = { Proposals: "Activity", History: "Activity", Treasury: "Admins" };

const KIND_TITLE: Record<ProposalView["kind"], string> = {
  create: "New stream",
  batch: "Batch of streams",
  split: "Split stream",
  pause: "Pause",
  resume: "Resume",
  cancel: "Cancel",
  withdraw: "Withdraw to the team wallet",
  transfer: "Send from the team wallet",
  migrate: "Change admins",
};
const STATUS: Record<ProposalView["status"], [string, string]> = {
  awaiting_signatures: ["Waiting for approvals", o.chipWarn],
  ready: ["Ready to send", o.chipReady],
  submitting: ["Sending", o.chipWarn],
  submitted: ["Sent", o.chipDone],
  confirmed: ["Confirmed", o.chipDone],
  expired: ["Expired · approve again", o.chipWarn],
  stale: ["Needs approving again", o.chipWarn],
  rebuilt: ["Replaced", ""],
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
        if (!res.ok) throw new Error(`Couldn't reach Cardano (error ${res.status}). Try again in a minute.`);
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

/** The proposal's action, read from its params (what every admin's browser checks the transaction against); null when they don't parse. */
function actionOf(params: Record<string, unknown> | object): OrgAction | null {
  try {
    return actionFromParams(params as Record<string, unknown>);
  } catch {
    return null;
  }
}

/** A person for an address: the admin's name when it is one of the team's admins, else the address, shortened. */
function who(address: string, org: OrgView): string {
  const a = org.admins.find((x) => x.address === address);
  return a?.label || shortAddress(address);
}

const tickOf = (t: Token, org: OrgView) => (t === "ADA" ? "ada" : testTicker(t, org.network));
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** One line, from the checked action: what moves, and to whom. Never the proposer's own words. */
function headlineOf(a: OrgAction | null, org: OrgView): string {
  if (!a) return "A proposal the app can't read";
  switch (a.kind) {
    case "create": {
      const total = a.streams.reduce((t, s) => t + s.amount, 0n);
      return a.streams.length === 1
        ? `${amt(a.streams[0]!.amount, "headline")} ${tickOf(a.token, org)} → ${who(a.streams[0]!.recipient, org)}`
        : `${amt(total, "headline")} ${tickOf(a.token, org)} to ${a.streams.length} people`;
    }
    case "split":
      return `${amt(a.total, "headline")} ${tickOf(a.token, org)} split ${a.recipients.length} ways`;
    case "transfer":
      return `${amt(a.amount, "headline")} ${tickOf(a.token, org)} → ${who(a.to, org)}`;
    case "pause":
      return `Pause ${plural(a.ids.length, "stream")}`;
    case "resume":
      return `Resume ${plural(a.ids.length, "stream")}`;
    case "cancel":
      return `Cancel ${plural(a.ids.length, "stream")}`;
    case "withdraw":
      return `Collect ${plural(a.ids.length, "stream")} into the team wallet`;
    case "migrate":
      return `${org.threshold} of ${org.admins.length} → ${a.threshold} of ${a.admins.length} admins`;
  }
}

/** A few plain sentences, from the checked action. The technical description stays one click away (Details). */
function plainOf(a: OrgAction | null, org: OrgView): string[] {
  if (!a) return ["This proposal wasn't made in the app, so it can't be described or checked. Don't sign it."];
  const date = (s: number) => dayMonthYear(s);
  switch (a.kind) {
    case "create":
      return [
        `Streamed by the second, ${date(a.start)} to ${date(a.end)}${a.cliff > a.start ? `, nothing before ${date(a.cliff)}` : ""}.`,
        ...a.streams.map((s) => `${amt(s.amount, "headline")} ${tickOf(a.token, org)} to ${who(s.recipient, org)}${s.name ? ` (“${s.name}”)` : ""}.`),
        `From ${org.name}'s team wallet. Pausing or cancelling later needs another approval.`,
      ];
    case "split":
      return [`Streamed by the second, ${date(a.start)} to ${date(a.end)}.`, ...a.recipients.map((x) => `${x.shareBps / 100}% to ${who(x.address, org)}.`)];
    case "transfer":
      return [`From ${org.name}'s team wallet to ${who(a.to, org)}, in one payment.`, "Everything else stays in the team wallet."];
    case "pause":
    case "cancel":
      return ["It takes effect at the proposal's deadline. Recipients keep what they earned by then.", ...(a.kind === "cancel" ? ["What's left comes back to the team wallet."] : [])];
    case "resume":
      return ["The streams carry on from where they paused."];
    case "withdraw":
      return ["What these streams have paid the team so far moves into the team wallet."];
    case "migrate": {
      const next = new Set(a.admins.map((x) => x.address));
      const before = new Set(org.admins.map((x) => x.address));
      const added = a.admins.filter((x) => !before.has(x.address));
      const removed = org.admins.filter((x) => !next.has(x.address));
      return [
        `After: ${a.threshold} of ${a.admins.length} approve each payment.`,
        ...(added.length ? [`Joining: ${added.map((x) => shortAddress(x.address)).join(", ")}.`] : []),
        ...(removed.length ? [`Leaving: ${removed.map((x) => x.label || shortAddress(x.address)).join(", ")}.`] : []),
        `The money${a.ids?.length ? ` and ${plural(a.ids.length, "stream")}` : ""} move to the new admins' team wallet.`,
      ];
    }
  }
}

/** When a proposal lands: the full-screen moment the rest of the app plays after a create. */
function celebrate(p: ProposalView, org: OrgView) {
  const a = actionOf(p.params);
  if (!a) return;
  const base = { ids: [p.submittedTxHash ?? p.id], ...(p.submittedTxHash ? { txHash: p.submittedTxHash } : {}) };
  const signers = `${Math.max(p.signedBy.length, org.threshold)} of ${org.admins.length} admins approved`;
  let detail: StreamsCreatedDetail;
  if (a.kind === "create" || a.kind === "split") {
    const total = a.kind === "split" ? a.total : a.streams.reduce((t, s) => t + s.amount, 0n);
    const n = a.kind === "split" ? a.recipients.length : a.streams.length;
    detail = { ...base, token: tickOf(a.token, org), amount: amt(total, "headline"), headline: n === 1 ? "Approved and sent" : `${n} streams approved`, sub: signers, cardLabel: `${org.name} · team stream`, cardFoot: n === 1 ? "Streams by the second" : `${n} recipients`, tag: "SENT" };
  } else if (a.kind === "transfer") {
    detail = { ...base, token: tickOf(a.token, org), amount: amt(a.amount, "headline"), headline: "Sent", sub: signers, lead: `${org.name} paid ${who(a.to, org)}`, cardLabel: `${org.name} · payment`, cardFoot: `To ${who(a.to, org)}`, tag: "SENT" };
  } else if (a.kind === "migrate") {
    detail = { ...base, token: "admins", amount: `${a.threshold} of ${a.admins.length}`, headline: "Team moved", sub: signers, lead: "New admins, new team wallet", cardLabel: org.name, cardFoot: "Open the new team from the banner", tag: "MOVED" };
  } else {
    const word = { pause: "Paused", resume: "Resumed", cancel: "Cancelled", withdraw: "Collected" }[a.kind];
    detail = { ...base, token: plural(a.ids.length, "stream"), amount: "", headline: word, sub: signers, lead: headlineOf(a, org), cardLabel: org.name, cardFoot: headlineOf(a, org), tag: "DONE" };
  }
  window.dispatchEvent(new CustomEvent(STREAMS_CREATED, { detail }));
}

/**
 * A team's workspace, a sibling of the dashboard: the treasury as a tank, what needs you, then the team's activity,
 * streams and admins. Every action is a proposal: one admin builds the transaction in their browser, reads it, and
 * signs; the others sign in turn; once enough have, anyone sends it. A proposal whose deadline passed, or that another
 * payment overtook, is built again from its stored action and signed again.
 */
export function OrgWorkspace({ id }: { id: string }) {
  const { walletTools, wallet, streams: storeStreams } = useStore();
  const session = useOrgSession();
  const [org, setOrg] = useState<OrgView | null>(null);
  const [list, setList] = useState<ProposalView[]>([]);
  const askedTab = useSearchParams().get("tab");
  const [tab, setTab] = useState<Tab>(TABS.find((t) => t === askedTab) ?? OLD_TAB[askedTab ?? ""] ?? "Activity");
  /** The New stream form, open in place of the tabs (?tab=New stream still opens it). */
  const [composing, setComposing] = useState(askedTab === "New stream");
  const [modal, setModal] = useState<"send" | "fund" | "admins" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const clearError = useCallback(() => setError(null), []);
  const [now, setNow] = useState(() => Date.now());
  const clock = useNow(1000);
  const [review, setReview] = useState<{ built: Built; rebuild?: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [streams, setStreams] = useState<{ sent: StreamUtxo[]; received: StreamUtxo[] } | null>(null);
  const balance = useTreasuryBalance(org);
  const tokenBalances = useMemo(() => (org ? treasuryBalances(balance.list, org.network) : null), [balance.list, org?.network]);
  /** The team's streams as the store reads them (with recipients and rates): the tank, the yellow card and Streams use them. */
  const teamStreams = useMemo<Stream[]>(() => (org ? storeStreams.filter((s) => s.team?.id === org.id || s.sender === org.address) : []), [storeStreams, org?.id, org?.address]);
  /** Each open proposal's transaction, read from its bytes and checked against its action: "ok" or why not. */
  const [checks, setChecks] = useState<Record<string, string>>({});
  /** A proposal opened from a shared link (?p=). */
  const focus = useSearchParams().get("p");
  /** The proposal open in the modal: picked from the list, or the one a shared link (?p=) names. */
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = useRef(false);
  useEffect(() => {
    if (focus && !opened.current && list.some((p) => p.id === focus)) {
      opened.current = true;
      setOpenId(focus);
    }
  }, [focus, list]);
  const selected = openId ? (list.find((p) => p.id === openId) ?? null) : null;

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(t);
  }, [toast]);

  const signedIn = Boolean(session.mine);
  const reload = useCallback(async () => {
    try {
      const [g, p] = await Promise.all([getOrg(id), listProposals(id)]);
      setOrg(g);
      setList(p);
      return p;
    } catch (e) {
      setError(msg(e));
      return null;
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
  const canAct = Boolean(me && !wrongNetwork);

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
        const byTx = await Promise.all([...new Set(refs.map((x) => x.txHash))].map((h) => contract.input.provider.fetchUTxOs(h).catch(() => [])));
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
      setComposing(false);
      setTab("Activity");
      setToast(org.threshold > 1 ? `Proposed · ${org.threshold - 1} more to approve` : "Proposed · ready to send");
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
      return await reload();
    } catch (e) {
      setError(msg(e));
      return null;
    } finally {
      setBusy(null);
    }
  };

  const open = list.filter((p) => OPEN.includes(p.status) || p.status === "submitting" || p.status === "expired" || p.status === "stale");

  if (session.keys === undefined)
    return (
      <main className={`${r.page} ${c.page}`}>
        <TankSkeleton networkLabel="Team" />
      </main>
    );
  if (!session.mine)
    return (
      <main className={`${r.page} ${c.page}`}>
        <SignInCard session={session} why="Only the team's admins can see it." />
      </main>
    );

  const openTab = (t: Tab) => {
    setComposing(false);
    setTab(t);
  };
  const startStream = () => {
    setComposing(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <main className={`${r.page} ${c.page}`}>
      <h1 className={o.srOnly}>{org?.name ?? "Team"}</h1>
      {org ? (
        <TeamTop
          org={org}
          balances={tokenBalances}
          streams={teamStreams}
          now={clock ?? now / 1000}
          me={tools?.keyHash ?? null}
          canAct={canAct && !org.movedTo}
          busy={busy !== null}
          onNew={startStream}
          onSend={() => setModal("send")}
          onFund={() => setModal("fund")}
        />
      ) : (
        <TankSkeleton networkLabel="Team" />
      )}

      {org?.movedTo && (
        <section className={o.moved}>
          <span>
            <b>This team moved to a new team wallet</b> when its admins changed. Its money and its streams are there now.
          </span>
          <Link href={`/teams/${org.movedTo}`} className={o.movedGo}>
            Open the new team →
          </Link>
        </section>
      )}
      {org?.movedFrom && !org.movedTo && (
        <p className={o.muted}>
          This team took over from <Link href={`/teams/${org.movedFrom}`}>its earlier team wallet</Link> when its admins changed.
        </p>
      )}
      <ErrorToast error={error} clear={clearError} />
      {org && wrongNetwork && <Notice>This team is on {NETWORKS[org.network].label}: switch the app (and your wallet) to it to build or sign.</Notice>}
      {org && tools && !admin && <Notice>The connected wallet isn&apos;t one of this team&apos;s admins: you can look, but not propose or sign.</Notice>}
      {org && admin && !admin.joined && (
        <Notice>
          You&apos;re listed as an admin ({admin.label || shortAddress(admin.address)}) but haven&apos;t joined {org.name} yet, so you can&apos;t
          sign, decline or propose. Ask an admin who has joined ({joinedNames.join(", ")}) for your invite link (Admins tab) and open it with
          this wallet.
        </Notice>
      )}

      {org && composing ? (
        <section className={o.panel} aria-label="New stream">
          <button type="button" className={o.back} onClick={() => setComposing(false)}>
            ← Back to {org.name}
          </button>
          {canAct && !org.movedTo ? (
            <NewStreamForm org={org} tools={tools!} busy={busy === "build"} balances={tokenBalances} onPropose={(a) => void build(a)} />
          ) : (
            <Notice>Connect one of the admins&apos; wallets, on {NETWORKS[org.network].label}, to propose a stream.</Notice>
          )}
        </section>
      ) : (
        org && (
          <>
            <NeedsYou org={org} list={open} now={now} mine={me?.keyHash ?? null} checks={checks} canAct={canAct && !org.movedTo} onOpen={setOpenId} onNew={startStream} />
            <TabBar tab={tab} onTab={openTab} count={{ Activity: 0, Streams: teamStreams.length, Admins: 0 }} />
            <div className={o.panel} role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} key={tab}>
              {tab === "Activity" && <HistoryTab org={org} list={list} onOpen={setOpenId} />}
              {tab === "Streams" && (
                <StreamsTab
                  org={org}
                  live={teamStreams}
                  streams={streams}
                  canAct={canAct && !org.movedTo}
                  busy={busy === "build"}
                  onReload={() => void loadStreams()}
                  onPropose={(a) => void build(a)}
                  onNew={startStream}
                />
              )}
              {tab === "Admins" && (
                <>
                  <AdminsTab org={org} canAct={canAct} busy={busy === "build"} onChange={() => setModal("admins")} onFund={() => setModal("fund")} />
                  <TeamDetailsCard org={org} canEdit={Boolean(session.mine && org.admins.some((a) => session.keys?.some((k) => k.keyHash === a.keyHash)))} onSaved={setOrg} />
                </>
              )}
            </div>
          </>
        )
      )}

      {org && selected && (
        <Modal label={KIND_TITLE[kindOf(selected)]} title={headlineOf(actionOf(selected.params), org)} wide onClose={() => setOpenId(null)}>
          <ProposalCard
            p={selected}
            org={org}
            now={now}
            mine={me?.keyHash ?? null}
            check={checks[selected.id]}
            busy={busy}
            onSign={() =>
              void act(`sign:${selected.id}`, async () => {
                if (!tools || !selected.unsignedTx) return;
                // Never sign on the summary's word: the transaction itself must be the action.
                await verify(selected.unsignedTx, selected.params, selected.createdBy, Date.parse(selected.createdAt));
                const signed = await tools.signTx(selected.unsignedTx);
                await requireSignedBy(org, selected.unsignedTx, signed, tools.keyHash);
                await signProposal(org.id, selected.id, signed);
              }).then((after) => {
                const p = after?.find((x) => x.id === selected.id);
                if (!p || !tools || !p.signedBy.includes(tools.keyHash)) return;
                const left = org.threshold - p.signedBy.length;
                setToast(left > 0 ? `Approved · ${left} more to go` : "Approved · ready to send");
              })
            }
            onSubmit={() =>
              void act(`submit:${selected.id}`, () => submitProposal(org.id, selected.id)).then((after) => {
                const p = after?.find((x) => x.id === selected.id);
                if (p && DONE.includes(p.status)) {
                  setOpenId(null);
                  celebrate(p, org);
                }
              })
            }
            onDecline={() => void act(`decline:${selected.id}`, () => declineProposal(org.id, selected.id))}
            onClose={() => {
              const signedBy = selected.signedBy.length;
              if (signedBy > 0 && !window.confirm(`Take back this proposal? Its ${signedBy} approval${signedBy > 1 ? "s" : ""} will be lost, and it can't be sent.`)) return;
              void act(`close:${selected.id}`, () => closeProposal(org.id, selected.id));
            }}
            onRebuild={() => {
              setOpenId(null);
              void build(actionFromParams(selected.params), selected.id);
            }}
          />
        </Modal>
      )}

      {org && modal === "send" && balance.list && (
        <SendMoney
          org={org}
          balances={balance.list}
          busy={busy === "build"}
          onClose={() => setModal(null)}
          onPropose={(a) => {
            setModal(null);
            void build(a);
          }}
        />
      )}
      {org && modal === "admins" && (
        <ChangeAdmins
          org={org}
          busy={busy === "build"}
          onClose={() => setModal(null)}
          onPropose={(a) => {
            setModal(null);
            void build(a);
          }}
        />
      )}
      {org && modal === "fund" && <AddFunds org={org} onClose={() => setModal(null)} />}

      {org && review && (
        <Modal label={review.rebuild ? "Approve again" : "Review"} title={headlineOf(actionOf(review.built.params), org)} onClose={() => setReview(null)}>
          <Plain action={actionOf(review.built.params)} org={org} />
          <details className={o.techDetails}>
            <summary>Details</summary>
            <pre className={o.summary}>{describe({ params: review.built.params } as ProposalView, org)}</pre>
            {review.built.kind !== "transfer" && !(review.built.kind === "migrate" && !(review.built.params as { ids?: string[] }).ids?.length) && (
              <p className={o.muted}>Your wallet also sets aside 5 ada as collateral. It is only taken if the payment fails on Cardano, and the app checks for that first.</p>
            )}
          </details>
          <p className={ms.note}>
            Your wallet signs first.{" "}
            {org.threshold > 1 ? `Then ${org.threshold - 1} more admin${org.threshold > 2 ? "s" : ""} approve from their own browser.` : "Then anyone on the team can send it."}
          </p>
          <div className={ms.actions}>
            <Button kind="outline" size="small" onClick={() => setReview(null)}>
              Back
            </Button>
            <Button size="small" glyph="→" busy={busy === "propose"} disabled={busy !== null} onClick={() => void signAndPropose()}>
              {busy === "propose" ? "Waiting for your wallet…" : review.rebuild ? "Approve again" : "Sign and propose"}
            </Button>
          </div>
        </Modal>
      )}

      {toast && (
        <div className={o.signedToast} role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </main>
  );
}

/** The plain sentences of an action, as a list. */
function Plain({ action, org }: { action: OrgAction | null; org: OrgView }) {
  return (
    <ul className={o.plain}>
      {plainOf(action, org).map((l) => (
        <li key={l}>{l}</li>
      ))}
    </ul>
  );
}

/** The workspace's three tabs, with a white pill that slides to the chosen one. Arrow keys move between them. */
function TabBar({ tab, onTab, count }: { tab: Tab; onTab: (t: Tab) => void; count: Record<Tab, number> }) {
  const refs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  const [pill, setPill] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      const b = refs.current[tab];
      if (b) setPill({ x: b.offsetLeft, w: b.offsetWidth });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [tab]);
  const key = (e: ReactKeyboardEvent) => {
    const i = TABS.indexOf(tab);
    const next = e.key === "ArrowRight" ? TABS[(i + 1) % TABS.length] : e.key === "ArrowLeft" ? TABS[(i - 1 + TABS.length) % TABS.length] : null;
    if (!next) return;
    e.preventDefault();
    onTab(next);
    refs.current[next]?.focus();
  };
  return (
    <div className={o.tabBar} role="tablist" aria-label="Team" onKeyDown={key}>
      {pill && <span className={o.tabPill} aria-hidden="true" style={{ transform: `translateX(${pill.x}px) scaleX(${pill.w / 100})` }} />}
      {TABS.map((t) => (
        <button
          key={t}
          ref={(el) => {
            refs.current[t] = el;
          }}
          type="button"
          role="tab"
          id={`tab-${t}`}
          aria-controls={`panel-${t}`}
          aria-selected={tab === t}
          tabIndex={tab === t ? 0 : -1}
          className={o.tabBtn}
          onClick={() => onTab(t)}
        >
          {t}
          {count[t] > 0 && <span className={o.tabCount}>{count[t]}</span>}
        </button>
      ))}
    </div>
  );
}

/**
 * The page's to-do list: what needs this admin's signature first, then what is ready to send, then what waits on
 * others, then what has to be signed again. Each row opens the proposal, where the action is checked before Sign shows.
 */
function NeedsYou({
  org,
  list,
  now,
  mine,
  checks,
  canAct,
  onOpen,
  onNew,
}: {
  org: OrgView;
  list: ProposalView[];
  now: number;
  mine: string | null;
  checks: Record<string, string>;
  canAct: boolean;
  onOpen: (id: string) => void;
  onNew: () => void;
}) {
  const answered = (p: ProposalView) => mine !== null && (p.signedBy.includes(mine) || (p.declinedBy ?? []).includes(mine));
  const yours = list.filter((p) => p.status === "awaiting_signatures" && mine !== null && !answered(p));
  const ready = list.filter((p) => p.status === "ready" || p.status === "submitting");
  const waiting = list.filter((p) => p.status === "awaiting_signatures" && !yours.includes(p));
  const again = list.filter((p) => p.status === "stale" || p.status === "expired");
  const groups: [string, ProposalView[]][] = [
    ["Needs your approval", yours],
    ["Ready to send", ready],
    ["Waiting on others", waiting],
    ["Approve again", again],
  ];
  return (
    <section className={o.needs} aria-labelledby="needs-title">
      <div className={o.needsHead}>
        <h2 className={o.needsTitle} id="needs-title">
          {yours.length > 0 ? `Needs you · ${yours.length}` : "Proposals"}
        </h2>
        {canAct && list.length > 0 && (
          <button type="button" className={o.textBtn} onClick={onNew}>
            + New stream
          </button>
        )}
      </div>
      {list.length === 0 ? (
        <div className={o.caught}>
          <span>All caught up. Nothing needs your approval.</span>
          {canAct && (
            <Button size="small" glyph="+" onClick={onNew}>
              New stream
            </Button>
          )}
        </div>
      ) : (
        groups
          .filter(([, l]) => l.length > 0)
          .map(([label, l]) => (
            <div key={label} className={o.group}>
              <span className={o.groupLabel}>{label}</span>
              {l.map((p) => (
                <ProposalRow key={p.id} p={p} org={org} now={now} mine={mine} check={checks[p.id]} yourTurn={yours.includes(p)} onOpen={() => onOpen(p.id)} />
              ))}
            </div>
          ))
      )}
    </section>
  );
}

/** One proposal: its ring, what it does (from its checked action), who proposed it, and the next step. */
function ProposalRow({ p, org, now, mine, check, yourTurn, onOpen }: { p: ProposalView; org: OrgView; now: number; mine: string | null; check?: string; yourTurn: boolean; onOpen: () => void }) {
  const left = (Date.parse(p.validUntil) - now) / 1000;
  const again = p.status === "stale" || p.status === "expired";
  const tone = p.status === "ready" ? "ready" : again ? "idle" : "on";
  const proposer = org.admins.find((a) => a.keyHash === p.createdBy);
  const by = p.createdBy === mine ? "you" : proposer?.label || shortAddress(proposer?.address ?? p.createdBy);
  const bad = OPEN.includes(p.status) && check !== undefined && check !== "ok";
  const go = bad ? "Check failed" : yourTurn ? "Approve" : p.status === "ready" ? "Send" : p.status === "submitting" ? "Sending…" : again && p.createdBy === mine ? "Approve again" : "Open";
  const loud = !bad && (yourTurn || p.status === "ready" || (again && p.createdBy === mine));
  return (
    <button type="button" className={`${o.row} ${yourTurn ? o.rowYou : ""}`} onClick={onOpen}>
      <SignatureRing have={p.signedBy.length} need={org.threshold} tone={tone} size={48} />
      <span className={o.rowText}>
        <span className={o.rowHead}>{headlineOf(actionOf(p.params), org)}</span>
        <span className={o.rowMeta}>
          {KIND_TITLE[kindOf(p)]} · by {by}
          {again ? " · another payment went first" : OPEN.includes(p.status) ? ` · ${left > 0 ? `${countdown(left)} left` : "expired"}` : ""}
        </span>
      </span>
      <span className={`${o.rowGo} ${loud ? "" : o.rowGoQuiet} ${bad ? o.rowGoBad : ""}`}>{go}</span>
    </button>
  );
}

/** Ways in: the treasury's address and its QR code. Anyone can send to it. */
function AddFunds({ org, onClose }: { org: OrgView; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Modal label={org.name} title="Add funds" onClose={onClose}>
      <div className={o.fund}>
        <QrCode value={org.address} size={168} badge={false} label="Team wallet address" />
        <div className={c.col}>
          <p className={o.muted}>Send ada or stablecoins to this address from any wallet. It shows up here in about a minute.</p>
          <p className={o.mono}>{org.address}</p>
          <Button
            size="small"
            glyph="→"
            onClick={() =>
              void navigator.clipboard.writeText(org.address).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              })
            }
          >
            {copied ? "Copied" : "Copy address"}
          </Button>
        </div>
      </div>
    </Modal>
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
    more <= 0 ? "Enough approvals: ready to send" :
    `${more} more approval${more > 1 ? "s" : ""} needed`;
  const sub =
    !open ? `Needed ${need} of ${org.admins.length} admins.` :
    more <= 0 ? "Anyone on the team can send it now." :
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

/** A ring that fills slot by slot as admins sign, with "signed / needed" in its centre. It pulses once when a signature lands. */
function SignatureRing({ have, need, tone, size = 72 }: { have: number; need: number; tone: "on" | "ready" | "bad" | "idle"; size?: number }) {
  const stroke = size < 60 ? 5 : 7;
  const rad = (size - stroke) / 2;
  const len = 2 * Math.PI * rad;
  const frac = need > 0 ? Math.min(have / need, 1) : 0;
  // One gap per signature slot, so the ring reads as "3 to collect", not a percentage.
  const gap = need > 1 ? 4 : 0;
  const slot = len / need;
  const seen = useRef(have);
  const [pulse, setPulse] = useState(false);
  useEffect(() => {
    if (have > seen.current) setPulse(true);
    seen.current = have;
  }, [have]);
  return (
    <span
      className={`${o.ring} ${o[`ring_${tone}`]} ${size < 60 ? o.ringSmall : ""} ${pulse ? o.ringPulse : ""}`}
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${have} of ${need} signatures`}
      onAnimationEnd={() => setPulse(false)}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className={o.ringTrack} cx={size / 2} cy={size / 2} r={rad} strokeWidth={stroke} strokeDasharray={`${slot - gap} ${gap}`} />
        <circle
          className={o.ringFill}
          cx={size / 2}
          cy={size / 2}
          r={rad}
          strokeWidth={stroke}
          strokeDasharray={`${len * frac} ${len}`}
          strokeLinecap={frac > 0 && frac < 1 ? "round" : "butt"}
        />
      </svg>
      <span className={o.ringText} key={have}>
        <strong>{Math.min(have, need)}</strong>
        <span>/{need}</span>
      </span>
    </span>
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
  const again = p.status === "expired" || p.status === "stale";
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(proposalLink(org.id, p.id));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const proposer = org.admins.find((a) => a.keyHash === p.createdBy);
  const canSign = openNow && mine && !answered && check === "ok";
  return (
    <article className={o.proposalDetail}>
      <div className={o.proposalHead}>
        <span className={o.actions}>
          <span className={`${o.chip} ${cls}`}>{label}</span>
          {openNow && <span className={o.chip}>{left > 0 ? `${countdown(left)} left` : "Expired"}</span>}
        </span>
      </div>
      <Plain action={actionOf(p.params)} org={org} />
      {openNow && check && (
        <p className={check === "ok" ? o.checkOk : o.checkBad} role={check === "ok" ? undefined : "alert"}>
          {check === "ok" ? "✓ Checked: the payment does exactly this, and nothing else." : `⚠ Don't sign: ${check}`}
        </p>
      )}
      {openNow && mine && !answered && !check && <p className={o.muted}>Checking the payment against what it says…</p>}
      {again && (
        <p className={o.againNote}>
          {pastHorizon(Date.parse(p.validUntil), org.network, now)
            ? "Its deadline is too far ahead for Cardano to accept, so it can't go through. Approve it again: the new one has a nearer deadline."
            : p.status === "expired"
              ? "Its deadline passed before enough admins approved. Approve it again to restart it; the admins approve the new one."
              : "Another payment from the team wallet went first, so this one needs approving again. The admins approve the new one."}
        </p>
      )}
      <Approvals p={p} org={org} mine={mine} />
      <details className={o.techDetails}>
        <summary>Details</summary>
        <pre className={o.summary}>{describe(p, org)}</pre>
      </details>
      <div className={o.cardFoot}>
        <span className={o.muted}>
          Proposed {dayMonthYear(Math.floor(Date.parse(p.createdAt) / 1000))} by {p.createdBy === mine ? "you" : proposer?.label || shortAddress(proposer?.address ?? p.createdBy)}
          {openNow && (
            <>
              {" · "}
              <button type="button" className={o.textBtn} onClick={() => void copy()}>
                {copied ? "Link copied" : "Copy link"}
              </button>
            </>
          )}
          {p.submittedTxHash && (
            <>
              {" · "}
              <a href={txUrl(org.network, p.submittedTxHash)} target="_blank" rel="noreferrer">
                View on the explorer ↗
              </a>
            </>
          )}
        </span>
        <span className={o.actions}>
          {(openNow || again) && mine === p.createdBy && (
            <button type="button" className={o.textBtn} disabled={busy !== null} onClick={onClose}>
              Take back
            </button>
          )}
          {openNow && mine && !answered && p.createdBy !== mine && (
            <Button size="small" kind="outline" busy={busy === `decline:${p.id}`} disabled={busy !== null} onClick={onDecline}>
              Decline
            </Button>
          )}
          {canSign && (
            <Button size="small" glyph="→" busy={busy === `sign:${p.id}`} disabled={busy !== null} onClick={onSign}>
              {busy === `sign:${p.id}` ? "Waiting for your wallet…" : "Approve"}
            </Button>
          )}
          {p.status === "ready" && (
            <Button size="small" glyph="→" busy={busy === `submit:${p.id}`} disabled={busy !== null} onClick={onSubmit}>
              Send
            </Button>
          )}
          {again && mine && (
            <Button size="small" glyph="→" kind={mine === p.createdBy ? undefined : "outline"} busy={busy === "build"} disabled={busy !== null} onClick={onRebuild}>
              Approve again
            </Button>
          )}
        </span>
      </div>
    </article>
  );
}

/** The admins as faces, with invites to copy for those who haven't joined, and the way to change them. */
function AdminsTab({ org, canAct, busy, onChange, onFund }: { org: OrgView; canAct: boolean; busy: boolean; onChange: () => void; onFund: () => void }) {
  const [invite, setInvite] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState<string | null>(null);
  const [inviteErr, setErr] = useState<string | null>(null);
  const copyLink = (k: string, link: string) =>
    void navigator.clipboard.writeText(link).then(() => {
      setCopied(k);
      setTimeout(() => setCopied(null), 2000);
    });
  return (
    <section className={c.card}>
      <div className={c.cardHead}>
        <h2 className={c.cardTitle}>Admins</h2>
        <span className={c.cardMeta}>
          {org.threshold} of {org.admins.length} approve each payment
        </span>
      </div>
      <ul className={o.adminGrid}>
        {org.admins.map((a, i) => (
          <li key={a.keyHash} className={o.adminCard} style={{ "--i": i } as CSSProperties}>
            <span className={`${o.adminFace} ${a.joined ? o.adminFaceOn : ""}`} aria-hidden="true">
              {a.joined ? "✓" : adminInitials(a.label)}
            </span>
            <span className={o.rowText}>
              <span className={o.rowHead}>{a.label || "Admin"}</span>
              <span className={o.rowMeta} title={a.address}>
                {a.joined ? "Joined" : "Invited"} · {shortAddress(a.address)}
              </span>
            </span>
            {!a.joined &&
              !org.movedTo &&
              (invite[a.keyHash] ? (
                <Button size="small" kind="outline" onClick={() => copyLink(a.keyHash, invite[a.keyHash]!)}>
                  {copied === a.keyHash ? "Copied" : "Copy invite"}
                </Button>
              ) : (
                <Button
                  size="small"
                  kind="outline"
                  onClick={() =>
                    void newInvite(org.id, a.keyHash)
                      .then((t) => {
                        setInvite((m) => ({ ...m, [a.keyHash]: inviteLink(t) }));
                        copyLink(a.keyHash, inviteLink(t));
                      })
                      .catch((e: unknown) => setErr(msg(e)))
                  }
                >
                  Invite link
                </Button>
              ))}
          </li>
        ))}
      </ul>
      {org.admins.some((a) => !a.joined) && <p className={o.muted}>Invited admins count toward the {org.threshold} approvals; they can approve once they join.</p>}
      {org.warnings.map((w) => (
        <p key={w} className={o.warn}>
          {WARNING_TEXT[w]}
        </p>
      ))}
      {inviteErr && <p className={o.error}>{inviteErr}</p>}
      <div className={o.actions}>
        <Button size="small" kind="outline" onClick={onFund}>
          Add funds
        </Button>
        {canAct && !org.movedTo && (
          <Button size="small" kind="outline" disabled={busy} onClick={onChange}>
            Change admins
          </Button>
        )}
      </div>
    </section>
  );
}

/**
 * The team's streams as the dashboard draws them: lanes whose dot moves with the clock. Pausing, resuming and
 * cancelling stay one tap away under "Pause or cancel", where the team's on-chain streams are picked.
 */
function StreamsTab({
  org,
  live,
  streams,
  canAct,
  busy,
  onReload,
  onPropose,
  onNew,
}: {
  org: OrgView;
  live: Stream[];
  streams: { sent: StreamUtxo[]; received: StreamUtxo[] } | null;
  canAct: boolean;
  busy: boolean;
  onReload: () => void;
  onPropose: (a: OrgAction) => void;
  onNew: () => void;
}) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [manage, setManage] = useState(false);
  const { streams: mineStreams, protocol, me: wallet } = useStore();
  const clock = useNow(250);
  const sec = clock ?? Date.now() / 1000;
  const lanes = useMemo(() => live.filter((s) => !finished(s, sec)).map((s) => laneOf(s, s.sender, sec)), [live, Math.floor(sec)]);
  const byId = useMemo(() => new Map([...(protocol?.streams ?? []), ...mineStreams].map((x) => [x.id, x])), [protocol, mineStreams]);
  const now = BigInt(Date.now());
  // Split members next to each other, biggest share first.
  const sent = useMemo(
    () => [...(streams?.sent ?? [])].sort((a, b) => (a.stream.group ?? a.stream.nft).localeCompare(b.stream.group ?? b.stream.nft) || b.stream.shareBps - a.stream.shareBps),
    [streams],
  );
  const pickedSent = sent.filter((s) => picked.has(s.stream.nft));
  const pickedIn = (streams?.received ?? []).filter((s) => picked.has(s.stream.nft));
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
          <h2 className={c.cardTitle}>
            Sent by {org.name} <span className={o.countSoft}>({lanes.length})</span>
          </h2>
          <span className={o.actions}>
            {canAct && sent.length > 0 && (
              <button type="button" className={o.textBtn} aria-expanded={manage} onClick={() => setManage((x) => !x)}>
                {manage ? "Done" : "Pause or cancel"}
              </button>
            )}
            {canAct && (
              <Button size="small" glyph="+" onClick={onNew}>
                New stream
              </Button>
            )}
          </span>
        </div>
        {lanes.length > 0 ? (
          <LaneList lanes={lanes} now={sec} selfName={org.name} />
        ) : !streams ? (
          <div className={o.skeletonRows} aria-label="Reading the team's streams">
            <span />
            <span />
          </div>
        ) : (
          <div className={o.caught}>
            <span>No streams yet. Pay someone by the second, approved by the team.</span>
          </div>
        )}
        {manage && (
          <div className={o.manage}>
            <div className={o.needsHead}>
              <span className={o.groupLabel}>Pick streams</span>
              <button type="button" className={o.textBtn} onClick={onReload}>
                Refresh
              </button>
            </div>
            {!streams ? <p className={o.muted}>Reading the team&apos;s streams…</p> : <div className={sl.list}>{sent.map(row)}</div>}
            {[...new Set(sent.map((s) => s.stream.group).filter(Boolean))].map((g) => {
              const members = ids(sent.filter((s) => s.stream.group === g));
              return (
                <button key={g} type="button" className={o.textBtn} onClick={() => toggle(members, !members.every((m) => picked.has(m)))}>
                  {members.every((m) => picked.has(m)) ? "Unselect" : "Select"} the split ({members.length})
                </button>
              );
            })}
            {pickedSent.length > 0 && (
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
          </div>
        )}
      </section>

      {streams && streams.received.length > 0 && (
        <section className={c.card}>
          <div className={c.cardHead}>
            <h2 className={c.cardTitle}>Paid to {org.name}</h2>
          </div>
          <div className={sl.list}>{streams.received.map(row)}</div>
          {canAct && pickedIn.length > 0 && (
            <div className={o.actions}>
              <Button size="small" kind="outline" disabled={busy} onClick={() => onPropose({ kind: "withdraw", ids: ids(pickedIn) })}>
                Propose collecting ({pickedIn.length})
              </Button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/** CSV-safe: quoted, inner quotes doubled. */
const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;

function HistoryTab({ org, list, onOpen }: { org: OrgView; list: ProposalView[]; onOpen: (id: string) => void }) {
  // Everything that's over: what went on chain, and what was declined, closed or replaced by a rebuild. Newest first.
  const done = list.filter((p) => HISTORY.includes(p.status)).sort((x, y) => Date.parse(y.createdAt) - Date.parse(x.createdAt));
  const name = (k: string) => {
    const a = org.admins.find((x) => x.keyHash === k);
    return a ? a.label || shortAddress(a.address) : `${k.slice(0, 8)}…`;
  };
  const outcome = (p: ProposalView) =>
    p.status === "declined" ? `Declined by ${p.declinedBy.map(name).join(", ")}` :
    p.status === "closed" ? `Closed by ${name(p.createdBy)} (proposer)` :
    p.status === "rebuilt" ? "Replaced by a new proposal" : null;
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
        <h2 className={c.cardTitle}>Done</h2>
        <Button size="small" kind="outline" disabled={done.length === 0} onClick={exportCsv}>
          Export CSV
        </Button>
      </div>
      {done.length === 0 ? (
        <p className={o.muted}>Payments, streams and changes the team approves show up here.</p>
      ) : (
        <ul className={o.doneList}>
          {done.map((p) => (
            <li key={p.id}>
              <button type="button" className={o.doneRow} onClick={() => onOpen(p.id)}>
                <span className={`${o.doneMark} ${DONE.includes(p.status) ? o.doneMarkOn : ""}`} aria-hidden="true">
                  {DONE.includes(p.status) ? "✓" : p.status === "declined" ? "✕" : "–"}
                </span>
                <span className={o.rowText}>
                  <span className={o.rowHead}>{headlineOf(actionOf(p.params), org)}</span>
                  <span className={o.rowMeta}>
                    {dayMonthYear(Math.floor(Date.parse(p.createdAt) / 1000))} · {KIND_TITLE[kindOf(p)]} · {p.signedBy.length} of {org.threshold} signed
                    {outcome(p) ? ` · ${outcome(p)}` : ""}
                  </span>
                </span>
                <span className={`${o.chip} ${STATUS[p.status][1]}`}>{STATUS[p.status][0]}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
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
    to === org.address ? "That's the team wallet itself." :
    raw === null || raw <= 0n ? "Enter an amount." :
    raw > have ? `The team wallet has ${amt(have, "headline")} ${token === "ADA" ? "ada" : testTicker(token, org.network)}.` : null;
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
