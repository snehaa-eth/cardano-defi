"use client";

import { toMeshUtxo } from "@meshsdk/core";
import { lockedIn, metadataName, parseStream, userName, type OnchainStream, type StreamContract } from "./contract";
import type { Network } from "./networks";
import { DEADLINE_MS } from "./deadlines";
import type { OrgAction } from "./orgParams";
import { tokenUnit } from "./tokens";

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
};

const ADA = 1_000_000n;
/** The most a proposal's network fee may be; real ones are well under 2 ada. */
export const MAX_ORG_FEE = 5n * ADA;
/** Slack on the deadline, for the proposer's clock and the slot it was rounded to. */
const DEADLINE_SLACK_MS = 15 * 60_000;

/** The stream redeemers' CBOR, as the transaction carries them: Withdraw, Cancel, Pause, Resume are constructors 0 to 3. */
const REDEEMER_CBOR = { withdraw: "d87980", cancel: "d87a80", pause: "d87b80", resume: "d87c80" } as const;
/** Slot bounds are whole seconds: a time "at the deadline" may sit up to a second past the bound read back. */
const SLOT_MS = 1000n;

export class OrgTxRefused extends Error {
  constructor(why: string) {
    super(`Don't sign this: ${why}. Rebuild the proposal, or propose it again.`);
    this.name = "OrgTxRefused";
  }
}

export async function checkOrgTx(
  c: StreamContract,
  org: { address: string; scriptHash: string },
  network: Network,
  tx: string,
  action: OrgAction,
  now = Date.now(),
): Promise<OrgTxFacts> {
  const blind = await c.builder.fromCbor(tx, { blind: true });
  const bad = (why: string) => new OrgTxRefused(why);
  const until = blind.validity?.until;
  if (until == null) throw bad("it never expires");
  const kind = action.kind;
  if (Number(until) > now + DEADLINE_MS[network] + DEADLINE_SLACK_MS) throw bad("its deadline is further away than the app ever sets");
  const fee = BigInt(blind.fee);
  if (fee > MAX_ORG_FEE) throw bad("its network fee is far too high");

  // What the contract is told to do: no stream is spent by a create or split; one redeemer per named stream otherwise.
  const spends = blind.redeemers.filter((r) => r.tag === "SPEND").map((r) => String(r.data));
  if (kind === "create" || kind === "split") {
    if (spends.length > 0) throw bad("it also spends a stream");
  } else {
    const want = REDEEMER_CBOR[kind];
    if (spends.length !== action.ids.length || spends.some((d) => d !== want)) throw bad(`it does something other than ${kind} to the streams`);
  }

  const facts: OrgTxFacts = { txHash: blind.txHash, until: Number(until), fee, back: {}, streams: [], protocolFee: {} };
  const add = (to: Record<string, bigint>, value: Record<string, bigint>) => {
    for (const [k, q] of Object.entries(value)) to[k] = (to[k] ?? 0n) + q;
  };
  const nftPrefix = c.script.hash + userName("");
  const nftTo = new Map<string, string>();
  const named = new Set(kind === "create" || kind === "split" ? [] : action.ids);

  for (const o of blind.outputs) {
    const u = toMeshUtxo(o);
    const value = Object.fromEntries(u.output.amount.map((a) => [a.unit, BigInt(a.quantity)]));
    const address = u.output.address;
    if (address === org.address) {
      add(facts.back, value);
    } else if (address === c.script.address) {
      let su;
      try {
        su = parseStream(u);
      } catch {
        throw bad("it leaves something at the stream script that isn't a stream");
      }
      const s = su.stream;
      const orgs = s.senderIsScript === true && s.senderKeyHash === org.scriptHash;
      if (kind === "withdraw" ? !named.has(s.nft) : !orgs) throw bad("it touches a stream that isn't the team's");
      if (named.size > 0 && !named.has(s.nft)) throw bad("it changes a stream the proposal doesn't name");
      facts.streams.push({ id: s.nft, name: metadataName(su.metadata) ?? "Stream", after: s, locked: lockedIn(s, u), recipient: null });
    } else if (kind === "withdraw" && address === c.script.treasury) {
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
  } else if (kind === "cancel") {
    // A stream with nothing left owed closes, so it has no output; any that stays holds only what its recipient earned.
    if (facts.streams.some((s) => s.after.pausedAt !== null || s.after.endTime > BigInt(facts.until) + SLOT_MS)) throw bad("a stream would keep running");
  }
  return facts;
}
