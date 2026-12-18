import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { checkSignature, deserializeAddress } from "@meshsdk/core";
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
export const nonceMessage = (value: string) => `Hyperfluid: prove this wallet's key to sign in. One-time code ${value}`;

export async function issueNonce(address: string): Promise<string> {
  const value = randomBytes(16).toString("hex");
  const expiresAt = new Date(Date.now() + NONCE_TTL_MS);
  await (await db()).nonces.updateOne({ _id: address }, { $set: { value, expiresAt } }, { upsert: true });
  return nonceMessage(value);
}

/** Checks the signed nonce (once), then adds the address's key to this browser's session. */
export async function proveKey(address: string, signature: { signature: string; key: string }): Promise<ProvenKey[]> {
  // Taken in one step, so a signed nonce works once even if it is sent twice at the same moment.
  const nonce = await (await db()).nonces.findOneAndDelete({ _id: address });
  if (!nonce || nonce.expiresAt < new Date()) throw new Error("No sign-in request for this wallet, or it expired. Try again.");
  const ok = await checkSignature(nonceMessage(nonce.value), signature, address).catch(() => false);
  if (!ok) throw new Error("The signature doesn't match this wallet.");
  const keyHash = deserializeAddress(address).pubKeyHash;
  if (!keyHash) throw new Error("A script address can't sign in.");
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
  try {
    const s = JSON.parse(Buffer.from(body, "base64url").toString()) as { keys: ProvenKey[]; exp: number };
    return s.exp > Date.now() ? s.keys : [];
  } catch {
    return [];
  }
}

async function writeSession(keys: ProvenKey[]) {
  const body = Buffer.from(JSON.stringify({ keys, exp: Date.now() + SESSION_TTL_MS })).toString("base64url");
  (await cookies()).set(COOKIE, `${body}.${mac(body)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  });
}

export async function forgetKeys() {
  (await cookies()).delete(COOKIE);
}
