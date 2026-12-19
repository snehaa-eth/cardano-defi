import "server-only";
import { randomBytes } from "node:crypto";
import { type Collection, type Db, MongoClient, MongoNetworkError, MongoServerError, MongoServerSelectionError } from "mongodb";

/**
 * The teams database: MongoDB (Atlas, or any MongoDB 6+), database `MONGODB_DB` (default `hyperfluid`).
 * Optional: without MONGODB_URI the org features answer 503 and the personal app works as before, the same way the
 * rest of the app degrades when a key is blank. Chain data stays on chain: this only records who may act for an org
 * and the signatures collected before a transaction is submitted.
 *
 * Admins live inside their org and signatures inside their proposal, so every change to either is one atomic update.
 */
export const hasDb = () => Boolean(process.env.MONGODB_URI);

export type AdminDoc = {
  address: string;
  keyHash: string;
  label: string | null;
  /** Null until the admin proves the key (CIP-30 signData) and joins. */
  joinedAt: Date | null;
};

export type OrgDoc = {
  _id: string;
  name: string;
  network: string;
  /** The native script atLeast(threshold, [sig(admin)…]), admins sorted by key hash. */
  scriptCbor: string;
  scriptHash: string;
  /** The treasury. */
  address: string;
  threshold: number;
  /** Key hash of the admin who created it. */
  createdBy: string;
  createdAt: Date;
  admins: AdminDoc[];
  /** Optional details admins see (lib/teamProfile.ts): a short description, a small logo as a data URL, a contact email. */
  description?: string | null;
  logo?: string | null;
  email?: string | null;
  /** The team this one became when its admins changed (a new treasury). Set once, when the move lands. */
  movedTo?: string;
  movedFrom?: string;
};

/** One per invited admin. Only the token's SHA-256 is stored: the link carries the token. */
export type InviteDoc = { _id: string; orgId: string; keyHash: string; tokenHash: string; expiresAt: Date; usedAt: Date | null };

/** A one-time challenge a wallet signs with signData to prove its key. Taken (deleted) when used; expires by itself. */
export type NonceDoc = { _id: string; value: string; expiresAt: Date };

/** Something an admin should know about, kept until read: per wallet key, never shown to anyone else. */
export type NotificationDoc = {
  _id: string;
  keyHash: string;
  network: string;
  kind: "invite" | "sign" | "sent" | "moved";
  orgId: string;
  orgName: string;
  proposalId: string | null;
  text: string;
  createdAt: Date;
  readAt: Date | null;
};

/** A signed-in session that logged out: refused until it would have expired anyway. */
export type EndedSessionDoc = { _id: string; expiresAt: Date };

export type SignatureDoc = {
  keyHash: string;
  /** What the admin's wallet returned (a witness set or a signed tx), verified against the body before it is stored. */
  witnessCbor: string;
  signedAt: Date;
};

export type ProposalDoc = {
  _id: string;
  orgId: string;
  /** create | batch | split | pause | resume | cancel | withdraw */
  kind: string;
  /** What was asked for, so Rebuild can build the same action again. */
  params: unknown;
  /** The unsigned tx, body bytes exactly as built: every witness signs these. */
  unsignedTxCbor: string;
  txBodyHash: string;
  /** Plain English: who gets paid, amounts, dates, fees, deposits, what cancel returns. */
  summary: string;
  /** The tx's validity upper bound: after it the tx can't land. */
  validUntil: Date;
  /** Inputs the tx spends ("txhash#index"): any of them spent elsewhere makes it stale. */
  inputs: string[];
  /** Admins who said no. Once too few are left to reach the threshold, the proposal is declined. */
  declines?: { keyHash: string; at: Date }[];
  /**
   * awaiting_signatures | submitting | submitted | confirmed | expired | stale | rebuilt | declined | closed ("ready" is
   * computed). Declined: too many admins said no. Closed: its proposer withdrew it.
   */
  status: string;
  createdBy: string;
  createdAt: Date;
  submittedTxHash: string | null;
  submittedAt: Date | null;
  /** The proposal this one rebuilt, if any. */
  rebuiltFrom: string | null;
  signatures: SignatureDoc[];
};

export type Collections = {
  orgs: Collection<OrgDoc>;
  invites: Collection<InviteDoc>;
  nonces: Collection<NonceDoc>;
  endedSessions: Collection<EndedSessionDoc>;
  notifications: Collection<NotificationDoc>;
  proposals: Collection<ProposalDoc>;
};

const g = globalThis as unknown as { hfMongo?: Promise<Collections> };

/** The collections, connecting once per server process (dev hot reload would otherwise open a pool per edit). */
export function db(): Promise<Collections> {
  if (!hasDb()) throw new NoDb();
  g.hfMongo ??= connect().catch((e: unknown) => {
    g.hfMongo = undefined; // let the next request try again
    throw e;
  });
  return g.hfMongo;
}

/** The longest a connection attempt may take, DNS included, before the request is answered 503. */
const CONNECT_MS = 10_000;

async function connect(): Promise<Collections> {
  // Fail fast when the cluster can't be reached (an Atlas IP allowlist, say) instead of the driver's 30 s.
  const client = new MongoClient(process.env.MONGODB_URI!, { appName: "hyperfluid", serverSelectionTimeoutMS: 8_000 });
  // serverSelectionTimeoutMS doesn't cover a mongodb+srv:// address's DNS lookup, which can hang far longer (a
  // resolver from a VPN that has since gone away, say): bound the whole attempt.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      client.connect(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new DbTimeout()), CONNECT_MS);
      }),
    ]);
  } catch (e) {
    void client.close().catch(() => undefined);
    throw e;
  } finally {
    clearTimeout(timer);
  }
  const d: Db = client.db(process.env.MONGODB_DB?.trim() || "hyperfluid");
  const c: Collections = {
    orgs: d.collection<OrgDoc>("orgs"),
    invites: d.collection<InviteDoc>("invites"),
    nonces: d.collection<NonceDoc>("nonces"),
    endedSessions: d.collection<EndedSessionDoc>("endedSessions"),
    notifications: d.collection<NotificationDoc>("notifications"),
    proposals: d.collection<ProposalDoc>("proposals"),
  };
  // Idempotent: creating an index that exists is a no-op.
  await Promise.all([
    // Same admins and threshold on the same network is the same treasury.
    c.orgs.createIndex({ network: 1, scriptHash: 1 }, { unique: true }),
    c.orgs.createIndex({ "admins.keyHash": 1 }),
    c.invites.createIndex({ tokenHash: 1 }, { unique: true }),
    c.invites.createIndex({ orgId: 1 }),
    c.nonces.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    c.endedSessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    c.notifications.createIndex({ keyHash: 1, createdAt: -1 }),
    // Old notifications go by themselves after 90 days.
    c.notifications.createIndex({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 3600 }),
    c.proposals.createIndex({ orgId: 1, createdAt: -1 }),
    // One proposal per exact transaction in an org.
    c.proposals.createIndex({ orgId: 1, txBodyHash: 1 }, { unique: true }),
  ]);
  return c;
}

/** A new document id: 24 hex characters. */
export const newId = () => randomBytes(12).toString("hex");

/** Connecting took longer than CONNECT_MS. */
export class DbTimeout extends Error {
  constructor() {
    super(`Connecting to the database took over ${CONNECT_MS / 1000} s`);
    this.name = "DbTimeout";
  }
}

/** A DNS failure looking up the cluster (a mongodb+srv:// address's SRV or TXT record). */
export const isDnsFailure = (e: unknown) => {
  const x = e as { code?: unknown; syscall?: unknown } | null;
  return typeof x?.syscall === "string" && /^query(Srv|Txt)$|^getaddrinfo$/.test(x.syscall) && typeof x.code === "string";
};

/** The database can't be reached: no server answered, the connection was refused or reset, DNS failed, or it timed out. */
export const isUnreachable = (e: unknown) =>
  e instanceof MongoServerSelectionError || e instanceof MongoNetworkError || e instanceof DbTimeout || isDnsFailure(e);

/** A unique index refused the write. */
export const isDuplicate = (e: unknown) => e instanceof MongoServerError && e.code === 11000;

export class NoDb extends Error {
  constructor() {
    super("Teams are off: no MONGODB_URI on the server.");
  }
}
