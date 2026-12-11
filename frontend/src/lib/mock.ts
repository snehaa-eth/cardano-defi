import { toRaw } from "./format";
import { applyCancel, feeOn, type Stream, type StreamEvent, type Token } from "./stream";

/**
 * Mock data for the overview. Nothing here touches a chain: addresses, hashes and policy IDs are made up, and the
 * streams are placed relative to the moment the demo is first opened so they are always mid-flight.
 */

/** A 64-hex string derived from `seed`, stable across reloads. Looks like a tx hash; is not one. */
export function fakeHash(seed: string): string {
  let out = "";
  let h = 0x811c9dc5;
  for (let round = 0; out.length < 64; round++) {
    for (const ch of `${seed}:${round}`) {
      h ^= ch.charCodeAt(0);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    out += h.toString(16).padStart(8, "0");
  }
  return out.slice(0, 64);
}

/** A fresh mock tx hash for an action taken in the UI. */
export const newTxHash = () => fakeHash(`${Date.now()}:${Math.random()}`);

/** A made-up preprod address. 103 characters like a real base address, but not valid bech32. */
export function fakeAddress(seed: string): string {
  const alphabet = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  const hex = fakeHash(seed) + fakeHash(`${seed}!`);
  let body = "";
  for (let i = 0; i < 93; i++) body += alphabet[parseInt(hex[i % hex.length]!, 16) * 2 % 32];
  return `addr_test1q${body}`;
}

/** The demo wallet. It sends a payroll batch and receives grants, so every action can be tried. */
export const ME = fakeAddress("you");

/** The CIP-30 wallets the connect modal offers. `installed` is mock: the first two pretend to be detected. */
export const WALLETS = [
  { key: "eternl", name: "Eternl", installed: true },
  { key: "lace", name: "Lace", installed: true },
  { key: "nami", name: "Nami", installed: false },
  { key: "flint", name: "Flint", installed: false },
  { key: "typhon", name: "Typhon", installed: false },
] as const;
export type WalletKey = (typeof WALLETS)[number]["key"];

/** Mock wallet balances, raw units. On preprod these are the test tokens (tUSDM…). */
export const BALANCES: Record<Token, bigint> = {
  USDM: toRaw("25000"),
  USDCx: toRaw("8400"),
  ADA: toRaw("3120.5"),
};

/** The (mock) script hash of the stream NFT minting policy. */
export const NFT_POLICY = fakeHash("stream-nft-policy").slice(0, 56);

/** The protocol treasury the 1% fee goes to. */
export const TREASURY = fakeAddress("treasury");

export interface Contact {
  name: string;
  role: string;
}

/** The demo address book, so rows read as people and not hashes. */
export const CONTACTS: Record<string, Contact> = {
  [ME]: { name: "You", role: "Builders DAO member" },
  [fakeAddress("dao")]: { name: "Builders DAO", role: "Treasury" },
  [fakeAddress("amara")]: { name: "Amara", role: "Protocol dev" },
  [fakeAddress("kofi")]: { name: "Kofi", role: "Frontend" },
  [fakeAddress("lin")]: { name: "Lin", role: "Design" },
  [fakeAddress("ravi")]: { name: "Ravi", role: "DevRel" },
  [fakeAddress("sofia")]: { name: "Sofia", role: "Audits" },
  [TREASURY]: { name: "Protocol treasury", role: "Fees" },
};

export const contactName = (a: string) => CONTACTS[a]?.name ?? null;

/**
 * The dashboard's protocol-wide figures (demo data, not derived from the streams below). Accrued and withdrawable
 * tick from these at the protocol's combined rate.
 */
export const PROTOCOL = {
  streamedThisMonth: toRaw("20000"),
  activeStreams: 12,
  accrued: toRaw("6842"),
  withdrawable: toRaw("2140"),
  fees: toRaw("68"),
  /** Combined rate of the 12 active streams, raw units per second. */
  ratePerSecond: toRaw("20000") / (30n * 86_400n),
};

const DAY = 86_400;

/** CIP-68 user token (222) asset name for a stream: label prefix + the stream ID in hex. */
export function nftAssetName(id: string): string {
  const hex = [...id].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");
  return `000de140${hex}`;
}

interface Seed {
  id: string;
  no: number;
  name: string;
  from: string;
  to: string;
  token: Token;
  amount: string;
  /** Days relative to now (fractions allowed). */
  startDay: number;
  days: number;
  cliffDays?: number;
  withdrawn?: string;
  pausedDaysAgo?: number;
  cancelledDaysAgo?: number;
  batch?: string;
}

function build(seed: Seed, now: number): Stream {
  const start = Math.floor(now + seed.startDay * DAY);
  const end = start + seed.days * DAY;
  const cliff = start + (seed.cliffDays ?? 0) * DAY;
  const deposit = toRaw(seed.amount);
  const events: StreamEvent[] = [
    {
      kind: "created",
      time: start - 3600,
      amount: deposit,
      txHash: fakeHash(seed.batch ? `${seed.batch}:create` : `${seed.id}:create`),
      note: seed.batch ? "Created in a payroll batch · Stream NFT minted" : "Deposit locked · Stream NFT minted",
    },
  ];
  if (seed.withdrawn) {
    const w = toRaw(seed.withdrawn);
    events.push({
      kind: "withdraw",
      time: Math.max(cliff, start) + Math.floor((Math.min(now, end) - Math.max(cliff, start)) / 2),
      amount: w,
      fee: feeOn(w),
      txHash: fakeHash(`${seed.id}:w1`),
      note: "Accrued paid out, 1% to treasury, rest stays locked",
    });
  }
  const pausedAt = seed.pausedDaysAgo !== undefined ? Math.floor(now - seed.pausedDaysAgo * DAY) : null;
  if (pausedAt !== null) events.push({ kind: "pause", time: pausedAt, amount: null, txHash: fakeHash(`${seed.id}:pause`), note: "Accrual frozen · builder on leave" });
  let stream: Stream = {
    id: seed.id,
    name: seed.name,
    sender: seed.from,
    recipient: seed.to,
    token: seed.token,
    deposit,
    base: 0n,
    start,
    end,
    cliff,
    withdrawn: seed.withdrawn ? toRaw(seed.withdrawn) : 0n,
    pausedAt,
    cancelledAt: null,
    settled: null,
    nft: { no: seed.no, policyId: NFT_POLICY, assetName: nftAssetName(seed.id), burned: false },
    batch: seed.batch ?? null,
    events,
  };
  if (seed.cancelledDaysAgo !== undefined) stream = applyCancel(stream, Math.floor(now - seed.cancelledDaysAgo * DAY), fakeHash(`${seed.id}:cancel`));
  if (stream.withdrawn >= stream.deposit) stream = { ...stream, nft: { ...stream.nft, burned: true } };
  return stream;
}

/** The DAO payroll batch the demo wallet sent: 5 builders, 10,000 USDM, one transaction. */
export const PAYROLL_BATCH = fakeHash("payroll-dec");

/**
 * The seeded demo:
 *   Received (3): the #042 grant on day 11 of 30, a mentor stipend, and ADA vesting behind its cliff.
 *   Sent (5): the December payroll batch, one of them paused.
 *   Finished (2): a fully withdrawn bounty and a cancelled sprint.
 */
export function seedStreams(now: number): Stream[] {
  const dao = fakeAddress("dao");
  const b = PAYROLL_BATCH;
  const seeds: Seed[] = [
    // 10.26 days into 30: 342.17 of 1,000 accrued, 34.2%.
    { id: "S-042", no: 42, name: "Grant · wallet SDK milestone", from: dao, to: ME, token: "USDM", amount: "1000", startDay: -10.26504, days: 30 },
    { id: "S-039", no: 39, name: "Mentor stipend · Q4", from: dao, to: ME, token: "USDCx", amount: "1500", startDay: -25, days: 60, withdrawn: "300" },
    { id: "S-045", no: 45, name: "Advisor vesting", from: dao, to: ME, token: "ADA", amount: "12000", startDay: -12, days: 365, cliffDays: 30 },
    { id: "S-046", no: 46, name: "Payroll · Amara", from: ME, to: fakeAddress("amara"), token: "USDM", amount: "2500", startDay: -9, days: 30, withdrawn: "400", batch: b },
    { id: "S-047", no: 47, name: "Payroll · Kofi", from: ME, to: fakeAddress("kofi"), token: "USDM", amount: "2000", startDay: -9, days: 30, batch: b },
    { id: "S-048", no: 48, name: "Payroll · Lin", from: ME, to: fakeAddress("lin"), token: "USDM", amount: "2000", startDay: -9, days: 30, withdrawn: "250", batch: b },
    { id: "S-049", no: 49, name: "Payroll · Ravi", from: ME, to: fakeAddress("ravi"), token: "USDM", amount: "1500", startDay: -9, days: 30, pausedDaysAgo: 2, batch: b },
    { id: "S-050", no: 50, name: "Payroll · Sofia", from: ME, to: fakeAddress("sofia"), token: "USDM", amount: "2000", startDay: -9, days: 30, batch: b },
    { id: "S-031", no: 31, name: "Hackathon bounty", from: dao, to: ME, token: "USDM", amount: "500", startDay: -40, days: 14, withdrawn: "500" },
    { id: "S-034", no: 34, name: "Design sprint · Lin", from: ME, to: fakeAddress("lin"), token: "USDCx", amount: "1200", startDay: -30, days: 20, withdrawn: "300", cancelledDaysAgo: 18 },
  ];
  return seeds.map((x) => build(x, now));
}
