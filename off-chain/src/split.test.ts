import { serializeData, type UTxO } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { DEPLOYMENTS } from "./deployments.js";
import { isStreamError } from "./errors.js";
import { percentToBps } from "./hyperfluid.js";
import {
  checkSplit,
  defaultMetadata,
  groupId,
  nftId,
  parseStream,
  refName,
  splitAmounts,
  stateJson,
  type Stream,
  StreamContract,
  type StreamProvider,
} from "./stream.js";

// Split streams, offline: the validator's rounding rule, the input checks, the group id, the datum codec, and reading
// a group back from the chain.

const day = 86_400_000n;
const t0 = 1_767_225_600_000n;
const seed = { txHash: "bb".repeat(32), outputIndex: 0 };
const A =
  "addr_test1qpeuecd2d0pk4uaw6u2vupa7lu9c8f0qjwpw244xtvlv7j0kc92th8q6s9d3dum97q00westv2p9g753dwpmstrcumksx4qfhl";
const B = "addr_test1vq3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygswahgq5";
const C = "addr_test1vqenxvenxvenxvenxvenxvenxvenxvenxvenxvenxvenxvc9myyf9";
const shared = {
  senderKeyHash: "11".repeat(28),
  tokenPolicy: "c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad",
  tokenName: "5553444d",
  startTime: t0,
  cliffTime: t0,
  endTime: t0 + 30n * day,
};

describe("splitAmounts: the validator's rounding rule", () => {
  it("gives the remainder to the first recipient, so the amounts add up to the total", () => {
    expect(splitAmounts(1_000_000_001n, [5000, 3000, 2000])).toEqual([500_000_001n, 300_000_000n, 200_000_000n]);
    expect(splitAmounts(100n, [3334, 3333, 3333])).toEqual([34n, 33n, 33n]);
    const a = splitAmounts(3_000_000_000n, [5000, 3000, 2000]);
    expect(a.reduce((x, y) => x + y, 0n)).toBe(3_000_000_000n);
  });

  it("refuses shares that don't sum to 10000, a 0 share, 4 recipients, or an amount that rounds to 0", () => {
    const code = (f: () => unknown) => {
      try {
        f();
      } catch (e) {
        return isStreamError(e) ? e.code : "other";
      }
      return "none";
    };
    expect(code(() => splitAmounts(100n, [5000, 4999]))).toBe("BAD_STREAM");
    expect(code(() => splitAmounts(100n, [5000, 5001]))).toBe("BAD_STREAM");
    expect(code(() => splitAmounts(100n, [10_000, 0]))).toBe("BAD_STREAM");
    expect(code(() => splitAmounts(100n, [2500, 2500, 2500, 2500]))).toBe("BAD_STREAM");
    expect(code(() => splitAmounts(1n, [5000, 5000]))).toBe("BAD_STREAM");
    expect(code(() => splitAmounts(100n, [5000.5, 4999.5]))).toBe("BAD_STREAM");
  });
});

describe("checkSplit", () => {
  const split = (recipients: { recipient: string; shareBps: number }[]) => ({ ...shared, total: 3_000_000_000n, recipients });

  it("returns the amounts of a valid split", () => {
    expect(
      checkSplit(
        split([
          { recipient: A, shareBps: 5000 },
          { recipient: B, shareBps: 3000 },
          { recipient: C, shareBps: 2000 },
        ]),
      ),
    ).toEqual([1_500_000_000n, 900_000_000n, 600_000_000n]);
  });

  it("refuses a recipient named twice", () => {
    expect(() =>
      checkSplit(
        split([
          { recipient: A, shareBps: 5000 },
          { recipient: A, shareBps: 5000 },
        ]),
      ),
    ).toThrow(/already in the split/);
  });

  it("refuses ada and a bad schedule, like any stream", () => {
    expect(() => checkSplit({ ...split([{ recipient: A, shareBps: 10_000 }]), tokenPolicy: "", tokenName: "" })).toThrow(/ada/);
    expect(() => checkSplit({ ...split([{ recipient: A, shareBps: 10_000 }]), endTime: t0 })).toThrow(/before endTime/);
  });
});

describe("group id and datum", () => {
  it("matches the validator's group_id, and is never a stream id", () => {
    // Same vector in on-chain/validators/stream.ak (group_id_matches_offchain).
    expect(groupId(seed)).toBe("8378d3f4927fd88909309dd1079b4ce68f64592a10dd523705d13f1c");
    expect(groupId(seed)).not.toBe(nftId(seed, 0));
  });

  it("round-trips the group and share through the datum", () => {
    const s: Stream = { ...shared, nft: nftId(seed, 1), amount: 900_000_000n, pausedAt: null, group: groupId(seed), shareBps: 3000 };
    const utxo: UTxO = {
      input: { txHash: "00".repeat(32), outputIndex: 0 },
      output: { address: A, amount: [], plutusData: serializeData(stateJson(defaultMetadata(s), 1n, s), "JSON") },
    };
    expect(parseStream(utxo).stream).toEqual(s);
    const single = { ...s, group: null, shareBps: 10_000 };
    expect(parseStream({ ...utxo, output: { ...utxo.output, plutusData: serializeData(stateJson(defaultMetadata(single), 1n, single), "JSON") } }).stream).toEqual(single);
  });
});

describe("reading a group", () => {
  it("lists a group's live members, largest share first, and nothing else", async () => {
    const contract = new StreamContract({ provider: {} as StreamProvider, network: "preview", treasury: DEPLOYMENTS.preview.treasury });
    const g = groupId(seed);
    const member = (i: number, amount: bigint, shareBps: number, group: string | null = g): UTxO => {
      const s: Stream = { ...shared, nft: nftId(seed, i), amount, pausedAt: null, group, shareBps };
      return {
        input: { txHash: i.toString(16).padStart(64, "0"), outputIndex: 0 },
        output: {
          address: contract.script.address,
          amount: [
            { unit: "lovelace", quantity: "2000000" },
            { unit: s.tokenPolicy + s.tokenName, quantity: amount.toString() },
            { unit: contract.policyId + refName(s.nft), quantity: "1" },
          ],
          plutusData: serializeData(stateJson(defaultMetadata(s), 1n, s), "JSON"),
        },
      };
    };
    const utxos = [member(2, 600n, 2000), member(0, 1500n, 5000), member(1, 900n, 3000), member(3, 50n, 10_000, null)];
    const provider = { fetchAddressUTxOs: async () => utxos } as unknown as StreamProvider;
    const reader = new StreamContract({ provider, network: "preview", treasury: DEPLOYMENTS.preview.treasury });
    const members = await reader.group(g);
    expect(members.map((m) => m.stream.shareBps)).toEqual([5000, 3000, 2000]);
    expect(await reader.group("00".repeat(28))).toEqual([]);
  });
});

describe("percentToBps (the facade's share input)", () => {
  it("reads percentages with at most 2 decimals", () => {
    expect(percentToBps(50)).toBe(5000);
    expect(percentToBps("33.34")).toBe(3334);
    expect(percentToBps("0.5")).toBe(50);
    expect(() => percentToBps("33.333")).toThrow(/at most 2 decimals/);
    expect(() => percentToBps("-5")).toThrow();
  });
});
