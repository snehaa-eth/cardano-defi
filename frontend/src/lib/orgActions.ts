"use client";

import { output, spend, validity, type BuiltTx, type UTxO } from "@meshsdk/core";
import { DEADLINE_MS } from "./deadlines";
import { accrued, feeOn as feeAt, lockedIn, type StreamContract, type StreamUtxo, type Treasury } from "./contract";
import { amt, dayMonthYear, shortAddress } from "./format";
import { createOrg, pickCollateral, selectTreasuryUtxos, STREAM_LOVELACE } from "./org";
import type { OrgView, ProposalKind } from "./orgClient";
import { jsonable, type NewOrgStream, type OrgAction } from "./orgParams";
import type { WalletTools } from "./store";
import { feeOn } from "./stream";
import { testTicker, tokenUnit, unitString } from "./tokens";

/**
 * Org actions as proposals: each builds the unsigned transaction in the proposer's browser (the treasury pays, the
 * proposer's wallet puts up the collateral) and a plain-English summary of what it does, for every admin to read
 * before signing.
 *
 * Deadlines. A proposal's deadline is its transaction's validity upper bound: after it, the transaction can't land. It
 * is set by network (./deadlines): 24 hours on preprod and mainnet, 5 hours on preview, because the chain can't read a
 * bound past its forecast horizon. Pause and cancel take effect at the upper bound (the latest the transaction could
 * land, so a holder is never shorted); the summary says when.
 */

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
  const until = now + DEADLINE_MS[org.network];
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

  if (action.kind === "transfer" || action.kind === "migrate") return buildMove(org, c, action, until, deadline, pickCollateral(await tools.utxos()));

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

/** Ada a token output carries (its min-ada), taken from the treasury with the token. */
export const TOKEN_OUTPUT_LOVELACE = 1_500_000n;
/** Streams one change of admins can hand over: each runs the stream script, which costs size and execution. */
const MAX_HANDOVER = 8;
/** Inputs one transaction can spend from the treasury and still fit (each costs bytes and a fee). */
const MAX_MOVE_INPUTS = 120;

/** Money out of the treasury, or the whole treasury to a new one. Native script only: no collateral, no Plutus. */
export async function buildMove(
  org: OrgView,
  c: StreamContract,
  action: Extract<import("./orgParams").OrgAction, { kind: "transfer" | "migrate" }>,
  until: number,
  deadline: string,
  /** The proposer's collateral: needed only when streams are handed over (the stream script runs). */
  collateralUtxo?: UTxO,
): Promise<Built> {
  const n = org.network;
  const all: UTxO[] = await c.input.provider.fetchAddressUTxOs(org.address);
  const spendAll = (utxos: UTxO[]) => utxos.map((utxo) => spend.native({ utxo, script: org.scriptCbor }));
  const pay = { payer: { changeAddress: org.address, utxos: [] }, extraKeyWitnesses: org.threshold };
  let built: BuiltTx;
  let lines: string[];
  if (action.kind === "transfer") {
    if (action.to === org.address) throw new Error("That's the treasury's own address.");
    const unit = unitString(action.token, n);
    const t = action.token === "ADA" ? "ada" : testTicker(action.token, n);
    const value: Record<string, bigint> = action.token === "ADA" ? { lovelace: action.amount } : { [unit]: action.amount, lovelace: TOKEN_OUTPUT_LOVELACE };
    built = await c.builder.build([...spendAll(selectTreasuryUtxos(all, value)), output({ address: action.to, value }), validity({ until })], pay);
    lines = [
      `Send ${amt(action.amount, "ledger")} ${t} from the treasury to ${action.to}.`,
      ...(action.token === "ADA" ? [] : [`${amt(TOKEN_OUTPUT_LOVELACE, "ledger")} ada goes with it (Cardano's minimum for an output holding a token).`]),
      "Everything else stays in the treasury.",
    ];
  } else {
    // Validates the new admins and threshold the same way creating a team does.
    const next = createOrg({ name: org.name, admins: action.admins.map((a) => a.address), threshold: action.threshold, network: n });
    if (next.address === org.address) throw new Error("Nothing changes: these are the team's admins and threshold already.");
    if (all.length === 0) throw new Error("The treasury is empty: there is nothing to move.");
    if (all.length > MAX_MOVE_INPUTS) throw new Error(`The treasury holds ${all.length} separate amounts, more than one transaction can move (${MAX_MOVE_INPUTS}).`);
    // Every stream the old treasury still sends goes to the new one too: the new admins pause and cancel it from now on.
    // Anyone can mint a stream naming the team as sender, so a flood of tiny ones must not block the move: the largest
    // MAX_HANDOVER go (the team's real ones), the rest stay with the old treasury.
    const all_ = (await c.streams()).filter((su) => su.stream.senderIsScript && su.stream.senderKeyHash === org.scriptHash);
    const streams = [...all_].sort((a, b) => (lockedIn(b.stream, b.utxo) > lockedIn(a.stream, a.utxo) ? 1 : -1)).slice(0, MAX_HANDOVER);
    const left = all_.length - streams.length;
    action = { ...action, keep: 0n, ids: streams.map((su) => su.stream.nft) };
    if (streams.length === 0) {
      built = await c.builder.build([...spendAll(all), validity({ until })], { ...pay, payer: { changeAddress: next.address, utxos: [] } });
    } else {
      if (!collateralUtxo) throw new Error("Your wallet needs a UTxO of 5 ada or more holding only ada, for the collateral. Send yourself 5 ada and try again.");
      const from = Math.floor(Date.now() / 1000) * 1000 - 60_000;
      built = await c.handover(streams, next.scriptHash, from, until, {
        scriptCbor: org.scriptCbor,
        scriptHash: org.scriptHash,
        address: org.address,
        threshold: org.threshold,
        utxos: all,
        collateral: collateralUtxo,
        changeAddress: next.address,
      });
    }
    const names = action.admins.map((a) => a.label || shortAddress(a.address));
    lines = [
      `Change the team to ${action.threshold} of ${action.admins.length}: ${names.join(", ")}.`,
      `A different set of admins is a different treasury address, so everything in this treasury (ada, tokens and any Stream NFTs it holds) moves to the new one: ${next.address}.`,
      ...(action.ids?.length
        ? [`The ${action.ids.length} stream${action.ids.length > 1 ? "s" : ""} this team sends move${action.ids.length > 1 ? "" : "s"} to the new admins too: same amounts, recipients and dates; only who can pause and cancel changes.`]
        : []),
      ...(left > 0 ? [`${left} smaller stream${left > 1 ? "s stay" : " stays"} with the old treasury (one change can move ${MAX_HANDOVER}).`] : []),
      "After it lands, admins who are new to the team join from the invite in their Teams page.",
    ];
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

/**
 * A proposal's action in words, for admins to read before signing. Written from the action alone (what the transaction
 * was checked against), so a proposer can't describe one thing and propose another.
 */
export function describeAction(action: OrgAction, org: Pick<OrgView, "network" | "name"> & Partial<Pick<OrgView, "admins">>): string {
  const n = org.network;
  const tick = (t: import("./tokens").Token) => (t === "ADA" ? "ada" : testTicker(t, n));
  const date = (s: number) => dayMonthYear(s);
  switch (action.kind) {
    case "create":
      return [
        `${action.streams.length === 1 ? "Pay one person" : `Pay ${action.streams.length} people`}, streamed from ${date(action.start)} to ${date(action.end)}${action.cliff > action.start ? `, nothing before ${date(action.cliff)}` : ""}:`,
        ...action.streams.map((s) => `• ${amt(s.amount, "ledger")} ${tick(action.token)} to ${s.recipient} (“${s.name}”)`),
        `From ${org.name}'s treasury. 1% of each withdrawal goes to the protocol fee.`,
      ].join("\n");
    case "split":
      return [
        `Split ${amt(action.total, "ledger")} ${tick(action.token)} ${action.recipients.length} ways, streamed from ${date(action.start)} to ${date(action.end)}:`,
        ...action.recipients.map((r) => `• ${r.shareBps / 100}% to ${r.address}`),
      ].join("\n");
    case "pause":
    case "resume":
    case "cancel":
    case "withdraw": {
      const verb = { pause: "Pause", resume: "Resume", cancel: "Cancel", withdraw: "Withdraw to the treasury from" }[action.kind];
      const tail = action.kind === "pause" || action.kind === "cancel" ? " It takes effect at the proposal's deadline, and the recipient keeps what they earned by then." : "";
      return `${verb} ${action.ids.length} stream${action.ids.length > 1 ? "s" : ""}: ${action.ids.map((id) => id.slice(0, 8)).join(", ")}.${tail}`;
    }
    case "transfer":
      return `Send ${amt(action.amount, "ledger")} ${tick(action.token)} from ${org.name}'s treasury to ${action.to}.`;
    case "migrate": {
      const now = new Set((org.admins ?? []).map((a) => a.address));
      const next = new Set(action.admins.map((a) => a.address));
      const removed = (org.admins ?? []).filter((a) => !next.has(a.address));
      return [
        `Change ${org.name} to ${action.threshold} of ${action.admins.length} admins:`,
        ...action.admins.map((a) => `• ${now.size && !now.has(a.address) ? "NEW " : ""}${a.address}${a.label ? ` (named “${a.label}” by the proposer)` : ""}`),
        ...(removed.length ? [`Removed: ${removed.map((a) => a.address).join(", ")}`] : []),
        `Everything in the treasury moves to the new admins' treasury${action.ids?.length ? `, and its ${action.ids.length} stream${action.ids.length > 1 ? "s" : ""} with it: only who can pause and cancel them changes` : ""}.`,
      ].join("\n");
    }
  }
}
