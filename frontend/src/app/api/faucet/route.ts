import { limited } from "@/lib/rateLimit.server";
import type { NextRequest } from "next/server";
import { TEST_TOKEN_POLICY } from "@/lib/chain";
import { FAUCET_TOKENS, TOKEN_INFO } from "@/lib/tokens";
import { isNetwork, type Network } from "@/lib/networks";
import { providerBase } from "@/lib/provider.server";

/**
 * Test tokens for the connected wallet: mints 500 of every test stablecoin in lib/tokens (tUSDM, tUSDCx, tDJED,
 * tiUSD) to it in one transaction, under the pinned test policy, the
 * one-signature native script of the deploy wallet. Off unless FAUCET_MNEMONIC (that wallet's seed, the off-chain
 * MNEMONIC) is set in frontend/.env.local; it stays on the server. One request per address and network every 10 min.
 * Requests are sent one at a time, so two at once never spend the same faucet UTxO.
 */

/** Per claim, in base units (6 decimals). */
const FAUCET_AMOUNT = 500n * 1_000_000n;
const AMOUNT = FAUCET_AMOUNT;
const EVERY_MS = 10 * 60_000;
const last = new Map<string, number>();

const words = () => (process.env.FAUCET_MNEMONIC ?? "").trim().split(/\s+/).filter(Boolean);

/** One faucet transaction at a time: each waits for the previous one to be submitted. */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => undefined);
  return run;
}

/**
 * Settles when the last faucet transaction shows up at the provider. The next claim waits for it: built any
 * earlier, the provider still lists the UTxO the last one spent, and the ledger refuses the second.
 */
let settled: Promise<unknown> = Promise.resolve();
async function landed(provider: { fetchUTxOs(hash: string): Promise<unknown[]> }, txHash: string): Promise<void> {
  const until = Date.now() + 120_000;
  while (Date.now() < until) {
    try {
      if ((await provider.fetchUTxOs(txHash)).length > 0) return;
    } catch {
      // not indexed yet
    }
    await new Promise((r) => setTimeout(r, 3_000));
  }
}

export function GET() {
  return Response.json({
    enabled: words().length >= 12,
    amount: Number(FAUCET_AMOUNT / 1_000_000n),
    tokens: FAUCET_TOKENS.map((t) => TOKEN_INFO[t].testName),
  });
}

export async function POST(req: NextRequest) {
  const slow = limited(req, "faucet", 5, 60000);
  if (slow) return slow;
  const mnemonic = words();
  if (mnemonic.length < 12) return Response.json({ error: "The faucet is off: no FAUCET_MNEMONIC on the server." }, { status: 503 });

  const body = (await req.json().catch(() => ({}))) as { network?: unknown; address?: unknown };
  if (!isNetwork(body.network)) return Response.json({ error: "Unknown network." }, { status: 400 });
  const network: Network = body.network;
  if (network === "mainnet") return Response.json({ error: "There is no faucet on mainnet." }, { status: 400 });
  const address = typeof body.address === "string" ? body.address.trim() : "";
  if (!/^addr_test1[0-9a-z]{50,}$/.test(address)) return Response.json({ error: "Not a testnet address." }, { status: 400 });

  const key = `${network}:${address}`;
  const wait = (last.get(key) ?? 0) + EVERY_MS - Date.now();
  if (wait > 0) return Response.json({ error: `Already sent. Try again in ${Math.ceil(wait / 60_000)} min.` }, { status: 429 });

  const base = providerBase(network);
  if (!base) return Response.json({ error: `No chain provider configured for ${network}.` }, { status: 503 });

  // Claim the slot before waiting in the queue, so repeated clicks don't line up twice.
  last.set(key, Date.now());
  return serial(() => send(network, address, key, mnemonic, base));
}

async function send(network: Network, address: string, key: string, mnemonic: string[], base: string): Promise<Response> {
  try {
    const { BlockfrostProvider, deserializeAddress, MeshWallet, mint, output, resolveNativeScriptHash, stringToHex, TxBuilder } = await import("@meshsdk/core");
    await settled;
    const provider = new BlockfrostProvider(base);
    const wallet = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { type: "mnemonic", words: mnemonic } });
    await wallet.init();
    const keyHash = deserializeAddress(await wallet.getChangeAddress()).pubKeyHash;
    const script = { type: "sig" as const, keyHash };
    if (resolveNativeScriptHash(script) !== TEST_TOKEN_POLICY) {
      return Response.json({ error: "FAUCET_MNEMONIC is not the key of the test-token policy." }, { status: 503 });
    }
    const assets = Object.fromEntries(FAUCET_TOKENS.map((t) => [stringToHex(TOKEN_INFO[t].testName), AMOUNT]));
    const value = Object.fromEntries(Object.entries(assets).map(([name, q]) => [TEST_TOKEN_POLICY + name, q]));
    const builder = new TxBuilder({ network, provider });
    const built = await builder.build([mint.native({ script, assets }), output({ address, value })], { payer: wallet });
    await built.sign();
    await built.submit();
    settled = landed(provider, built.txHash);
    return Response.json({ txHash: built.txHash });
  } catch (e) {
    last.delete(key); // a failed claim doesn't use up the wait
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ error: `The faucet couldn't send: ${msg.slice(0, 300)}` }, { status: 502 });
  }
}
