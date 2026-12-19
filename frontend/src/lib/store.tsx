"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { BuiltTx, UTxO } from "@meshsdk/core";
import { awaitTx, chainTip, detectWalletNetwork, fetchValidatorCode, type Tip } from "./chain";
import { registerSelf } from "./contacts";
import type { StreamContract, StreamUtxo } from "./contract";
import type { ActionLog, Extra } from "./live";
import { DEFAULT_NETWORK, ENABLED_NETWORKS, isNetwork, NETWORKS, type Network } from "./networks";
import { feeOn, withdrawable, type Stream, type StreamToken, type Token } from "./stream";
import { TOKEN_INFO, zeroBalances } from "./tokens";
import { myOrgs, signOut as signOutOfTeams } from "./orgClient";
import { alreadyEnabled, connectWallet, type WalletRead, type WalletSession } from "./wallet";

/**
 * The app's state, read from the chain. Streams are the UTxOs at the stream script on the selected network (Preview or
 * Preprod), decoded from their datums; the wallet is a CIP-30 extension through MeshJS; every action builds a real
 * transaction (./contract), has the wallet sign it, submits it through /api/chain and waits for it to land.
 *
 * Kept in this browser (localStorage): the selected network and wallet, a log of the transactions made here (so the
 * ledger can name them), and the last-seen streams of each wallet, so a stream that closed on chain still shows under
 * Finished.
 */

const KEY = "hyperfluid:live:v1";
const POLL_MS = 30_000;
const live = () => import("./live");

export interface NewStream {
  name: string;
  recipient: string;
  token: StreamToken;
  deposit: bigint;
  start: number;
  end: number;
  cliff: number;
}

/** A split stream to create: one payment of `total`, streamed to up to 3 recipients on one schedule. */
export interface NewSplit {
  name: string;
  token: StreamToken;
  total: bigint;
  start: number;
  end: number;
  cliff: number;
  /** Shares in basis points (5000 = 50%), summing to 10000. */
  recipients: { address: string; shareBps: number }[];
}

export type ConnectedWallet = Omit<WalletSession, "balances">;

export interface LastTx {
  hash: string;
  network: Network;
  label: string;
  state: "pending" | "confirmed" | "timeout";
}

export interface Protocol {
  /** Every stream at the script on this network, the connected wallet's or not. */
  streams: Stream[];
  /** The treasury's test stablecoins, counted 1:1: fees collected. */
  fees: bigint;
}

/**
 * What the org pages (multisig proposals) need from the connected wallet: build a transaction without sending it,
 * sign one partially (CIP-30 signTx with partialSign: the other admins sign too), sign a login message, read UTxOs.
 */
export interface WalletTools {
  network: Network;
  address: string;
  keyHash: string;
  signData: (message: string) => Promise<{ signature: string; key: string }>;
  /** The wallet's witnesses for `tx`, for the app to merge with the other admins'. */
  signTx: (tx: string) => Promise<string>;
  utxos: () => Promise<UTxO[]>;
  /** A contract on the app's network, for reads and building (nothing is signed or sent). */
  contract: () => Promise<StreamContract>;
}

interface Store {
  /** The first chain read has finished (or failed). */
  ready: boolean;
  network: Network;
  setNetwork: (n: Network) => void;
  /** The latest block of the selected network; null when the provider isn't reachable, undefined while reading. */
  tip: Tip | null | undefined;
  /** The stream script on this network, once the blueprint is read; null when blueprint/plutus.json is missing. */
  script: { hash: string; address: string } | null | undefined;
  chainError: string | null;
  /** The connected wallet's streams: sent by its key or held through the NFT, plus those it saw close. */
  streams: Stream[];
  protocol: Protocol | null;
  /** The connected wallet's address, or null. */
  me: string | null;
  wallet: ConnectedWallet | null;
  /** Which testnet the wallet is on, from its UTxOs; null when it can't tell (an empty wallet). */
  walletNetwork: Network | null;
  /** Set for a few seconds after the app switched network to follow the wallet. */
  followed: Network | null;
  connecting: string | null;
  walletError: string | null;
  balances: Record<Token, bigint>;
  walletOpen: boolean;
  openWallet: () => void;
  closeWallet: () => void;
  connect: (id: string) => Promise<void>;
  disconnect: () => void;
  refreshBalances: () => Promise<void>;
  refresh: () => Promise<void>;
  /** The action in flight, by stream ID (or "create" / "batch" / "all" / "admin" / "faucet"). */
  busy: string | null;
  lastTx: LastTx | null;
  withdraw: (id: string) => Promise<void>;
  /** Every withdrawable stream in one transaction (up to 5). */
  withdrawAll: (ids: string[]) => Promise<void>;
  /** One stream, or every live member of a split stream, in one transaction. */
  cancel: (ids: string | string[]) => Promise<void>;
  pause: (ids: string[]) => Promise<void>;
  resume: (ids: string[]) => Promise<void>;
  /** Lock the deposits and mint the NFTs; resolves to the new streams' ids once the transaction lands. */
  create: (items: NewStream[], batch?: boolean) => Promise<string[]>;
  /** Lock one payment split between up to 3 recipients, each with their own stream and NFT; resolves to their ids. */
  createSplit: (split: NewSplit) => Promise<string[]>;
  /** The connected wallet's tools for org work, where a transaction is proposed rather than sent (null with no wallet). */
  walletTools: () => WalletTools | null;
  /** The server faucet for the test stablecoins: on when the frontend has a faucet key. */
  faucet: boolean;
  /** Whole tokens of each per claim. */
  faucetAmount: number;
  requestTokens: () => Promise<void>;
}

const Ctx = createContext<Store | null>(null);

// bigint survives JSON as a tagged string.
const replacer = (_: string, v: unknown) => (typeof v === "bigint" ? `${v}n` : v);
const reviver = (_: string, v: unknown) => (typeof v === "string" && /^-?\d+n$/.test(v) ? BigInt(v.slice(0, -1)) : v);

interface Saved {
  network: Network;
  walletId: string | null;
  /** Per network: transactions made in this browser. */
  log: Partial<Record<Network, ActionLog>>;
  /** Per network and sender key: the streams last seen, so closed ones stay listed. */
  seen: Partial<Record<Network, Record<string, Stream[]>>>;
}

const ZERO: Record<Token, bigint> = zeroBalances();

/** Token names a previous build saved, under the name they have now. */
const RENAMED: Record<string, Token> = { mUSDM: "tUSDM" };

/**
 * The saved streams with a token this build knows: a renamed token takes its new name, and a stream in a token the app
 * no longer offers is dropped, since every screen looks its token up in TOKEN_INFO.
 */
function knownTokensOnly(seen: Saved["seen"]): Saved["seen"] {
  const fix = (m: Stream): Stream[] => {
    const token = (RENAMED[m.token] ?? m.token) as Token;
    return token in TOKEN_INFO ? [{ ...m, token }] : [];
  };
  return Object.fromEntries(
    Object.entries(seen).map(([n, byKey]) => [n, Object.fromEntries(Object.entries(byKey ?? {}).map(([k, list]) => [k, list.flatMap(fix)]))]),
  );
}

/**
 * The teams the connected wallet is an admin of, by treasury script hash, so their streams are listed with the wallet's
 * own. Needs a signed-in session (Team Streams); without one, or without the teams database, or on mainnet: none.
 */
async function teamsOf(network: Network, keyHash: string | null): Promise<Map<string, { id: string; name: string }>> {
  if (!keyHash || network === "mainnet") return new Map();
  try {
    const orgs = await myOrgs(network);
    return new Map(orgs.filter((o) => o.admins.some((a) => a.keyHash === keyHash)).map((o) => [o.scriptHash, { id: o.id, name: o.name }]));
  } catch {
    return new Map();
  }
}

function load(): Saved {
  const empty: Saved = { network: DEFAULT_NETWORK, walletId: null, log: {}, seen: {} };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty;
    const s = JSON.parse(raw, reviver) as Partial<Saved>;
    return { ...empty, ...s, network: isNetwork(s.network) ? s.network : DEFAULT_NETWORK, seen: knownTokensOnly(s.seen ?? {}) };
  } catch {
    return empty;
  }
}

/** Whole seconds, in ms: Preview and Preprod slots are 1 s. */
const nowMs = () => Math.floor(Date.now() / 1000) * 1000;

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [network, setNetworkState] = useState<Network>(DEFAULT_NETWORK);
  const [tip, setTip] = useState<Tip | null | undefined>(undefined);
  const [code, setCode] = useState<string | null | undefined>(undefined);
  const [script, setScript] = useState<Store["script"]>(undefined);
  const [chainError, setChainError] = useState<string | null>(null);
  const [streams, setStreams] = useState<Stream[]>([]);
  const [protocol, setProtocol] = useState<Protocol | null>(null);
  const [wallet, setWallet] = useState<WalletRead | null>(null);
  const [walletNetwork, setWalletNetwork] = useState<Network | null>(null);
  const [followed, setFollowed] = useState<Network | null>(null);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [walletOpen, setWalletOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [lastTx, setLastTx] = useState<LastTx | null>(null);
  const [faucet, setFaucet] = useState(false);
  const [faucetAmount, setFaucetAmount] = useState(500);

  // Values the async paths read at the moment they run, not when they were created.
  const saved = useRef<Saved>({ network: DEFAULT_NETWORK, walletId: null, log: {}, seen: {} });
  const netRef = useRef(network);
  netRef.current = network;
  const walletRef = useRef(wallet);
  walletRef.current = wallet;
  const walletNetRef = useRef(walletNetwork);
  walletNetRef.current = walletNetwork;
  const codeRef = useRef(code);
  codeRef.current = code;
  const extras = useRef(new Map<string, Extra>());
  const utxos = useRef(new Map<string, StreamUtxo>());
  const reading = useRef(0);

  const persist = useCallback(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(saved.current, replacer));
    } catch {
      // Storage can be blocked; the app still works for this visit.
    }
  }, []);

  /** Read the wallet again (balances, held NFTs, which testnet it is on). */
  const lastPrint = useRef<string | null>(null);
  const readWallet = useCallback(async (id: string) => {
    const read = await connectWallet(id);
    lastPrint.current = await read.fingerprint().catch(() => null);
    registerSelf(read.session.address);
    setWallet(read);
    const on = await detectWalletNetwork(read.utxoTxs, read.session.networkId);
    setWalletNetwork(on);
    return { read, on };
  }, []);

  /** Read the streams at the script on the selected network. */
  const refresh = useCallback(async () => {
    const n = netRef.current;
    const compiled = codeRef.current;
    if (!compiled) return;
    const run = ++reading.current;
    try {
      const lv = await live();
      const contract = lv.openContract(n, compiled);
      setScript({ hash: contract.policyId, address: contract.script.address });
      const [all, fees] = await Promise.all([contract.streams(), lv.feesCollected(n)]);
      if (run !== reading.current || n !== netRef.current) return;
      const w = walletRef.current;
      const me = w ? { address: w.session.address, keyHash: w.keyHash } : null;
      const log = saved.current.log[n] ?? {};
      const held = w ? lv.heldIds(contract.policyId, w.units) : new Set<string>();
      const teams = await teamsOf(n, me?.keyHash ?? null);
      if (run !== reading.current || n !== netRef.current) return;
      const mine = all.filter(
        (su) =>
          (me && !su.stream.senderIsScript && su.stream.senderKeyHash === me.keyHash) ||
          held.has(su.stream.nft) ||
          (su.stream.senderIsScript && teams.has(su.stream.senderKeyHash)),
      );

      // Per-stream reads (holder, history) only for the wallet's own streams, and only when the stream changed.
      await Promise.all(
        mine.map(async (su) => {
          const k = `${n}:${su.stream.nft}`;
          if (!lv.extraIsFresh(extras.current.get(k), su)) extras.current.set(k, await lv.readExtra(n, contract, su));
        }),
      );
      // Streams minted by the same transaction are one payroll batch.
      const createdIn = new Map<string, number>();
      for (const su of mine) {
        const first = extras.current.get(`${n}:${su.stream.nft}`)?.history[0]?.txHash;
        if (first) createdIn.set(first, (createdIn.get(first) ?? 0) + 1);
      }
      utxos.current = new Map(all.map((su) => [su.stream.nft, su]));
      const ui = mine.flatMap((su) => {
        const extra = extras.current.get(`${n}:${su.stream.nft}`);
        const first = extra?.history[0]?.txHash;
        const s = lv.toStream(su, {
          network: n,
          policyId: contract.policyId,
          teams,
          me,
          held: held.has(su.stream.nft),
          extra,
          log,
          batch: first && (createdIn.get(first) ?? 0) > 1 ? first : null,
        });
        return s ? [s] : [];
      });

      // A stream this wallet saw that is gone from the script closed on chain: keep it, burned, under Finished.
      let shown = ui;
      if (me) {
        const byNet = (saved.current.seen[n] ??= {});
        const before = byNet[me.keyHash] ?? [];
        const onChain = new Set(ui.map((s) => s.id));
        const closed = before.filter((s) => !onChain.has(s.id)).map((s) => ({ ...s, withdrawn: s.deposit, nft: { ...s.nft, burned: true } }));
        shown = [...ui, ...closed];
        byNet[me.keyHash] = shown;
        persist();
      }
      setStreams(shown);
      setProtocol({ streams: all.flatMap((su) => lv.toStream(su, { network: n, policyId: contract.policyId, me, log, batch: null, teams }) ?? []), fees });
      setChainError(null);
    } catch (e) {
      if (run === reading.current) setChainError(`Couldn't load streams from Cardano: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      if (run === reading.current) setReady(true);
    }
  }, [persist]);

  // Start: the saved network and wallet, the blueprint, the faucet's availability.
  useEffect(() => {
    const s = load();
    saved.current = s;
    setNetworkState(s.network);
    netRef.current = s.network;
    void fetchValidatorCode().then((c) => {
      setCode(c);
      if (c === null) {
        setScript(null);
        setReady(true);
      }
    });
    void fetch("/api/faucet", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { enabled: false }))
      .then(
        (b: { enabled?: boolean; amount?: number }) => {
          setFaucet(Boolean(b.enabled));
          if (typeof b.amount === "number") setFaucetAmount(b.amount);
        },
        () => setFaucet(false),
      );
    // A reload reconnects to the extension silently, if it still grants this site access.
    const id = s.walletId;
    if (id) void alreadyEnabled(id).then((ok) => (ok ? readWallet(id).catch(() => undefined) : undefined));
  }, [readWallet]);

  // Read the chain whenever the network, the blueprint or the wallet changes, then every 30 s.
  const walletKey = wallet ? `${wallet.session.address}:${wallet.units.length}` : "";
  useEffect(() => {
    if (!code) return;
    void refresh();
    const t = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [code, network, walletKey, refresh]);

  // The tip of the selected network, for the navbar.
  useEffect(() => {
    let on = true;
    setTip(undefined);
    const poll = () => chainTip(network).then((t) => on && setTip(t));
    void poll();
    const t = setInterval(poll, 20_000);
    return () => {
      on = false;
      clearInterval(t);
    };
  }, [network]);

  const setNetwork = useCallback(
    (n: Network) => {
      if (n === netRef.current) return;
      netRef.current = n;
      reading.current++;
      setNetworkState(n);
      setReady(false);
      setStreams([]);
      setProtocol(null);
      setChainError(null);
      setLastTx(null);
      saved.current.network = n;
      persist();
    },
    [persist],
  );

  /**
   * Follow the wallet. CIP-30 can't switch a wallet's network from the page and sends no event when the user switches
   * it in the extension, so look every few seconds and whenever the tab regains focus (the user is back from the
   * extension). When the wallet's network changed and the app offers it, the app switches to match.
   */
  const walletId = wallet?.session.id ?? null;
  useEffect(() => {
    if (!walletId) return;
    let stopped = false;
    let looking = false;
    const look = async () => {
      const w = walletRef.current;
      if (!w || looking || stopped || document.visibilityState === "hidden") return;
      looking = true;
      try {
        const print = await w.fingerprint().catch(() => null);
        // Same snapshot: nothing changed. A throw (null) means the extension dropped the session: read it again.
        if (print !== null && print === lastPrint.current) return;
        const before = walletNetRef.current;
        const { on } = await readWallet(walletId);
        if (stopped) return;
        if (on && on !== before && on !== netRef.current && ENABLED_NETWORKS.includes(on)) {
          setNetwork(on);
          setFollowed(on);
        }
      } catch {
        // Locked or revoked: the next look, or the next signature, says so.
      } finally {
        looking = false;
      }
    };
    const t = setInterval(() => void look(), 5_000);
    const onFocus = () => void look();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      stopped = true;
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [walletId, readWallet, setNetwork]);

  // The "switched to match your wallet" note clears itself, and as soon as the user picks another network.
  useEffect(() => {
    if (!followed) return;
    if (followed !== network) return setFollowed(null);
    const t = setTimeout(() => setFollowed(null), 6_000);
    return () => clearTimeout(t);
  }, [followed, network]);

  /**
   * Build, sign, submit and wait. `build` gets a contract with the wallet as signer. The ledger log records what each
   * stream's transaction was, since the chain alone can't name it.
   */
  const transact = useCallback(
    async (tag: string, label: string, build: (c: StreamContract) => Promise<BuiltTx>, entry?: (time: number) => ActionLog[string]) => {
      const w = walletRef.current;
      const n = netRef.current;
      const compiled = codeRef.current;
      if (!w) throw new Error("Connect a wallet to sign.");
      if (!compiled) throw new Error("The stream contract isn't built: blueprint/plutus.json is missing.");
      // CIP-30's network id first: a mainnet wallet can never sign for a testnet, nor the reverse.
      if (w.session.networkId !== NETWORKS[n].networkId)
        throw new Error(n === "mainnet" ? "Switch your wallet to Mainnet to sign here." : `Switch your wallet to ${NETWORKS[n].label} (it is on Mainnet).`);
      const wn = await detectWalletNetwork(w.utxoTxs, w.session.networkId);
      if (wn && wn !== n) throw new Error(`Your wallet is on ${NETWORKS[wn].label} but the app is on ${NETWORKS[n].label}. Switch one so they match.`);
      setBusy(tag);
      const lv = await live();
      try {
        const built = await build(lv.openContract(n, compiled, w.signer));
        await built.sign();
        await built.submit();
        const hash = built.txHash;
        if (entry) {
          (saved.current.log[n] ??= {})[hash] = entry(Date.now() / 1000);
          persist();
        }
        setLastTx({ hash, network: n, label, state: "pending" });
        const landed = await awaitTx(n, hash);
        setLastTx({ hash, network: n, label, state: landed ? "confirmed" : "timeout" });
        if (landed) {
          // The indexer serves the new UTxOs a moment after the block.
          await new Promise((r) => setTimeout(r, 3_000));
          await readWallet(w.session.id).catch(() => undefined);
          await refresh();
        }
        return hash;
      } catch (e) {
        throw new Error(lv.txError(e));
      } finally {
        setBusy(null);
      }
    },
    [persist, readWallet, refresh],
  );

  const pick = useCallback((ids: string[]) => {
    const list = ids.map((id) => utxos.current.get(id));
    if (list.some((x) => !x)) throw new Error("That stream just changed. Refresh the page and try again.");
    return list as StreamUtxo[];
  }, []);

  const value = useMemo<Store>(() => {
    const event = (kind: ActionLog[string]["kind"], note: string, amount: bigint | null = null, fee?: bigint) => (time: number): ActionLog[string] => ({ kind, note, amount, fee, time });
    const withdrawIds = async (tag: string, ids: string[]) => {
      const from = nowMs() - 60_000;
      // What accrued by the transaction's earliest moment: what the validator will pay.
      const due = ids.filter((id) => {
        const s = streams.find((x) => x.id === id);
        return s && withdrawable(s, from / 1000) > 0n;
      }).slice(0, 5);
      if (due.length === 0) throw new Error("Nothing to withdraw yet.");
      const gross = due.reduce((t, id) => t + withdrawable(streams.find((x) => x.id === id)!, from / 1000), 0n);
      await transact(tag, due.length > 1 ? `Withdraw from ${due.length} streams` : "Withdraw", (c) => c.withdraw(pick(due), from, nowMs() + 300_000), event("withdraw", due.length > 1 ? `Withdrawn with ${due.length - 1} other streams · 1% fee` : "Earnings paid out · 1% fee", due.length === 1 ? gross : null, due.length === 1 ? feeOn(gross) : undefined));
    };
    return {
      ready,
      network,
      setNetwork,
      tip,
      script,
      chainError,
      streams,
      protocol,
      me: wallet?.session.address ?? null,
      wallet: wallet ? (({ balances: _b, ...rest }) => rest)(wallet.session) : null,
      walletNetwork,
      followed,
      connecting,
      walletError,
      balances: wallet?.session.balances ?? ZERO,
      walletOpen,
      openWallet: () => {
        setWalletError(null);
        setWalletOpen(true);
      },
      closeWallet: () => setWalletOpen(false),
      connect: async (id) => {
        setConnecting(id);
        setWalletError(null);
        try {
          const { on } = await readWallet(id);
          saved.current.walletId = id;
          persist();
          // Follow the wallet: if it is on the other testnet, switch the app to it.
          if (on && on !== netRef.current) setNetwork(on);
          setWalletOpen(false);
        } catch (e) {
          setWalletError(e instanceof Error ? e.message : String(e));
        } finally {
          setConnecting(null);
        }
      },
      disconnect: () => {
        // Log out means nothing of this wallet stays on screen: its streams, its teams' streams, and the Teams
        // sign-in (a cookie that would otherwise keep every team and proposal readable in this browser).
        reading.current++;
        setStreams([]);
        extras.current.clear();
        utxos.current = new Map();
        setLastTx(null);
        void signOutOfTeams().catch(() => undefined);
        registerSelf(null);
        setWallet(null);
        setWalletNetwork(null);
        setWalletOpen(false);
        saved.current.walletId = null;
        persist();
      },
      refreshBalances: async () => {
        if (!wallet) return;
        try {
          await readWallet(wallet.session.id);
        } catch (e) {
          setWalletError(e instanceof Error ? e.message : String(e));
        }
      },
      refresh,
      busy,
      lastTx,
      withdraw: (id) => withdrawIds(id, [id]),
      withdrawAll: (ids) => withdrawIds("all", ids),
      cancel: async (idOrIds) => {
        const ids = Array.isArray(idOrIds) ? idOrIds : [idOrIds];
        const t = nowMs();
        await transact(
          ids.length > 1 ? "admin" : ids[0]!,
          ids.length > 1 ? `Cancel ${ids.length} streams` : "Cancel",
          (c) => c.cancel(pick(ids), t - 60_000, t + 120_000),
          event("cancel", "Stopped by the sender · unpaid part refunded, earned part still withdrawable"),
        );
      },
      pause: async (ids) => {
        const t = nowMs();
        await transact("admin", ids.length > 1 ? `Pause ${ids.length} streams` : "Pause", (c) => c.pause(pick(ids), t - 60_000, t + 120_000), event("pause", "Payments on hold"));
      },
      resume: async (ids) => {
        const t = nowMs();
        await transact("admin", ids.length > 1 ? `Resume ${ids.length} streams` : "Resume", (c) => c.resume(pick(ids), t - 60_000, t + 120_000), event("resume", "Payments restart · end date pushed back by the pause"));
      },
      create: async (items, batch) => {
        const w = walletRef.current;
        if (!w) throw new Error("Connect a wallet to sign.");
        const lv = await live();
        const n = netRef.current;
        let ids: string[] = [];
        await transact(batch ? "batch" : "create", items.length > 1 ? `Create ${items.length} streams` : "Create stream", async (c) => {
          const made = await c.create(
            items.map((it) => ({
              label: it.name.slice(0, 60),
              recipient: it.recipient,
              senderKeyHash: w.keyHash,
              tokenPolicy: lv.tokenUnit(it.token, n).policy,
              tokenName: lv.tokenUnit(it.token, n).name,
              amount: it.deposit,
              startTime: BigInt(it.start) * 1000n,
              cliffTime: BigInt(it.cliff) * 1000n,
              endTime: BigInt(it.end) * 1000n,
            })),
          );
          ids = made.ids;
          return made.built;
        }, event("created", items.length > 1 ? `Created in a payroll of ${items.length} · Stream NFTs created` : "Deposit locked · Stream NFT created"));
        return ids;
      },
      createSplit: async (split) => {
        const w = walletRef.current;
        if (!w) throw new Error("Connect a wallet to sign.");
        const lv = await live();
        const n = netRef.current;
        let ids: string[] = [];
        await transact("create", `Create a ${split.recipients.length}-way split`, async (c) => {
          const made = await c.createSplit({
            senderKeyHash: w.keyHash,
            tokenPolicy: lv.tokenUnit(split.token, n).policy,
            tokenName: lv.tokenUnit(split.token, n).name,
            total: split.total,
            startTime: BigInt(split.start) * 1000n,
            cliffTime: BigInt(split.cliff) * 1000n,
            endTime: BigInt(split.end) * 1000n,
            recipients: split.recipients.map((r) => ({
              recipient: r.address,
              shareBps: r.shareBps,
              label: `${split.name} · ${r.shareBps / 100}%`.slice(0, 60),
            })),
          });
          ids = made.ids;
          return made.built;
        }, event("created", `Split ${split.recipients.length} ways · a Stream NFT for each recipient`));
        return ids;
      },
      walletTools: () => {
        const w = wallet;
        if (!w) return null;
        const n = network;
        return {
          network: n,
          address: w.session.address,
          keyHash: w.keyHash,
          signData: (message) => w.signData(message),
          signTx: (tx) => {
            if (!w.signer.signTx) throw new Error("This wallet can't sign transactions.");
            return w.signer.signTx(tx, true);
          },
          utxos: () => w.utxos(),
          contract: async () => {
            const compiled = codeRef.current;
            if (!compiled) throw new Error("The stream contract isn't built: blueprint/plutus.json is missing.");
            if (w.session.networkId !== NETWORKS[n].networkId) throw new Error(`Switch your wallet to ${NETWORKS[n].label} to act here.`);
            return (await live()).openContract(n, compiled, w.signer);
          },
        };
      },
      // The faucet hands out test tokens: never on mainnet.
      faucet: faucet && network !== "mainnet",
      faucetAmount,
      requestTokens: async () => {
        if (!wallet) throw new Error("Connect a wallet first.");
        const n = netRef.current;
        if (n === "mainnet") throw new Error("Test dollars are only on the test networks.");
        setBusy("faucet");
        try {
          const res = await fetch("/api/faucet", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ network: n, address: wallet.session.address }),
          });
          const body = (await res.json()) as { txHash?: string; error?: string };
          if (!res.ok || !body.txHash) throw new Error(body.error ?? "Couldn't get test dollars right now. Try again in a minute.");
          setLastTx({ hash: body.txHash, network: n, label: "Test dollars", state: "pending" });
          const landed = await awaitTx(n, body.txHash);
          setLastTx({ hash: body.txHash, network: n, label: "Test dollars", state: landed ? "confirmed" : "timeout" });
          if (landed) await readWallet(wallet.session.id).catch(() => undefined);
        } finally {
          setBusy(null);
        }
      },
    };
  }, [ready, network, setNetwork, tip, script, chainError, streams, protocol, wallet, walletNetwork, followed, connecting, walletError, walletOpen, refresh, busy, lastTx, transact, pick, readWallet, persist, faucet, faucetAmount]);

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
