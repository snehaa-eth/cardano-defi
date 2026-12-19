import assert from "node:assert/strict";
import { test } from "node:test";
import { bpsToPercent, evenShares, percentToBps, splitAmounts } from "./split.ts";

test("the rounding remainder goes to the first recipient; the amounts add up to the total", () => {
  assert.deepEqual(splitAmounts(1_000_000_001n, [5000, 3000, 2000]), [500_000_001n, 300_000_000n, 200_000_000n]);
  assert.deepEqual(splitAmounts(100n, [3334, 3333, 3333]), [34n, 33n, 33n]);
  const a = splitAmounts(3_000_000_000n, [5000, 3000, 2000]);
  assert.equal(a.reduce((x, y) => x + y, 0n), 3_000_000_000n);
});

test("shares must be 1 to 3 positive whole basis points summing to 10000", () => {
  assert.throws(() => splitAmounts(100n, [5000, 4999]), /99.99%/);
  assert.throws(() => splitAmounts(100n, [5000, 5001]), /100.01%/);
  assert.throws(() => splitAmounts(100n, [10_000, 0]), /above 0/);
  assert.throws(() => splitAmounts(100n, [2500, 2500, 2500, 2500]), /1 to 3/);
  assert.throws(() => splitAmounts(1n, [5000, 5000]), /rounds to 0/);
});

test("percentages read to basis points", () => {
  assert.equal(percentToBps("50"), 5000);
  assert.equal(percentToBps("33.34"), 3334);
  assert.equal(percentToBps("0.5"), 50);
  assert.equal(percentToBps("33.333"), null);
  assert.equal(percentToBps("101"), null);
  assert.equal(percentToBps("abc"), null);
  assert.equal(bpsToPercent(3334), "33.34");
  assert.equal(bpsToPercent(3330), "33.3");
  assert.equal(bpsToPercent(5000), "50");
});

test("split evenly fills 33.34 / 33.33 / 33.33", () => {
  assert.deepEqual(evenShares(3), ["33.34", "33.33", "33.33"]);
  assert.deepEqual(evenShares(2), ["50", "50"]);
  assert.deepEqual(evenShares(1), ["100"]);
});
