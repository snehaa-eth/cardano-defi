import "server-only";
import { DEADLINE_MS, deadlineText, pastHorizon } from "@/lib/deadlines";
import type { Network } from "@/lib/networks";
import { providerBase } from "@/lib/provider.server";
import { db, isDuplicate, newId, type ProposalDoc } from "./db";
import { HttpError } from "./http";
import { createOrg } from "@/lib/org";
import { moveTeam, type OrgView } from "./orgs";
import { notify } from "./notifications";

/** What a proposal is, in words the server can vouch for: its kind, never its proposer's text. */
const KIND_WORDS: Record<Kind, string> = {
  create: "a new stream",
  batch: "a batch of streams",
  split: "a split stream",
  pause: "pausing streams",
  resume: "resuming streams",
  cancel: "cancelling streams",
  withdraw: "a withdrawal to the treasury",
  transfer: "sending money from the treasury",
  migrate: "changing the admins",
};
import type { ProvenKey } from "./session";
import { acceptWitnesses, assemble, readTx, SignatureError } from "./txs";

/**
 * Proposals: an org action waiting for M admin signatures. The proposer's browser builds the unsigned transaction
 * (the build evaluates every script, so a transaction that would fail is never proposed) and signs it first; the
 * server stores it with its body hash, inputs and deadline, verifies every signature itself, and submits once M are in.
 *
 *   awaiting_signatures → ready → submitted → confirmed
 *            ├→ expired (deadline passed) / stale (an input spent elsewhere, or a deadline too far ahead for the
 *            │   chain to read) → Rebuild → a new proposal
 *            ├→ declined (so many admins said no that the threshold can't be reached)
 *            └→ closed (its proposer withdrew it)
 */

export const KINDS = ["create", "batch", "split", "pause", "resume", "cancel", "withdraw", "transfer", "migrate"] as const;
/** What a team that moved to a new treasury can still do here: look after the streams the old treasury sends. */
const AFTER_MOVE: readonly string[] = ["pause", "resume", "cancel", "withdraw", "transfer"];
export type Kind = (typeof KINDS)[number];
/** Slack on a proposal's deadline, for the proposer's clock. */
const DEADLINE_SLACK_MS = 15 * 60_000;
const OPEN = ["awaiting_signatures", "ready"];

export type ProposalView = {
  id: string;
  kind: Kind;
  params: unknown;
  summary: string;
  status: string;
  txHash: string;
  validUntil: string;
  createdBy: string;
  createdAt: string;
  signedBy: string[];
  declinedBy: string[];
  submittedTxHash: string | null;
  rebuiltFrom: string | null;
  /** Only while open: what each admin's wallet signs. */
  unsignedTx: string | null;
};

type Row = ProposalDoc;

function view(p: Row, threshold: number): ProposalView {
  return {
    id: p._id,
    kind: p.kind as Kind,
    params: p.params,
    summary: p.summary,
    status: p.status === "awaiting_signatures" && p.signatures.length >= threshold ? "ready" : p.status,
    txHash: p.txBodyHash,
    validUntil: p.validUntil.toISOString(),
    createdBy: p.createdBy,
    createdAt: p.createdAt.toISOString(),
    signedBy: p.signatures.map((s) => s.keyHash),
    declinedBy: (p.declines ?? []).map((d) => d.keyHash),
    submittedTxHash: p.submittedTxHash,
    rebuiltFrom: p.rebuiltFrom,
    unsignedTx: OPEN.includes(p.status) ? p.unsignedTxCbor : null,
  };
}

const adminKeys = (org: OrgView) => org.admins.map((a) => a.keyHash);

/** Check and store a signature: it verifies against the body, its keys are admins, and none of them signed already. */
async function sign(p: Row, org: OrgView, signed: string, me?: ProvenKey): Promise<string[]> {
  let keys: string[];
  try {
    keys = await acceptWitnesses(p.unsignedTxCbor, signed, adminKeys(org));
  } catch (e) {
    if (e instanceof SignatureError) throw new HttpError(400, e.message);
    throw new HttpError(400, "That isn't a signature of this transaction.");
  }
  const who = (k: string) => org.admins.find((a) => a.keyHash === k)?.label || `the admin ${k.slice(0, 8)}…`;
  if (me && !keys.includes(me.keyHash)) {
    throw new HttpError(400, `Your wallet signed as ${keys.map(who).join(" and ")}, not as ${who(me.keyHash)}. Switch your wallet to ${who(me.keyHash)}'s account, reload the page and sign again.`);
  }
  const fresh = keys.filter((k) => !p.signatures.some((s) => s.keyHash === k));
  if (fresh.length === 0) throw new HttpError(409, `${keys.map(who).join(" and ")} already signed this proposal.`);
  if (fresh.some((k) => (p.declines ?? []).some((d) => d.keyHash === k))) throw new HttpError(409, "You declined this proposal, so you can't sign it.");
  // One guarded update: only while the proposal is open and none of these keys has signed (two admins signing at once
  // can't both slip past a stale read).
  const now = new Date();
  const added = await (await db()).proposals.updateOne(
    { _id: p._id, status: { $in: OPEN }, "signatures.keyHash": { $nin: fresh } },
    { $push: { signatures: { $each: fresh.map((keyHash) => ({ keyHash, witnessCbor: signed, signedAt: now })) } } },
  );
  if (added.modifiedCount === 0) throw new HttpError(409, "This proposal changed while you signed: refresh and try again.");
  return fresh;
}

export async function propose(
  org: OrgView,
  me: ProvenKey,
  input: { kind?: unknown; params?: unknown; unsignedTx?: unknown; summary?: unknown; signed?: unknown },
  rebuiltFrom?: Row,
): Promise<ProposalView> {
  const kind = rebuiltFrom ? (rebuiltFrom.kind as Kind) : (input.kind as Kind);
  if (!KINDS.includes(kind)) throw new HttpError(400, "Unknown kind of proposal.");
  const paramsKind = (rebuiltFrom ? (rebuiltFrom.params as { kind?: unknown }) : (input.params as { kind?: unknown } | undefined))?.kind;
  if (paramsKind !== (kind === "batch" ? "create" : kind)) throw new HttpError(400, "The proposal's kind and its action don't match.");
  if (org.movedTo && !AFTER_MOVE.includes(kind)) throw new HttpError(409, "This team moved to a new treasury: propose from the new team.");
  if (kind === "migrate" && !rebuiltFrom) {
    // The new admins and threshold must make a valid team (the same rules as creating one).
    const p = (input.params ?? {}) as { admins?: { address?: unknown }[]; threshold?: unknown };
    const next = createOrg({ name: org.name, admins: (p.admins ?? []).map((a) => String(a?.address ?? "")), threshold: Number(p.threshold), network: org.network });
    if (next.scriptHash === org.scriptHash) throw new HttpError(400, "Nothing changes: these are the team's admins and threshold already.");
  }
  if (typeof input.unsignedTx !== "string" || typeof input.signed !== "string") throw new HttpError(400, "Missing the transaction or your signature.");
  const summary = typeof input.summary === "string" ? input.summary.trim().slice(0, 4000) : "";
  if (!summary) throw new HttpError(400, "Missing the summary.");
  let facts;
  try {
    facts = readTx(input.unsignedTx, org.network);
  } catch {
    throw new HttpError(400, "That isn't a transaction.");
  }
  if (facts.witnesses > 0) throw new HttpError(400, "Propose the unsigned transaction; your signature goes separately.");
  if (facts.validUntil === null) throw new HttpError(400, "The transaction needs a deadline (a validity upper bound).");
  if (facts.validUntil <= Date.now()) throw new HttpError(400, "The transaction's deadline has already passed.");
  if (facts.validUntil > Date.now() + DEADLINE_MS[org.network] + DEADLINE_SLACK_MS) {
    throw new HttpError(400, `A proposal's deadline can be ${deadlineText(org.network)} away at most: the chain can't read a time further ahead.`);
  }
  const c = await db();
  const row: ProposalDoc = {
    _id: newId(),
    orgId: org.id,
    kind,
    params: rebuiltFrom ? rebuiltFrom.params : (input.params ?? {}),
    unsignedTxCbor: input.unsignedTx,
    txBodyHash: facts.bodyHash,
    summary,
    validUntil: new Date(facts.validUntil),
    inputs: facts.inputs,
    status: "awaiting_signatures",
    createdBy: me.keyHash,
    createdAt: new Date(),
    submittedTxHash: null,
    submittedAt: null,
    rebuiltFrom: rebuiltFrom?._id ?? null,
    signatures: [],
  };
  try {
    await c.proposals.insertOne(row);
  } catch (e) {
    if (isDuplicate(e)) throw new HttpError(409, "This exact transaction is already proposed.");
    throw e;
  }
  try {
    await sign(row, org, input.signed, me);
  } catch (e) {
    await c.proposals.deleteOne({ _id: row._id });
    throw e;
  }
  if (rebuiltFrom) await c.proposals.updateOne({ _id: rebuiltFrom._id }, { $set: { status: "rebuilt" } });
  const by = org.admins.find((a) => a.keyHash === me.keyHash)?.label || "An admin";
  await notify(
    org.admins.filter((a) => a.joined && a.keyHash !== me.keyHash).map((a) => a.keyHash),
    { network: org.network, kind: "sign", orgId: org.id, orgName: org.name, proposalId: row._id, text: `${by} asks ${org.name} to approve ${KIND_WORDS[kind]}. It needs your signature.` },
  );
  return get(org, row._id);
}

async function row(org: OrgView, id: string): Promise<Row> {
  const p = await (await db()).proposals.findOne({ _id: id, orgId: org.id });
  if (!p) throw new HttpError(404, "No such proposal.");
  return p;
}

export async function get(org: OrgView, id: string): Promise<ProposalView> {
  return view(await refresh(org.network, await row(org, id)), org.threshold);
}

export async function list(org: OrgView): Promise<ProposalView[]> {
  const rows = await (await db()).proposals.find({ orgId: org.id }).sort({ createdAt: -1 }).limit(200).toArray();
  return Promise.all(rows.map(async (p) => view(await refresh(org.network, p), org.threshold)));
}

export async function addSignature(org: OrgView, me: ProvenKey, id: string, signed: unknown): Promise<ProposalView> {
  const p = await refresh(org.network, await row(org, id));
  if (!OPEN.includes(p.status)) throw new HttpError(409, `This proposal is ${p.status.replace("_", " ")}: it can't be signed.`);
  if (typeof signed !== "string") throw new HttpError(400, "Missing your signature.");
  await sign(p, org, signed, me);
  return get(org, id);
}

/** Submit with every stored signature, once there are M. Any admin may; the treasury already pays the fee. */
export async function submit(org: OrgView, id: string): Promise<ProposalView> {
  const p = await refresh(org.network, await row(org, id));
  if (p.status !== "awaiting_signatures") throw new HttpError(409, `This proposal is ${p.status.replace("_", " ")}.`);
  if (p.signatures.length < org.threshold) {
    throw new HttpError(409, `${p.signatures.length} of ${org.threshold} signatures: it needs ${org.threshold - p.signatures.length} more.`);
  }
  // Claim it first, so two admins pressing Submit at once send it once.
  const c = await db();
  const claimed = await c.proposals.updateOne({ _id: id, status: "awaiting_signatures" }, { $set: { status: "submitting" } });
  if (claimed.modifiedCount === 0) throw new HttpError(409, "Someone is submitting it already.");
  try {
    const tx = await assemble(p.unsignedTxCbor, p.signatures.map((s) => s.witnessCbor));
    const hash = await submitTx(org.network, tx);
    await c.proposals.updateOne({ _id: id }, { $set: { status: "submitted", submittedTxHash: hash, submittedAt: new Date() } });
    await notify(org.admins.filter((a) => a.joined).map((a) => a.keyHash), {
      network: org.network,
      kind: "sent",
      orgId: org.id,
      orgName: org.name,
      proposalId: id,
      text: `${org.name}: ${KIND_WORDS[p.kind as Kind]} was approved and sent.`,
    });
  } catch (e) {
    await c.proposals.updateOne({ _id: id }, { $set: { status: "awaiting_signatures" } });
    throw e instanceof HttpError ? e : new HttpError(502, `The chain refused the transaction: ${e instanceof Error ? e.message.slice(0, 300) : "unknown error"}`);
  }
  return get(org, id);
}

/** An admin says no. Once fewer admins are left than the threshold needs, the proposal is declined for everyone. */
export async function decline(org: OrgView, me: ProvenKey, id: string): Promise<ProposalView> {
  const p = await refresh(org.network, await row(org, id));
  if (!OPEN.includes(p.status)) throw new HttpError(409, `This proposal is ${p.status.replace("_", " ")}.`);
  if (p.signatures.some((s) => s.keyHash === me.keyHash)) throw new HttpError(409, "You already signed this proposal.");
  const c = await db();
  const done = await c.proposals.updateOne(
    { _id: id, status: { $in: OPEN }, "signatures.keyHash": { $ne: me.keyHash }, "declines.keyHash": { $ne: me.keyHash } },
    { $push: { declines: { keyHash: me.keyHash, at: new Date() } } },
  );
  if (done.modifiedCount === 0) throw new HttpError(409, "You already answered this proposal, or it changed: refresh.");
  const after = await row(org, id);
  if (org.admins.length - (after.declines ?? []).length < org.threshold) {
    await c.proposals.updateOne({ _id: id, status: { $in: OPEN } }, { $set: { status: "declined", signatures: [] } });
  }
  return get(org, id);
}

/** The proposer withdraws an open proposal. */
export async function close(org: OrgView, me: ProvenKey, id: string): Promise<ProposalView> {
  const p = await row(org, id);
  if (p.createdBy !== me.keyHash) throw new HttpError(403, "Only the admin who proposed it can close it.");
  const done = await (await db()).proposals.updateOne({ _id: id, status: { $in: [...OPEN, "expired", "stale"] } }, { $set: { status: "closed", signatures: [] } });
  if (done.modifiedCount === 0) throw new HttpError(409, "This proposal can't be closed now.");
  return get(org, id);
}

/** Open proposals in these teams that one of `keys` (an admin there) hasn't signed or declined yet. */
export async function waiting(orgs: OrgView[], keys: ProvenKey[]): Promise<{ orgId: string; orgName: string; proposalId: string }[]> {
  if (orgs.length === 0) return [];
  const mine = new Set(keys.map((k) => k.keyHash));
  const rows = await (await db()).proposals
    .find({ orgId: { $in: orgs.map((o) => o.id) }, status: { $in: OPEN }, validUntil: { $gt: new Date() } })
    .project<Pick<Row, "_id" | "orgId" | "signatures" | "declines">>({ _id: 1, orgId: 1, signatures: 1, declines: 1 })
    .toArray();
  return rows.flatMap((p) => {
    const org = orgs.find((o) => o.id === p.orgId)!;
    if (p.signatures.length >= org.threshold) return [];
    const answered = new Set([...p.signatures.map((s) => s.keyHash), ...(p.declines ?? []).map((d) => d.keyHash)]);
    const needsMe = org.admins.some((a) => mine.has(a.keyHash) && !answered.has(a.keyHash));
    return needsMe ? [{ orgId: org.id, orgName: org.name, proposalId: p._id }] : [];
  });
}

/** A rebuild: a new transaction for the same action, after the old one expired or went stale. Signatures start over. */
export async function rebuild(org: OrgView, me: ProvenKey, id: string, input: Parameters<typeof propose>[2]): Promise<ProposalView> {
  const p = await refresh(org.network, await row(org, id));
  if (!["expired", "stale"].includes(p.status)) throw new HttpError(409, "Only an expired or stale proposal is rebuilt.");
  // Belt and braces: never rebuild one whose own transaction is on chain.
  if ((await chain(org.network, `txs/${p.txBodyHash}`).catch(() => null))?.ok) {
    await (await db()).proposals.updateOne({ _id: p._id }, { $set: { status: "confirmed", submittedTxHash: p.txBodyHash } });
    throw new HttpError(409, "This proposal's transaction is already on chain: it went through, so there's nothing to rebuild.");
  }
  return propose(org, me, input, p);
}

/**
 * A change of admins only moves the team once the chain shows it: its transaction spent an input of the old treasury
 * (so the ledger ran the native script: M of the old admins signed) and paid the treasury the proposed admins make. The
 * proposal's own word, or a transaction that merely landed, is not enough: one admin could otherwise land a
 * transaction of their own and "move" the team alone.
 */
async function finishMove(network: Network, p: Row, txHash: string): Promise<void> {
  const db_ = await db();
  const old = await db_.orgs.findOne({ _id: p.orgId });
  if (!old || old.movedTo) return;
  const params = (p.params ?? {}) as { admins?: { address: string }[]; threshold?: number };
  let next;
  try {
    next = createOrg({ name: old.name, admins: (params.admins ?? []).map((a) => a.address), threshold: Number(params.threshold), network });
  } catch {
    return;
  }
  if (next.scriptHash === old.scriptHash) return;
  const r = await chain(network, `txs/${txHash}/utxos`).catch(() => null);
  if (!r?.ok) return;
  const tx = (await r.json()) as { inputs?: { address: string }[]; outputs?: { address: string }[] };
  const spentTreasury = (tx.inputs ?? []).some((i) => i.address === old.address);
  const paidNext = (tx.outputs ?? []).some((o) => o.address === next.address);
  if (!spentTreasury || !paidNext) {
    console.warn(`[orgs] move ${p._id} landed without spending the treasury or paying the new one: ignored`);
    await db_.proposals.updateOne({ _id: p._id }, { $set: { status: "closed" } });
    return;
  }
  await moveTeam(p.orgId, params as Parameters<typeof moveTeam>[1], p.createdBy);
}

// ------------------------------------------------------------ chain

async function chain(network: Network, path: string, init?: RequestInit): Promise<Response> {
  const base = providerBase(network);
  if (!base) throw new HttpError(503, "No chain provider is configured on the server.");
  return fetch(`${base}/${path}`, { ...init, signal: AbortSignal.timeout(15_000) });
}

async function submitTx(network: Network, cbor: string): Promise<string> {
  const r = await chain(network, "tx/submit", { method: "POST", headers: { "Content-Type": "application/cbor" }, body: Buffer.from(cbor, "hex") });
  const text = await r.text();
  if (!r.ok) throw new Error(text);
  return JSON.parse(text) as string;
}

/** Is `ref` ("txhash#index") already spent on chain? Unknown answers count as unspent. */
async function spent(network: Network, ref: string): Promise<boolean> {
  const [hash, index] = ref.split("#");
  const r = await chain(network, `txs/${hash}/utxos`).catch(() => null);
  if (!r?.ok) return false;
  const body = (await r.json()) as { outputs: { output_index: number; consumed_by_tx?: string | null }[] };
  return Boolean(body.outputs.find((o) => o.output_index === Number(index))?.consumed_by_tx);
}

const checked = new Map<string, number>();
const RECHECK_MS = 30_000;

/** Bring a proposal's status up to date: expired, stale, or confirmed. Chain checks at most every 30 s per proposal. */
async function refresh(network: Network, p: Row): Promise<Row> {
  let status = p.status;
  let landed: string | null = null;
  if (OPEN.includes(status) && p.validUntil.getTime() <= Date.now()) status = "expired";
  // Proposed before deadlines were kept inside the chain's horizon: it can't land now, so offer a rebuild.
  else if (OPEN.includes(status) && pastHorizon(p.validUntil.getTime(), network)) status = "stale";
  else if ((OPEN.includes(status) || status === "submitted") && Date.now() - (checked.get(p._id) ?? 0) > RECHECK_MS) {
    checked.set(p._id, Date.now());
    if (checked.size > 5_000) for (const [k, t] of checked) if (Date.now() - t > RECHECK_MS) checked.delete(k);
    if (status === "submitted" && p.submittedTxHash) {
      const r = await chain(network, `txs/${p.submittedTxHash}`).catch(() => null);
      if (r?.ok) status = "confirmed";
    } else if (OPEN.includes(status)) {
      for (const ref of p.inputs) {
        if (await spent(network, ref)) {
          status = "stale";
          break;
        }
      }
      // Spent by its own transaction: signed and submitted outside this app (a wallet can), so it landed. Never stale:
      // a rebuild would pay the same thing a second time.
      if (status === "stale" && (await chain(network, `txs/${p.txBodyHash}`).catch(() => null))?.ok) {
        status = "confirmed";
        landed = p.txBodyHash;
      }
    }
  }
  if (status === p.status) return p;
  // A change of admins that landed: the team continues at its new treasury.
  if (status === "confirmed" && p.kind === "migrate") await finishMove(network, p, landed ?? p.submittedTxHash ?? p.txBodyHash);
  // Only from the status read, so a concurrent submit isn't overwritten.
  await (await db()).proposals.updateOne({ _id: p._id, status: p.status }, { $set: { status, ...(landed ? { submittedTxHash: landed } : {}) } });
  return { ...p, status, ...(landed ? { submittedTxHash: landed } : {}) };
}
