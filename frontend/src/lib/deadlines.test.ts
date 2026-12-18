import assert from "node:assert/strict";
import { test } from "node:test";
import { DEADLINE_MS, HORIZON_MS, pastHorizon } from "./deadlines.ts";
import { NETWORK_IDS } from "./networks.ts";

test("every network's proposal deadline sits well inside the chain's forecast horizon", () => {
  for (const n of NETWORK_IDS) assert.ok(DEADLINE_MS[n] + 15 * 60_000 <= HORIZON_MS[n] * 0.75, n);
});

test("pastHorizon: a 7-day deadline can't land; a deadline the app sets can", () => {
  const now = Date.parse("2026-12-18T09:00:00Z");
  assert.equal(pastHorizon(now + 7 * 86400_000, "preprod", now), true);
  assert.equal(pastHorizon(now + 48 * 3600_000, "preprod", now), true);
  for (const n of NETWORK_IDS) assert.equal(pastHorizon(now + DEADLINE_MS[n], n, now), false, n);
});
