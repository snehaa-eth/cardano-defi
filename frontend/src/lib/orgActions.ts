"use client";

import type { BuiltTx, UTxO } from "@meshsdk/core";
import { accrued, feeOn as feeAt, lockedIn, type StreamContract, type StreamUtxo, type Treasury } from "./contract";
import { amt, dayMonthYear, shortAddress } from "./format";
import { pickCollateral, selectTreasuryUtxos, STREAM_LOVELACE } from "./org";
import type { OrgView, ProposalKind } from "./orgClient";
import { jsonable, type NewOrgStream, type OrgAction } from "./orgParams";
import type { WalletTools } from "./store";
import { feeOn } from "./stream";
import { testTicker, tokenUnit } from "./tokens";

/**
 * Org actions as proposals: each builds the unsigned transaction in the proposer's browser (the treasury pays, the
 * proposer's wallet puts up the collateral) and a plain-English summary of what it does, for every admin to read
 * before signing.
 *
 * Deadlines. A proposal's deadline is its transaction's validity upper bound: after it, the transaction can't land.
 * Create, split and withdraw get 7 days. Pause and cancel get 48 hours, because the contract makes them take effect
 * at the upper bound (the latest the transaction could land, so a holder is never shorted): a 7-day deadline would
 * keep the stream running for 7 more days. The summary says when they take effect.
 */

export const DEADLINE_MS: Record<ProposalKind, number> = {
  create: 7 * 24 * 3600_000,
  batch: 7 * 24 * 3600_000,
  split: 7 * 24 * 3600_000,
  withdraw: 7 * 24 * 3600_000,
  resume: 48 * 3600_000,
  pause: 48 * 3600_000,
  cancel: 48 * 3600_000,
};

export type Built = { unsignedTx: string; summary: string; kind: ProposalKind; params: object };

const sec = (ms: number) => Math.floor(ms / 1000);
const when = (ms: number) => `${dayMonthYear(sec(ms))} ${new Date(ms).toISOString().slice(11, 16)} UTC`;

/** The treasury of `org` for one action: the UTxOs it needs, the proposer's collateral, the deadline. */
async function treasuryFor(org: OrgView, tools: WalletTools, c: StreamContract, need: Record<string, bigint>, validUntil: number): Promise<Treasury> {
  const utxos: UTxO[] = await c.input.provider.fetchAddressUTxOs(org.address);
  const collateral = pickCollateral(await tools.utxos());
  if (!collateral) throw new Error("Your wallet needs a UTxO of 5 ada or more holding only ada, for the collateral. Send yourself 5 ada and try again.");
  return { scriptCbor: org.scriptCbor, scriptHash: org.scriptHash, address: org.address, threshold: org.threshold, utxos: selectTreasuryUtxos(utxos, need), collateral, validUntil };
}

/** The org's streams: those it sends (its treasury script is the sender) and those whose NFT the treasury holds. */
export async function orgStreams(org: OrgView, c: StreamContract): Promise<{ sent: StreamUtxo[]; received: StreamUtxo[] }> {
  const all = await c.streams();
  const held = new Set(
    (await c.input.provider.fetchAddressUTxOs(org.address)).flatMap((u) => u.output.amount.map((a) => a.unit)).filter((u) => u.startsWith(c.policyId)),
  );
  return {
    sent: all.filter((su) => su.stream.senderIsScript && su.stream.senderKeyHash === org.scriptHash),
    received: all.filter((su) => held.has(c.userUnit(su.stream))),
  };
}

const lovelaceAt = (built: BuiltTx, address: string) =>
  built.outputs.filter((o) => o.address === address).reduce((t, o) => t + o.value.lovelace, 0n);

/** Build `action` for `org`: the unsigned transaction and its summary. Nothing is signed or sent here. */
export async function buildAction(org: OrgView, tools: WalletTools, action: OrgAction, all?: StreamUtxo[]): Promise<Built> {
  const c = await tools.contract();
  const n = tools.network;
  // Whole seconds: the slots are, and the validator reads the bounds back as the slot times (a pause's pausedAt must
  // equal the upper bound exactly).
  const now = Math.floor(Date.now() / 1000) * 1000;
  const until = now + DEADLINE_MS[action.kind];
  const deadline = `Deadline ${when(until)}: after it the transaction can't land, and the proposal must be rebuilt.`;

  if (action.kind === "create" || action.kind === "split") {
    const unit = tokenUnit(action.token, n);
    const t = testTicker(action.token, n);
    const total = action.kind === "split" ? action.total : action.streams.reduce((s, x) => s + x.amount, 0n);
    const count = BigInt(action.kind === "split" ? action.recipients.length : action.streams.length);
    const treasury = await treasuryFor(org, tools, c, { [unit.policy + unit.name]: total, lovelace: count * STREAM_LOVELACE }, until);
    const times = { tokenPolicy: unit.policy, tokenName: unit.name, startTime: BigInt(action.start) * 1000n, cliffTime: BigInt(action.cliff) * 1000n, endTime: BigInt(action.end) * 1000n };
    let built: BuiltTx;
    let lines: string[];
    if (action.kind === "create") {
      ({ built } = await c.create(
        action.streams.map((s) => ({ ...times, recipient: s.recipient, amount: s.amount, senderKeyHash: org.scriptHash, label: s.name.slice(0, 60) })),
        treasury,
      ));
      lines = action.streams.map((s) => `• ${amt(s.amount, "ledger")} ${t} to ${shortAddress(s.recipient)} (“${s.name}”)`);
    } else {
      const made = await c.createSplit(
        {
          ...times,
          senderKeyHash: org.scriptHash,
          total: action.total,
          recipients: action.recipients.map((r) => ({ recipient: r.address, shareBps: r.shareBps, label: `${action.name} · ${r.shareBps / 100}%`.slice(0, 60) })),
        },
        treasury,
      );
      built = made.built;
      lines = action.recipients.map((r, i) => `• ${r.shareBps / 100}%: ${amt(made.amounts[i]!, "ledger")} ${t} to ${shortAddress(r.address)}`);
    }
    const deposit = lovelaceAt(built, c.script.address);
    const what = action.kind === "split" ? `Split ${amt(total, "ledger")} ${t} ${action.recipients.length} ways` : action.streams.length > 1 ? `Pay ${action.streams.length} people` : "Pay one person";
    const summary = [
      `${what}, streamed from ${dayMonthYear(action.start)} to ${dayMonthYear(action.end)}${action.cliff > action.start ? `, nothing before ${dayMonthYear(action.cliff)}` : ""}:`,
      ...lines,
      `The treasury locks ${amt(total, "ledger")} ${t}. Each recipient gets a Stream NFT and withdraws what has accrued; 1% of each withdrawal (${amt(feeOn(total), "ledger")} ${t} in all) goes to the protocol fee.`,
      `About ${amt(deposit, "ledger")} ada travels with the stream${lines.length > 1 ? "s" : ""} (Cardano's minimum per UTxO); whoever closes a stream gets it back. Network fee ${amt(built.fee, "ledger")} ada, from the treasury.`,
      `The team (this treasury) is the sender: pausing, resuming or cancelling later is another proposal, and a cancel returns the unearned part here.`,
      deadline,
    ].join("\n");
    return { unsignedTx: built.tx, summary, kind: action.kind === "create" && action.streams.length > 1 ? "batch" : action.kind, params: jsonable(action) };
  }

  // Actions on existing streams.
  const pool = all ?? (await c.streams());
  const list = action.ids.map((id) => {
    const su = pool.find((x) => x.stream.nft === id);
    if (!su) throw new Error("A stream changed on chain or closed. Refresh and try again.");
    return su;
  });
  const from = now - 60_000;
  const need = action.kind === "withdraw" ? Object.fromEntries(list.map((su) => [c.userUnit(su.stream), 1n])) : {};
  const treasury = await treasuryFor(org, tools, c, need, until);
  const tick = (su: StreamUtxo) => testTokenName(su.stream.tokenName);
  /** What the recipient has taken out so far: the deposit less what is still locked. */
  const withdrawn = (su: StreamUtxo) => su.stream.amount - lockedIn(su.stream, su.utxo);
  let built: BuiltTx;
  let lines: string[];
  switch (action.kind) {
    case "pause":
      built = await c.pause(list, from, until, treasury);
      lines = [`Pause ${list.length} stream${list.length > 1 ? "s" : ""}. It takes effect at ${when(until)} (the deadline), however early it is submitted: accrual stops then, and what was earned by then stays the recipients'.`];
      break;
    case "resume":
      built = await c.resume(list, from, until, treasury);
      lines = [`Resume ${list.length} stream${list.length > 1 ? "s" : ""} from ${when(from)}: each schedule moves out by the time it was paused, at the same rate.`];
      break;
    case "cancel": {
      built = await c.cancel(list, from, until, treasury);
      lines = [
        `Cancel ${list.length} stream${list.length > 1 ? "s" : ""}. It takes effect at ${when(until)} (the deadline), however early it is submitted:`,
        ...list.map((su) => {
          const owed = accrued(su.stream, BigInt(until)) - withdrawn(su);
          const keep = owed > 0n ? owed : 0n;
          const refund = lockedIn(su.stream, su.utxo) - keep;
          return `• ${shortAddress(su.stream.nft)}: the recipient keeps ${amt(keep, "ledger")} ${tick(su)} earned; ${amt(refund, "ledger")} ${tick(su)} returns to the treasury.`;
        }),
      ];
      break;
    }
    case "withdraw": {
      built = await c.withdraw(list, from, until, treasury);
      lines = [
        `Withdraw what has accrued to the team on ${list.length} stream${list.length > 1 ? "s" : ""} it holds the NFT of:`,
        ...list.map((su) => {
          const claim = accrued(su.stream, BigInt(from)) - withdrawn(su);
          const fee = feeAt(claim, c.script.feeBps);
          return `• ${amt(claim - fee, "ledger")} ${tick(su)} to the treasury (1% fee ${amt(fee, "ledger")}).`;
        }),
      ];
      break;
    }
  }
  const summary = [...lines, `Network fee ${amt(built.fee, "ledger")} ada, from the treasury.`, deadline].join("\n");
  return { unsignedTx: built.tx, summary, kind: action.kind, params: jsonable(action) };
}

/** A test token's ticker from its hex name (tUSDM…), else the hex. */
function testTokenName(hexName: string): string {
  try {
    return new TextDecoder().decode(Uint8Array.from(hexName.match(/../g)!.map((b) => parseInt(b, 16))));
  } catch {
    return hexName;
  }
}

export { actionFromParams, type NewOrgStream, type OrgAction } from "./orgParams";
