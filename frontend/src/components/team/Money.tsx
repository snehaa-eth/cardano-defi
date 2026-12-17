"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ahead/Button";
import { TokenIcon } from "@/components/ahead/TokenIcon";
import { TokenPicker } from "@/components/form/TokenPicker";
import { Modal } from "@/components/modal/Modal";
import { QrCode } from "@/components/public/QrCode";
import { CopyField } from "@/components/public/ShareStream";
import { awaitTx } from "@/lib/chain";
import { amt, looksLikeAddress, shortAddress, tryRaw, withUnit } from "@/lib/format";
import { useStore } from "@/lib/store";
import { tokensOn, unitString, type StreamToken, type Token } from "@/lib/tokens";
import { Field, Problem } from "./bits";
import s from "./Team.module.css";
import { ask, asked, HOUR, nowMs, openTeam, teamError, type TeamData } from "./useTeam";

/** Below this the team may not afford its next action, so adding money tops it up. */
export const ADA_LOW = 10_000_000n;
const ADA_TOP_UP = 20_000_000n;

function Amount({ token, value, onChange }: { token: Token; value: string; onChange: (v: string) => void }) {
  return (
    <label className={s.bigInput}>
      <input inputMode="decimal" aria-label="Amount" value={value} onChange={(e) => onChange(e.target.value)} placeholder="0" />
      <span className={s.unit}>
        <TokenIcon token={token} size={24} /> {token}
      </span>
    </label>
  );
}

/** Start on the token there is most of. */
const richest = (balances: Record<Token, bigint>, list: readonly StreamToken[]) => [...list].sort((a, b) => (balances[b] > balances[a] ? 1 : balances[b] < balances[a] ? -1 : 0))[0]!;

/** From the connected wallet, in one signature; or from anywhere, to the address. Needs no approval. */
export function AddMoney({ data, onClose, onDone }: { data: TeamData; onClose: () => void; onDone: () => Promise<void> }) {
  const { wallet, balances, network, openWallet, refreshBalances } = useStore();
  const [token, setToken] = useState<StreamToken>(() => richest(balances, tokensOn(network) as StreamToken[]));
  const [amount, setAmount] = useState("");
  const [other, setOther] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const raw = tryRaw(amount);
  const ada = data.balances.ADA < ADA_LOW ? ADA_TOP_UP : 0n;
  const short = raw !== null && raw > balances[token];

  const go = async () => {
    if (!wallet) return openWallet();
    if (!raw) return;
    setError(null);
    setStep("Sign in your wallet…");
    try {
      const { connectWallet } = await import("@/lib/wallet");
      const [t, w] = await Promise.all([openTeam(data.team), connectWallet(wallet.id)]);
      const built = await t.fund({ address: w.session.address, signer: w.signer }, { lovelace: ada || 2_000_000n, [unitString(token, network)]: raw });
      await built.sign();
      await built.submit();
      setStep("On its way…");
      await awaitTx(data.team.network, built.txHash);
      await new Promise((r) => setTimeout(r, 3_000));
      await Promise.all([onDone(), refreshBalances()]);
      onClose();
    } catch (e) {
      setError(teamError(e));
      setStep(null);
    }
  };

  if (other)
    return (
      <Modal title={`Send to ${data.team.name}`} onClose={onClose}>
        <div className={s.center}>
          <QrCode value={data.address ?? ""} size={200} label={`${data.team.name}'s address`} />
        </div>
        <CopyField value={data.address ?? ""} />
        <p className={s.quiet}>Include about 20 ADA for network costs.</p>
        <button type="button" className={s.textBtn} onClick={() => setOther(false)}>
          Back
        </button>
      </Modal>
    );
  return (
    <Modal title="Add money" onClose={onClose}>
      <Amount token={token} value={amount} onChange={setAmount} />
      <TokenPicker network={network} value={token} onChange={setToken} balances={wallet ? balances : undefined} />
      {ada > 0n && <p className={s.quiet}>Plus {withUnit(amt(ada, "headline").replace(/\.00$/, ""), "ADA")} for network costs.</p>}
      {short && <Problem>Your wallet has {withUnit(amt(balances[token], "headline"), token)}.</Problem>}
      {error && <Problem>{error}</Problem>}
      <Button className={s.go} busy={step !== null} disabled={Boolean(wallet) && (!raw || short)} onClick={() => void go()}>
        {step ?? (!wallet ? "Connect wallet" : raw ? `Add ${withUnit(amount, token)}` : "Add money")}
      </Button>
      <button type="button" className={s.textBtn} onClick={() => setOther(true)}>
        Use another wallet
      </button>
    </Modal>
  );
}

/** Money out of the team balance: a request like any other. */
export function SendMoney({ data, onClose }: { data: TeamData; onClose: () => void }) {
  const { wallet, me, network, openWallet } = useStore();
  const router = useRouter();
  const [token, setToken] = useState<StreamToken>(() => richest(data.balances, tokensOn(network) as StreamToken[]));
  const [amount, setAmount] = useState("");
  const [to, setTo] = useState("");
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const raw = tryRaw(amount);
  const short = raw !== null && raw > data.balances[token];

  const go = async () => {
    if (!wallet) return openWallet();
    if (!raw) return;
    setError(null);
    const deadline = nowMs() + 24 * HOUR;
    try {
      const x = await ask(
        data.team,
        wallet.id,
        { kind: "send", title: `Send ${withUnit(amt(raw, "headline"), token)} to ${shortAddress(to)}`, deadline },
        async (t) => asked(await t.send(to, { [unitString(token, network)]: raw }, deadline)),
        setStep,
      );
      router.push(`/r/${x.id}`);
    } catch (e) {
      setError(teamError(e));
      setStep(null);
    }
  };

  return (
    <Modal title="Send money" onClose={onClose}>
      <Field label="To">
        <input className={`${s.input} ${s.mono}`} value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="addr_test1…" spellCheck={false} />
      </Field>
      {me && to !== me && (
        <button type="button" className={s.textBtn} style={{ alignSelf: "flex-start", padding: 0 }} onClick={() => setTo(me)}>
          Send to my wallet
        </button>
      )}
      <Amount token={token} value={amount} onChange={setAmount} />
      <TokenPicker network={network} value={token} onChange={setToken} balances={data.balances} />
      {short && (
        <Problem>
          {data.team.name} has {withUnit(amt(data.balances[token], "headline"), token)}.
        </Problem>
      )}
      {error && <Problem>{error}</Problem>}
      <Button className={s.go} busy={step !== null} disabled={!raw || short || !looksLikeAddress(to)} onClick={() => void go()}>
        {step ?? "Ask team"}
      </Button>
    </Modal>
  );
}
