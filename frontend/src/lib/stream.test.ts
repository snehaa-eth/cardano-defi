import assert from "node:assert/strict";
import { test } from "node:test";
import { amt, percent, toRaw } from "./format.ts";
import {
  dayOf, feeOn, nftLabel,
  applyCancel, applyPause, applyRebalance, applyResume, applyWithdraw, state, streamed, withdrawable, type Stream,
} from "./stream.ts";

const DAY = 86_400;
const T0 = 1_800_000_000;

function stream(over: Partial<Stream> = {}): Stream {
  return {
    id: "S-T",
    name: "test",
    sender: "addr_test1sender",
    recipient: "addr_test1recipient",
    token: "USDM",
    deposit: toRaw("3000"),
    base: 0n,
    start: T0,
    end: T0 + 30 * DAY,
    cliff: T0,
    withdrawn: 0n,
    pausedAt: null,
    cancelledAt: null,
    settled: null,
    nft: { no: 42, policyId: "p", assetName: "a", burned: false },
    batch: null,
    events: [],
    ...over,
  };
}

test("linear: deposit × elapsed ÷ duration, clamped to the window", () => {
  const s = stream();
  assert.equal(streamed(s, T0 - 10), 0n);
  assert.equal(streamed(s, T0 + 15 * DAY), toRaw("1500"));
  assert.equal(streamed(s, T0 + 31 * DAY), toRaw("3000"));
  assert.equal(state(s, T0 + 31 * DAY), "done");
});

test("cliff: accrues from start but nothing is withdrawable before the cliff", () => {
  const s = stream({ cliff: T0 + 7 * DAY });
  assert.equal(state(s, T0 + DAY), "cliff");
  assert.ok(streamed(s, T0 + DAY) > 0n);
  assert.equal(withdrawable(s, T0 + DAY), 0n);
  assert.equal(withdrawable(s, T0 + 10 * DAY), toRaw("1000"));
});

test("withdraw pays accrued and keeps streaming", () => {
  const s = applyWithdraw(stream(), T0 + 10 * DAY, "tx");
  assert.equal(s.withdrawn, toRaw("1000"));
  assert.equal(withdrawable(s, T0 + 10 * DAY), 0n);
  assert.equal(withdrawable(s, T0 + 20 * DAY), toRaw("1000"));
  assert.throws(() => applyWithdraw(s, T0 + 10 * DAY, "tx2"));
  // A clock a moment behind the withdrawal reads zero, not a negative amount.
  assert.equal(withdrawable(s, T0 + 10 * DAY - 1), 0n);
});

test("cancel: recipient keeps earned, sender gets the rest, figures frozen", () => {
  const s = applyCancel(applyWithdraw(stream(), T0 + 5 * DAY, "w"), T0 + 10 * DAY, "c");
  assert.equal(s.withdrawn, toRaw("1000"));
  assert.equal(s.events.at(-1)!.amount, toRaw("2000"));
  assert.equal(state(s, T0 + 20 * DAY), "cancelled");
  assert.equal(streamed(s, T0 + 20 * DAY), toRaw("1000"));
  assert.equal(s.nft.burned, true);
});

test("cancel before the cliff refunds the whole deposit", () => {
  const s = applyCancel(stream({ cliff: T0 + 7 * DAY }), T0 + 3 * DAY, "c");
  assert.equal(s.withdrawn, 0n);
  assert.equal(s.events.at(-1)!.amount, toRaw("3000"));
});

test("pause freezes accrual; resume keeps the rate and pushes the end out", () => {
  const p = applyPause(stream(), T0 + 10 * DAY, "p");
  assert.equal(streamed(p, T0 + 15 * DAY), toRaw("1000"));
  const r = applyResume(p, T0 + 15 * DAY, "r");
  assert.equal(r.end, T0 + 35 * DAY);
  assert.equal(streamed(r, T0 + 15 * DAY), toRaw("1000"));
  assert.equal(streamed(r, T0 + 25 * DAY), toRaw("2000"));
  assert.equal(streamed(r, T0 + 35 * DAY), toRaw("3000"));
});

test("rebalance keeps what streamed and spreads the rest to the new end", () => {
  const r = applyRebalance(stream(), T0 + 10 * DAY, T0 + 50 * DAY, "rb");
  assert.equal(streamed(r, T0 + 10 * DAY), toRaw("1000"));
  assert.equal(streamed(r, T0 + 30 * DAY), toRaw("2000"));
  assert.equal(streamed(r, T0 + 50 * DAY), toRaw("3000"));
});

test("format rounds streamed money down", () => {
  assert.equal(amt(toRaw("1.999999"), "headline"), "1.99");
  assert.equal(percent(toRaw("2999.99"), toRaw("3000")), "99.9%");
  assert.equal(percent(toRaw("342.17"), toRaw("1000")), "34.2%");
});

test("spec figures: 1,000 USDM over 30 days, day 11", () => {
  const s = stream({ deposit: toRaw("1000") });
  const t = T0 + 10.2651 * DAY;
  assert.equal(amt(withdrawable(s, t), "headline"), "342.17");
  assert.deepEqual(dayOf(s, t), { day: 11, total: 30 });
  assert.equal(amt(feeOn(toRaw("1000")), "headline"), "10.00");
  assert.equal(amt(feeOn(toRaw("342.17")), "headline"), "3.42");
  assert.equal(nftLabel(42), "#042");
});

test("withdraw records the 1% fee on the gross payout", () => {
  const s = applyWithdraw(stream(), T0 + 10 * DAY, "tx");
  assert.equal(s.events.at(-1)!.fee, toRaw("10"));
});
