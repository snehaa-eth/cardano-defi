import assert from "node:assert/strict";
import { test } from "node:test";
import type { Stream } from "../../lib/stream.ts";
import { activityFeed, ago, bestMilestone, flowPerDay, historyFeed, incomingShare, laneOf, milestoneOf, pickLanes, sampleLanes } from "./dashMath.ts";

const DAY = 86_400;
const T0 = 1_800_000_000;
const ME = "addr_test1me";
const OTHER = "addr_test1other";
const M = 1_000_000n;

let n = 0;
function stream(over: Partial<Stream> = {}): Stream {
  n += 1;
  return {
    id: `s${String(n).padStart(3, "0")}`,
    name: `Stream ${n}`,
    sender: OTHER,
    recipient: ME,
    token: "USDM",
    deposit: 3000n * M,
    start: T0,
    end: T0 + 30 * DAY,
    cliff: T0,
    withdrawn: 0n,
    pausedAt: null,
    cancelledAt: null,
    nft: { policyId: "p", assetName: "a", burned: false },
    batch: null,
    group: null,
    shareBps: 10_000,
    events: [],
    ...over,
  };
}

test("flowPerDay: real rates in and out, paused streams count zero", () => {
  const now = T0 + 3 * DAY;
  const list = [
    stream(), // in: 100/day
    stream({ sender: ME, recipient: OTHER, deposit: 600n * M }), // out: 20/day
    stream({ pausedAt: T0 + DAY }), // paused: 0
  ];
  const f = flowPerDay(list, ME, now);
  assert.equal(f.inPerDay, 100n * M);
  assert.equal(f.outPerDay, 20n * M);
  assert.equal(f.net, 80n * M);
  assert.equal(f.inCount, 1);
  assert.equal(f.outCount, 1);
});

test("flowPerDay: no wallet, nothing", () => {
  const f = flowPerDay([stream()], null, T0 + DAY);
  assert.equal(f.inPerDay, 0n);
  assert.equal(f.net, 0n);
});

test("laneOf: share, cliff position, day and nominal rate", () => {
  const s = stream({ cliff: T0 + 6 * DAY });
  const l = laneOf(s, ME, T0 + 3 * DAY);
  assert.equal(l.direction, "in");
  assert.equal(l.state, "cliff");
  assert.equal(l.share, 0.1);
  assert.equal(l.cliff, 0.2);
  assert.equal(l.day, 4);
  assert.equal(l.days, 30);
  assert.equal(l.nominalPerDay, 100n * M);
});

test("laneOf: paused is frozen, done is full", () => {
  const p = laneOf(stream({ pausedAt: T0 + 15 * DAY }), ME, T0 + 20 * DAY);
  assert.equal(p.state, "paused");
  assert.equal(p.share, 0.5);
  const d = laneOf(stream(), ME, T0 + 31 * DAY);
  assert.equal(d.state, "done");
  assert.equal(d.share, 1);
});

test("pickLanes: only the wallet's unfinished streams, running first, capped", () => {
  const now = T0 + 3 * DAY;
  const list = [
    stream({ start: T0 + 5 * DAY, cliff: T0 + 5 * DAY, end: T0 + 35 * DAY }), // scheduled
    stream({ pausedAt: T0 + DAY }), // paused
    stream(), // streaming
    stream({ sender: OTHER, recipient: OTHER }), // not mine
    stream({ nft: { policyId: "p", assetName: "a", burned: true } }), // finished
  ];
  const { lanes, total } = pickLanes(list, ME, now, 2);
  assert.equal(total, 3);
  assert.deepEqual(lanes.map((l) => l.state), ["streaming", "paused"]);
});

test("incomingShare: streamed over the incoming deposits", () => {
  const list = [stream(), stream({ sender: ME, recipient: OTHER })];
  assert.equal(incomingShare(list, ME, T0 + 15 * DAY), 0.5);
  assert.equal(incomingShare(list, null, T0 + 15 * DAY), 0);
});

test("activityFeed: newest first across streams, capped", () => {
  const a = stream({ events: [{ kind: "created", time: T0, amount: 1n, txHash: "aa", note: "" }, { kind: "withdraw", time: T0 + 50, amount: 1n, txHash: "bb", note: "" }] });
  const b = stream({ events: [{ kind: "pause", time: T0 + 20, amount: null, txHash: "cc", note: "" }] });
  const feed = activityFeed([a, b], 2);
  assert.deepEqual(feed.map((e) => e.txHash), ["bb", "cc"]);
  assert.equal(feed[1]!.stream.id, b.id);
});

test("historyFeed: only withdraw / pause / resume / cancel, newest first, capped", () => {
  const a = stream({
    events: [
      { kind: "created", time: T0, amount: 1n, txHash: "aa", note: "" },
      { kind: "withdraw", time: T0 + 50, amount: 1n, txHash: "bb", note: "" },
      { kind: "update", time: T0 + 60, amount: null, txHash: "dd", note: "" },
    ],
  });
  const b = stream({ events: [{ kind: "pause", time: T0 + 20, amount: null, txHash: "cc", note: "" }, { kind: "resume", time: T0 + 30, amount: null, txHash: "ee", note: "" }] });
  assert.deepEqual(historyFeed([a, b]).map((e) => e.txHash), ["bb", "ee", "cc"]);
  assert.deepEqual(historyFeed([a, b], 1).map((e) => e.txHash), ["bb"]);
});

test("sampleLanes: unfinished protocol streams, read-only, running first, capped", () => {
  const now = T0 + 3 * DAY;
  const list = [
    stream({ pausedAt: T0 + DAY }),
    stream({ sender: OTHER, recipient: OTHER }),
    stream({ nft: { policyId: "p", assetName: "a", burned: true } }),
  ];
  const lanes = sampleLanes(list, now, 3);
  assert.deepEqual(lanes.map((l) => l.state), ["streaming", "paused"]);
  assert.ok(lanes.every((l) => l.direction === "view"));
  assert.equal(sampleLanes(list, now, 1).length, 1);
});

test("ago: relative time", () => {
  assert.equal(ago(3), "just now");
  assert.equal(ago(42), "42 s ago");
  assert.equal(ago(5 * 60 + 3), "5 min ago");
  assert.equal(ago(3 * 3600), "3 h ago");
  assert.equal(ago(2 * DAY + 5), "2 d ago");
});

test("milestones: the largest round number reached, per token", () => {
  assert.equal(milestoneOf(9n * M), null);
  assert.equal(milestoneOf(100n * M), 100);
  assert.equal(milestoneOf(249n * M), 100);
  const list = [stream(), stream({ token: "DJED", deposit: 30n * M })];
  // 3,000 USDM over 30 days, 3 days in: 300 → 250. DJED: 3 → none.
  assert.deepEqual(bestMilestone(list, ME, T0 + 3 * DAY), { token: "USDM", value: 250 });
  assert.equal(bestMilestone(list, null, T0 + 3 * DAY), null);
});
