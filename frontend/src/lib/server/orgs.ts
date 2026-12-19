import "server-only";
import { headers } from "next/headers";
import { createHash, randomBytes } from "node:crypto";
import { createOrg, MAX_ORG_NAME, type OrgWarning, warnings } from "@/lib/org";
import { isNetwork, type Network } from "@/lib/networks";
import { cleanProfile } from "@/lib/teamProfile";
import { db, isDuplicate, newId, type OrgDoc } from "./db";
import { ACTING_KEY_HEADER, HttpError } from "./http";
import { inviteDone, notify } from "./notifications";
import type { ProvenKey } from "./session";

export const INVITE_TTL_MS = 14 * 24 * 3600_000;

export type OrgView = {
  id: string;
  name: string;
  description: string | null;
  logo: string | null;
  email: string | null;
  network: Network;
  address: string;
  scriptHash: string;
  scriptCbor: string;
  threshold: number;
  admins: { address: string; keyHash: string; label: string | null; joined: boolean }[];
  warnings: OrgWarning[];
  createdAt: string;
  movedTo: string | null;
  movedFrom: string | null;
};

export function view(o: OrgDoc): OrgView {
  const admins = [...o.admins].sort((a, b) => (a.keyHash < b.keyHash ? -1 : 1));
  return {
    id: o._id,
    name: o.name,
    description: o.description ?? null,
    logo: o.logo ?? null,
    email: o.email ?? null,
    network: o.network as Network,
    address: o.address,
    scriptHash: o.scriptHash,
    scriptCbor: o.scriptCbor,
    threshold: o.threshold,
    admins: admins.map((a) => ({ address: a.address, keyHash: a.keyHash, label: a.label, joined: a.joinedAt !== null })),
    warnings: warnings(o.threshold, admins.length),
    createdAt: o.createdAt.toISOString(),
    movedTo: o.movedTo ?? null,
    movedFrom: o.movedFrom ?? null,
  };
}

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

/** A fresh invite link token for one admin; only its hash is stored. */
export async function invite(orgId: string, keyHash: string): Promise<string> {
  const token = randomBytes(24).toString("base64url");
  await (await db()).invites.updateMany({ orgId, keyHash, usedAt: null }, { $set: { usedAt: new Date() } });
  await (await db()).invites.insertOne({
    _id: newId(),
    orgId,
    keyHash,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + INVITE_TTL_MS),
    usedAt: null,
  });
  return token;
}

/** Create an org. The creator must be one of its admins, proven in this browser; they join at once. */
export async function create(
  keys: ProvenKey[],
  input: { name?: unknown; network?: unknown; threshold?: unknown; admins?: unknown; description?: unknown; logo?: unknown; email?: unknown },
): Promise<{ org: OrgView; invites: { keyHash: string; address: string; token: string }[] }> {
  if (!isNetwork(input.network)) throw new HttpError(400, "Pick a network.");
  if (!Array.isArray(input.admins)) throw new HttpError(400, "Missing admins.");
  const profile = cleanProfile(input);
  const entries = (input.admins as { address?: unknown; label?: unknown }[]).map((a) => ({
    address: typeof a?.address === "string" ? a.address.trim() : "",
    label: typeof a?.label === "string" && a.label.trim() ? a.label.trim().slice(0, 40) : null,
  }));
  const org = createOrg({
    name: typeof input.name === "string" ? input.name : "",
    admins: entries.map((e) => e.address),
    threshold: Number(input.threshold),
    network: input.network,
  });
  const creator = keys.find((k) => org.admins.some((a) => a.keyHash === k.keyHash));
  if (!creator) throw new HttpError(403, "Add your own signed-in wallet as one of the admins.");
  const labelOf = (address: string) => entries.find((e) => e.address === address)?.label ?? null;
  const row: OrgDoc = {
    _id: newId(),
    name: org.name,
    network: org.network,
    scriptCbor: org.scriptCbor,
    scriptHash: org.scriptHash,
    address: org.address,
    threshold: org.threshold,
    createdBy: creator.keyHash,
    createdAt: new Date(),
    ...profile,
    admins: org.admins.map((a) => ({
      address: a.address,
      keyHash: a.keyHash,
      label: labelOf(a.address),
      joinedAt: a.keyHash === creator.keyHash ? new Date() : null,
    })),
  };
  try {
    await (await db()).orgs.insertOne(row);
  } catch (e) {
    // The unique (network, scriptHash) index: same admins and threshold is the same treasury.
    if (isDuplicate(e)) throw new HttpError(409, "A team with exactly these admins and threshold already exists: ask an admin for an invite.");
    throw e;
  }
  const invites = [];
  for (const a of org.admins) {
    if (a.keyHash === creator.keyHash) continue;
    invites.push({ keyHash: a.keyHash, address: a.address, token: await invite(row._id, a.keyHash) });
  }
  const by = row.admins.find((a) => a.keyHash === creator.keyHash)?.label;
  await notify(
    row.admins.filter((a) => a.keyHash !== creator.keyHash).map((a) => a.keyHash),
    { network: row.network, kind: "invite", orgId: row._id, orgName: row.name, proposalId: null, text: `${by || "An admin"} added you to ${row.name} as an admin. Join to approve its payments.` },
  );
  return { org: view(row), invites };
}

/** The orgs where one of this browser's proven keys is a joined admin. */
export async function mine(keys: ProvenKey[], network?: Network): Promise<OrgView[]> {
  if (keys.length === 0) return [];
  const rows = await (await db()).orgs
    .find({
      ...(network ? { network } : {}),
      admins: { $elemMatch: { keyHash: { $in: keys.map((k) => k.keyHash) }, joinedAt: { $ne: null } } },
    })
    .sort({ createdAt: 1 })
    .toArray();
  return rows.map(view);
}

/**
 * One org, for a joined admin only. To look, any of this browser's keys that is a joined admin will do. To act
 * (`act`), only the acting key (the connected wallet's, first in `keys`; see signedIn): a browser that also holds
 * another admin's key must never sign, decline or propose as that admin by mistake.
 */
export async function forAdmin(keys: ProvenKey[], id: string, act = false): Promise<{ org: OrgView; me: ProvenKey }> {
  const row = await (await db()).orgs.findOne({ _id: id });
  // Outsiders (no key of this browser is a joined admin) learn nothing, not even that the team exists.
  const member = row && keys.find((k) => row.admins.some((a) => a.keyHash === k.keyHash && a.joinedAt));
  if (!row || !member) throw new HttpError(404, "No such team among yours.");
  if (act) {
    // The connected wallet's key, which the app names; without the header (an older page), the session's first.
    const acting = (await headers()).get(ACTING_KEY_HEADER);
    const me = acting ? keys.find((k) => k.keyHash === acting) : undefined;
    if (!me) throw new HttpError(401, acting ? "The connected wallet isn't signed in to Team Streams in this browser: sign in with it, then try again." : "Connect your wallet to act for the team.");
    const admin = row.admins.find((a) => a.keyHash === me.keyHash);
    if (!admin) throw new HttpError(403, `The connected wallet isn't an admin of ${row.name}: switch to an admin's wallet.`);
    if (!admin.joinedAt) {
      throw new HttpError(
        403,
        `${admin.label || "This admin"} hasn't joined ${row.name} yet, so can't sign or decline. Open your invite link with this wallet first (any admin who has joined can make a new one from the Treasury tab).`,
      );
    }
    return { org: view(row), me };
  }
  return { org: view(row), me: member };
}

/** Change a team's name or details (only the fields given). Any joined admin may: none of it touches the treasury or the chain. */
export async function updateProfile(org: OrgView, input: { name?: unknown; description?: unknown; logo?: unknown; email?: unknown }): Promise<OrgView> {
  const profile = cleanProfile(input);
  // Only what was sent: a field left out stays as it is; one sent blank is cleared.
  const set: Partial<OrgDoc> = {};
  for (const k of ["description", "logo", "email"] as const) if (input[k] !== undefined) set[k] = profile[k];
  if (input.name !== undefined) {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (!name) throw new HttpError(400, "Give the team a name.");
    if (new TextEncoder().encode(name).length > MAX_ORG_NAME) throw new HttpError(400, `Keep the name under ${MAX_ORG_NAME} bytes.`);
    set.name = name;
  }
  const row = await (await db()).orgs.findOneAndUpdate({ _id: org.id }, { $set: set }, { returnDocument: "after" });
  if (!row) throw new HttpError(404, "No such team among yours.");
  return view(row);
}

/** Join through an invite: this browser must have proven the very key it was made for. */
export async function join(keys: ProvenKey[], token: string): Promise<OrgView> {
  const c = await db();
  const inv = await c.invites.findOne({ tokenHash: hashToken(token) });
  const gone = () => new HttpError(404, "This invite is used, expired or unknown. Ask an admin for a new one.");
  if (!inv || inv.usedAt || inv.expiresAt < new Date()) throw gone();
  const org = await c.orgs.findOne({ _id: inv.orgId });
  if (org?.movedTo) throw new HttpError(409, "This team moved to a new treasury. Ask an admin to invite you there.");
  const admin = org?.admins.find((a) => a.keyHash === inv.keyHash);
  if (!admin) throw new HttpError(404, "This invite's admin is no longer in the team.");
  if (!keys.some((k) => k.keyHash === inv.keyHash)) {
    throw new HttpError(403, `This invite is for the wallet ${admin.address.slice(0, 16)}…${admin.address.slice(-6)}. Sign in with that wallet.`);
  }
  // Use the invite once (a guarded update), then mark the admin joined if they weren't already.
  const used = await c.invites.updateOne({ _id: inv._id, usedAt: null }, { $set: { usedAt: new Date() } });
  if (used.modifiedCount === 0) throw gone();
  await c.orgs.updateOne(
    { _id: inv.orgId, admins: { $elemMatch: { keyHash: inv.keyHash, joinedAt: null } } },
    { $set: { "admins.$.joinedAt": new Date() } },
  );
  await inviteDone(inv.keyHash, inv.orgId);
  return (await forAdmin(keys, inv.orgId)).org;
}

/**
 * Teams on `network` that list one of `keys` as an admin who hasn't joined: shown in the app, so an invited admin
 * needs no link once their wallet is signed in. Moved teams are left out (their new treasury invites instead).
 */
export async function invitesFor(keys: ProvenKey[], network?: Network) {
  if (keys.length === 0) return [];
  const mineKeys = keys.map((k) => k.keyHash);
  const rows = await (await db()).orgs
    .find({ ...(network ? { network } : {}), movedTo: { $exists: false }, admins: { $elemMatch: { keyHash: { $in: mineKeys }, joinedAt: null } } })
    .sort({ createdAt: -1 })
    .limit(50)
    .toArray();
  return rows.map((o) => ({
    orgId: o._id,
    name: o.name,
    threshold: o.threshold,
    admins: o.admins.length,
    invitedBy: o.admins.find((a) => a.keyHash === o.createdBy)?.label ?? null,
  }));
}

/** The acting wallet joins a team that lists it as an admin. Its invite links stop working: it has joined. */
export async function accept(keys: ProvenKey[], orgId: string): Promise<OrgView> {
  const acting = (await headers()).get(ACTING_KEY_HEADER);
  const me = acting ? keys.find((k) => k.keyHash === acting) : undefined;
  if (!me) throw new HttpError(401, "Connect and sign in with the invited wallet first.");
  const c = await db();
  const done = await c.orgs.updateOne(
    { _id: orgId, movedTo: { $exists: false }, admins: { $elemMatch: { keyHash: me.keyHash, joinedAt: null } } },
    { $set: { "admins.$.joinedAt": new Date() } },
  );
  if (done.modifiedCount === 0) throw new HttpError(404, "There's no invite to this team for the connected wallet.");
  await c.invites.updateMany({ orgId, keyHash: me.keyHash, usedAt: null }, { $set: { usedAt: new Date() } });
  await inviteDone(me.keyHash, orgId);
  return (await forAdmin(keys, orgId)).org;
}

/**
 * A change of admins landed: the treasury's funds are at the new script's address. The new team starts there with
 * the same name and details; admins who were already in keep their place, new ones are invited (in the app). Safe to
 * call more than once.
 */
export async function moveTeam(orgId: string, params: { admins?: { address: string; label?: string }[]; threshold?: number }, proposer: string): Promise<void> {
  const c = await db();
  const old = await c.orgs.findOne({ _id: orgId });
  if (!old || old.movedTo || !Array.isArray(params.admins)) return;
  const next = createOrg({ name: old.name, admins: params.admins.map((a) => a.address), threshold: Number(params.threshold), network: old.network as Network });
  if (next.scriptHash === old.scriptHash) return;
  let id = (await c.orgs.findOne({ network: old.network, scriptHash: next.scriptHash }))?._id;
  if (!id) {
    id = newId();
    try {
      await c.orgs.insertOne({
        _id: id,
        name: old.name,
        network: old.network,
        scriptCbor: next.scriptCbor,
        scriptHash: next.scriptHash,
        address: next.address,
        threshold: next.threshold,
        createdBy: proposer,
        createdAt: new Date(),
        description: old.description ?? null,
        logo: old.logo ?? null,
        email: old.email ?? null,
        movedFrom: old._id,
        admins: next.admins.map((a) => ({
          address: a.address,
          keyHash: a.keyHash,
          label: params.admins!.find((x) => x.address.trim() === a.address)?.label?.slice(0, 40) || old.admins.find((x) => x.keyHash === a.keyHash)?.label || null,
          joinedAt: old.admins.find((x) => x.keyHash === a.keyHash)?.joinedAt ?? null,
        })),
      });
    } catch (e) {
      if (!isDuplicate(e)) throw e;
      id = (await c.orgs.findOne({ network: old.network, scriptHash: next.scriptHash }))!._id;
    }
  }
  const moved = await c.orgs.updateOne({ _id: old._id, movedTo: { $exists: false } }, { $set: { movedTo: id } });
  if (moved.modifiedCount === 0) return;
  const nextRow = await c.orgs.findOne({ _id: id });
  if (!nextRow) return;
  const base = { network: old.network, orgId: id, orgName: old.name, proposalId: null };
  await notify(old.admins.map((a) => a.keyHash), { ...base, kind: "moved", text: `${old.name} changed admins: its money and streams are now in a new treasury.` });
  await notify(nextRow.admins.filter((a) => !a.joinedAt).map((a) => a.keyHash), { ...base, kind: "invite", text: `You were added to ${old.name} as an admin. Join to approve its payments.` });
}
