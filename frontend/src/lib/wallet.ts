"use client";

import type { TxWallet, UTxO } from "@meshsdk/core";
import { tokenOf, zeroBalances } from "./tokens";
import type { Token } from "./stream";

/**
 * CIP-30 browser wallets through MeshJS (`BrowserWallet`, https://meshjs.dev/apis/wallets/browserwallet).
 * MeshJS is imported on demand, in the browser only: it reads `window.cardano` and is heavy, so the server render and
 * the first paint never load it.
 */

export interface DetectedWallet {
  /** The key under `window.cardano` (`eternl`, `lace`, …); what `enable` takes. */
  id: string;
  name: string;
  /** A data URI from the extension. */
  icon: string;
}

export interface WalletSession {
  id: string;
  name: string;
  icon: string;
  /** bech32 change address. */
  address: string;
  /** 0 = a testnet (Preprod / Preview), 1 = mainnet. */
  networkId: number;
  /** Raw units: lovelace for ADA, base units for the stablecoins. */
  balances: Record<Token, bigint>;
}

/** A connected wallet's live state: what the session shows, plus what signing and network checks need. */
export interface WalletRead {
  session: WalletSession;
  /** Payment key hash of the change address: the sender key of the streams this wallet creates. */
  keyHash: string;
  /** Every asset unit the wallet holds (policy id + asset name), to find the stream NFTs it holds. */
  units: string[];
  /** The transactions that made a few of its UTxOs: which testnet it is on. */
  utxoTxs: string[];
  /** The extension's CIP-30 API, as the transaction builder takes a signer. */
  signer: TxWallet;
  /**
   * A cheap snapshot of what the wallet is on (network id, change address, UTxOs), straight from CIP-30. It changes
   * when the user switches network or account in the extension; it throws when the extension revoked this session.
   */
  fingerprint: () => Promise<string>;
  /** CIP-30 signData with the change address: how an org admin proves their key to the app (lib/server/session.ts). */
  signData: (message: string) => Promise<{ signature: string; key: string }>;
  /** The wallet's UTxOs, read now (an org proposer's collateral comes from them). */
  utxos: () => Promise<UTxO[]>;
}

/** The wallets the product names, in this order, whether installed or not; `ids` are their `window.cardano` keys. */
export const KNOWN_WALLETS = [
  { name: "Eternl", ids: ["eternl"], url: "https://eternl.io" },
  { name: "Lace", ids: ["lace"], url: "https://www.lace.io" },
  { name: "Nami", ids: ["nami"], url: "https://www.namiwallet.io" },
  { name: "Flint", ids: ["flint"], url: "https://flint-wallet.com" },
  { name: "Typhon", ids: ["typhoncip30", "typhon"], url: "https://typhonwallet.io" },
] as const;

const mesh = () => import("@meshsdk/core");

/** Extensions in this browser that speak CIP-30. Empty on the server or when none is installed. */
export async function detectWallets(): Promise<DetectedWallet[]> {
  if (typeof window === "undefined" || !("cardano" in window)) return [];
  const { BrowserWallet } = await mesh();
  const found = await BrowserWallet.getAvailableWallets();
  return found.map((w) => ({ id: w.id, name: w.name, icon: w.icon }));
}

/** Has this site already been granted access by the extension? Lets a reload reconnect without a prompt. */
export async function alreadyEnabled(id: string, waitMs = 3000): Promise<boolean> {
  // Extensions inject window.cardano a moment after the page starts (Brave especially): on a reload, asking at once
  // finds no wallet and the user looks disconnected. Wait briefly for this wallet to appear before giving up.
  type Ext = { isEnabled?: () => Promise<boolean> };
  const find = () => (window as unknown as { cardano?: Record<string, Ext> }).cardano?.[id];
  const until = Date.now() + waitMs;
  let ext = find();
  while (!ext && Date.now() < until) {
    await new Promise((r) => setTimeout(r, 150));
    ext = find();
  }
  try {
    return Boolean(await ext?.isEnabled?.());
  } catch {
    return false;
  }
}

// Balances by token. Only the exact units of ./tokens count: a look-alike asset name under someone else's policy is
// not shown as a stablecoin balance.
function balancesFrom(assets: { unit: string; quantity: string }[]): Record<Token, bigint> {
  const out = zeroBalances();
  for (const a of assets) {
    const t = a.unit === "lovelace" ? "ADA" : tokenOf(a.unit.slice(0, 56), a.unit.slice(56));
    if (t) out[t] += BigInt(a.quantity);
  }
  return out;
}

/**
 * A CIP-30 enable failure, in words. MeshJS wraps the extension's APIError ({ code, info }) in its message; the codes
 * are CIP-30's: -1 invalid request, -2 internal error, -3 refused, -4 account changed.
 */
export function enableError(e: unknown, wallet: string): string {
  const msg = e instanceof Error ? e.message : typeof e === "object" && e !== null ? JSON.stringify(e) : String(e);
  let code: number | undefined;
  let info = msg;
  const json = msg.match(/\{.*\}/s)?.[0];
  if (json) {
    try {
      const err = JSON.parse(json) as { code?: number; info?: string };
      code = err.code;
      info = err.info ?? msg;
    } catch {
      // Not JSON: keep the raw message.
    }
  }
  if (/no (cardano )?wallet|create or restore|no account|not (yet )?(created|set ?up)|onboard/i.test(info))
    return `${wallet} is installed but has no wallet yet. Open ${wallet}, create or restore a wallet, then connect again.`;
  if (code === -3 || /declin|reject|refus|cancel|denied/i.test(info)) return `The connection was declined in ${wallet}. Try again and approve it there.`;
  if (/lock/i.test(info)) return `${wallet} is locked. Unlock it, then connect again.`;
  if (code === -4 || /account/i.test(info)) return `${wallet} switched accounts. Connect again.`;
  return `Couldn't connect to ${wallet}: ${info}`;
}

/** "Eternl", not "eternl": the product's own spelling for the named wallets, else what the extension reports. */
async function displayName(id: string): Promise<string> {
  const named = KNOWN_WALLETS.find((k) => (k.ids as readonly string[]).includes(id));
  if (named) return named.name;
  const { BrowserWallet } = await mesh();
  return (await BrowserWallet.getAvailableWallets().catch(() => [])).find((w) => w.id === id)?.name ?? id;
}

/** Ask the extension for access (it prompts the first time), then read the account. Throws a readable message. */
export async function connectWallet(id: string): Promise<WalletRead> {
  const { BrowserWallet, deserializeAddress } = await mesh();
  let wallet;
  try {
    wallet = await BrowserWallet.enable(id);
  } catch (e) {
    throw new Error(enableError(e, await displayName(id)));
  }
  const [address, networkId, balance, utxos] = await Promise.all([
    wallet.getChangeAddress(),
    wallet.getNetworkId(),
    wallet.getBalance(),
    wallet.getUtxos().catch(() => []),
  ]);
  const known = (await BrowserWallet.getAvailableWallets()).find((w) => w.id === id);
  return {
    session: { id, name: await displayName(id), icon: known?.icon ?? "", address, networkId, balances: balancesFrom(balance) },
    keyHash: deserializeAddress(address).pubKeyHash,
    units: balance.map((a) => a.unit),
    utxoTxs: [...new Set(utxos.map((u) => u.input.txHash))].slice(0, 3),
    signer: wallet.walletInstance as unknown as TxWallet,
    fingerprint: () => fingerprintOf(wallet.walletInstance),
    signData: (message: string) => wallet.signData(message, address),
    utxos: () => wallet.getUtxos(),
  };
}

interface Cip30Probe {
  getNetworkId(): Promise<number>;
  getChangeAddress(): Promise<string>;
  getUtxos(): Promise<string[] | undefined>;
}

/**
 * CIP-30 gives a dApp no way to switch the wallet's network, nor an event when the user does it. So the app looks:
 * Preview and Preprod share network id 0 and the same addresses, so the UTxOs are what tell them apart.
 */
async function fingerprintOf(api: Cip30Probe): Promise<string> {
  const [id, change, utxos] = await Promise.all([api.getNetworkId(), api.getChangeAddress(), api.getUtxos().catch(() => [])]);
  return `${id}|${change}|${(utxos ?? []).slice(0, 8).join(",")}`;
}

/** Where each wallet keeps its network setting, for the "switch your wallet" prompt. */
export function switchSteps(walletName: string, target: string): string {
  switch (walletName) {
    case "Eternl":
      return `In Eternl, open Settings → Network and pick ${target}.`;
    case "Lace":
      return `In Lace, open the menu (your avatar) → Network and pick ${target}.`;
    case "Typhon":
      return `In Typhon, open Settings → Network and pick ${target}.`;
    case "Nami":
      return `In Nami, open Settings → Network and pick ${target}.`;
    default:
      return `Open ${walletName}'s settings and switch its network to ${target}.`;
  }
}
