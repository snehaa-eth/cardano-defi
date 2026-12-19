import { readFileSync } from "node:fs";

import { serializeData, type UTxO } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "./contract.js";
import { DEPLOYMENTS, NETWORKS } from "./deployments.js";
import { isStreamError, StreamError } from "./errors.js";
import {
  cancelOutcome,
  checkNewStream,
  defaultMetadata,
  heldIds,
  metadataName,
  type NewStream,
  nftId,
  parseStream,
  refName,
  stateJson,
  status,
  type Stream,
  StreamContract,
  type StreamProvider,
  type StreamUtxo,
  userName,
  validityWindow,
} from "./stream.js";

// The SDK surface, offline: deployments, the forNetwork guard, reads against
// an in-memory provider, the status and cancel maths, and input checks.

const day = 86_400_000n;
const t0 = 1_767_225_600_000n;
const USDM = { tokenPolicy: "c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad", tokenName: "5553444d" };
const SENDER = "11".repeat(28);
const RECIPIENT =
  "addr_test1qpeuecd2d0pk4uaw6u2vupa7lu9c8f0qjwpw244xtvlv7j0kc92th8q6s9d3dum97q00westv2p9g753dwpmstrcumksx4qfhl";
const D = DEPLOYMENTS.preview;

const base: Stream = {
  senderKeyHash: SENDER,
  nft: nftId({ txHash: "bb".repeat(32), outputIndex: 0 }),
  ...USDM,
  amount: 1_000_000_000n,
  startTime: t0,
  cliffTime: t0,
  endTime: t0 + 30n * day,
  pausedAt: null,
  group: null,
  shareBps: 10_000,
};

let n = 0;
/** A stream UTxO at the preview script holding `locked` of the asset. */
function streamUtxo(s: Stream, locked = s.amount, opts: { ref?: boolean; address?: string } = {}): StreamUtxo {
  const amount = [
    { unit: "lovelace", quantity: "2000000" },
    { unit: s.tokenPolicy + s.tokenName, quantity: locked.toString() },
  ];
  if (opts.ref !== false) amount.push({ unit: D.scriptHash + refName(s.nft), quantity: "1" });
  const utxo: UTxO = {
    input: { txHash: (n++).toString(16).padStart(64, "0"), outputIndex: 0 },
    output: {
      address: opts.address ?? D.scriptAddress,
      amount,
      plutusData: serializeData(stateJson(defaultMetadata(s), 1n, s), "JSON"),
    },
  };
  return { utxo, stream: s, metadata: {}, version: 1n };
}

describe("deployments", () => {
  it.each(NETWORKS)("%s matches deployments/%s.json", (network) => {
    const file = JSON.parse(readFileSync(new URL(`../deployments/${network}.json`, import.meta.url), "utf8"));
    const d = DEPLOYMENTS[network];
    expect(d.scriptHash).toBe(file.scriptHash);
    expect(d.scriptHash).toBe(file.nftPolicyId);
    expect(d.scriptAddress).toBe(file.scriptAddress);
    expect(d.treasury).toBe(file.treasury);
    expect(d.feeBps).toBe(file.feeBps);
  });

  // A network still on an earlier validator (mainnet, until its migration) must be refused, never silently used.
  const current = (network: (typeof NETWORKS)[number]) => DEPLOYMENTS[network].scriptHash === DEPLOYMENTS.preprod.scriptHash;

  it.runIf(hasBundledBlueprint()).each(NETWORKS.filter(current))("forNetwork(%s) applies to the deployed script", (network) => {
    const c = StreamContract.forNetwork(network, { provider: {} as StreamProvider });
    expect(c.policyId).toBe(DEPLOYMENTS[network].scriptHash);
    expect(c.script.address).toBe(DEPLOYMENTS[network].scriptAddress);
  });

  it.runIf(hasBundledBlueprint() && NETWORKS.some((n) => !current(n)))("refuses a network still on an earlier validator", () => {
    for (const network of NETWORKS.filter((n) => !current(n))) {
      expect(() => StreamContract.forNetwork(network, { provider: {} as StreamProvider })).toThrow(/is not the one deployed/);
    }
  });

  it.runIf(process.env.HYPERFLUID_RELEASE === "1")("a release has every network on this validator", () => {
    expect(NETWORKS.filter((n) => !current(n))).toEqual([]);
  });

  it.runIf(hasBundledBlueprint())("a deployment of one's own gets its own script", () => {
    const own = new StreamContract({ provider: {} as StreamProvider, network: "preview", treasury: D.treasury, feeBps: 50 });
    expect(own.policyId).not.toBe(D.scriptHash);
  });

  it.runIf(hasBundledBlueprint())("refuses a script treasury and an out-of-range fee", () => {
    const bad = (treasury: string, feeBps = 100) => () =>
      new StreamContract({ provider: {} as StreamProvider, network: "preview", treasury, feeBps });
    expect(bad(D.scriptAddress)).toThrow(StreamError);
    expect(bad(D.treasury, 10_001)).toThrow(/feeBps/);
  });

  // A release must carry the validator: run with HYPERFLUID_RELEASE=1 before publishing.
  it.runIf(process.env.HYPERFLUID_RELEASE === "1")("a release bundles the blueprint", () => {
    expect(hasBundledBlueprint()).toBe(true);
  });
});

describe.runIf(hasBundledBlueprint())("reads", () => {
  const holderAddr = RECIPIENT;
  const other = { ...base, nft: nftId({ txHash: "cc".repeat(32), outputIndex: 1 }), senderKeyHash: "22".repeat(28) };
  const s1 = streamUtxo(base);
  const s2 = streamUtxo(other);
  const stray = streamUtxo({ ...base, nft: nftId({ txHash: "dd".repeat(32), outputIndex: 0 }) }, base.amount, { ref: false });
  const scriptUtxos = [s1.utxo, s2.utxo, stray.utxo];
  const wallet: UTxO = {
    input: { txHash: "ee".repeat(32), outputIndex: 0 },
    output: {
      address: holderAddr,
      amount: [
        { unit: "lovelace", quantity: "5000000" },
        { unit: D.scriptHash + userName(other.nft), quantity: "1" },
      ],
    },
  };
  const provider = {
    fetchAddressUTxOs: async (address: string, asset?: string) => {
      const list = address === D.scriptAddress ? scriptUtxos : address === holderAddr ? [wallet] : [];
      return asset ? list.filter((u) => u.output.amount.some((a) => a.unit === asset)) : list;
    },
    fetchAssetAddresses: async (asset: string) =>
      asset === D.scriptHash + userName(other.nft) ? [{ address: holderAddr, quantity: "1" }] : [],
    fetchUTxOs: async (hash: string) => scriptUtxos.filter((u) => u.input.txHash === hash),
  } as unknown as StreamProvider;
  const hf = () => StreamContract.forNetwork("preview", { provider });

  it("lists only UTxOs that hold their own reference token", async () => {
    expect((await hf().streams()).map((su) => su.stream.nft)).toEqual([base.nft, other.nft]);
  });

  it("finds a stream by id, and none for a closed one", async () => {
    expect((await hf().stream(other.nft))?.stream).toEqual(other);
    expect(await hf().stream(stray.stream.nft)).toBeUndefined();
  });

  it("filters by sender key hash or address", async () => {
    expect((await hf().streamsFrom(SENDER)).map((su) => su.stream.nft)).toEqual([base.nft]);
  });

  it("finds what an address receives, and who holds a stream", async () => {
    expect((await hf().streamsHeldBy(holderAddr)).map((su) => su.stream.nft)).toEqual([other.nft]);
    expect(await hf().holderOf(other)).toBe(holderAddr);
    expect(await hf().holderOf(base.nft)).toBeNull();
  });

  it("reads the streams a transaction produced", async () => {
    expect((await hf().streamsIn(s2.utxo.input.txHash)).map((su) => su.stream.nft)).toEqual([other.nft]);
  });

  it("refuses to sign without a wallet", async () => {
    await expect(hf().withdraw(s1, Number(t0 + day), Number(t0 + day + 60_000n))).rejects.toSatisfy((e) =>
      isStreamError(e, "NO_WALLET"),
    );
  });
});

describe("status", () => {
  it("walks the phases", () => {
    const cliffed = streamUtxo({ ...base, startTime: t0, cliffTime: t0 + 7n * day });
    expect(status(cliffed, t0 - 1n).phase).toBe("scheduled");
    expect(status(cliffed, t0 + day).phase).toBe("cliff");
    expect(status(cliffed, t0 + 10n * day).phase).toBe("streaming");
    expect(status(cliffed, t0 + 30n * day).phase).toBe("ended");
    expect(status(streamUtxo({ ...base, pausedAt: t0 + day }), t0 + 2n * day).phase).toBe("paused");
  });

  it("splits a half-withdrawn stream", () => {
    // 300 withdrawn; at day 15, 500 accrued: 200 claimable, 2 fee, 500 back to the sender on cancel.
    const st = status(streamUtxo(base, 700_000_000n), t0 + 15n * day);
    expect(st).toEqual({
      phase: "streaming",
      accrued: 500_000_000n,
      withdrawn: 300_000_000n,
      locked: 700_000_000n,
      claimable: 200_000_000n,
      fee: 2_000_000n,
      refundable: 500_000_000n,
    });
  });

  it("claims nothing before the cliff", () => {
    const st = status(streamUtxo({ ...base, cliffTime: t0 + 7n * day }), t0 + 3n * day);
    expect(st.claimable).toBe(0n);
    expect(st.refundable).toBe(base.amount);
  });
});

describe("cancel (validators/stream.ak)", () => {
  it("caps now at the pause: cancel_paused_stream_freezes_at_the_pause", () => {
    const paused = { ...base, pausedAt: t0 + 10n * day };
    const out = cancelOutcome(streamUtxo(paused), t0 + 20n * day);
    expect(out.now).toBe(t0 + 10n * day);
    expect(out.next).toEqual({ ...base, amount: 333_333_333n, endTime: t0 + 10n * day, pausedAt: null });
    expect(out.owed).toBe(333_333_333n);
  });

  it("caps now at the end: cancel_after_end_leaves_everything_to_the_holder", () => {
    const out = cancelOutcome(streamUtxo(base, 400_000_000n), t0 + 40n * day);
    expect(out.next?.endTime).toBe(base.endTime);
    expect(out.owed).toBe(400_000_000n);
  });

  it("closes before the cliff", () => {
    const out = cancelOutcome(streamUtxo({ ...base, cliffTime: t0 + 7n * day }), t0 + day);
    expect(out.next).toBeNull();
  });
});

describe("inputs", () => {
  const good: NewStream = { ...USDM, recipient: RECIPIENT, amount: 1n, startTime: t0, cliffTime: t0, endTime: t0 + day };
  it.each([
    ["zero amount", { amount: 0n }],
    ["end before start", { endTime: t0 - 1n }],
    ["cliff after end", { cliffTime: t0 + 2n * day }],
    ["cliff before start", { cliffTime: t0 - 1n }],
    ["bad policy", { tokenPolicy: "abc" }],
    ["bad recipient", { recipient: "not-an-address" }],
    ["bad sender", { senderKeyHash: "12" }],
  ] as const)("refuses %s", (_, patch) => {
    expect(() => checkNewStream({ ...good, ...patch })).toThrow(StreamError);
  });

  it("accepts a sound stream", () => {
    expect(() => checkNewStream(good)).not.toThrow();
  });

  it("refuses ada: the validator would pay out the UTxO's minimum ada", () => {
    expect(() => checkNewStream({ ...good, tokenPolicy: "", tokenName: "" })).toThrow(
      expect.objectContaining({ code: "TOKEN_NOT_SUPPORTED" }),
    );
  });
});

describe("helpers", () => {
  it("validityWindow sits on whole seconds", () => {
    expect(validityWindow(1_700_000_000_123)).toEqual({ from: 1_699_999_940_000, until: 1_700_000_300_000 });
  });

  it("heldIds picks this policy's user tokens", () => {
    const units = [D.scriptHash + userName(base.nft), D.scriptHash + refName(base.nft), "ff".repeat(28) + userName(base.nft)];
    expect([...heldIds(D.scriptHash, units)]).toEqual([base.nft]);
  });

  it("reads back the NFT name", () => {
    expect(metadataName(defaultMetadata(base, "March payroll"))).toBe("March payroll");
    expect(metadataName({})).toBeNull();
  });

  it("round-trips a script sender (DAO)", () => {
    const dao: Stream = { ...base, senderIsScript: true };
    expect(parseStream(streamUtxo(dao).utxo).stream).toEqual(dao);
  });

  it("names a non-stream datum", () => {
    const u = streamUtxo(base).utxo;
    expect(() => parseStream({ ...u, output: { ...u.output, plutusData: serializeData({ int: 42 }, "JSON") } })).toThrow(
      /not a stream/,
    );
  });
});
