import assert from "node:assert/strict";
import { test } from "node:test";
import { decodePlutusData } from "./cbor.ts";
import { classify, isStreamId, loadPublicStream, metadataName, nominalPerDay, parseStreamDatum, publicStreamUrl, REF_LABEL, USER_LABEL, type BfTxUtxos, type ChainFetch, type DatumStream, type Step } from "./streamData.ts";
import { badgeHole, qrPath } from "./qr.ts";
import { accruedAt, progressOf, publicStatus } from "./status.ts";

/* ---------------------------------------------------------------- a minimal Plutus-data CBOR encoder, for fixtures */

const hex = (n: bigint, bytes: number) => n.toString(16).padStart(bytes * 2, "0");
function head(major: number, n: bigint): string {
  const m = major << 5;
  if (n < 24n) return hex(BigInt(m) + n, 1);
  if (n < 256n) return hex(BigInt(m + 24), 1) + hex(n, 1);
  if (n < 65536n) return hex(BigInt(m + 25), 1) + hex(n, 2);
  if (n < 4294967296n) return hex(BigInt(m + 26), 1) + hex(n, 4);
  return hex(BigInt(m + 27), 1) + hex(n, 8);
}
const I = (n: bigint) => (n >= 0n ? head(0, n) : head(1, -1n - n));
const B = (h: string) => head(2, BigInt(h.length / 2)) + h;
const C = (c: number, ...fields: string[]) => head(6, BigInt(121 + c)) + "9f" + fields.join("") + "ff";
const M = (...pairs: [string, string][]) => head(5, BigInt(pairs.length)) + pairs.map(([k, v]) => k + v).join("");
const utf = (s: string) => Buffer.from(s, "utf8").toString("hex");

const POLICY = "5e899c411212ceb3b7249b07d31c960e56b0ccc547e595285fc204f3";
const TOKEN_POLICY = "d0e8da5e2bf496457281e83925b573a861d29d08be8a7dd6bc788b7d";
const TUSDM = utf("tUSDM");
const ID = "99ba3507b45b9e455c6c61fad16858906717ab793a5cfb446a2b04a8";
const SENDER = "ced76b25b774a427134fb5598925f3ad7520f0eaa6203f3895bf4985";
const TREASURY = "addr_test1treasury";
const SCRIPT = "addr_test1wscript";
const WALLET = "addr_test1qwallet";
const T0 = 1_800_000_000;

interface D {
  amount?: bigint;
  start?: number;
  cliff?: number;
  end?: number;
  paused?: number | null;
  name?: string;
  /** The split fields of the current deployment's datum: a group id (or null) and a share. Absent: the first deployment's shape. */
  split?: { group: string | null; bps: bigint };
}
function datum(d: D = {}): string {
  const start = d.start ?? T0;
  const paused = d.paused ?? null;
  return C(
    0,
    M([B(utf("name")), B(utf(d.name ?? "Demo stream"))], [B(utf("image")), B(utf("data:x"))]),
    I(1n),
    C(
      0,
      C(0, B(SENDER)),
      B(ID),
      B(TOKEN_POLICY),
      B(TUSDM),
      I(d.amount ?? 100_000_000n),
      I(BigInt(start) * 1000n),
      I(BigInt(d.cliff ?? start) * 1000n),
      I(BigInt(d.end ?? start + 86_400) * 1000n),
      paused === null ? C(1) : C(0, I(BigInt(paused) * 1000n)),
      ...(d.split ? [d.split.group === null ? C(1) : C(0, B(d.split.group)), I(d.split.bps)] : []),
    ),
  );
}

const ref = POLICY + REF_LABEL + ID;
const user = POLICY + USER_LABEL + ID;
const unit = TOKEN_POLICY + TUSDM;

/* ---------------------------------------------------------------- cbor */

test("decodes ints, bytes (definite and chunked), lists, maps and constructors", () => {
  assert.deepEqual(decodePlutusData("1b000001a2697ffc08"), { int: 1797066325000n });
  assert.deepEqual(decodePlutusData("20"), { int: -1n });
  assert.deepEqual(decodePlutusData("5f42abcd41efff"), { bytes: "abcdef" });
  assert.deepEqual(decodePlutusData("d87a80"), { constructor: 1, fields: [] });
  assert.deepEqual(decodePlutusData("9f0102ff"), { list: [{ int: 1n }, { int: 2n }] });
  assert.deepEqual(decodePlutusData("a14100182a"), { map: [{ k: { bytes: "00" }, v: { int: 42n } }] });
  assert.deepEqual(decodePlutusData("d9050280"), { constructor: 9, fields: [] });
  assert.deepEqual(decodePlutusData("c249010000000000000000"), { int: 2n ** 64n });
  assert.throws(() => decodePlutusData("61"), /Not Plutus data|ended/);
  assert.throws(() => decodePlutusData("zz"));
});

test("parses a split stream's group and share, and reads the first deployment's datums as unsplit", () => {
  const group = "ab".repeat(28);
  const d = parseStreamDatum(datum({ split: { group, bps: 3000n } }));
  assert.equal(d.group, group);
  assert.equal(d.shareBps, 3000);
  const single = parseStreamDatum(datum({ split: { group: null, bps: 10_000n } }));
  assert.equal(single.group, null);
  assert.equal(single.shareBps, 10_000);
  const v1 = parseStreamDatum(datum());
  assert.equal(v1.group, null);
  assert.equal(v1.shareBps, 10_000);
});

test("parses a stream datum the way the validator lays it out", () => {
  const d = parseStreamDatum(datum({ paused: T0 + 60, cliff: T0 + 10 }));
  assert.equal(d.name, "Demo stream");
  assert.equal(d.senderKeyHash, SENDER);
  assert.equal(d.senderIsScript, false);
  assert.equal(d.nft, ID);
  assert.equal(d.tokenName, TUSDM);
  assert.equal(d.amount, 100_000_000n);
  assert.equal(d.cliffTime, BigInt(T0 + 10) * 1000n);
  assert.equal(d.pausedAt, BigInt(T0 + 60) * 1000n);
  assert.equal(parseStreamDatum(datum()).pausedAt, null);
});

test("reads the CIP-68 name, or nothing", () => {
  assert.equal(metadataName({ map: [{ k: { bytes: utf("name") }, v: { bytes: utf("Payroll") } }] }), "Payroll");
  assert.equal(metadataName({ map: [] }), null);
  assert.equal(metadataName({ int: 1n }), null);
});

/* ---------------------------------------------------------------- history */

const ds = (d: D = {}): DatumStream => parseStreamDatum(datum(d));
const step = (before: [D, bigint] | null, after: [D, bigint] | null, time = T0 + 100, fee: bigint | null = null): Step => ({
  txHash: "aa".repeat(32),
  time,
  before: before ? { datum: ds(before[0]), locked: before[1], ref: { txHash: "bb".repeat(32), index: 0 } } : null,
  after: after ? { datum: ds(after[0]), locked: after[1] } : null,
  fee,
});

test("classifies each transaction by what it did to the datum and the locked amount", () => {
  assert.equal(classify(step(null, [{}, 100n])).kind, "created");
  const w = classify(step([{}, 100n], [{}, 60n], T0 + 100, 1n));
  assert.deepEqual([w.kind, w.amount, w.fee, w.closes], ["withdraw", 40n, 1n, false]);
  assert.equal(classify(step([{}, 100n], [{ paused: T0 + 50 }, 100n])).kind, "pause");
  assert.equal(classify(step([{ paused: T0 + 50 }, 100n], [{ start: T0 + 30, end: T0 + 30 + 86_400 }, 100n])).kind, "resume");
  const c = classify(step([{}, 100n], [{ amount: 30_000_000n, end: T0 + 100 }, 30n]));
  assert.deepEqual([c.kind, c.amount], ["cancel", 70n]);
  // Closing: after the end it is the last withdraw; before, a cancel that left nothing owed.
  const last = classify(step([{}, 25n], null, T0 + 90_000, null));
  assert.deepEqual([last.kind, last.amount, last.closes], ["withdraw", 25n, true]);
  const shut = classify(step([{}, 100n], null, T0 + 10, null));
  assert.deepEqual([shut.kind, shut.amount, shut.closes], ["cancel", 100n, true]);
  // A tagged fee marks a withdraw even when the clock reads early.
  assert.equal(classify(step([{}, 25n], null, T0 + 10, 1n)).kind, "withdraw");
});

/* ---------------------------------------------------------------- the loader, against a fake provider */

function provider(txs: { hash: string; time: number; utxos: Omit<BfTxUtxos, "hash"> }[], holder: string | null): ChainFetch {
  return async (path) => {
    if (path.startsWith(`assets/${ref}/transactions`)) return txs.length ? { status: 200, body: txs.map((t) => ({ tx_hash: t.hash, block_time: t.time })) } : { status: 404, body: null };
    if (path === `assets/${user}/addresses`) return holder ? { status: 200, body: [{ address: holder, quantity: "1" }] } : { status: 404, body: null };
    const t = txs.find((x) => path === `txs/${x.hash}/utxos`);
    return t ? { status: 200, body: { hash: t.hash, ...t.utxos } } : { status: 404, body: null };
  };
}
const io = (address: string, amounts: Record<string, bigint>, extra: Partial<{ inline_datum: string; tx_hash: string; output_index: number }> = {}) => ({
  address,
  amount: Object.entries(amounts).map(([u, q]) => ({ unit: u, quantity: q.toString() })),
  output_index: 0,
  ...extra,
});
const H1 = "11".repeat(32);
const H2 = "22".repeat(32);
const opts = { network: "preview" as const, policyId: POLICY, id: ID, treasury: TREASURY, scriptAddress: SCRIPT };

const created = { hash: H1, time: T0 + 5, utxos: { inputs: [io(WALLET, { lovelace: 10n })], outputs: [io(SCRIPT, { [unit]: 100_000_000n, [ref]: 1n }, { inline_datum: datum() }), io(WALLET, { [user]: 1n })] } };

test("loads an open stream: name, sender, holder, figures", async () => {
  const r = await loadPublicStream(provider([created], WALLET), opts);
  assert.equal(r.kind, "found");
  if (r.kind !== "found") return;
  assert.equal(r.data.name, "Demo stream");
  assert.equal(r.data.token, "USDM");
  assert.equal(r.data.senderAddress, WALLET);
  assert.equal(r.data.holder, WALLET);
  assert.equal(r.data.closed, null);
  assert.equal(r.data.stream.withdrawn, 0n);
  assert.equal(r.data.stream.start, T0);
  assert.equal(nominalPerDay(r.data.stream), 100_000_000n);
});

test("loads a closed stream from its history: completed, everything paid out", async () => {
  const burn = {
    hash: H2,
    time: T0 + 90_000,
    utxos: {
      inputs: [io(SCRIPT, { [unit]: 100_000_000n, [ref]: 1n }, { inline_datum: datum(), tx_hash: H1, output_index: 0 }), io(WALLET, { [user]: 1n })],
      outputs: [io(TREASURY, { [unit]: 1_000_000n }, { inline_datum: C(0, B(H1), I(0n)) }), io(WALLET, { [unit]: 99_000_000n })],
    },
  };
  const r = await loadPublicStream(provider([created, burn], null), opts);
  assert.equal(r.kind, "found");
  if (r.kind !== "found") return;
  assert.deepEqual(r.data.closed, { kind: "completed", time: T0 + 90_000, txHash: H2 });
  assert.equal(r.data.paidOut, 100_000_000n);
  assert.equal(r.data.events[1]!.fee, 1_000_000n);
  assert.equal(r.data.stream.nft.burned, true);
  assert.equal(r.data.holder, null);
  assert.match(publicStatus(r.data, T0 + 100_000).line ?? "", /^Completed · 100\.00 USDM paid out/);
});

test("an unknown id is missing; a provider failure is an error, not missing", async () => {
  assert.deepEqual(await loadPublicStream(provider([], null), opts), { kind: "missing" });
  assert.deepEqual(await loadPublicStream(provider([created], null), { ...opts, id: "not-an-id" }), { kind: "missing" });
  const down: ChainFetch = async () => ({ status: 502, body: null });
  assert.equal((await loadPublicStream(down, opts)).kind, "error");
  const unreachable: ChainFetch = async () => {
    throw new Error("fetch failed");
  };
  assert.equal((await loadPublicStream(unreachable, opts)).kind, "error");
});

/* ---------------------------------------------------------------- status */

test("status by state: scheduled, cliff, streaming, paused, cancelled", async () => {
  const at = async (d: D) => {
    const c = { ...created, utxos: { ...created.utxos, outputs: [io(SCRIPT, { [unit]: 100_000_000n, [ref]: 1n }, { inline_datum: datum(d) })] } };
    const r = await loadPublicStream(provider([c], WALLET), opts);
    if (r.kind !== "found") throw new Error("not found");
    return r.data;
  };
  const p = await at({ cliff: T0 + 43_200 });
  assert.equal(publicStatus(p, T0 - 10).kind, "scheduled");
  assert.equal(publicStatus(p, T0 - 10).countdownTo, T0);
  const cliff = publicStatus(p, T0 + 100);
  assert.deepEqual([cliff.kind, cliff.shown, cliff.countdownTo], ["cliff", 0n, T0 + 43_200]);
  const live = publicStatus(p, T0 + 64_800);
  assert.deepEqual([live.kind, live.shown, live.live], ["streaming", 75_000_000n, true]);
  assert.equal(publicStatus(p, T0 + 90_000).kind, "done");

  const paused = publicStatus(await at({ paused: T0 + 43_200 }), T0 + 80_000);
  assert.equal(paused.kind, "paused");
  assert.equal(paused.shown, 50_000_000n);
  assert.match(paused.line ?? "", /Paused by the sender on .* · 50\.00 USDM earned/);

  const c = await at({});
  const cancelled = publicStatus({ ...c, cancelled: { time: T0 + 100, txHash: H2 }, stream: { ...c.stream, deposit: 30_000_000n } }, T0 + 200);
  assert.equal(cancelled.kind, "cancelled");
  assert.match(cancelled.line ?? "", /recipient keeps 30\.00 USDM/);
});

test("accrual and the progress bar follow the cliff and the pause", async () => {
  const r = await loadPublicStream(provider([created], WALLET), opts);
  if (r.kind !== "found") throw new Error("not found");
  const s = { ...r.data.stream, cliff: T0 + 21_600 };
  assert.equal(accruedAt(s, T0 + 3600), 0n);
  assert.equal(accruedAt(s, T0 + 43_200), 50_000_000n);
  assert.deepEqual(progressOf(s, T0 + 43_200), { at: 0.5, cliff: 0.25 });
  assert.deepEqual(progressOf({ ...s, pausedAt: T0 + 21_600 }, T0 + 80_000), { at: 0.25, cliff: 0.25 });
});

/* ---------------------------------------------------------------- links and QR */

test("the public link carries the network", () => {
  assert.equal(publicStreamUrl("https://x.app/", ID, "preprod"), `https://x.app/s/${ID}?network=preprod`);
  assert.equal(isStreamId(ID), true);
  assert.equal(isStreamId(ID.toUpperCase()), false);
});

test("QR path merges runs, offsets by the quiet zone, and leaves the badge hole empty", () => {
  const m = [
    [1, 1, 0],
    [0, 1, 1],
    [1, 0, 1],
  ];
  assert.equal(qrPath(3, (r, c) => m[r]![c] === 1, 4), "M4 4h2v1h-2zM5 5h2v1h-2zM4 6h1v1h-1zM6 6h1v1h-1z");
  const all = qrPath(3, () => true, 0, { from: 1, to: 2 });
  assert.equal(all, "M0 0h3v1h-3zM0 1h1v1h-1zM2 1h1v1h-1zM0 2h3v1h-3z");
  const hole = badgeHole(33);
  assert.equal((hole.to - hole.from) % 2, 1);
  assert.equal(hole.from + hole.to, 33);
  assert.ok(hole.from >= 9, "clear of the finder patterns");
});

test("the rate comes from the creating datum, so a cancel doesn't distort it", async () => {
  const cancel = {
    hash: H2,
    time: T0 + 21_600,
    utxos: {
      inputs: [io(SCRIPT, { [unit]: 100_000_000n, [ref]: 1n }, { inline_datum: datum(), tx_hash: H1, output_index: 0 })],
      outputs: [io(SCRIPT, { [unit]: 25_000_000n, [ref]: 1n }, { inline_datum: datum({ amount: 25_000_000n, end: T0 + 21_600 }) })],
    },
  };
  const r = await loadPublicStream(provider([created, cancel], WALLET), opts);
  if (r.kind !== "found") throw new Error("not found");
  assert.equal(r.data.perDay, 100_000_000n);
  assert.equal(r.data.cancelled?.txHash, H2);
  assert.equal(r.data.events[1]!.amount, 75_000_000n);
  assert.match(publicStatus(r.data, T0 + 30_000).line ?? "", /recipient keeps 25\.00 USDM/);
});
