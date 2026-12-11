import type { NextRequest } from "next/server";
import { TEST_TOKEN_POLICY } from "@/lib/chain";
import { isNetwork, type Network } from "@/lib/networks";
import { providerBase } from "@/lib/provider.server";

/**
 * Test tokens for the connected wallet: mints 1,000 tUSDM and 1,000 tUSDCx to it under the pinned test policy, the
 * one-signature native script of the deploy wallet. Off unless FAUCET_MNEMONIC (that wallet's seed, the off-chain
 * MNEMONIC) is set in frontend/.env.local; it stays on the server. One request per address and network every 10 min.
 */

const AMOUNT = 1_000n * 1_000_000n;
const EVERY_MS = 10 * 60_000;
const last = new Map<string, number>();

const words = () => (process.env.FAUCET_MNEMONIC ?? "").trim().split(/\s+/).filter(Boolean);

export function GET() {
  return Response.json({ enabled: words().length >= 12 });
}

export async function POST(req: NextRequest) {
  const mnemonic = words();
  if (mnemonic.length < 12) return Response.json({ error: "The faucet is off: no FAUCET_MNEMONIC on the server." }, { status: 503 });

  const body = (await req.json().catch(() => ({}))) as { network?: unknown; address?: unknown };
  if (!isNetwork(body.network)) return Response.json({ error: "Unknown network." }, { status: 400 });
  const network: Network = body.network;
  const address = typeof body.address === "string" ? body.address.trim() : "";
  if (!/^addr_test1[0-9a-z]{50,}$/.test(address)) return Response.json({ error: "Not a testnet address." }, { status: 400 });

  const key = `${network}:${address}`;
  const wait = (last.get(key) ?? 0) + EVERY_MS - Date.now();
  if (wait > 0) return Response.json({ error: `Already sent. Try again in ${Math.ceil(wait / 60_000)} min.` }, { status: 429 });

  const base = providerBase(network);
  if (!base) return Response.json({ error: `No chain provider configured for ${network}.` }, { status: 503 });

  try {
    const { BlockfrostProvider, deserializeAddress, MeshWallet, mint, output, resolveNativeScriptHash, stringToHex, TxBuilder } = await import("@meshsdk/core");
    const provider = new BlockfrostProvider(base);
    const wallet = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { type: "mnemonic", words: mnemonic } });
    await wallet.init();
    const keyHash = deserializeAddress(await wallet.getChangeAddress()).pubKeyHash;
    const script = { type: "sig" as const, keyHash };
    if (resolveNativeScriptHash(script) !== TEST_TOKEN_POLICY) {
      return Response.json({ error: "FAUCET_MNEMONIC is not the key of the test-token policy." }, { status: 503 });
    }
    const assets = { [stringToHex("tUSDM")]: AMOUNT, [stringToHex("tUSDCx")]: AMOUNT };
    const value = Object.fromEntries(Object.entries(assets).map(([name, q]) => [TEST_TOKEN_POLICY + name, q]));
    const builder = new TxBuilder({ network, provider });
    const built = await builder.build([mint.native({ script, assets }), output({ address, value })], { payer: wallet });
    await built.sign();
    await built.submit();
    last.set(key, Date.now());
    return Response.json({ txHash: built.txHash });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ error: `The faucet couldn't send: ${msg.slice(0, 300)}` }, { status: 502 });
  }
}
