import { serializeData, type UTxO } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "./contract.js";
import { DEPLOYMENTS } from "./deployments.js";
import { isStreamError } from "./errors.js";
import { Hyperfluid, HyperStream } from "./hyperfluid.js";
import { defaultMetadata, nftId, refName, stateJson, type Stream, StreamContract, type StreamProvider, type StreamUtxo, userName } from "./stream.js";
import { durationMs, fromBaseUnits, resolveToken, toBaseUnits, toTime, TOKENS, tokenOf } from "./tokens.js";

// The high-level layer, offline: token registry and exact amounts, times, the
// stream object's numbers, the holder rule on a built transaction, the wallet
// network check, script senders, and batch splitting.

const day = 86_400_000n;
const t0 = 1_767_225_600_000n;
const D = DEPLOYMENTS.preview;
const USDM = TOKENS.preview.find((t) => t.symbol === "USDM")!;

const base: Stream = {
  senderKeyHash: "11".repeat(28),
  nft: nftId({ txHash: "bb".repeat(32), outputIndex: 0 }),
  tokenPolicy: USDM.policyId,
  tokenName: USDM.assetName,
  amount: 1_000_000_000n,
  startTime: t0,
  cliffTime: t0,
  endTime: t0 + 30n * day,
  pausedAt: null,
  group: null,
  shareBps: 10_000,
};

const datum = (s: Stream, label?: string) => serializeData(stateJson(defaultMetadata(s, label), 1n, s), "JSON");
function su(s: Stream, locked = s.amount): StreamUtxo {
  const utxo: UTxO = {
    input: { txHash: "aa".repeat(32), outputIndex: 0 },
    output: {
      address: D.scriptAddress,
      amount: [
        { unit: "lovelace", quantity: "2000000" },
        { unit: s.tokenPolicy + s.tokenName, quantity: locked.toString() },
        { unit: D.scriptHash + refName(s.nft), quantity: "1" },
      ],
      plutusData: datum(s, "March payroll"),
    },
  };
  return { utxo, stream: s, metadata: defaultMetadata(s, "March payroll"), version: 1n };
}

describe("tokens and amounts", () => {
  it("parses decimal strings exactly", () => {
    expect(toBaseUnits("1000", 6)).toBe(1_000_000_000n);
    expect(toBaseUnits("1000.5", 6)).toBe(1_000_500_000n);
    expect(toBaseUnits("0.000001", 6)).toBe(1n);
    expect(toBaseUnits("1,200.25", 6)).toBe(1_200_250_000n);
    expect(toBaseUnits(42n, 6)).toBe(42n);
    expect(fromBaseUnits(1_000_500_000n, 6)).toBe("1000.5");
    expect(fromBaseUnits(1n, 6)).toBe("0.000001");
  });

  it.each(["1.0000001", "-5", "0", "1e3", "abc", ""])("refuses %j", (a) => {
    expect(() => toBaseUnits(a, 6)).toThrow(/decimal|positive|decimals/);
  });

  it("resolves tickers per network, by policy and asset name", () => {
    expect(resolveToken("preview", "USDM").assetName).toBe("745553444d"); // "tUSDM", the faucet's stand-in
    expect(resolveToken("mainnet", "USDM").policyId).toBe("c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad");
    expect(resolveToken("preprod", "tUSDM").policyId).toBe("e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9");
    // A look-alike: same ticker, another policy, is not the listed token.
    expect(tokenOf("mainnet", "ff".repeat(28), "0014df105553444d")).toBeNull();
  });

  it("refuses ada and unlisted tickers", () => {
    expect(() => resolveToken("preview", "ADA")).toThrow(expect.objectContaining({ code: "TOKEN_NOT_SUPPORTED" }));
    expect(() => resolveToken("preview", "tUSDM")).toThrow(expect.objectContaining({ code: "TOKEN_NOT_SUPPORTED" }));
  });

  it("takes a custom token by policy, asset name and decimals", () => {
    const t = resolveToken("preview", { policyId: "AB".repeat(28), assetName: "4142", decimals: 2 });
    expect(t).toMatchObject({ policyId: "ab".repeat(28), assetName: "4142", decimals: 2 });
  });
});

describe("times", () => {
  it("lands on whole seconds", () => {
    expect(toTime("now", 1_700_000_000_999)).toBe(1_700_000_000_000n);
    expect(toTime({ in: { days: 1 } }, 1_700_000_000_000)).toBe(1_700_086_400_000n);
    expect(durationMs({ days: 30, hours: 1 })).toBe(30n * day + 3_600_000n);
  });
});

describe("HyperStream", () => {
  const s = new HyperStream(su(base, 700_000_000n), "preview", "addr_test1…");
  it("works out the validator's numbers", () => {
    expect(s.token?.symbol).toBe("USDM");
    expect(s.name).toBe("March payroll");
    expect(s.withdrawn).toBe(300_000_000n);
    expect(s.accrued(t0 + 15n * day)).toBe(500_000_000n);
    expect(s.claimable(t0 + 15n * day)).toBe(200_000_000n);
    expect(s.phase(t0 + 15n * day)).toBe("streaming");
    expect(s.ratePerSecond()).toBe(385n); // 1,000 USDM over 30 days: 0.000385 USDM a second
    expect(s.format(s.claimable(t0 + 15n * day))).toBe("200");
  });

  it("rates nothing while paused", () => {
    expect(new HyperStream(su({ ...base, pausedAt: t0 + day }), "preview").ratePerSecond()).toBe(0n);
  });
});

describe.runIf(hasBundledBlueprint())("Hyperfluid", () => {
  const provider = {
    fetchAddressUTxOs: async () => [su(base).utxo],
    fetchAssetAddresses: async () => [{ address: "addr_test1qholder", quantity: "1" }],
  } as unknown as StreamProvider;

  it("connects to the canonical deployment", async () => {
    const hf = await Hyperfluid.connect({ network: "preview", provider });
    expect(hf.contract.policyId).toBe(D.scriptHash);
    const s = await hf.get(base.nft);
    expect(s.holder).toBe("addr_test1qholder");
    await expect(hf.get("00".repeat(28))).rejects.toSatisfy((e) => isStreamError(e, "STREAM_NOT_FOUND"));
  });

  it("refuses a wallet on the other network", async () => {
    const mainnetWallet = { getNetworkId: async () => 1, getChangeAddress: async () => "" };
    await expect(Hyperfluid.connect({ network: "preview", provider, wallet: mainnetWallet as never })).rejects.toSatisfy((e) =>
      isStreamError(e, "WRONG_NETWORK"),
    );
    const testnetWallet = { getNetworkId: async () => 0, getChangeAddress: async () => "" };
    await expect(Hyperfluid.connect({ network: "preview", provider, wallet: testnetWallet as never })).resolves.toBeInstanceOf(Hyperfluid);
  });

  it("refuses a malformed partner tag", async () => {
    await expect(Hyperfluid.connect({ network: "preview", provider, partner: "acme payroll!" })).rejects.toSatisfy((e) =>
      isStreamError(e, "BAD_PARAMS"),
    );
  });

  it("splits a batch at 5 per transaction", async () => {
    const hf = await Hyperfluid.connect({ network: "preview", provider });
    expect(hf.batchSize(12)).toEqual({ transactions: 3, perTransaction: 5 });
  });

  describe("the holder rule, on the built transaction", () => {
    const until = t0 + 20n * day;
    const paused = { ...base, pausedAt: t0 + 10n * day }; // 333.333333 USDM earned, none withdrawn
    const out = (s: Stream, qty: bigint) => ({
      txHash: "cc".repeat(32),
      outputIndex: 0,
      address: D.scriptAddress,
      value: { lovelace: 2_000_000n, [s.tokenPolicy + s.tokenName]: qty, [D.scriptHash + refName(s.nft)]: 1n },
      datum: { type: "inline", data: { type: "CBOR", content: datum(s) } },
    });
    const check = async (outputs: object[]) => {
      const hf = await Hyperfluid.connect({ network: "preview", provider });
      return () => (hf as unknown as { holderSafe: (a: StreamUtxo[], b: object, c: bigint) => void }).holderSafe([su(paused)], { outputs, txHash: "cc".repeat(32) }, until);
    };

    it("passes the validator's cancel (end at the pause)", async () => {
      const next = { ...paused, amount: 333_333_333n, endTime: t0 + 10n * day, pausedAt: null };
      expect(await check([out(next, 333_333_333n)])).not.toThrow();
    });

    it("refuses a cancel that stretches the schedule", async () => {
      const stretched = { ...paused, amount: 333_333_333n, endTime: t0 + 40n * day, pausedAt: null };
      expect(await check([out(stretched, 333_333_333n)])).toThrow(expect.objectContaining({ code: "UNSAFE_FOR_HOLDER" }));
    });

    it("refuses closing a stream that still owes", async () => {
      expect(await check([])).toThrow(expect.objectContaining({ code: "UNSAFE_FOR_HOLDER" }));
    });
  });
});

describe.runIf(hasBundledBlueprint())("script senders (DAO, multisig)", () => {
  it("need their withdraw-0", async () => {
    const c = StreamContract.forNetwork("preview", { provider: {} as StreamProvider, wallet: {} as never });
    const dao = su({ ...base, senderIsScript: true, senderKeyHash: "ab".repeat(28) });
    await expect(c.cancel(dao, Number(t0), Number(t0 + 60_000n))).rejects.toSatisfy((e) => isStreamError(e, "NEEDS_AUTHORIZATION"));
    await expect(c.pause(dao, Number(t0), Number(t0 + 60_000n))).rejects.toSatisfy((e) => isStreamError(e, "NEEDS_AUTHORIZATION"));
  });

  it("and the user token's unit is policy + 000de140 + id", () => {
    const c = StreamContract.forNetwork("preview", { provider: {} as StreamProvider });
    expect(c.userUnit(base)).toBe(D.scriptHash + userName(base.nft));
  });
});
