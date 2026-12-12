import assert from "node:assert/strict";
import { test } from "node:test";
import { MAINNET_TOKENS, testTicker, tokenOf, tokenUnit, unitString } from "./tokens.ts";

test("mainnet uses the real stablecoins, the testnets the faucet's stand-ins", () => {
  assert.deepEqual(tokenUnit("DJED", "mainnet"), { policy: MAINNET_TOKENS.DJED.policyId, name: MAINNET_TOKENS.DJED.assetName });
  assert.equal(unitString("USDM", "mainnet"), "c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad0014df105553444d");
  assert.notEqual(tokenUnit("USDM", "preview").policy, tokenUnit("USDM", "mainnet").policy);
  assert.equal(unitString("ADA", "mainnet"), "lovelace");
});

test("a unit is recognised whichever network it came from", () => {
  for (const t of ["USDM", "USDCx", "DJED", "iUSD"] as const) {
    for (const n of ["preview", "mainnet"] as const) {
      const u = tokenUnit(t, n);
      assert.equal(tokenOf(u.policy, u.name), t);
    }
  }
  assert.equal(tokenOf("c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad", "5553444d"), null);
});

test("tickers: tUSDM on the testnets, USDM on mainnet", () => {
  assert.equal(testTicker("USDM", "preview"), "tUSDM");
  assert.equal(testTicker("USDM", "mainnet"), "USDM");
  assert.equal(testTicker("ADA", "mainnet"), "ADA");
});
