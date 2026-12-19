import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { checkSignature, deserializeAddress } from "@meshsdk/core";
import { Ed25519PublicKey, Ed25519PublicKeyHex, getPublicKeyFromCoseKey } from "@meshsdk/core-cst";
import { cookies } from "next/headers";
import { db } from "./db";

/**
 * Wallet sessions: which payment keys this browser has proven it holds. The pattern is MeshJS/multisig's
 * (docs/multisig-reference-notes.md §5): the server issues a one-time nonce for an address, the wallet signs it with
 * CIP-30 signData, the server checks the signature and deletes the nonce. The proven keys then ride in an HMAC-signed
 * cookie, so no session table is needed. Several wallets can be proven in one browser (one per admin key).
 */

const COOKIE = "hf_keys";
const NONCE_TTL_MS = 5 * 60_000;
const SESSION_TTL_MS = 7 * 24 * 3600_000;

export type ProvenKey = { address: string; keyHash: string };

let devSecret: string | undefined;
function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (s && s.length >= 32) return s;
  if (process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET (32+ characters) is required in production.");
  // Development only: a per-process secret, so sessions end when the dev server restarts.
  devSecret ??= randomBytes(32).toString("hex");
  return devSecret;
}

const mac = (body: string) => createHmac("sha256", secret()).update(body).digest("base64url");

/** The message a wallet signs: says what it is for, so a signature can't be replayed elsewhere as consent. */
export const nonceMessage = (value: string) => `Hyperfluid (hyperfluid-app): prove this wallet's key to sign in to Team Streams. Only sign this on the Hyperfluid site. One-time code ${value}`;

export async function issueNonce(address: string): Promise<string> {
  const value = randomBytes(16).toString("hex");
  const expiresAt = new Date(Date.now() + NONCE_TTL_MS);
  try {
    if (!deserializeAddress(address).pubKeyHash) throw new Error();
  } catch {
    throw new Error("That isn't a wallet address.");
  }
  // One per request, so asking for a new one never cancels someone else's sign-in in progress.
  await (await db()).nonces.insertOne({ _id: `${address}:${value}`, value, expiresAt });
  return nonceMessage(value);
}

/** Checks the signed nonce (once), then adds the address's key to this browser's session. */
export async function proveKey(address: string, signature: { signature: string; key: string }): Promise<ProvenKey[]> {
  // Taken in one step, so a signed nonce works once even if it is sent twice at the same moment.
  // The latest few requests for this address: whichever one the wallet signed is used, once.
  const c = await db();
  const pending = await c.nonces
    .find({ _id: { $regex: `^${address.replace(/[^a-z0-9_]/g, "")}:` }, expiresAt: { $gt: new Date() } })
    .sort({ expiresAt: -1 })
    .limit(5)
    .toArray();
  let used = null;
  for (const n of pending) {
    if (await checkSignature(nonceMessage(n.value), signature, address).catch(() => false)) {
      used = await c.nonces.findOneAndDelete({ _id: n._id });
      break;
    }
  }
  if (!used) throw new Error(pending.length ? "The signature doesn't match this wallet." : "No sign-in request for this wallet, or it expired. Try again.");
  const keyHash = deserializeAddress(address).pubKeyHash;
  if (!keyHash) throw new Error("A script address can't sign in.");
  // checkSignature also accepts the address's stake key, and anyone can make an address with someone else's payment
  // key and their own stake key: only a signature by the payment key itself proves it.
  let signer: string;
  try {
    signer = Ed25519PublicKey.fromHex(Ed25519PublicKeyHex(getPublicKeyFromCoseKey(signature.key).toString("hex"))).hash().hex();
  } catch {
    throw new Error("The signature doesn't match this wallet.");
  }
  if (signer !== keyHash) throw new Error("Sign in with the wallet's payment key (your wallet signed with another key).");
  const keys = [...(await provenKeys()).filter((k) => k.keyHash !== keyHash), { address, keyHash }];
  await writeSession(keys);
  return keys;
}

export async function provenKeys(): Promise<ProvenKey[]> {
  const raw = (await cookies()).get(COOKIE)?.value;
  if (!raw) return [];
  const [body, sig] = raw.split(".");
  if (!body || !sig) return [];
  const expected = Buffer.from(mac(body));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return [];
  let s: { keys: ProvenKey[]; exp: number; sid?: string };
  try {
    s = JSON.parse(Buffer.from(body, "base64url").toString()) as typeof s;
  } catch {
    return [];
  }
  if (s.exp <= Date.now()) return [];
  // Logged out: a copy of the cookie kept elsewhere stops working too. (Sessions from before ids are refused.)
  if (!s.sid || (await (await db()).endedSessions.findOne({ _id: s.sid }))) return [];
  return s.keys;
}

/** The session's id and expiry, to end it. */
async function current(): Promise<{ sid: string; exp: number } | null> {
  const raw = (await cookies()).get(COOKIE)?.value;
  const [body, sig] = raw?.split(".") ?? [];
  if (!body || !sig || mac(body) !== sig) return null;
  try {
    const s = JSON.parse(Buffer.from(body, "base64url").toString()) as { sid?: string; exp: number };
    return s.sid ? { sid: s.sid, exp: s.exp } : null;
  } catch {
    return null;
  }
}

async function writeSession(keys: ProvenKey[]) {
  // Adding a key keeps the session's id, so one logout ends all of it.
  const sid = (await current())?.sid ?? randomBytes(16).toString("hex");
  const body = Buffer.from(JSON.stringify({ keys, exp: Date.now() + SESSION_TTL_MS, sid })).toString("base64url");
  (await cookies()).set(COOKIE, `${body}.${mac(body)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  });
}

export async function forgetKeys() {
  const s = await current();
  if (s) await (await db()).endedSessions.updateOne({ _id: s.sid }, { $set: { expiresAt: new Date(s.exp) } }, { upsert: true });
  (await cookies()).delete(COOKIE);
}
