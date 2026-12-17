import type { Network } from "./networks";

/** What the server keeps about teams and their approval requests. Shared by the API routes and the screens. */

export interface Member {
  name: string;
  address: string;
  keyHash: string;
}

export interface TeamRecord {
  id: string;
  network: Network;
  name: string;
  /** In the order they joined; the first made the team. */
  members: Member[];
  /** How many must approve. Null until the team is finished; then it and the members never change. */
  required: number | null;
}

export type RequestKind = "create" | "pause" | "resume" | "cancel" | "send";

/**
 * One transaction waiting for approvals. Everything shown to an approver is read from `tx` itself (readRequest in
 * lib/team.ts); the other fields only help to list and find it.
 */
export interface RequestRecord {
  id: string;
  teamId: string;
  kind: RequestKind;
  title: string;
  /** Key hash of the member who asked. */
  by: string;
  /** The transaction with every approval so far, in CBOR hex. */
  tx: string;
  txHash: string;
  /** Last moment it can be sent, in ms: the transaction's own validity limit. */
  deadline: number;
  /** The UTxOs it spends or puts up (`hash#index`). When one is gone, the request can't be sent any more. */
  uses: string[];
  streamIds: string[];
  signed: string[];
  declined: string[];
  closed: boolean;
  createdAt: number;
}

export interface TeamView {
  team: TeamRecord;
  requests: RequestRecord[];
}

async function call<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? "Something went wrong. Try again.");
  return json;
}

// ---- kept in this browser: which teams this person is in, and the key to act as that member without a signature

const KEY = "hyperfluid:teams:v1";
export interface MyTeam {
  id: string;
  network: Network;
  name: string;
  /** By member key hash: one browser can hold several accounts of the same team. */
  secrets?: Record<string, string>;
  /** The team balance address, remembered the first time: a server can't swap it later unnoticed. */
  address?: string;
}

export function myTeams(): MyTeam[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as MyTeam[];
  } catch {
    return [];
  }
}
export function remember(t: Omit<MyTeam, "secrets">, mine?: { keyHash: string; secret: string }): void {
  const all = myTeams();
  const old = all.find((x) => x.id === t.id);
  localStorage.setItem(KEY, JSON.stringify([...all.filter((x) => x.id !== t.id), { ...old, ...t, secrets: { ...old?.secrets, ...(mine ? { [mine.keyHash]: mine.secret } : {}) } }]));
  window.dispatchEvent(new Event("hf:teams"));
}
/** The connected wallet's key: whose secret the calls below use. */
let acting: string | null = null;
export const actAs = (keyHash: string | null): void => {
  acting = keyHash;
};
export const secretOf = (id: string) => (acting ? myTeams().find((t) => t.id === id)?.secrets?.[acting] : undefined);

// ---- the API

export const teamApi = {
  create: (b: { network: Network; name: string; member: { name: string; address: string } }) => call<{ team: TeamRecord; secret: string }>("/api/teams", b),
  get: (id: string) => call<TeamView>(`/api/teams/${id}`),
  join: (id: string, member: { name: string; address: string }) => call<{ team: TeamRecord; secret: string }>(`/api/teams/${id}`, { action: "join", member }),
  remove: (id: string, keyHash: string) => call<{ team: TeamRecord }>(`/api/teams/${id}`, { action: "remove", keyHash, secret: secretOf(id) }),
  finish: (id: string, required: number, keyHashes: string[]) => call<{ team: TeamRecord }>(`/api/teams/${id}`, { action: "finish", required, keyHashes, secret: secretOf(id) }),
  ask: (id: string, request: { kind: RequestKind; title: string; by: string; tx: string; deadline: number; uses: string[]; streamIds: string[] }) =>
    call<{ request: RequestRecord }>(`/api/teams/${id}`, { action: "ask", request }),
  request: (id: string) => call<{ team: TeamRecord; request: RequestRecord }>(`/api/requests/${id}`),
  approve: (id: string, witness: string) => call<{ request: RequestRecord }>(`/api/requests/${id}`, { action: "approve", witness }),
  decline: (id: string, teamId: string) => call<{ request: RequestRecord }>(`/api/requests/${id}`, { action: "decline", secret: secretOf(teamId) }),
  close: (id: string, teamId: string) => call<{ request: RequestRecord }>(`/api/requests/${id}`, { action: "close", secret: secretOf(teamId) }),
};

// ---- where a request stands

export type RequestState = "open" | "ready" | "done" | "expired" | "outdated" | "declined" | "closed";

/**
 * `landed`: its transaction is on chain. `unspent`: the UTxOs that still exist (undefined while unknown). The chain
 * decides first; the server's fields only matter for a transaction that hasn't landed.
 */
export function requestState(r: RequestRecord, team: TeamRecord, at: { now: number; landed: boolean; unspent?: Set<string> }): RequestState {
  if (at.landed) return "done";
  if (r.closed) return "closed";
  if (at.now >= r.deadline) return "expired";
  if (at.unspent && r.uses.some((u) => !at.unspent!.has(u))) return "outdated";
  if (team.members.length - r.declined.length < (team.required ?? 0)) return "declined";
  return r.signed.length >= (team.required ?? Infinity) && r.signed.includes(r.by) ? "ready" : "open";
}
