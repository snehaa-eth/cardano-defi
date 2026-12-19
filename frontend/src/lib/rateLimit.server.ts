import "server-only";

/**
 * A small per-IP limit for endpoints anyone can call that cost something (AI calls, sign-in requests, the faucet). In
 * memory: each server instance counts on its own, so it slows a flood rather than stopping a determined one.
 */
const hits = new Map<string, number[]>();

/** The caller's IP, as the hosting proxy reports it. */
export function ipOf(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
}

/** Null when allowed; otherwise a 429 to return. */
export function limited(req: Request, bucket: string, max: number, windowMs: number): Response | null {
  const key = `${bucket}:${ipOf(req)}`;
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    return Response.json({ error: "Too many requests. Wait a minute and try again." }, { status: 429, headers: { "retry-after": String(Math.ceil(windowMs / 1000)) } });
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 10_000) for (const [k, v] of hits) if (v.every((t) => now - t >= windowMs)) hits.delete(k);
  return null;
}
