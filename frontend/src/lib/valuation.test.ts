import assert from "node:assert/strict";
import { test } from "node:test";
import { toRaw } from "./format.ts";
import { applyCancel, applyPause, applyWithdraw, feeOn, unstreamed, withdrawable, type Stream } from "./stream.ts";
import { net, pvFlow, TRUST_PRESETS, trustOf, valueSeries, valueStream, YEAR, type Valuation } from "./valuation.ts";

const DAY = 86_400;
const T0 = 1_800_000_000;

function stream(over: Partial<Stream> = {}): Stream {
  return {
    id: "99ba3507b45b9e455c6c61fad16858906717ab793a5cfb446a2b04a8",
    name: "test",
    sender: "addr_test1sender",
    recipient: "addr_test1recipient",
    token: "USDM",
    deposit: toRaw("100"),
    start: T0,
    end: T0 + 2 * DAY,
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

const parts = (v: Valuation) => {
  const b = v.breakdown;
  return b.claimableNow + b.futurePV + b.timeDiscount + b.cancelRiskDiscount + b.fee;
};

test("the breakdown always sums to face value", () => {
  const s = stream({ cliff: T0 + DAY / 2 });
  for (const now of [T0 - DAY, T0 + 100, T0 + DAY / 2 + 1, T0 + DAY, T0 + 2 * DAY + 5]) {
    const v = valueStream(s, now);
    assert.equal(parts(v), v.faceValue, `at ${now - T0}`);
  }
});

test("zero rate and zero risk: fair value is face net of the 1% fee", () => {
  const s = stream();
  const now = T0 + DAY / 2;
  const v = valueStream(s, now, { rate: 0, hazard: 0 });
  const W = withdrawable(s, now);
  const U = unstreamed(s, now);
  assert.equal(v.faceValue, toRaw("100"));
  assert.equal(v.fairValue, W - feeOn(W) + U - feeOn(U));
  assert.equal(v.breakdown.timeDiscount, 0n);
  assert.equal(v.breakdown.cancelRiskDiscount, 0n);
});

test("a higher cancel hazard lowers the value, and only through the cancel-risk part", () => {
  const s = stream({ end: T0 + 365 * DAY });
  const now = T0 + 30 * DAY;
  const low = valueStream(s, now, { hazard: 0.1 });
  const high = valueStream(s, now, { hazard: 0.4 });
  assert.ok(high.fairValue < low.fairValue);
  assert.ok(high.breakdown.cancelRiskDiscount > low.breakdown.cancelRiskDiscount);
  assert.equal(high.breakdown.timeDiscount, low.breakdown.timeDiscount);
  // What has accrued carries no cancel risk: the claimable part is the same.
  assert.equal(high.breakdown.claimableNow, low.breakdown.claimableNow);
});

test("cancelled: only the claimable remains, no future", () => {
  const s = applyCancel(stream(), T0 + DAY / 2, "tx");
  const v = valueStream(s, T0 + DAY);
  const W = withdrawable(s, T0 + DAY);
  assert.equal(v.basis, "noFuture");
  assert.equal(v.faceValue, W);
  assert.equal(v.fairValue, W - feeOn(W));
  assert.equal(v.breakdown.futurePV, 0n);
  assert.equal(v.until, null);
  // Nothing to discount, whatever the assumptions.
  assert.equal(valueStream(s, T0 + DAY, { rate: 0.3, hazard: 0.5 }).fairValue, v.fairValue);
});

test("a longer stream is discounted more than a short one", () => {
  const short = valueStream(stream({ end: T0 + 30 * DAY }), T0);
  const long = valueStream(stream({ end: T0 + 365 * DAY }), T0);
  assert.ok(long.discountPct > short.discountPct, `${long.discountPct} > ${short.discountPct}`);
});

test("the cliff period earns nothing claimable until the cliff", () => {
  const cliff = T0 + DAY;
  const s = stream({ cliff });
  for (const now of [T0 + 1, T0 + DAY / 2, cliff - 1]) {
    const v = valueStream(s, now);
    assert.equal(v.state, "cliff");
    assert.equal(v.breakdown.claimableNow, 0n);
    assert.equal(v.faceValue, toRaw("100"));
  }
  // Half-way through the cliff, the same stream without a cliff is worth more: its accrued half is already safe.
  const mid = T0 + DAY / 2;
  assert.ok(valueStream(s, mid).fairValue < valueStream(stream(), mid).fairValue);
  // Past the cliff the accrued lump is claimable.
  assert.ok(valueStream(s, cliff + 1).breakdown.claimableNow > 0n);
});

test("scheduled: nothing claimable, the whole deposit discounted from start", () => {
  const v = valueStream(stream(), T0 - 10 * DAY);
  assert.equal(v.state, "scheduled");
  assert.equal(v.breakdown.claimableNow, 0n);
  assert.ok(v.fairValue < valueStream(stream(), T0).fairValue);
});

test("paused: valued at what has accrued, unless we assume it resumes", () => {
  const s = applyPause(stream(), T0 + DAY / 2, "tx");
  const now = T0 + DAY;
  const v = valueStream(s, now);
  const W = withdrawable(s, now);
  assert.equal(v.basis, "accruedOnly");
  assert.equal(v.fairValue, W - feeOn(W));
  assert.equal(v.breakdown.cancelRiskDiscount, unstreamed(s, now));
  const resumed = valueStream(s, now, { pausedResumes: true });
  assert.equal(resumed.basis, "full");
  assert.ok(resumed.fairValue > v.fairValue);
  assert.equal(resumed.until, s.end + (now - s.pausedAt!));
  assert.equal(parts(resumed), resumed.faceValue);
});

test("done and fully withdrawn is worth nothing", () => {
  const s = applyWithdraw(stream(), T0 + 3 * DAY, "tx");
  const v = valueStream(s, T0 + 3 * DAY);
  assert.equal(v.basis, "empty");
  assert.equal(v.faceValue, 0n);
  assert.equal(v.fairValue, 0n);
  assert.equal(v.discountPct, 0);
});

test("pvFlow matches the closed form rate × (1 − e^{−kT}) / k", () => {
  const k = 0.32 / YEAR;
  const T = DAY;
  const amount = 50_000_000n;
  const expected = (50_000_000 / T) * (1 - Math.exp(-k * T)) / k;
  assert.ok(Math.abs(pvFlow({ amount, t1: 0, t2: T }, k) - expected) < 1e-3);
  assert.equal(pvFlow({ amount, t1: 0, t2: T }, 0), 50_000_000);
});

test("sell now vs wait: like with like, net of the fee, and the gap splits exactly", () => {
  const s = stream();
  for (const now of [T0 - DAY, T0 + 100, T0 + DAY, T0 + 2 * DAY - 10]) {
    const v = valueStream(s, now);
    const W = withdrawable(s, now);
    const U = unstreamed(s, now);
    assert.equal(v.wait.earned, v.breakdown.claimableNow);
    assert.equal(v.wait.value, net(W) + net(U), `at ${now - T0}`);
    assert.equal(v.wait.value, v.wait.earned + v.wait.toCome);
    assert.equal(v.wait.gap, v.wait.value - v.fairValue);
    assert.equal(v.wait.gap, v.wait.timeCost + v.wait.riskCost);
    assert.equal(v.wait.fee, feeOn(W) + feeOn(U));
    assert.ok(v.wait.timeCost >= 0n && v.wait.riskCost >= 0n);
  }
});

test("a 2-day stream is a tiny gap, a 1-year stream a big one", () => {
  const short = valueStream(stream(), T0 + DAY / 2);
  assert.ok(short.wait.gapPct > 0 && short.wait.gapPct < 0.2, `2-day gap ${short.wait.gapPct}`);
  const long = valueStream(stream({ deposit: toRaw("12000"), end: T0 + 365 * DAY }), T0 + 1);
  assert.ok(long.wait.gapPct > 12 && long.wait.gapPct < 16, `1-year gap ${long.wait.gapPct}`);
});

test("trust presets map to hazards, and more trust is worth more", () => {
  assert.deepEqual(TRUST_PRESETS.map((t) => t.hazard), [0.05, 0.2, 0.5]);
  assert.equal(trustOf(0.2), "normal");
  assert.equal(trustOf(0.33), null);
  const s = stream({ end: T0 + 365 * DAY });
  const [trusted, normal, unknown] = TRUST_PRESETS.map((t) => valueStream(s, T0 + DAY, { hazard: t.hazard }).fairValue);
  assert.ok(trusted! > normal! && normal! > unknown!);
});

test("paused, cancelled and done have nothing to wait for", () => {
  const paused = valueStream(applyPause(stream(), T0 + DAY / 2, "tx"), T0 + DAY);
  assert.equal(paused.wait.gap, 0n);
  assert.equal(paused.wait.value, paused.fairValue);
  assert.equal(paused.wait.onHold, net(unstreamed(applyPause(stream(), T0 + DAY / 2, "tx"), T0 + DAY)));
  const cancelled = valueStream(applyCancel(stream(), T0 + DAY, "tx"), T0 + DAY + 60);
  assert.equal(cancelled.basis, "noFuture");
  assert.equal(cancelled.wait.gap, 0n);
  assert.equal(cancelled.wait.value, cancelled.fairValue);
});

test("valueSeries runs from the fair value now up to the wait value at the end", () => {
  const s = stream({ deposit: toRaw("12000"), end: T0 + 365 * DAY, cliff: T0 + 30 * DAY });
  const now = T0 + 10 * DAY;
  const v = valueStream(s, now);
  const pts = valueSeries(s, now, {}, 24);
  assert.equal(pts.length, 24);
  assert.equal(pts[0]!.t, now);
  assert.equal(pts[0]!.value, v.fairValue);
  assert.equal(pts.at(-1)!.t, s.end);
  assert.equal(pts.at(-1)!.value, v.wait.value);
  for (const p of pts) assert.ok(p.value <= v.wait.value + 1n);
  assert.deepEqual(valueSeries(applyPause(s, now, "tx"), now + 1), []);
});
