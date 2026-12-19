import type { NextRequest } from "next/server";
import { isNetwork } from "@/lib/networks";
import { providerBase } from "@/lib/provider.server";

/**
 * The browser's way to the chain: /api/chain/<preview|preprod>/<blockfrost path>, proxied to Demeter's
 * Blockfrost-compatible API for that network. The API key is added here, on the server, so it never reaches the page.
 *
 * Mesh's BlockfrostProvider in the browser is pointed at /api/chain/<network>, so the paths it reads (UTxOs, protocol
 * parameters, transactions, assets) are allowed as GETs; the only writes are submitting and evaluating a transaction.
 */

const GETS = [
  /^blocks\/latest$/,
  /^epochs\/latest(\/parameters)?$/,
  /^epochs\/\d+\/parameters$/,
  /^addresses\/[a-z0-9_]+(\/utxos(\/[0-9a-f]+)?|\/transactions)?$/,
  /^accounts\/stake(_test)?1[a-z0-9]+$/,
  /^txs\/[0-9a-f]{64}(\/utxos|\/cbor)?$/,
  /^assets\/[0-9a-f]{56,120}(\/addresses|\/transactions)?$/,
  /^scripts\/[0-9a-f]{56}(\/cbor|\/json)?$/,
];
const POSTS = [/^tx\/submit$/, /^utils\/txs\/evaluate(\/utxos)?$/];

type Ctx = { params: Promise<{ path: string[] }> };

async function route(req: NextRequest, ctx: Ctx, allowed: RegExp[]) {
  const [network, ...rest] = (await ctx.params).path;
  if (!isNetwork(network)) return Response.json({ error: "Unknown network: use preview, preprod or (when enabled) mainnet." }, { status: 404 });
  const sub = rest.join("/");
  if (!allowed.some((r) => r.test(sub))) return Response.json({ error: "Not an allowed chain path." }, { status: 404 });

  const base = providerBase(network);
  if (!base) return Response.json({ error: `No chain provider configured for ${network} (DEMETER_API_KEY).` }, { status: 503 });

  const init: RequestInit = { method: req.method, cache: "no-store", signal: AbortSignal.timeout(20_000) };
  if (req.method === "POST") {
    init.body = await req.arrayBuffer();
    init.headers = { "content-type": req.headers.get("content-type") ?? "application/json" };
  }
  try {
    const res = await fetch(`${base}/${sub}${req.nextUrl.search}`, init);
    const body = await res.text();
    return new Response(body, { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "application/json" } });
  } catch {
    return Response.json({ error: "The chain provider didn't answer." }, { status: 502 });
  }
}

export const GET = (req: NextRequest, ctx: Ctx) => route(req, ctx, GETS);
export const POST = (req: NextRequest, ctx: Ctx) => route(req, ctx, POSTS);
