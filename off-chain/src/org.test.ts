import { pubKeyAddress, scriptAddress, serializeAddressObj } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import { isStreamError } from "./errors.js";
import { createOrg, suggestedThreshold, treasury } from "./org.js";

const key = (b: string) => b.repeat(28);
const addr = (b: string, net = 0, stake?: string) => serializeAddressObj(pubKeyAddress(key(b), stake), net);
const five = ["ee", "aa", "cc", "dd", "bb"].map((b) => addr(b));
const bad = (f: () => unknown) => expect(f).toThrow(expect.objectContaining({ code: "BAD_ORG" }));

describe("createOrg", () => {
  it("builds a 3-of-5 treasury with its address at once", () => {
    const org = createOrg({ name: "Acme DAO", admins: five, threshold: 3, network: "preprod" });
    expect(org.admins.map((a) => a.keyHash)).toEqual(["aa", "bb", "cc", "dd", "ee"].map(key));
    expect(org.script).toEqual({
      type: "atLeast",
      required: 3,
      scripts: ["aa", "bb", "cc", "dd", "ee"].map((b) => ({ type: "sig", keyHash: key(b) })),
    });
    expect(org.scriptHash).toMatch(/^[0-9a-f]{56}$/);
    expect(org.address.startsWith("addr_test1w")).toBe(true);
    expect(org.warnings).toEqual([]);
  });

  it("gives the same treasury whatever order the admins are entered in", () => {
    const a = createOrg({ name: "X", admins: five, threshold: 3, network: "preview" });
    const b = createOrg({ name: "X", admins: [...five].reverse(), threshold: 3, network: "preview" });
    expect(b.scriptHash).toBe(a.scriptHash);
    expect(b.address).toBe(a.address);
    expect(treasury(a.admins.map((x) => x.keyHash), 3, "preview").scriptHash).toBe(a.scriptHash);
  });

  it("a different threshold is a different treasury", () => {
    const a = createOrg({ name: "X", admins: five, threshold: 3, network: "preview" });
    const b = createOrg({ name: "X", admins: five, threshold: 4, network: "preview" });
    expect(b.scriptHash).not.toBe(a.scriptHash);
  });

  it("an admin's base address counts by its payment key alone", () => {
    const withStake = addr("aa", 0, key("99"));
    const org = createOrg({ name: "X", admins: [withStake, addr("bb")], threshold: 2, network: "preview" });
    expect(org.admins.find((a) => a.address === withStake)?.keyHash).toBe(key("aa"));
  });

  it("warns for M = N and for M = 1", () => {
    expect(createOrg({ name: "X", admins: five.slice(0, 3), threshold: 3, network: "preview" }).warnings).toEqual(["ALL_REQUIRED"]);
    expect(createOrg({ name: "X", admins: five.slice(0, 3), threshold: 1, network: "preview" }).warnings).toEqual(["SINGLE_SIGNER"]);
  });

  it("refuses duplicates, even through a different stake part", () => {
    bad(() => createOrg({ name: "X", admins: [addr("aa"), addr("aa", 0, key("99"))], threshold: 2, network: "preview" }));
  });

  it("refuses a script address as an admin", () => {
    bad(() => createOrg({ name: "X", admins: [addr("aa"), serializeAddressObj(scriptAddress(key("cc")), 0)], threshold: 2, network: "preview" }));
  });

  it("refuses an address of the other network", () => {
    bad(() => createOrg({ name: "X", admins: [addr("aa"), addr("bb", 1)], threshold: 2, network: "preview" }));
    bad(() => createOrg({ name: "X", admins: [addr("aa", 1), addr("bb", 1)], threshold: 2, network: "preprod" }));
    expect(createOrg({ name: "X", admins: [addr("aa", 1), addr("bb", 1)], threshold: 2, network: "mainnet" }).address.startsWith("addr1w")).toBe(true);
  });

  it("refuses too few or too many admins, a bad threshold and a bad name", () => {
    bad(() => createOrg({ name: "X", admins: [addr("aa")], threshold: 1, network: "preview" }));
    const eleven = Array.from({ length: 11 }, (_, i) => addr((i + 16).toString(16)));
    bad(() => createOrg({ name: "X", admins: eleven, threshold: 6, network: "preview" }));
    bad(() => createOrg({ name: "X", admins: five, threshold: 6, network: "preview" }));
    bad(() => createOrg({ name: "X", admins: five, threshold: 0, network: "preview" }));
    bad(() => createOrg({ name: "X", admins: five, threshold: 2.5, network: "preview" }));
    bad(() => createOrg({ name: "  ", admins: five, threshold: 3, network: "preview" }));
    bad(() => createOrg({ name: "é".repeat(33), admins: five, threshold: 3, network: "preview" }));
  });

  it("errors carry the BAD_ORG code", () => {
    try {
      createOrg({ name: "", admins: five, threshold: 3, network: "preview" });
    } catch (e) {
      expect(isStreamError(e, "BAD_ORG")).toBe(true);
    }
  });

  it("suggests a majority: 2 of 2, 2 of 3, 3 of 4, 3 of 5, 6 of 10", () => {
    expect([2, 3, 4, 5, 10].map(suggestedThreshold)).toEqual([2, 2, 3, 3, 6]);
  });
});

import type { UTxO } from "@meshsdk/core";
import { COLLATERAL_LOVELACE, pickCollateral, selectTreasuryUtxos } from "./org.js";

const U = "c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad" + "5553444d";
const utxo = (i: number, lovelace: bigint, tokens: Record<string, bigint> = {}): UTxO => ({
  input: { txHash: "aa".repeat(32), outputIndex: i },
  output: {
    address: "addr_test1w",
    amount: [
      { unit: "lovelace", quantity: lovelace.toString() },
      ...Object.entries(tokens).map(([unit, q]) => ({ unit, quantity: q.toString() })),
    ],
  },
});

describe("selectTreasuryUtxos", () => {
  const pool = [utxo(0, 2_000_000n, { [U]: 40n }), utxo(1, 3_000_000n, { [U]: 70n }), utxo(2, 20_000_000n), utxo(3, 1_500_000n)];

  it("takes the largest token holders first, then ada for the buffer", () => {
    const picked = selectTreasuryUtxos(pool, { [U]: 60n });
    expect(picked.map((u) => u.input.outputIndex)).toEqual([1, 2]);
  });

  it("takes both token holders when one is not enough", () => {
    // 2 + 3 ada already cover the 5 ada buffer: no third UTxO.
    expect(selectTreasuryUtxos(pool, { [U]: 100n }).map((u) => u.input.outputIndex).sort()).toEqual([0, 1]);
  });

  it("a sender action needs only ada for the fee", () => {
    expect(selectTreasuryUtxos(pool).map((u) => u.input.outputIndex)).toEqual([2]);
  });

  it("refuses when the treasury is short", () => {
    expect(() => selectTreasuryUtxos(pool, { [U]: 111n })).toThrow(expect.objectContaining({ code: "TREASURY_SHORT" }));
    expect(() => selectTreasuryUtxos([utxo(0, 1_000_000n)])).toThrow(expect.objectContaining({ code: "TREASURY_SHORT" }));
  });
});

describe("pickCollateral", () => {
  it("picks the smallest pure-ada UTxO of at least 5 ada", () => {
    const w = [utxo(0, 50_000_000n), utxo(1, 6_000_000n), utxo(2, 4_000_000n), utxo(3, 9_000_000n, { [U]: 1n })];
    expect(pickCollateral(w)?.input.outputIndex).toBe(1);
    expect(pickCollateral([utxo(0, COLLATERAL_LOVELACE - 1n)])).toBeUndefined();
  });
});
