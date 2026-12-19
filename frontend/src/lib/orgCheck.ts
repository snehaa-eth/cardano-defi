"use client";

import { deserializeAddress, serializeData, toMeshUtxo, type UTxO } from "@meshsdk/core";
import { Transaction, TxCBOR } from "@meshsdk/core-cst";
import { handoverRedeemer, lockedIn, metadataName, parseStream, refName, userName, type OnchainStream, type StreamContract } from "./contract";
import type { Network } from "./networks";
import { DEADLINE_MS } from "./deadlines";
import { treasury } from "./org";
import type { OrgAction } from "./orgParams";
import { tokenUnit, unitString } from "./tokens";

/**
 * What an org proposal's transaction does, read from its bytes, checked against the action the proposal says it is,
 * before an admin signs it. The summary a proposal carries is written by whoever proposed it; this is not. (After
 * Sneha's readRequest for Teams: lib/team.ts.)
 *
 * The transaction is read blind (no provider, no input UTxOs), so it is judged by where its value goes: every output
 * must be the treasury's change or refund, a stream of the action, an NFT for one of the action's recipients, or the
 * protocol fee of a withdrawal. Anything else, a stream the action doesn't name, a redeemer it doesn't use, a far
 * deadline or a high fee, refuses it.
 */

export type OrgTxStream = { id: string; name: string; after: OnchainStream; locked: bigint; recipient: string | null };
export type OrgTxFacts = {
  txHash: string;
  /** The validity upper bound (POSIX ms): the proposal's deadline, and when a pause or cancel takes effect. */
  until: number;
  fee: bigint;
  /** What comes back to the treasury (its change and any refund), by unit. */
  back: Record<string, bigint>;
  /** The stream outputs: new streams, or the ones the action changes. */
  streams: OrgTxStream[];
  /** The protocol fee a withdrawal pays, by unit. */
  protocolFee: Record<string, bigint>;
  /** What leaves to another address: a transfer's payee, or a move's new treasury. */
  pays: { address: string; value: Record<string, bigint> }[];
};

const ADA = 1_000_000n;
/** The most a proposal's network fee may be; real ones are well under 2 ada. */
export const MAX_ORG_FEE = 5n * ADA;
/**
 * The most ada a stream UTxO may hold: its minimum (datum, metadata, reference NFT, tokens) is about 2 to 5.5 ada, and
 * the app reserves STREAM_LOVELACE (8 ada) per stream with its NFT output. More would be treasury ada handed to the holder.
 */
const MAX_STREAM_LOVELACE = 8n * ADA;
/** Slack on the deadline, for the proposer's clock and the slot it was rounded to. */
const DEADLINE_SLACK_MS = 15 * 60_000;

/** The stream redeemers' CBOR, as the transaction carries them: Withdraw, Cancel, Pause, Resume are constructors 0 to 3. */
const REDEEMER_CBOR = { withdraw: "d87980", cancel: "d87a80", pause: "d87b80", resume: "d87c80" } as const;
/** How far before its proposal a resume may date its restart (the builder uses a minute; clocks drift). */
const RESUME_SLACK_MS = 10 * 60_000;
/** Slot bounds are whole seconds: a time "at the deadline" may sit up to a second past the bound read back. */
const SLOT_MS = 1000n;

/**
 * What a blind read doesn't show: certificates, reward withdrawals, governance, donations, minting, the inputs and
 * the collateral. A proposal of this app has none of the first four; it mints only its new streams' NFTs (or burns
 * the named streams'); it spends only the treasury and the named streams; and its collateral is the proposer's own.
 */
async function checkBody(c: StreamContract, org: { address: string }, cbor: string, action: OrgAction, context: OrgCheckContext) {
  const bad = (why: string) => new OrgTxRefused(why);
  const t = Transaction.fromCbor(TxCBOR(cbor));
  const body = t.body();
  if (!t.isValid()) throw bad("it is marked to fail on chain, which forfeits the collateral");
  if (body.certs()?.size()) throw bad("it carries certificates (staking or delegation changes)");
  if (body.withdrawals()?.size) throw bad("it withdraws staking rewards");
  if (body.votingProcedures() || body.proposalProcedures()?.size()) throw bad("it votes or makes a governance proposal");
  if (body.donation()) throw bad("it donates to the treasury of Cardano");

  const minted = [...(body.mint() ?? new Map<string, bigint>()).entries()].map(([id, q]) => [String(id), BigInt(q)] as const);
  const policy = c.script.hash;
  const ids = "ids" in action ? (action.ids ?? []) : [];
  const names = (list: string[]) => new Set(list.flatMap((id) => [policy + refName(id), policy + userName(id)]));
  if (action.kind === "create" || action.kind === "split") {
    if (minted.some(([id, q]) => !id.startsWith(policy) || q !== 1n)) throw bad("it mints something other than its streams' NFTs");
  } else if (action.kind === "cancel" || action.kind === "withdraw") {
    const allowed = names(ids);
    if (minted.some(([id, q]) => q >= 0n || !allowed.has(id))) throw bad("it mints or burns tokens the proposal doesn't name");
  } else if (minted.length > 0) throw bad("it mints or burns tokens");

  const refs = (set: { values(): readonly { transactionId(): string; index(): bigint }[] } | undefined) =>
    (set?.values() ?? []).map((i) => ({ txHash: String(i.transactionId()), outputIndex: Number(i.index()) }));
  const collateral = refs(body.collateral());
  const ret = body.collateralReturn();
  if (context.resolve) {
    const ins = refs(body.inputs());
    const spent = await context.resolve([...ins, ...collateral]);
    const at = (r: { txHash: string; outputIndex: number }) => spent.find((u) => u.input.txHash === r.txHash && u.input.outputIndex === r.outputIndex);
    const spentIds: string[] = [];
    for (const r of ins) {
      const u = at(r);
      if (!u) throw bad("an input it spends can't be found on chain");
      if (u.output.address === c.script.address) {
        // A stream input must be one of the streams the proposal names: a stray UTxO there could stand in for it.
        const id = ids.find((x) => u.output.amount.some((a) => a.unit === policy + refName(x) && a.quantity === "1"));
        if (!id) throw bad("it spends something at the stream script that isn't a stream the proposal names");
        spentIds.push(id);
      } else if (u.output.address !== org.address) throw bad("it spends money from a wallet other than the treasury");
    }
    const spendsStreams = !(action.kind === "create" || action.kind === "split" || action.kind === "transfer");
    if (spendsStreams && (spentIds.length !== ids.length || new Set(spentIds).size !== ids.length)) throw bad("it doesn't act on exactly the streams the proposal names");
    for (const r of collateral) {
      const u = at(r);
      if (!u) throw bad("its collateral can't be found on chain");
      if (!context.proposer || deserializeKey(u.output.address) !== context.proposer) throw bad("its collateral isn't the proposer's own");
    }
  }
  if (ret && collateral.length > 0) {
    const back = ret.address().toBech32();
    if (context.proposer && deserializeKey(back) !== context.proposer) throw bad("its collateral would go back to someone other than the proposer");
  }
}

const deserializeKey = (address: string): string | null => {
  try {
    return deserializeAddress(address).pubKeyHash || null;
  } catch {
    return null;
  }
};

/** A proposed admin's payment key hash, or a refusal (the proposal names a script or a broken address). */
function adminHash(address: string): string {
  try {
    const k = deserializeAddress(address).pubKeyHash;
    if (k) return k;
  } catch {
    // below
  }
  throw new OrgTxRefused(`a proposed admin, ${address.slice(0, 20)}…, isn't a wallet address`);
}

export class OrgTxRefused extends Error {
  constructor(why: string) {
    super(`Don't sign this: ${why}. Rebuild the proposal, or propose it again.`);
    this.name = "OrgTxRefused";
  }
}

/** What the app's own reads add to the check: who proposed it (their wallet puts up the collateral), and the UTxOs its inputs spend. */
export type OrgCheckContext = {
  proposer?: string;
  /** When the proposal was made (POSIX ms): a resume can't be dated before it. */
  proposedAt?: number;
  resolve?: (refs: { txHash: string; outputIndex: number }[]) => Promise<UTxO[]>;
};

export async function checkOrgTx(
  c: StreamContract,
  org: { address: string; scriptHash: string; admins?: { keyHash: string }[]; threshold?: number },
  network: Network,
  tx: string,
  action: OrgAction,
  now = Date.now(),
  context: OrgCheckContext = {},
): Promise<OrgTxFacts> {
  const bad = (why: string) => new OrgTxRefused(why);
  // The treasury is worked out here from the team's admins, never taken from the server's word: a changed address in
  // the database would otherwise make an outsider's output look like change coming back.
  if (org.admins && org.threshold !== undefined) {
    const own = treasury(org.admins.map((a) => a.keyHash), org.threshold, network);
    if (own.address !== org.address || own.scriptHash !== org.scriptHash) throw bad("the team's address doesn't match its admins");
  }
  const blind = await c.builder.fromCbor(tx, { blind: true });
  await checkBody(c, org, tx, action, context);
  const until = blind.validity?.until;
  if (until == null) throw bad("it never expires");
  const kind = action.kind;
  if (Number(until) > now + DEADLINE_MS[network] + DEADLINE_SLACK_MS) throw bad("its deadline is further away than the app ever sets");
  const fee = BigInt(blind.fee);
  if (fee > MAX_ORG_FEE) throw bad("its network fee is far too high");

  // What the contract is told to do: no stream is spent by a create or split; one redeemer per named stream otherwise.
  const spends = blind.redeemers.filter((r) => r.tag === "SPEND").map((r) => String(r.data));
  const moves = kind === "transfer" || kind === "migrate";
  const handed = action.kind === "migrate" ? (action.ids ?? []) : [];
  const nextScript = action.kind === "migrate" ? treasury(action.admins.map((a) => adminHash(a.address)), action.threshold, network) : null;
  if (action.kind === "migrate") {
    // One Handover to the new treasury per stream the proposal names, and nothing else.
    const want = serializeData(handoverRedeemer(nextScript!.scriptHash), "JSON");
    if (spends.length !== handed.length || spends.some((d) => d !== want)) throw bad("it does something other than hand the team's streams to the new admins");
  } else if (kind === "create" || kind === "split" || moves) {
    if (spends.length > 0) throw bad("it also spends a stream");
  } else {
    const want = REDEEMER_CBOR[kind];
    if (spends.length !== action.ids.length || spends.some((d) => d !== want)) throw bad(`it does something other than ${kind} to the streams`);
  }

  const facts: OrgTxFacts = { txHash: blind.txHash, until: Number(until), fee, back: {}, streams: [], protocolFee: {}, pays: [] };
  const add = (to: Record<string, bigint>, value: Record<string, bigint>) => {
    for (const [k, q] of Object.entries(value)) to[k] = (to[k] ?? 0n) + q;
  };
  const nftPrefix = c.script.hash + userName("");
  const nftTo = new Map<string, string>();
  const named = new Set("ids" in action ? (action.ids ?? []) : []);
  // Where a move sends the treasury: worked out here from the proposed admins, never taken from the proposal's text.
  const nextAddress = nextScript?.address ?? null;

  for (const o of blind.outputs) {
    const u = toMeshUtxo(o);
    const value = Object.fromEntries(u.output.amount.map((a) => [a.unit, BigInt(a.quantity)]));
    const address = u.output.address;
    if (address === org.address) {
      add(facts.back, value);
    } else if (moves && (address === nextAddress || (action.kind === "transfer" && address === action.to))) {
      facts.pays.push({ address, value });
    } else if (moves && !(action.kind === "migrate" && address === c.script.address)) {
      throw bad(`it sends money to ${address.slice(0, 20)}…, which the proposal doesn't name`);
    } else if (address === c.script.address) {
      let su;
      try {
        su = parseStream(u);
      } catch {
        throw bad("it leaves something at the stream script that isn't a stream");
      }
      const s = su.stream;
      const orgs = s.senderIsScript === true && s.senderKeyHash === org.scriptHash;
      if (action.kind === "migrate") {
        // A handed-over stream: named, and now sent by the new treasury.
        if (!named.has(s.nft) || !(s.senderIsScript === true && s.senderKeyHash === nextScript!.scriptHash)) throw bad("it gives a stream to someone other than the new admins");
      } else if (kind === "withdraw" ? !named.has(s.nft) : !orgs) throw bad("it touches a stream that isn't the team's");
      if (named.size > 0 && !named.has(s.nft)) throw bad("it changes a stream the proposal doesn't name");
      // The ada a stream UTxO carries goes to its holder in the end: no more than its minimum may ride along.
      if ((value.lovelace ?? 0n) > MAX_STREAM_LOVELACE) throw bad("it puts extra ada from the treasury into a stream");
      facts.streams.push({ id: s.nft, name: metadataName(su.metadata) ?? "Stream", after: s, locked: lockedIn(s, u), recipient: null });
    } else if (kind === "withdraw" && address === c.script.treasury) {
      const tokenUnits = Object.keys(value).filter((k) => k !== "lovelace");
      if (tokenUnits.length > 1 || (value.lovelace ?? 0n) > 2n * ADA) throw bad("it pays the protocol more than its fee");
      add(facts.protocolFee, value);
    } else {
      const nfts = Object.keys(value).filter((k) => k.startsWith(nftPrefix));
      const others = Object.keys(value).filter((k) => k !== "lovelace" && !k.startsWith(nftPrefix));
      if ((kind === "create" || kind === "split") && nfts.length === 1 && others.length === 0 && (value.lovelace ?? 0n) <= 5n * ADA) {
        nftTo.set(nfts[0]!.slice(nftPrefix.length), address);
      } else throw bad(`it sends money to ${address.slice(0, 20)}…, which the proposal doesn't name`);
    }
  }
  for (const s of facts.streams) s.recipient = nftTo.get(s.id) ?? null;
  const ids = facts.streams.map((s) => s.id);
  if (new Set(ids).size !== ids.length) throw bad("it makes the same stream twice");

  if (kind === "create" || kind === "split") {
    const unit = tokenUnit(action.token, network);
    const ms = (sec: number) => BigInt(sec) * 1000n;
    if (nftTo.size !== facts.streams.length || facts.streams.some((s) => !s.recipient)) throw bad("a stream's NFT doesn't go to its recipient");
    for (const { after: s } of facts.streams) {
      if (s.tokenPolicy !== unit.policy || s.tokenName !== unit.name) throw bad("it streams a different token");
      if (s.startTime !== ms(action.start) || s.cliffTime !== ms(action.cliff) || s.endTime !== ms(action.end) || s.pausedAt !== null)
        throw bad("its schedule isn't the one proposed");
    }
    // Each recipient and amount the proposal names, once: compared as sorted lists.
    const got = facts.streams.map((s) => `${s.recipient}|${kind === "split" ? s.after.shareBps : s.after.amount}`).sort();
    const want =
      kind === "create"
        ? action.streams.map((x) => `${x.recipient}|${x.amount}`).sort()
        : action.recipients.map((r) => `${r.address}|${r.shareBps}`).sort();
    if (got.join() !== want.join()) throw bad("its recipients or amounts aren't the ones proposed");
    if (kind === "split") {
      const total = facts.streams.reduce((t, s) => t + s.after.amount, 0n);
      const groups = new Set(facts.streams.map((s) => s.after.group));
      if (total !== action.total || groups.size !== 1 || groups.has(null)) throw bad("it isn't one split of the total proposed");
    }
  } else if (kind === "pause" || kind === "resume") {
    if (facts.streams.length !== action.ids.length) throw bad(`it doesn't ${kind} every stream named`);
    for (const { after: s } of facts.streams) {
      if (kind === "pause" && (s.pausedAt === null || s.pausedAt > BigInt(facts.until) + SLOT_MS)) throw bad("it doesn't pause the stream");
      if (kind === "resume" && s.pausedAt !== null) throw bad("the stream would stay paused");
    }
    if (kind === "resume") {
      // Resume restarts pay from its lower bound: dated back to the pause, the recipient would be paid for the pause.
      const from = blind.validity?.from;
      const since = context.proposedAt ?? now;
      if (from == null || Number(from) < since - RESUME_SLACK_MS) throw bad("it restarts pay from before it was proposed");
    }
  } else if (action.kind === "transfer") {
    const unit = unitString(action.token, network);
    const paid = facts.pays[0]?.value ?? {};
    const extra = Object.keys(paid).filter((u) => u !== unit && u !== "lovelace");
    const ada = paid.lovelace ?? 0n;
    if (facts.pays.length !== 1 || extra.length > 0 || paid[unit] !== action.amount) throw bad("it doesn't send exactly the amount proposed");
    if (unit !== "lovelace" && ada > 2n * ADA) throw bad("it sends more ada with the token than an output needs");
  } else if (action.kind === "migrate") {
    // Back here: ada only, at most what the proposal keeps for the old streams. Everything else goes to the new treasury.
    const backUnits = Object.keys(facts.back).filter((u) => u !== "lovelace");
    if (backUnits.length > 0 || (facts.back.lovelace ?? 0n) > action.keep) throw bad("it keeps more in this treasury than the proposal says");
    if (facts.pays.length !== 1) throw bad("it doesn't move the treasury to the new one");
    if (facts.streams.length !== handed.length) throw bad("it doesn't hand over every stream it names");
  } else if (kind === "cancel") {
    // A stream with nothing left owed closes, so it has no output; any that stays holds only what its recipient earned.
    if (facts.streams.some((s) => s.after.pausedAt !== null || s.after.endTime > BigInt(facts.until) + SLOT_MS)) throw bad("a stream would keep running");
  }
  return facts;
}
