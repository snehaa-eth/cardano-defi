import { readFile } from "node:fs/promises";
import path from "node:path";
import { cache } from "react";
import { STREAM_PARAMS, treasuryOf } from "@/lib/chain";
import { DEFAULT_NETWORK, NETWORK_IDS, type Network } from "@/lib/networks";
import { providerBase } from "@/lib/provider.server";
import { loadPublicStream, type ChainFetch, type PublicResult } from "./streamData";

/**
 * Server only: the public stream page's first read, for its HTML, its <title> and its share image. The same pure
 * loader the page then polls with in the browser (through /api/chain), here pointed at the provider directly, the way
 * /api/chain itself reaches it, so the key stays on the server.
 */

export interface StreamScriptInfo {
  /** The stream script's hash: the policy id of every stream NFT. */
  hash: string;
  address: string;
}

let script: Promise<StreamScriptInfo | null> | null = null;

/**
 * The stream validator with its deployment parameters applied (the same as lib/contract's streamScript): read once
 * from blueprint/plutus.json. Null when the blueprint is missing (AGENTS.md, Golden rule 2); then it tries again.
 */
export function streamScriptInfo(): Promise<StreamScriptInfo | null> {
  script ??= (async () => {
    try {
      const file = path.resolve(process.cwd(), "..", "blueprint", "plutus.json");
      const bp = JSON.parse(await readFile(file, "utf8")) as { validators?: { title: string; compiledCode?: string }[] };
      const code = bp.validators?.find((v) => v.title === "stream.spend" || v.title.endsWith(".stream.spend"))?.compiledCode;
      if (!code) return null;
      const m = await import("@meshsdk/core");
      const t = m.deserializeAddress(treasuryOf("preview"));
      const applied = m.applyParamsToScript(code, [m.pubKeyAddress(t.pubKeyHash, t.stakeCredentialHash || undefined), m.integer(STREAM_PARAMS.feeBps)], "JSON");
      return {
        hash: m.resolveScriptHash(applied, "V3"),
        address: m.serializePlutusScript({ code: applied, version: "V3" }, undefined, 0).address,
      };
    } catch {
      return null;
    }
  })().then((r) => {
    if (r === null) script = null;
    return r;
  });
  return script;
}

const serverFetch =
  (network: Network): ChainFetch =>
  async (p) => {
    const base = providerBase(network);
    if (!base) throw new Error(`no chain provider is configured for ${network}`);
    const res = await fetch(`${base}/${p}`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
    return { status: res.status, body: await res.json().catch(() => null) };
  };

export interface Resolved {
  /** The network the page shows: the one asked for, else where the stream was found, else the default. */
  network: Network;
  result: PublicResult;
  script: StreamScriptInfo | null;
  /** Not on `network`, but found on this one. */
  elsewhere: Network | null;
}

/**
 * Stream `id` on `requested`, or, with no network in the link, on the default network and then the other one.
 * Wrapped in React's cache so the page, its metadata and its image read the chain once per request.
 */
export const resolvePublicStream = cache(async (id: string, requested: Network | null): Promise<Resolved> => {
  const first = requested ?? DEFAULT_NETWORK;
  const sc = await streamScriptInfo();
  if (!sc) return { network: first, script: null, elsewhere: null, result: { kind: "error", message: "The stream contract isn't built on this server (blueprint/plutus.json is missing)." } };
  const load = (n: Network) => loadPublicStream(serverFetch(n), { network: n, policyId: sc.hash, id, treasury: treasuryOf(n), scriptAddress: n === "mainnet" ? undefined : sc.address });

  const result = await load(first);
  if (result.kind !== "missing") return { network: first, script: sc, elsewhere: null, result };
  const other = NETWORK_IDS.find((n) => n !== first)!;
  const there = await load(other);
  if (there.kind !== "found") return { network: first, script: sc, elsewhere: null, result };
  // No network in the link: show it where it lives. A link that named the wrong network says so instead.
  return requested ? { network: first, script: sc, elsewhere: other, result } : { network: other, script: sc, elsewhere: null, result: there };
});
