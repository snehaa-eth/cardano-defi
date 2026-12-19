import "server-only";
import { db, newId, type NotificationDoc } from "./db";
import type { ProvenKey } from "./session";

/**
 * Notifications: kept in the database until read, so an admin sees them on any device they sign in from. Each belongs
 * to one wallet key and is only ever listed for a session that proved that key. Writing one never fails the action
 * that caused it.
 */

export type NotificationView = Omit<NotificationDoc, "_id" | "createdAt" | "readAt" | "keyHash"> & { id: string; createdAt: string; read: boolean };

export async function notify(keyHashes: string[], n: Omit<NotificationDoc, "_id" | "keyHash" | "createdAt" | "readAt">): Promise<void> {
  const to = [...new Set(keyHashes)];
  if (to.length === 0) return;
  try {
    await (await db()).notifications.insertMany(to.map((keyHash) => ({ _id: newId(), keyHash, ...n, createdAt: new Date(), readAt: null })));
  } catch (e) {
    console.error("[notifications]", e instanceof Error ? e.message : e);
  }
}

/** The newest notifications of these keys (the connected wallet's, as the app sends it). */
export async function listFor(keys: ProvenKey[], network?: string): Promise<NotificationView[]> {
  if (keys.length === 0) return [];
  const rows = await (await db()).notifications
    .find({ keyHash: { $in: keys.map((k) => k.keyHash) }, ...(network ? { network } : {}) })
    .sort({ createdAt: -1 })
    .limit(50)
    .toArray();
  return rows.map((r) => ({
    id: r._id,
    network: r.network,
    kind: r.kind,
    orgId: r.orgId,
    orgName: r.orgName,
    proposalId: r.proposalId,
    text: r.text,
    createdAt: r.createdAt.toISOString(),
    read: r.readAt !== null,
  }));
}

/** Mark read: the ids given, or every one of these keys'. Only the keys' own notifications are ever touched. */
export async function markRead(keys: ProvenKey[], ids: string[] | "all"): Promise<void> {
  if (keys.length === 0) return;
  const mine = { keyHash: { $in: keys.map((k) => k.keyHash) }, readAt: null };
  await (await db()).notifications.updateMany(ids === "all" ? mine : { ...mine, _id: { $in: ids.filter((i) => typeof i === "string").slice(0, 100) } }, {
    $set: { readAt: new Date() },
  });
}

/** An invite to this team, answered: it isn't news any more. */
export async function inviteDone(keyHash: string, orgId: string): Promise<void> {
  await (await db()).notifications.updateMany({ keyHash, orgId, kind: "invite", readAt: null }, { $set: { readAt: new Date() } }).catch(() => undefined);
}
