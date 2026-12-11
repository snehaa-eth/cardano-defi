"use client";

import type { TxWallet } from "@meshsdk/core";
import { TEST_TOKEN_POLICY } from "./chain";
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
export async function alreadyEnabled(id: string): Promise<boolean> {
  try {
    const ext = (window as unknown as { cardano?: Record<string, { isEnabled?: () => Promise<boolean> }> }).cardano?.[id];
    return Boolean(await ext?.isEnabled?.());
  } catch {
    return false;
  }
}

// Stablecoin asset names. The test names (tUSDM, tUSDCx) count only under the pinned test-token policy, so a look-alike
// token minted by anyone else is not shown as a balance.
const NAMES: Record<Exclude<Token, "ADA">, string[]> = {
  USDM: ["USDM"],
  USDCx: ["USDCx", "USDC"],
};
const TEST_NAMES: Record<Exclude<Token, "ADA">, string> = { USDM: "tUSDM", USDCx: "tUSDCx" };
const hexOf = (s: string) => Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, "0")).join("");

function balancesFrom(assets: { unit: string; quantity: string }[]): Record<Token, bigint> {
  const out: Record<Token, bigint> = { USDM: 0n, USDCx: 0n, ADA: 0n };
  for (const a of assets) {
    if (a.unit === "lovelace") {
      out.ADA += BigInt(a.quantity);
      continue;
    }
    const policy = a.unit.slice(0, 56).toLowerCase();
    const name = a.unit.slice(56).toLowerCase();
    for (const t of ["USDM", "USDCx"] as const) {
      const isTest = policy === TEST_TOKEN_POLICY && hexOf(TEST_NAMES[t]) === name;
      if (isTest || NAMES[t].some((n) => hexOf(n).toLowerCase() === name)) out[t] += BigInt(a.quantity);
    }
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
    return `${wallet} is installed but has no wallet yet. Open ${wallet}, create or restore a testnet wallet, then connect again.`;
  if (code === -3 || /declin|reject|refus|cancel|denied/i.test(info)) return `${wallet} declined the connection.`;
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
  if (networkId !== 0) throw new Error("This wallet is on mainnet. Switch it to Preview or Preprod and connect again.");
  const known = (await BrowserWallet.getAvailableWallets()).find((w) => w.id === id);
  return {
    session: { id, name: await displayName(id), icon: known?.icon ?? "", address, networkId, balances: balancesFrom(balance) },
    keyHash: deserializeAddress(address).pubKeyHash,
    units: balance.map((a) => a.unit),
    utxoTxs: [...new Set(utxos.map((u) => u.input.txHash))].slice(0, 3),
    signer: wallet.walletInstance as unknown as TxWallet,
  };
}
