"use client";

import type { BuiltTx } from "@meshsdk/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { awaitTx, chainGet, fetchValidatorCode, txOnChain } from "@/lib/chain";
import type { StreamUtxo } from "@/lib/contract";
import { useStore } from "@/lib/store";
import type { Stream, Token } from "@/lib/stream";
import type { Requester, TeamContract } from "@/lib/team";
import { actAs, remember, myTeams, requestState, teamApi, type RequestKind, type RequestRecord, type RequestState, type TeamRecord } from "@/lib/teams";
import { tokenOf, zeroBalances } from "@/lib/tokens";
import { connectWallet } from "@/lib/wallet";

export interface LiveRequest extends RequestRecord {
  state: RequestState;
}
export interface TeamData {
  team: TeamRecord;
  requests: LiveRequest[];
  /** Null until the team is finished. */
  address: string | null;
  balances: Record<Token, bigint>;
  streams: Stream[];
}

const refOf = (u: { input: { txHash: string; outputIndex: number } }) => `${u.input.txHash}#${u.input.outputIndex}`;

/** The team's contract, its address worked out here from the members, never taken from the server. */
export async function openTeam(team: TeamRecord): Promise<TeamContract> {
  if (team.required === null) throw new Error("Finish setting up the team first.");
  const [{ TeamContract, teamOf }, { openContract }, code] = await Promise.all([import("@/lib/team"), import("@/lib/live"), fetchValidatorCode()]);
  if (!code) throw new Error("The stream contract isn't built (blueprint/plutus.json is missing).");
  const t = new TeamContract(openContract(team.network, code), teamOf(team.members.map((m) => m.keyHash), team.required));
  const known = myTeams().find((x) => x.id === team.id)?.address;
  if (known && known !== t.team.address) throw new Error("This team's members changed since you joined. Don't send it money, and check with your team.");
  return t;
}

/** Requests with where each stands, checked against the chain. */
async function standing(t: TeamContract | null, team: TeamRecord, requests: RequestRecord[], streams: StreamUtxo[], vault: { input: { txHash: string; outputIndex: number } }[]): Promise<LiveRequest[]> {
  const now = Date.now();
  const recent = requests.slice(0, 20);
  const landed = await Promise.all(recent.map((r) => txOnChain(team.network, r.txHash)));
  const live = recent.filter((r, i) => !landed[i] && !r.closed && now < r.deadline);
  // The safety deposit sits in the requester's own wallet.
  const askers = [...new Set(live.map((r) => r.by))].flatMap((k) => team.members.find((m) => m.keyHash === k)?.address ?? []);
  const own = t ? (await Promise.all(askers.map((a) => t.contract.input.provider.fetchAddressUTxOs(a)))).flat() : [];
  const unspent = new Set([...vault, ...streams.map((s) => s.utxo), ...own].map(refOf));
  return recent.map((r, i) => ({ ...r, state: requestState(r, team, { now, landed: landed[i]!, unspent }) }));
}

export function useTeam(id: string | null) {
  const { network, setNetwork } = useStore();
  const [data, setData] = useState<TeamData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useRef(0);

  const refresh = useCallback(async () => {
    if (!id) return;
    const mine = ++run.current;
    try {
      const { team, requests } = await teamApi.get(id);
      if (mine !== run.current) return;
      if (team.required === null) {
        setData({ team, requests: [], address: null, balances: zeroBalances(), streams: [] });
      } else {
        const t = await openTeam(team);
        const lv = await import("@/lib/live");
        const [vault, all] = await Promise.all([t.vault(), t.contract.streams()]);
        const ours = all.filter((s) => s.stream.senderIsScript && s.stream.senderKeyHash === t.team.hash);
        const [extras, live] = await Promise.all([Promise.all(ours.map((s) => lv.readExtra(team.network, t.contract, s))), standing(t, team, requests, all, vault)]);
        const balances = zeroBalances();
        for (const a of vault.flatMap((u) => u.output.amount)) {
          const k = a.unit === "lovelace" ? "ADA" : tokenOf(a.unit.slice(0, 56), a.unit.slice(56));
          if (k) balances[k] += BigInt(a.quantity);
        }
        const me = { address: t.team.address, keyHash: t.team.hash };
        const streams = ours.flatMap((su, i) => lv.toStream(su, { network: team.network, policyId: t.contract.policyId, me, extra: extras[i], log: {}, batch: null }) ?? []);
        if (mine !== run.current) return;
        setData({ team, requests: live, address: t.team.address, balances, streams });
        if (myTeams().some((x) => x.id === id)) remember({ id, network: team.network, name: team.name, address: t.team.address });
      }
      setError(null);
    } catch (e) {
      if (mine === run.current) setError(e instanceof Error ? e.message : "Couldn't read the chain. Trying again.");
    }
  }, [id]);

  useEffect(() => {
    setData(null);
    setError(null);
    void refresh();
    const t = setInterval(() => document.visibilityState === "visible" && void refresh(), 12_000);
    return () => {
      run.current++;
      clearInterval(t);
    };
  }, [refresh]);

  // A team lives on one network: the app follows it.
  const on = data?.team.network;
  useEffect(() => {
    if (on && on !== network) setNetwork(on);
    // Only when the team loads: afterwards the switch is the person's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on]);

  return { data, error, refresh };
}

/** This wallet's key, to find it among a team's members. */
export function useMyKey(): string | null {
  const { me } = useStore();
  const [key, setKey] = useState<{ me: string; key: string } | null>(null);
  useEffect(() => {
    if (!me) return;
    let on = true;
    void import("@/lib/live").then((l) => on && setKey({ me, key: l.keyHashOf(me) }));
    return () => {
      on = false;
    };
  }, [me]);
  const mine = key && key.me === me ? key.key : null;
  useEffect(() => actAs(mine), [mine]);
  return mine;
}

/** CIP-30 refusals and provider errors, in words. */
export function teamError(e: unknown): string {
  const info = (e as { info?: unknown } | null)?.info;
  const raw = e instanceof Error ? e.message : typeof info === "string" ? info : typeof e === "string" ? e : JSON.stringify(e);
  if (/declin|reject|refus|cancel+ed|denied/i.test(raw)) return "You didn't approve it in your wallet. Nothing was sent.";
  if (/INSUFFICIENT|are missing|not enough|insufficient/i.test(raw)) return "The balance is too low for this, including a little ADA for network costs.";
  if (/BadInputs|already been spent|ValueNotConserved/i.test(raw)) return "Something changed on the chain. Wait a minute, then ask again.";
  return raw.length > 240 ? `${raw.slice(0, 240)}…` : raw;
}

async function requester(team: TeamRecord, walletId: string): Promise<{ from: Requester; keyHash: string }> {
  const w = await connectWallet(walletId);
  const member = team.members.find((m) => m.keyHash === w.keyHash);
  if (!member) throw new Error(`This wallet isn't in ${team.name}. Switch to the one you joined with.`);
  return { from: { address: member.address, signer: w.signer }, keyHash: w.keyHash };
}

/** The wallet's signature on a shared transaction, checked to be this member's. */
export async function approval(tx: string, team: TeamRecord, walletId: string): Promise<string> {
  const { from, keyHash } = await requester(team, walletId);
  const { addWitnesses, signedKeyHashes } = await import("@meshsdk/core");
  const witness = await (from.signer as unknown as { signTx(tx: string, partial: boolean): Promise<string> }).signTx(tx, true);
  if (!(await signedKeyHashes(await addWitnesses(tx, witness))).includes(keyHash)) throw new Error("This wallet couldn't approve a shared payment. Try another wallet app.");
  return witness;
}

export const HOUR = 3_600_000;
/** Whole seconds, in ms. */
export const nowMs = () => Math.floor(Date.now() / 1000) * 1000;

/**
 * Ask the team: build the transaction, approve it as the first member, and store it. Returns the request. `onStep` says
 * what is happening, for the button. The requester's safety deposit is set aside first when the wallet has none.
 */
export async function ask(
  team: TeamRecord,
  walletId: string,
  what: { kind: RequestKind; title: string; deadline: number },
  build: (t: TeamContract, from: Requester) => Promise<{ tx: string; uses: string[]; streamIds: string[] }>,
  onStep: (s: string) => void,
): Promise<RequestRecord> {
  onStep("Preparing…");
  const t = await openTeam(team);
  const { from, keyHash } = await requester(team, walletId);
  if (what.kind !== "send" && !(await t.safety(from))) {
    onStep("Set aside 5 ADA in your wallet…");
    const own = await t.setAside(from);
    await own.sign();
    await own.submit();
    if (!(await awaitTx(team.network, own.txHash))) throw new Error("Your wallet is still settling. Try again in a minute.");
    await new Promise((r) => setTimeout(r, 3_000));
    onStep("Preparing…");
  }
  const { tx, uses, streamIds } = await build(t, from);
  onStep("Approve in your wallet…");
  const { addWitnesses } = await import("@meshsdk/core");
  const signed = await addWitnesses(tx, await approval(tx, team, walletId));
  const { request } = await teamApi.ask(team.id, { ...what, by: keyHash, tx: signed, uses, streamIds });
  return request;
}

/** What `ask` needs from a built transaction. */
export function asked(b: BuiltTx, streamIds: string[] = []): { tx: string; uses: string[]; streamIds: string[] } {
  return { tx: b.tx, streamIds, uses: [...b.inputs, ...(b.collateral?.inputs ?? [])].map((u) => `${u.txHash}#${u.outputIndex}`) };
}

/** Is the team's one-time registration on chain? */
export const isRegistered = async (t: TeamContract, team: TeamRecord) => Boolean((await chainGet<{ active?: boolean }>(team.network, `accounts/${t.team.stakeAddress}`))?.active);

/** Send an approved request to the network and wait for it. */
export async function sendRequest(team: TeamRecord, r: RequestRecord): Promise<boolean> {
  const t = await openTeam(team);
  try {
    await t.contract.input.provider.submitTx(r.tx);
  } catch (e) {
    // Two people can finish together: the second submission is refused because the first is already there.
    if (!(await awaitTx(team.network, r.txHash, 20_000))) throw e;
    return true;
  }
  return awaitTx(team.network, r.txHash);
}
