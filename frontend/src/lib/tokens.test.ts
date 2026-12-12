import assert from "node:assert/strict";
import { test } from "node:test";
import { FAUCET_TOKENS, ISSUER_TEST_TOKENS, MAINNET_TOKENS, testTicker, tokenOf, tokenOn, tokensOn, tokenUnit, unitString } from "./tokens.ts";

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

test("Moneta's tUSDM is offered on Preprod only, under its own policy", () => {
  assert.equal(unitString("tUSDM", "preprod"), "e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c90014df10745553444d");
  assert.ok(tokensOn("preprod").includes("tUSDM"));
  assert.ok(!tokensOn("preview").includes("tUSDM"));
  assert.ok(!tokensOn("mainnet").includes("tUSDM"));
  assert.equal(tokenOn("tUSDM", "mainnet"), false);
  assert.throws(() => tokenUnit("tUSDM", "preview"));
  const u = ISSUER_TEST_TOKENS.tUSDM;
  assert.equal(tokenOf(u.policyId, u.assetName), "tUSDM");
  // The faucet's own tUSDM is still USDM, and the faucet never mints Moneta's.
  assert.equal(tokenOf(tokenUnit("USDM", "preprod").policy, tokenUnit("USDM", "preprod").name), "USDM");
  assert.ok(!(FAUCET_TOKENS as readonly string[]).includes("tUSDM"));
});
