"use client";

import type { Network } from "./networks";
import type { OrgWarning } from "./org";
import type { TeamProfile } from "./teamProfile";

/**
 * The browser side of the org API (app/api/teams, app/api/auth). Every call goes through `call`, which turns an error
 * answer into an Error with the server's own message.
 */

export type OrgAdminView = { address: string; keyHash: string; label: string | null; joined: boolean };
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
  admins: OrgAdminView[];
  warnings: OrgWarning[];
  createdAt: string;
  /** Set once the admins changed: the team's new treasury, a team of its own. */
  movedTo: string | null;
  movedFrom: string | null;
};
export type ProposalKind = "create" | "batch" | "split" | "pause" | "resume" | "cancel" | "withdraw" | "transfer" | "migrate";
export type ProposalStatus = "awaiting_signatures" | "ready" | "submitting" | "submitted" | "confirmed" | "expired" | "stale" | "rebuilt" | "declined" | "closed";
export type ProposalView = {
  id: string;
  kind: ProposalKind;
  params: Record<string, unknown>;
  summary: string;
  status: ProposalStatus;
  txHash: string;
  validUntil: string;
  createdBy: string;
  createdAt: string;
  signedBy: string[];
  declinedBy: string[];
  submittedTxHash: string | null;
  rebuiltFrom: string | null;
  unsignedTx: string | null;
};
export type ProvenKey = { address: string; keyHash: string };

export class OrgApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** The connected wallet's admin key, sent with every call so the server acts as it (see signedIn on the server). */
let actingKey: string | null = null;
export const setActingKey = (keyHash: string | null) => {
  actingKey = keyHash;
};

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (actingKey) headers["x-team-key"] = actingKey;
  const r = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new OrgApiError(r.status, json.error ?? `The server answered ${r.status}.`);
  return json;
}

/** Prove the connected wallet's key: the server's one-time message, signed with CIP-30 signData. */
export async function signIn(address: string, signData: (m: string) => Promise<{ signature: string; key: string }>): Promise<ProvenKey[]> {
  const { message } = await call<{ message: string }>("POST", "/api/auth/nonce", { address });
  return (await call<{ keys: ProvenKey[] }>("POST", "/api/auth/session", { address, ...(await signData(message)) })).keys;
}
export const provenKeys = async () => (await call<{ keys: ProvenKey[] }>("GET", "/api/auth/session")).keys;
export const signOut = () => call("DELETE", "/api/auth/session");

export const myOrgs = async (network: Network) => (await call<{ orgs: OrgView[] }>("GET", `/api/teams?network=${network}`)).orgs;
export const getOrg = async (id: string) => (await call<{ org: OrgView }>("GET", `/api/teams/${id}`)).org;
export const createOrg = (input: { name: string; network: Network; threshold: number; admins: { address: string; label?: string }[] } & Partial<TeamProfile>) =>
  call<{ org: OrgView; invites: { keyHash: string; address: string; token: string }[] }>("POST", "/api/teams", input);
export const joinOrg = async (token: string) => (await call<{ org: OrgView }>("POST", "/api/teams/join", { token })).org;
export const newInvite = async (orgId: string, keyHash: string) => (await call<{ token: string }>("POST", `/api/teams/${orgId}/invites`, { keyHash })).token;
export const inviteLink = (token: string) => `${window.location.origin}/teams/join?token=${encodeURIComponent(token)}`;

export const proposals = async (orgId: string) => (await call<{ proposals: ProposalView[] }>("GET", `/api/teams/${orgId}/proposals`)).proposals;
export const propose = async (orgId: string, p: { kind: ProposalKind; params: object; unsignedTx: string; summary: string; signed: string }) =>
  (await call<{ proposal: ProposalView }>("POST", `/api/teams/${orgId}/proposals`, p)).proposal;
export const signProposal = async (orgId: string, id: string, signed: string) =>
  (await call<{ proposal: ProposalView }>("POST", `/api/teams/${orgId}/proposals/${id}/sign`, { signed })).proposal;
export const submitProposal = async (orgId: string, id: string) => (await call<{ proposal: ProposalView }>("POST", `/api/teams/${orgId}/proposals/${id}/submit`)).proposal;
export const rebuildProposal = async (orgId: string, id: string, p: { unsignedTx: string; summary: string; signed: string }) =>
  (await call<{ proposal: ProposalView }>("POST", `/api/teams/${orgId}/proposals/${id}/rebuild`, p)).proposal;
export const declineProposal = async (orgId: string, id: string) => (await call<{ proposal: ProposalView }>("POST", `/api/teams/${orgId}/proposals/${id}/decline`)).proposal;
export const closeProposal = async (orgId: string, id: string) => (await call<{ proposal: ProposalView }>("POST", `/api/teams/${orgId}/proposals/${id}/close`)).proposal;
/** Open proposals this browser's signed-in wallets still have to answer. */
export const waitingForMe = async (network: Network) =>
  (await call<{ waiting: { orgId: string; orgName: string; proposalId: string }[] }>("GET", `/api/teams/waiting?network=${network}`)).waiting;
/** Teams that list one of this browser's signed-in wallets as an admin who hasn't joined yet. */
export type TeamInvite = { orgId: string; name: string; threshold: number; admins: number; invitedBy: string | null };
export const myInvites = async (network: Network) => (await call<{ invites: TeamInvite[] }>("GET", `/api/teams/invites?network=${network}`)).invites;
/** Join a team that lists the connected wallet as an admin: no link needed once the wallet is signed in. */
export const acceptInvite = async (orgId: string) => (await call<{ org: OrgView }>("POST", `/api/teams/${orgId}/accept`)).org;
/** Saved notifications of the connected (signed-in) wallet. */
export type TeamNotification = {
  id: string;
  network: Network;
  kind: "invite" | "sign" | "sent" | "moved";
  orgId: string;
  orgName: string;
  proposalId: string | null;
  text: string;
  createdAt: string;
  read: boolean;
};
export const notifications = async (network: Network) => (await call<{ notifications: TeamNotification[] }>("GET", `/api/notifications?network=${network}`)).notifications;
export const markNotificationsRead = (ids: string[] | "all") => call("POST", "/api/notifications", ids === "all" ? { all: true } : { ids });
/** A link straight to one proposal, to send to the other admins. */
export const proposalLink = (orgId: string, id: string) => `${window.location.origin}/teams/${orgId}?p=${encodeURIComponent(id)}`;
/** Change the team's name or details (any joined admin). */
export const updateTeam = async (orgId: string, patch: Partial<TeamProfile> & { name?: string }) =>
  (await call<{ org: OrgView }>("PATCH", `/api/teams/${orgId}`, patch)).org;
