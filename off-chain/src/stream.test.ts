import { serializeData, TxBuilder, UTxO } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "./contract.js";
import {
  accrued,
  defaultMetadata,
  feeOn,
  nftId,
  parseStream,
  stateJson,
  Stream,
  streamScript,
} from "./stream.js";

// Offline: no wallet, no network. Script parameterisation, the datum codec,
// the NFT ids and the accrual maths are pure.

const DEPLOYED = {
  treasury:
    "addr_test1qpeuecd2d0pk4uaw6u2vupa7lu9c8f0qjwpw244xtvlv7j0kc92th8q6s9d3dum97q00westv2p9g753dwpmstrcumksx4qfhl",
  hash: "9d17646e079995c5eb6ef516f25c406044d986386a80ba26f672d320",
  address: "addr_test1wzw3werwq7vet30tdm63dujugpsyfkvx8p4gpw3x7eedxgqstm559",
};

const day = 86_400_000n;
const t0 = 1_767_225_600_000n;
const base: Stream = {
  senderKeyHash: "11".repeat(28),
  nft: nftId({ txHash: "bb".repeat(32), outputIndex: 0 }),
  tokenPolicy: "c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad",
  tokenName: "5553444d",
  amount: 1_000_000_000n,
  startTime: t0,
  cliffTime: t0,
  endTime: t0 + 30n * day,
  pausedAt: null,
  group: null,
  shareBps: 10_000,
};

describe("stream script", () => {
  it.runIf(hasBundledBlueprint())("applies the params to the deployed hash and address", () => {
    const builder = new TxBuilder({ network: "preview", provider: undefined as never });
    const s = streamScript(builder, DEPLOYED.treasury, 100);
    // A change here means the validator (or its params) changed: redeploy and
    // update README.md and frontend/src/lib/chain.ts.
    expect(s.hash).toBe(DEPLOYED.hash);
    expect(s.address).toBe(DEPLOYED.address);
  });
});

describe("NFT ids", () => {
  it("match the on-chain vectors (validators/stream.ak nft_id_matches_offchain)", () => {
    const seed = { txHash: "bb".repeat(32), outputIndex: 3 };
    expect(nftId(seed, 0)).toBe("c339463d132294ae7577a3ea4517cd97829cbc46610e311570405b59");
    expect(nftId(seed, 1)).toBe("15c1d10b6622591a3ab09b12485f910bccf74fc57cca805bee7fbe56");
  });

  it("refuses a seed index above 255", () => {
    expect(() => nftId({ txHash: "bb".repeat(32), outputIndex: 256 })).toThrow();
  });
});

describe("datum codec", () => {
  const utxoWith = (d: Stream): UTxO => ({
    input: { txHash: "aa".repeat(32), outputIndex: 0 },
    output: {
      address: DEPLOYED.address,
      amount: [],
      plutusData: serializeData(stateJson(defaultMetadata(d), 1n, d), "JSON"),
    },
  });

  it("round-trips a running stream with its CIP-68 metadata", () => {
    const su = parseStream(utxoWith(base));
    expect(su.stream).toEqual(base);
    expect(su.version).toBe(1n);
    // The metadata re-encodes to the same datum, so continuations match.
    expect(serializeData(stateJson(su.metadata, su.version, su.stream), "JSON")).toBe(
      utxoWith(base).output.plutusData,
    );
  });

  it("round-trips a paused stream", () => {
    const paused = { ...base, pausedAt: t0 + 5n * day };
    expect(parseStream(utxoWith(paused)).stream).toEqual(paused);
  });
});

describe("accrual maths (mirrors on-chain/lib/stream/helpers.ak)", () => {
  it("is linear and clamped", () => {
    expect(accrued(base, t0 - 1n)).toBe(0n);
    expect(accrued(base, t0 + 15n * day)).toBe(500_000_000n);
    expect(accrued(base, t0 + 31n * day)).toBe(base.amount);
  });

  it("accrues nothing before the cliff", () => {
    const cliffed = { ...base, cliffTime: t0 + 7n * day };
    expect(accrued(cliffed, t0 + 6n * day)).toBe(0n);
    expect(accrued(cliffed, t0 + 15n * day)).toBe(500_000_000n);
  });

  it("freezes while paused", () => {
    const paused = { ...base, pausedAt: t0 + 10n * day };
    expect(accrued(paused, t0 + 20n * day)).toBe(accrued(base, t0 + 10n * day));
  });

  it("floors the 1% fee", () => {
    expect(feeOn(500_000_000n)).toBe(5_000_000n);
    expect(feeOn(99n)).toBe(0n);
  });
});
