"use client";

import { useEffect, useState } from "react";
import type { BuiltTx } from "@meshsdk/core";
import { Button } from "@/components/ahead/Button";
import { TxRef } from "@/components/ahead/TxRef";
import { PageHead } from "@/components/region/PageHead";
import { Notice, Panel } from "@/components/region/Region";
import r from "@/components/region/Region.module.css";
import { awaitTx, chainGet, fetchValidatorCode } from "@/lib/chain";
import { useStore } from "@/lib/store";
import { tokenUnit } from "@/lib/tokens";
import { connectWallet, detectWallets, type DetectedWallet } from "@/lib/wallet";
import s from "./WalletTest.module.css";

/**
 * Does a real wallet sign as one of a team? Any number of accounts make a team in this browser, with
 * as many approvals as it picks, then run the real thing on a testnet: add money, create a team stream, cancel it, take the money back. Every signature is
 * checked, and each wallet's answer is recorded.
 */

interface Member {
  walletId: string;
  wallet: string;
  address: string;
  keyHash: string;
}
type Step = "fund" | "create" | "cancel" | "empty";
interface Pending {
  step: Step;
  built: BuiltTx;
  signed: string[];
  streamId?: string;
}
interface Result {
  ok: boolean;
  text: string;
  tx?: string;
}

const MIN_MEMBERS = 2;
const TITLE: Record<Step, string> = { fund: "Add money", create: "Create a team stream", cancel: "Cancel the team stream", empty: "Take the money back" };
const MIN = 60_000;

/** Wallets and providers throw Errors, CIP-30 `{ code, info }` objects and JSON strings. */
function why(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  const info = (e as { info?: unknown } | null)?.info;
  return typeof info === "string" ? info : JSON.stringify(e);
}

export function WalletTest() {
  const { network } = useStore();
  const [wallets, setWallets] = useState<DetectedWallet[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [required, setRequired] = useState(2);
  const [pending, setPending] = useState<Pending | null>(null);
  const [done, setDone] = useState<Partial<Record<Step, true>>>({});
  const [streamId, setStreamId] = useState<string | null>(null);
  const [teamAddress, setTeamAddress] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Result[]>([]);

  const key = `hf-wallet-test-${network}`;
  // Extensions add themselves to the page a moment after it loads.
  useEffect(() => {
    const t = setTimeout(() => void detectWallets().then(setWallets), 800);
    return () => clearTimeout(t);
  }, []);
  // Remembered, so a reload in the middle never strands the test money in the team balance.
  useEffect(() => {
    const t = setTimeout(() => {
      const saved = JSON.parse(localStorage.getItem(key) ?? "null") as { members: Member[]; required?: number; done: typeof done; streamId: string | null } | null;
      setMembers(saved?.members ?? []);
      setRequired(saved?.required ?? 2);
      setDone(saved?.done ?? {});
      setStreamId(saved?.streamId ?? null);
      setPending(null);
    }, 0);
    return () => clearTimeout(t);
  }, [key]);
  const save = (next: { members?: Member[]; required?: number; done?: typeof done; streamId?: string | null }) =>
    localStorage.setItem(key, JSON.stringify({ members, required, done, streamId, ...next }));

  useEffect(() => {
    let live = true;
    void (async () => {
      const address = members.length >= MIN_MEMBERS ? (await import("@/lib/team")).teamOf(members.map((m) => m.keyHash), required).address : null;
      if (live) setTeamAddress(address);
    })();
    return () => {
      live = false;
    };
  }, [members, required]);

  const record = (x: Result) => setResults((list) => [...list, x]);

  async function run(label: string, job: () => Promise<void>) {
    setBusy(label);
    setError(null);
    try {
      await job();
    } catch (e) {
      setError(why(e));
      record({ ok: false, text: `${label}: ${why(e)}` });
    } finally {
      setBusy(null);
    }
  }

  const add = (w: DetectedWallet) =>
    run(`Add ${w.name}`, async () => {
      const read = await connectWallet(w.id);
      if (read.session.networkId !== 0) throw new Error(`${w.name} is on Mainnet. Switch it to ${network}.`);
      if (members.some((m) => m.keyHash === read.keyHash)) throw new Error(`This ${w.name} account is already in the team. Switch to another account in ${w.name}, then add it.`);
      const next = [...members, { walletId: w.id, wallet: read.session.name, address: read.session.address, keyHash: read.keyHash }];
      setMembers(next);
      save({ members: next });
    });

  const pick = (n: number) => {
    setRequired(n);
    save({ required: n });
  };

  async function open() {
    const [{ TeamContract, teamOf }, { openContract }, code] = await Promise.all([import("@/lib/team"), import("@/lib/live"), fetchValidatorCode()]);
    if (!code) throw new Error("The contract file is missing: run `just build` first.");
    const team = teamOf(members.map((m) => m.keyHash), required);
    return new TeamContract(openContract(network, code), team);
  }

  /** The first member asks; `signer` is only used by "Add money", which is that wallet's own payment. */
  const prepare = (step: Step) =>
    run(TITLE[step], async () => {
      const t = await open();
      const first = members[0]!;
      const now = Math.floor(Date.now() / 1000) * 1000;
      const u = tokenUnit("USDM", network);
      const read = step === "fund" ? await connectWallet(first.walletId) : null;
      if (read && read.keyHash !== first.keyHash) throw new Error(`Switch ${first.wallet} back to the first account you added.`);
      const from = { address: first.address, signer: read?.signer as never };
      if (step === "fund") {
        const built = await t.fund(from, { lovelace: 15_000_000n, [u.policy + u.name]: 10_000_000n });
        setPending({ step, built, signed: [] });
      } else if (step === "create") {
        const account = await chainGet<{ active?: boolean }>(network, `accounts/${t.team.stakeAddress}`);
        const { built, ids } = await t.create(
          from,
          [{ recipient: first.address, label: "Team wallet test", tokenPolicy: u.policy, tokenName: u.name, amount: 10_000_000n, startTime: now, endTime: now + 24 * 60 * MIN }],
          { register: !account?.active, until: now + 30 * MIN },
        );
        setPending({ step, built, signed: [], streamId: ids[0] });
      } else if (step === "cancel") {
        const su = (await t.contract.streams()).find((x) => x.stream.nft === streamId);
        if (!su) throw new Error("The stream isn't visible on the chain yet. Wait a minute and try again.");
        setPending({ step, built: await t.cancel(from, su, { from: now - 2 * MIN, until: now + 30 * MIN }), signed: [] });
      } else {
        setPending({ step, built: await t.empty(first.address), signed: [] });
      }
    });

  const approve = (m: Member) =>
    run(`${m.wallet} approves "${TITLE[pending!.step]}"`, async () => {
      const p = pending!;
      const { signer } = await connectWallet(m.walletId);
      const { signedKeyHashes } = await import("@meshsdk/core");
      const witness = await (signer as unknown as { signTx(tx: string, partial: boolean): Promise<string> }).signTx(p.built.partialTx, true);
      await p.built.addWitnesses(witness);
      const signed = await signedKeyHashes(p.built.partialTx);
      if (!signed.includes(m.keyHash)) throw new Error(`${m.wallet} answered, but not with this member's signature. Is it on the right account?`);
      setPending({ ...p, signed });
      record({ ok: true, text: `${m.wallet} approved "${TITLE[p.step]}"` });
    });

  const send = () =>
    run(`Send "${TITLE[pending!.step]}"`, async () => {
      const p = pending!;
      await p.built.submit();
      if (!(await awaitTx(network, p.built.txHash))) throw new Error(`Sent as ${p.built.txHash}, but not confirmed after 4 minutes. Check the explorer before trying again.`);
      record({ ok: true, text: `${TITLE[p.step]}: confirmed on ${network}`, tx: p.built.txHash });
      const nextDone = { ...done, [p.step]: true as const };
      const nextId = p.streamId ?? streamId;
      setDone(nextDone);
      setStreamId(nextId);
      save({ done: nextDone, streamId: nextId });
      setPending(null);
    });

  const reset = () => {
    localStorage.removeItem(key);
    setMembers([]);
    setRequired(2);
    setDone({});
    setStreamId(null);
    setPending(null);
    setResults([]);
    setError(null);
  };

  if (network === "mainnet") return <Notice>This test runs on Preview and Preprod only. Switch network at the top.</Notice>;

  const isMember = (m: Member) => pending?.signed.includes(m.keyHash);
  const signers = pending?.step === "fund" ? members.slice(0, 1) : members;
  const requesterSigned = members[0] && pending?.signed.includes(members[0].keyHash);
  const enough = pending?.step === "fund" ? requesterSigned : pending && pending.signed.length >= required && (pending.step === "empty" || requesterSigned);
  const ready: Record<Step, boolean> = { fund: members.length >= MIN_MEMBERS, create: !!done.fund, cancel: !!done.create, empty: !!done.fund };

  return (
    <div className={r.page}>
      <PageHead kicker="Internal" live={false} title="Team wallet test" sub={`Checks that real wallets can approve together, with test money on ${network}.`} />
      {error && <Notice>{error}</Notice>}

      <Panel index="01" title="Add the team">
        <div className={s.list}>
          {members.map((m, i) => (
            <div key={m.keyHash} className={s.who}>
              <span className={s.name}>
                {m.wallet}
                {i === 0 && " (asks and must approve)"}
              </span>
              <span className={s.mono}>{m.address}</span>
            </div>
          ))}
          {!done.fund && !pending && (
            <div className={s.buttons}>
              {wallets.map((w) => (
                <Button key={w.id} kind="outline" size="small" disabled={!!busy} onClick={() => add(w)}>
                  Add {w.name}
                </Button>
              ))}
              {wallets.length === 0 && <span className={s.note}>No wallet extension found in this browser.</span>}
            </div>
          )}
          {members.length >= MIN_MEMBERS && (
            <div className={s.row}>
              <span className={s.name}>
                {required} of {members.length} must approve
              </span>
              {!done.fund && !pending && (
                <span className={s.buttons}>
                  <Button kind="outline" size="small" aria-label="One approval fewer" disabled={!!busy || required <= 1} onClick={() => pick(required - 1)}>
                    −
                  </Button>
                  <Button kind="outline" size="small" aria-label="One approval more" disabled={!!busy || required >= members.length} onClick={() => pick(required + 1)}>
                    +
                  </Button>
                </span>
              )}
            </div>
          )}
          <p className={s.note}>Add as many accounts as you like, at least 2. The first account needs about 30 test ADA and 10 tUSDM (the “Get 500 stables” button at the top gives the tUSDM). To add a second account from the same wallet, switch account inside the wallet first.</p>
          {teamAddress && <span className={s.mono}>Team balance: {teamAddress}</span>}
        </div>
      </Panel>

      <Panel index="02" title="Run the steps in order">
        <div className={s.list}>
          {(Object.keys(TITLE) as Step[]).map((step) => (
            <div key={step} className={s.row}>
              <span className={s.name}>
                {TITLE[step]}
                {done[step] && " ✓"}
              </span>
              <Button kind="outline" size="small" disabled={!ready[step] || !!busy || !!pending} onClick={() => prepare(step)}>
                {busy === TITLE[step] ? "Preparing…" : done[step] ? "Run again" : "Start"}
              </Button>
            </div>
          ))}
        </div>
      </Panel>

      {pending && (
        <Panel index="03" title={`Approve: ${TITLE[pending.step]}`}>
          <div className={s.list}>
            {signers.map((m) => (
              <div key={m.keyHash} className={s.row}>
                <span className={s.name}>{m.wallet}</span>
                <Button kind="outline" size="small" disabled={!!busy || isMember(m)} onClick={() => approve(m)}>
                  {isMember(m) ? "Approved" : `Approve with ${m.wallet}`}
                </Button>
              </div>
            ))}
            <div className={s.buttons}>
              <Button disabled={!enough || !!busy} busy={!!busy?.startsWith("Send")} onClick={send}>
                {busy?.startsWith("Send") ? "Waiting for the network…" : "Send to the network"}
              </Button>
              <Button kind="outline" disabled={!!busy} onClick={() => setPending(null)}>
                Discard
              </Button>
            </div>
            <p className={s.note}>Try every member, even after enough have approved: that tests every wallet. Send within 30 minutes.</p>
          </div>
        </Panel>
      )}

      {results.length > 0 && (
        <Panel title="Results">
          <div className={s.log}>
            {results.map((x, i) => (
              <span key={i} className={x.ok ? s.pass : s.fail}>
                {x.text} {x.tx && <TxRef hash={x.tx} />}
              </span>
            ))}
            <div className={s.buttons}>
              <Button kind="outline" size="small" onClick={() => void navigator.clipboard.writeText(results.map((x) => `${x.ok ? "PASS" : "FAIL"} ${x.text} ${x.tx ?? ""}`).join("\n"))}>
                Copy results
              </Button>
            </div>
          </div>
        </Panel>
      )}

      {members.length > 0 && (!done.fund || done.empty) && !pending && (
        <Button kind="outline" size="small" disabled={!!busy} onClick={reset}>
          Start over
        </Button>
      )}
    </div>
  );
}
