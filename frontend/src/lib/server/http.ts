import "server-only";
import { headers } from "next/headers";
import { OrgError } from "@/lib/org";
import { ProfileError } from "@/lib/teamProfile";
import { isDnsFailure, isUnreachable, NoDb } from "./db";
import { provenKeys, type ProvenKey } from "./session";

/** A refusal with an HTTP status, raised inside a handler and answered as `{ error }`. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Runs a route handler: known errors become their status, anything else a 500 without internals. */
export async function handle(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
    if (e instanceof NoDb) return Response.json({ error: e.message }, { status: 503 });
    if (e instanceof ProfileError) return Response.json({ error: e.message }, { status: 400 });
    if (e instanceof OrgError) return Response.json({ error: e.message, code: e.code }, { status: 400 });
    if (isUnreachable(e)) {
      console.error("[orgs] database unreachable:", e instanceof Error ? e.message : e);
      const error = isDnsFailure(e)
        ? "The teams database's address can't be looked up (DNS). If a VPN was just turned on or off, restart the server."
        : "The teams database can't be reached right now. If it is MongoDB Atlas, add this server's IP under Network Access.";
      return Response.json({ error }, { status: 503 });
    }
    console.error("[orgs]", e);
    return Response.json({ error: "Something went wrong on the server." }, { status: 500 });
  }
}

export async function body<T>(req: Request): Promise<Partial<T>> {
  return ((await req.json().catch(() => ({}))) ?? {}) as Partial<T>;
}

/** The proven keys of this browser, or 401. */
/** The header naming which of the session's keys is acting: the connected wallet's. */
export const ACTING_KEY_HEADER = "x-team-key";

/**
 * The keys this browser has proven, the acting one first. A browser that signed in with several wallets (or several
 * accounts of one) holds them all; whoever acts is the wallet connected now, which the app names in a header. A key
 * the session hasn't proven is ignored, so the header can only choose among the session's own keys.
 */
export async function signedIn(): Promise<ProvenKey[]> {
  const keys = await provenKeys();
  if (keys.length === 0) throw new HttpError(401, "Sign in with an admin wallet first.");
  const acting = (await headers()).get(ACTING_KEY_HEADER);
  const i = acting ? keys.findIndex((k) => k.keyHash === acting) : -1;
  return i > 0 ? [keys[i]!, ...keys.slice(0, i), ...keys.slice(i + 1)] : keys;
}

export const str = (v: unknown, what: string): string => {
  if (typeof v !== "string" || !v.trim()) throw new HttpError(400, `Missing ${what}.`);
  return v.trim();
};
