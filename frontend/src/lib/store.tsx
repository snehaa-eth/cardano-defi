"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BALANCES, fakeHash, ME, newTxHash, nftAssetName, NFT_POLICY, seedStreams, type WalletKey } from "./mock";
import {
  applyCancel, applyPause, applyRebalance, applyResume, applyWithdraw, BATCH_FEE, feeOn, withdrawable, type Stream, type Token,
} from "./stream";

/**
 * The mock chain: streams and the demo wallet, kept in this browser (localStorage) so a reload keeps what was done.
 * Each action applies the same datum transition the validator will check, after a short pretend block wait.
 */

const KEY = "sluice:demo:v2";
const BLOCK_MS = 900;

export interface NewStream {
  name: string;
  recipient: string;
  token: Token;
  deposit: bigint;
  start: number;
  end: number;
  cliff: number;
}

interface Store {
  ready: boolean;
  streams: Stream[];
  /** The connected wallet's address, or null. */
  me: string | null;
  /** Which CIP-30 wallet is connected. */
  wallet: WalletKey | null;
  balances: Record<Token, bigint>;
  /** Fees this wallet has paid the treasury (withdraw 1% + batch fees), per token. */
  feesPaid: Record<Token, bigint>;
  /** The connect / account modal. */
  walletOpen: boolean;
  openWallet: () => void;
  closeWallet: () => void;
  connect: (w: WalletKey) => void;
  disconnect: () => void;
  /** The action in flight, by stream ID (or "create" / "batch" / "all"), so its button shows the busy state. */
  busy: string | null;
  withdraw: (id: string) => Promise<void>;
  /** Every withdrawable stream in one transaction. */
  withdrawAll: (ids: string[]) => Promise<void>;
  cancel: (id: string) => Promise<void>;
  /** Settings actions. `reason` is recorded on the event (the Settings datum update). */
  pause: (ids: string[], reason?: string) => Promise<void>;
  resume: (ids: string[], reason?: string) => Promise<void>;
  rebalance: (id: string, newEnd: number, reason?: string) => Promise<void>;
  create: (items: NewStream[], batch?: boolean) => Promise<string[]>;
  reset: () => void;
}

const Ctx = createContext<Store | null>(null);

// bigint survives JSON as a tagged string.
const replacer = (_: string, v: unknown) => (typeof v === "bigint" ? `${v}n` : v);
const reviver = (_: string, v: unknown) => (typeof v === "string" && /^\d+n$/.test(v) ? BigInt(v.slice(0, -1)) : v);

interface Saved {
  streams: Stream[];
  wallet: WalletKey | null;
  balances: Record<Token, bigint>;
  feesPaid: Record<Token, bigint>;
}

const ZERO: Record<Token, bigint> = { USDM: 0n, USDCx: 0n, ADA: 0n };

function load(): Saved | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw, reviver) as Saved) : null;
  } catch {
    return null;
  }
}

/** Put the admin's reason on the event the action just added. */
function noted(s: Stream, reason?: string): Stream {
  const r = reason?.trim();
  if (!r) return s;
  const last = s.events[s.events.length - 1]!;
  return { ...s, events: [...s.events.slice(0, -1), { ...last, note: `${last.note} · ${r}` }] };
}

const wait = () => new Promise((r) => setTimeout(r, BLOCK_MS));
const nowS = () => Date.now() / 1000;

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [streams, setStreams] = useState<Stream[]>([]);
  const [wallet, setWallet] = useState<WalletKey | null>("eternl");
  const [balances, setBalances] = useState<Record<Token, bigint>>(BALANCES);
  const [feesPaid, setFeesPaid] = useState<Record<Token, bigint>>(ZERO);
  const [walletOpen, setWalletOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  // The latest streams, for actions that resolve after a pretend block wait.
  const ref = useRef<Stream[]>([]);
  ref.current = streams;

  // Seeded on the client only: the streams are placed relative to now, which the server can't agree with.
  useEffect(() => {
    const saved = load();
    if (saved) {
      setStreams(saved.streams);
      setWallet(saved.wallet);
      setBalances(saved.balances);
      setFeesPaid(saved.feesPaid ?? ZERO);
    } else {
      setStreams(seedStreams(nowS()));
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(KEY, JSON.stringify({ streams, wallet, balances, feesPaid } satisfies Saved, replacer));
    } catch {
      // Storage can be blocked; the demo still works for this visit.
    }
  }, [ready, streams, wallet, balances, feesPaid]);

  const credit = (token: Token, delta: bigint) => setBalances((b) => ({ ...b, [token]: b[token] + delta }));
  const payFee = (token: Token, fee: bigint) => setFeesPaid((f) => ({ ...f, [token]: f[token] + fee }));

  /** One transaction touching `ids`: each stream goes through `fn`; `after` sees each stream as it was. */
  const run = useCallback(
    async (tag: string, ids: string[], fn: (s: Stream, now: number, tx: string) => Stream, after?: (before: Stream, now: number) => void) => {
      setBusy(tag);
      try {
        await wait();
        const now = nowS();
        const tx = newTxHash();
        const next = new Map<string, Stream>();
        for (const id of ids) {
          const before = ref.current.find((s) => s.id === id);
          if (!before) throw new Error(`No stream ${id}`);
          next.set(id, fn(before, now, tx));
          after?.(before, now);
        }
        setStreams((all) => all.map((s) => next.get(s.id) ?? s));
      } finally {
        setBusy(null);
      }
    },
    [],
  );

  const value = useMemo<Store>(() => {
    const receive = (before: Stream, now: number) => {
      const gross = withdrawable(before, now);
      const fee = feeOn(gross);
      credit(before.token, gross - fee);
      payFee(before.token, fee);
    };
    return {
      ready,
      streams,
      me: wallet ? ME : null,
      wallet,
      balances,
      feesPaid,
      walletOpen,
      openWallet: () => setWalletOpen(true),
      closeWallet: () => setWalletOpen(false),
      connect: (w) => setWallet(w),
      disconnect: () => {
        setWallet(null);
        setWalletOpen(false);
      },
      busy,
      withdraw: async (id) => {
        const s = ref.current.find((x) => x.id === id);
        if (!s || withdrawable(s, nowS()) <= 0n) throw new Error("Nothing to withdraw yet.");
        await run(id, [id], applyWithdraw, receive);
      },
      withdrawAll: async (ids) => {
        const live = ids.filter((id) => {
          const s = ref.current.find((x) => x.id === id);
          return s && withdrawable(s, nowS()) > 0n;
        });
        if (live.length === 0) throw new Error("Nothing to withdraw yet.");
        await run("all", live, applyWithdraw, receive);
      },
      cancel: (id) =>
        run(id, [id], applyCancel, (before, now) => {
          // You are the sender: the unstreamed rest comes back to you. The recipient's share (less 1%) goes to them.
          credit(before.token, before.deposit - before.withdrawn - withdrawable(before, now));
        }),
      pause: (ids, reason) => run("admin", ids, (s, now, tx) => noted(applyPause(s, now, tx), reason)),
      resume: (ids, reason) => run("admin", ids, (s, now, tx) => noted(applyResume(s, now, tx), reason)),
      rebalance: (id, newEnd, reason) => run("admin", [id], (s, now, tx) => noted(applyRebalance(s, now, newEnd, tx), reason)),
      create: async (items, batch) => {
        setBusy(batch ? "batch" : "create");
        try {
          await wait();
          const tx = newTxHash();
          let no = ref.current.reduce((m, s) => Math.max(m, s.nft.no), 0);
          const made = items.map((it): Stream => {
            const id = `S-${String(++no).padStart(3, "0")}`;
            return {
              id,
              name: it.name,
              sender: ME,
              recipient: it.recipient,
              token: it.token,
              deposit: it.deposit,
              base: 0n,
              start: it.start,
              end: it.end,
              cliff: it.cliff,
              withdrawn: 0n,
              pausedAt: null,
              cancelledAt: null,
              settled: null,
              nft: { no, policyId: NFT_POLICY, assetName: nftAssetName(id), burned: false },
              batch: batch ? tx : null,
              events: [
                {
                  kind: "created",
                  time: nowS(),
                  amount: it.deposit,
                  fee: batch ? BATCH_FEE : undefined,
                  txHash: batch ? tx : fakeHash(`${tx}:${id}`),
                  note: batch ? "Created in a payroll batch · Stream NFT minted" : "Deposit locked · Stream NFT minted",
                },
              ],
            };
          });
          setStreams((all) => [...made, ...all]);
          for (const it of items) credit(it.token, -it.deposit);
          if (batch) {
            credit("USDM", -BATCH_FEE * BigInt(items.length));
            payFee("USDM", BATCH_FEE * BigInt(items.length));
          }
          return made.map((m) => m.id);
        } finally {
          setBusy(null);
        }
      },
      reset: () => {
        setStreams(seedStreams(nowS()));
        setBalances(BALANCES);
        setFeesPaid(ZERO);
        setWallet("eternl");
      },
    };
  }, [ready, streams, wallet, balances, feesPaid, walletOpen, busy, run]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore outside StoreProvider");
  return s;
}

/** The browser clock in (fractional) unix seconds, ticking every `everyMs`; null until mounted so server and client agree. */
export function useNow(everyMs = 100): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now() / 1000);
    tick();
    const id = setInterval(tick, everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}
