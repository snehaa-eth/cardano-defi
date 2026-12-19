import assert from "node:assert/strict";
import { test } from "node:test";
import { actionFromParams } from "./orgParams.ts";

const stored = (x: unknown) => JSON.parse(JSON.stringify(x, (_k, v) => (typeof v === "bigint" ? v.toString() : v))) as Record<string, unknown>;

test("a stored create or split action comes back with its amounts as bigints", () => {
  const create = { kind: "create", token: "USDCx", start: 1, end: 2, cliff: 1, streams: [{ recipient: "addr_test1x", amount: 12_000_000n, name: "Ana" }] };
  assert.deepEqual(actionFromParams(stored(create)), create);
  const split = { kind: "split", token: "USDCx", start: 1, end: 2, cliff: 1, name: "S", total: 90_000_000n, recipients: [{ address: "a", shareBps: 10_000 }] };
  assert.deepEqual(actionFromParams(stored(split)), split);
  assert.deepEqual(actionFromParams(stored({ kind: "cancel", ids: ["ab"] })), { kind: "cancel", ids: ["ab"] });
});

test("a proposal made outside the app can't be rebuilt from its params", () => {
  assert.throws(() => actionFromParams({ label: "org create" }), /wasn't made in the app/);
  assert.throws(() => actionFromParams({ kind: "pause" }), /wasn't made in the app/);
});
