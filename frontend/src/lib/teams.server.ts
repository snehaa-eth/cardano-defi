import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { RequestRecord, TeamRecord } from "./teams";

/**
 * Server only: where teams and approval requests are kept. It never holds a key, and a request can't be changed here
 * without voiding its approvals (each covers the exact transaction).
 *
 * In development it is one JSON file (frontend/.data/teams.json). A hosted deployment has no lasting disk, so teams
 * are off there until a database is connected: replace `read` and `write` with it.
 */

export interface StoredTeam extends TeamRecord {
  /** sha256 of each member's secret, by key hash. */
  secrets: Record<string, string>;
}
export interface Db {
  teams: Record<string, StoredTeam>;
  requests: Record<string, RequestRecord>;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const FILE = path.join(process.cwd(), ".data", "teams.json");

async function read(): Promise<Db> {
  if (process.env.VERCEL) throw new ApiError(503, "Teams aren't switched on here yet.");
  try {
    return JSON.parse(await readFile(/* turbopackIgnore: true */ FILE, "utf8")) as Db;
  } catch (e) {
    if ((e as { code?: string }).code === "ENOENT") return { teams: {}, requests: {} };
    throw e;
  }
}
async function write(db: Db): Promise<void> {
  await mkdir(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.${randomBytes(4).toString("hex")}`;
  await writeFile(tmp, JSON.stringify(db));
  await rename(tmp, FILE);
}

// One change at a time, so two people approving together never overwrite each other.
const g = globalThis as unknown as { __teamsQueue?: Promise<unknown> };
export function change<T>(job: (db: Db) => Promise<T> | T): Promise<T> {
  const run = (g.__teamsQueue ?? Promise.resolve()).then(async () => {
    const db = await read();
    const out = await job(db);
    await write(db);
    return out;
  });
  g.__teamsQueue = run.catch(() => undefined);
  return run;
}
export const view = read;

export const newId = () => randomBytes(12).toString("base64url");
export const hashSecret = (s: string) => createHash("sha256").update(s).digest("hex");

/** The member whose secret this is. */
export function memberBySecret(team: StoredTeam, secret: unknown): string | null {
  if (typeof secret !== "string") return null;
  const h = Buffer.from(hashSecret(secret));
  return Object.entries(team.secrets).find(([, v]) => v.length === h.length && timingSafeEqual(Buffer.from(v), h))?.[0] ?? null;
}

export function publicTeam(t: StoredTeam): TeamRecord {
  return { id: t.id, network: t.network, name: t.name, members: t.members, required: t.required };
}

export function text(v: unknown, max: number, what: string): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) throw new ApiError(400, `${what} is missing.`);
  if (s.length > max) throw new ApiError(400, `${what} is too long.`);
  return s;
}

export async function readMember(v: unknown): Promise<{ name: string; address: string; keyHash: string }> {
  const m = (v ?? {}) as { name?: unknown; address?: unknown };
  const name = text(m.name, 40, "Your name");
  const address = text(m.address, 120, "The wallet address");
  if (!/^addr_test1[0-9a-z]{50,}$/.test(address)) throw new ApiError(400, "Teams work on the test networks only for now.");
  const { deserializeAddress } = await import("@meshsdk/core");
  let keyHash = "";
  try {
    keyHash = deserializeAddress(address).pubKeyHash;
  } catch {
    // below
  }
  if (!keyHash) throw new ApiError(400, "That wallet address can't join a team.");
  return { name, address, keyHash };
}

/** Run a handler; an ApiError becomes its message, anything else a plain 500. */
export async function answer(job: () => Promise<unknown>): Promise<Response> {
  try {
    return Response.json(await job(), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof ApiError) return Response.json({ error: e.message }, { status: e.status });
    console.error("teams:", e);
    return Response.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
}

export async function bodyOf(req: Request): Promise<Record<string, unknown>> {
  const raw = await req.text();
  if (raw.length > 100_000) throw new ApiError(413, "That's too large.");
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new ApiError(400, "Bad request.");
  }
}
