import { serializeData, type UTxO } from "@meshsdk/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BatchError, type BatchState, isBatchError } from "./batch.js";
import { hasBundledBlueprint } from "./contract.js";
import { DEPLOYMENTS } from "./deployments.js";
import { isStreamError } from "./errors.js";
import { eventOf, isNotFound } from "./history.js";
import { Hyperfluid, HyperStream, type Prepared, publicUrl, quote } from "./hyperfluid.js";
import { checkAddress, parseRecipients } from "./recipients.js";
import { defaultMetadata, nftId, refName, stateJson, type Stream, type StreamProvider, type StreamUtxo, userName } from "./stream.js";
import { toBaseUnits, TOKENS } from "./tokens.js";
import { valueOf } from "./valuation.js";
import type { WatchEvent } from "./watch.js";

// Quotes, payment checks, safe payroll, history, watching, valuation and
// recipient lists, offline.

const day = 86_400_000n;
const t0 = 1_767_225_600_000n;
const D = DEPLOYMENTS.preview;
const USDM = TOKENS.preview.find((t) => t.symbol === "USDM")!;
const DJED = TOKENS.preview.find((t) => t.symbol === "DJED")!;
const ALICE = D.treasury;
const BOB = "addr_test1qr8dw6e9ka62gfcnf764nzf97wkh2g8sa2nzq0ecjkl5npd6ge9t8cd7c6pzyafh09zsaxq5d8p94cguyqsmx9w0qcqsjfmsfp";
const SENDER = "11".repeat(28);

const make = (i: number, over: Partial<Stream> = {}): Stream => ({
  senderKeyHash: SENDER,
  nft: nftId({ txHash: "bb".repeat(32), outputIndex: i }),
  tokenPolicy: USDM.policyId,
  tokenName: USDM.assetName,
  amount: 300_000_000n,
  startTime: t0,
  cliffTime: t0,
  endTime: t0 + 30n * day,
  pausedAt: null,
  ...over,
});
const unit = (s: Stream) => s.tokenPolicy + s.tokenName;
const datum = (s: Stream) => serializeData(stateJson(defaultMetadata(s), 1n, s), "JSON");
const utxoOf = (s: Stream, locked = s.amount, txHash = "aa".repeat(32)): UTxO => ({
  input: { txHash, outputIndex: 0 },
  output: {
    address: D.scriptAddress,
    amount: [
      { unit: "lovelace", quantity: "2000000" },
      { unit: unit(s), quantity: locked.toString() },
      { unit: D.scriptHash + refName(s.nft), quantity: "1" },
    ],
    plutusData: datum(s),
  },
});
const su = (s: Stream, locked = s.amount): StreamUtxo => ({ utxo: utxoOf(s, locked), stream: s, metadata: defaultMetadata(s), version: 1n });

/** A chain of streams, each with a holder. */
function chain(entries: { s: Stream; locked?: bigint; holder: string }[]) {
  const state = { entries };
  const provider = {
    fetchAddressUTxOs: async (address: string, asset?: string) => {
      const all =
        address === D.scriptAddress
          ? state.entries.map((e) => utxoOf(e.s, e.locked))
          : state.entries
              .filter((e) => e.holder === address)
              .map((e) => ({ input: { txHash: "dd".repeat(32), outputIndex: 1 }, output: { address, amount: [{ unit: D.scriptHash + userName(e.s.nft), quantity: "1" }] } }));
      return asset ? all.filter((u) => u.output.amount.some((a) => a.unit === asset)) : all;
    },
    fetchAssetAddresses: async (asset: string) =>
      state.entries.filter((e) => D.scriptHash + userName(e.s.nft) === asset).map((e) => ({ address: e.holder, quantity: "1" })),
  };
  return { state, provider: provider as unknown as StreamProvider };
}

describe("amounts", () => {
  it("reads commas only as thousands", () => {
    expect(toBaseUnits("1,200.25", 6)).toBe(1_200_250_000n);
    expect(toBaseUnits("1,000,000", 6)).toBe(1_000_000_000_000n);
    for (const bad of ["1,5", "0,50", "1,20,000", "12,34.5", ",5"]) expect(() => toBaseUnits(bad, 6), bad).toThrow(/decimal amount/);
  });
});

describe("recipients", () => {
  it("refuses an address of the other network, a stake address and a typo", () => {
    expect(() => checkAddress(ALICE, false)).not.toThrow();
    expect(() => checkAddress(ALICE, true)).toThrow(expect.objectContaining({ code: "WRONG_NETWORK" }));
    expect(() => checkAddress(DEPLOYMENTS.mainnet.treasury, false)).toThrow(expect.objectContaining({ code: "WRONG_NETWORK" }));
    expect(() => checkAddress("stake_test1uqevw2xnsc0pvn9t9r9c7qryfqfeerchgrlm3ea2nefr9hqp8n5xl", false)).toThrow(expect.objectContaining({ code: "BAD_STREAM" }));
    expect(() => checkAddress(`${ALICE.slice(0, -1)}q`, false)).toThrow(expect.objectContaining({ code: "BAD_STREAM" }));
  });

  it("parses a sheet and leaves out what isn't clear", () => {
    const r = parseRecipients(
      ["\uFEFFaddress,amount", `${ALICE},"1,200.50"`, `900;${BOB}`, "", "# March", `${ALICE}\t5`, "Bob 500", `${DEPLOYMENTS.mainnet.treasury},10`].join("\r\n"),
      "preview",
    );
    expect(r.recipients).toEqual([{ address: ALICE, amount: "1200.50" }, { address: BOB, amount: "900" }]);
    expect(r.skipped.map((s) => [s.line, s.reason])).toEqual([
      [6, "same address as line 2"],
      [7, "no address"],
      [8, "not a preview address"],
    ]);
  });

  it("never guesses between two numbers", () => {
    expect(parseRecipients(`${ALICE},1,5`, "preview")).toMatchObject({ recipients: [], skipped: [{ line: 1, reason: "more than one number (1 and 5)" }] });
    expect(parseRecipients(`${ALICE}`, "preview").skipped[0]!.reason).toBe("no amount");
    expect(parseRecipients(`${ALICE} 0.00`, "preview").skipped[0]!.reason).toBe("amount is zero");
    // A first line that names someone and a number isn't a heading.
    expect(parseRecipients("Bob 500", "preview").skipped).toHaveLength(1);
  });
});

describe("quote", () => {
  it("works out a stream before it exists", () => {
    const q = quote("preview", { token: "USDM", amount: "1000", start: Number(t0), end: { days: 30 }, cliff: { days: 3 } });
    expect(q).toMatchObject({ start: t0, end: t0 + 30n * day, perSecond: 385n, perDay: 33_333_333n, atCliff: 100_000_000n, protocolFee: 10_000_000n, recipientGets: 990_000_000n });
    expect(q.format(q.perDay)).toBe("33.333333");
    expect(() => quote("preview", { token: "USDM", amount: "1", end: { days: 1 }, cliff: { days: 2 } })).toThrow(expect.objectContaining({ code: "BAD_STREAM" }));
  });
});

describe("valuation", () => {
  const s = { amount: 100_000_000n, withdrawn: 0n, start: t0, cliff: t0, end: t0 + 2n * day, pausedAt: null, feeBps: 100 };
  it("agrees with the app's price card", () => {
    expect(valueOf(s, t0).fairValue).toBe(98_913_256n);
    expect(valueOf(s, t0 + day).fairValue).toBe(98_978_308n);
  });
  it("is the wait value without risk or interest, and falls with risk", () => {
    const free = valueOf(s, t0, { rate: 0, hazard: 0 });
    expect(free.fairValue).toBe(free.waitValue);
    expect(free.waitValue).toBe(99_000_000n);
    expect(valueOf(s, t0, { hazard: 0.5 }).fairValue).toBeLessThan(valueOf(s, t0, { hazard: 0.1 }).fairValue);
  });
  it("counts only what is earned while paused", () => {
    const v = valueOf({ ...s, pausedAt: t0 + day / 2n }, t0 + day);
    expect(v).toMatchObject({ fairValue: 24_750_000n, waitValue: 24_750_000n, onHold: 74_250_000n });
  });
  it("is nothing once everything is withdrawn", () => {
    expect(valueOf({ ...s, withdrawn: s.amount }, t0 + 3n * day)).toMatchObject({ fairValue: 0n, waitValue: 0n, discountPct: 0 });
  });
});

describe("not found, in every shape a provider throws it", () => {
  it.each([
    [JSON.stringify({ data: { status_code: 404 }, headers: {}, status: 404 }), true], // Mesh's BlockfrostProvider
    [JSON.stringify(JSON.stringify({ status_code: 404 })), true],
    [{ kind: "notFound" }, true],
    [JSON.stringify({ data: {}, status: 503 }), false],
    [JSON.stringify({ code: "ERR_NETWORK", message: "404" }), false],
    ["timeout", false],
    [new Error("not found"), false],
    [null, false],
  ])("%j → %s", (e, want) => expect(isNotFound(e)).toBe(want));
});

describe("history: what a transaction did", () => {
  const s = make(0);
  const at = (over: Partial<Stream>, locked: bigint) => ({ stream: { ...s, ...over }, locked });
  const live = at({}, 300_000_000n);
  const T = Number(t0 + 10n * day);
  it.each([
    ["created", null, live, null, 300_000_000n],
    ["withdrawn", live, at({}, 200_000_000n), 1_000_000n, 100_000_000n],
    ["paused", live, at({ pausedAt: t0 + day }, 300_000_000n), null, null],
    ["resumed", at({ pausedAt: t0 + day }, 300_000_000n), at({ startTime: t0 + day, cliffTime: t0 + day, endTime: t0 + 31n * day }, 300_000_000n), null, null],
    ["cancelled", live, at({ amount: 100_000_000n, endTime: t0 + 10n * day }, 100_000_000n), null, 200_000_000n],
    ["cancelled", at({ pausedAt: t0 + day }, 300_000_000n), at({ amount: 10_000_000n, endTime: t0 + day }, 10_000_000n), null, 290_000_000n],
    ["withdrawn", at({}, 50_000_000n), null, 500_000n, 50_000_000n],
    ["cancelled", live, null, null, 300_000_000n],
  ] as const)("%s", (kind, before, after, fee, amount) => {
    expect(eventOf(before, after, T, fee)).toMatchObject({ kind, amount });
  });
});

describe.runIf(hasBundledBlueprint())("with a connected SDK", () => {
  const connect = (provider: StreamProvider) => Hyperfluid.connect({ network: "preview", provider });

  it("shares a public link", async () => {
    const hf = await connect(chain([]).provider);
    expect(hf.shareUrl("ab")).toBe("https://hyperfluid-app.vercel.app/s/ab?network=preview");
    expect(publicUrl("mainnet", "ab", "https://x.io/")).toBe("https://x.io/s/ab?network=mainnet");
  });

  describe("isPaying", () => {
    const now = Number(t0 + 10n * day);
    const pays = async (entries: Parameters<typeof chain>[0], over: object = {}) =>
      (await (await connect(chain(entries).provider)).payments({ to: BOB, token: "USDM", ...over }, now)).paying;

    it("is true for a running stream of that token to that holder", async () => {
      expect(await pays([{ s: make(0), holder: BOB }])).toBe(true);
      expect(await pays([{ s: make(0), holder: BOB }], { from: SENDER })).toBe(true);
    });
    it("is false for anything else", async () => {
      expect(await pays([{ s: make(0), holder: ALICE }])).toBe(false);
      expect(await pays([{ s: make(0), holder: BOB }], { from: "22".repeat(28) })).toBe(false);
      expect(await pays([{ s: make(0, { tokenName: DJED.assetName }), holder: BOB }])).toBe(false);
      expect(await pays([{ s: make(0, { tokenPolicy: "ff".repeat(28) }), holder: BOB }])).toBe(false); // a look-alike USDM
      expect(await pays([{ s: make(0, { pausedAt: t0 + day }), holder: BOB }])).toBe(false);
      expect(await pays([{ s: make(0, { cliffTime: t0 + 20n * day }), holder: BOB }])).toBe(false);
      expect(await pays([{ s: make(0, { endTime: t0 + 5n * day }), holder: BOB }])).toBe(false);
      expect(await pays([{ s: make(0, { startTime: t0 + 11n * day, cliffTime: t0 + 11n * day }), holder: BOB }])).toBe(false);
    });
    it("adds streams up against a minimum rate, exactly", async () => {
      const three = [0, 1, 2].map((i) => ({ s: make(i, { amount: 100_000_000n }), holder: BOB }));
      expect(await pays(three, { minRate: { amount: "300", per: { days: 30 } } })).toBe(true);
      expect(await pays(three, { minRate: { amount: "300.01", per: { days: 30 } } })).toBe(false);
      expect(await pays(three, { minRate: { amount: "10", per: { days: 1 } } })).toBe(true);
    });
  });

  describe("payroll that stops half way", () => {
    const people = Array.from({ length: 12 }, (_, i) => ({ address: i % 2 ? ALICE : BOB, amount: `${i + 1}` }));
    const spec = { token: "USDM", duration: { days: 30 }, recipients: people };
    type Step = "ok" | "declined" | "submit fails" | "unconfirmed";

    /** An SDK whose transactions follow `script`; `paid` is every amount that was really sent. */
    async function payroll(script: Step[]) {
      const hf = await connect(chain([]).provider);
      const paid: bigint[] = [];
      const onChain = new Set<string>();
      let n = 0;
      const inner = hf as unknown as { prepareCreate: unknown; contract: { streamsIn: unknown } };
      inner.prepareCreate = async (streams: { amount: bigint }[]): Promise<Prepared> => {
        const step = script.shift() ?? "ok";
        const txHash = `tx${n++}`;
        const send = () => {
          paid.push(...streams.map((s) => s.amount));
          onChain.add(txHash);
        };
        return {
          txHash,
          cbor: "",
          streamIds: streams.map((_, i) => `${txHash}-${i}`),
          costs: { networkFee: 0n, protocolFee: [], deposit: 0n },
          tx: {
            sign: async () => {
              if (step === "declined") throw new Error("user declined");
            },
            submit: async () => {
              if (step === "submit fails") throw new Error("timeout");
              send();
            },
            awaitInclusion: async () => {
              if (step === "unconfirmed") throw new Error("not seen yet");
            },
          } as unknown as Prepared["tx"],
        };
      };
      hf.contract.streamsIn = async (h: string) => {
        if (onChain.has(h)) return [su(make(0))];
        throw Object.assign(new Error("not found"), { kind: "notFound" });
      };
      return { hf, paid, onChain };
    }
    const everyoneOnce = (paid: bigint[]) => expect([...paid].sort((a, b) => Number(a - b))).toEqual(people.map((_, i) => BigInt(i + 1) * 1_000_000n));
    const stopOf = async (p: Promise<unknown>): Promise<BatchError> => {
      const e = await p.then(() => null, (x: unknown) => x);
      expect(isBatchError(e)).toBe(true);
      return e as BatchError;
    };

    beforeEach(() => vi.useFakeTimers({ now: Number(t0) }));
    afterEach(() => vi.useRealTimers());

    it("pays everyone once when nothing goes wrong", async () => {
      const { hf, paid } = await payroll([]);
      const seen: number[] = [];
      const r = await hf.createBatch(spec, (done) => seen.push(done));
      expect(r.txHashes).toEqual(["tx0", "tx1", "tx2"]);
      expect(r.streamIds).toHaveLength(12);
      expect(seen).toEqual([1, 2, 3]);
      everyoneOnce(paid);
    });

    it("resumes after a declined signature", async () => {
      const { hf, paid } = await payroll(["ok", "declined"]);
      const stopped = await stopOf(hf.createBatch(spec));
      expect(stopped.code).toBe("BATCH_INCOMPLETE");
      expect(stopped.state).toMatchObject({ uncertain: null, completed: [{ txHash: "tx0" }] });
      expect(stopped.state.remaining).toHaveLength(7);
      await hf.resumeBatch(stopped);
      everyoneOnce(paid);
    });

    it("doesn't pay again when an unconfirmed transaction did land", async () => {
      const { hf, paid } = await payroll(["ok", "unconfirmed"]);
      const stopped = await stopOf(hf.createBatch(spec));
      expect(stopped.state.uncertain?.txHash).toBe("tx1");
      const stored = JSON.parse(JSON.stringify(stopped.state)) as BatchState; // after a page reload
      const r = await hf.resumeBatch(stored);
      expect(r.txHashes).toEqual(["tx0", "tx1", "tx2"]);
      everyoneOnce(paid);
    });

    it("waits while a lost transaction could still land, then pays", async () => {
      const { hf, paid } = await payroll(["submit fails"]);
      const stopped = await stopOf(hf.createBatch(spec));
      expect((await stopOf(hf.resumeBatch(stopped))).code).toBe("BATCH_PENDING");
      expect(paid).toEqual([]);
      vi.setSystemTime(stopped.state.uncertain!.expiresAt + 3 * 60_000);
      await hf.resumeBatch(stopped);
      everyoneOnce(paid);
    });

    it("doesn't guess when the provider is down", async () => {
      const { hf, paid } = await payroll(["submit fails"]);
      const stopped = await stopOf(hf.createBatch(spec));
      vi.setSystemTime(stopped.state.uncertain!.expiresAt + 3 * 60_000);
      hf.contract.streamsIn = async () => Promise.reject(new Error("503"));
      await expect(hf.resumeBatch(stopped)).rejects.toThrow("503");
      expect(paid).toEqual([]);
    });

    it("keeps the record when the progress callback throws", async () => {
      const { hf, paid } = await payroll([]);
      const stopped = await stopOf(hf.createBatch(spec, () => { throw new Error("ui bug"); }));
      expect(stopped.state.completed).toHaveLength(1);
      await hf.resumeBatch(stopped);
      everyoneOnce(paid);
    });

    it("checks every recipient before the first signature", async () => {
      const { hf, paid } = await payroll([]);
      const bad = { ...spec, recipients: [...people.slice(0, 7), { address: DEPLOYMENTS.mainnet.treasury, amount: "1" }] };
      await expect(hf.createBatch(bad)).rejects.toSatisfy((e) => isStreamError(e, "WRONG_NETWORK"));
      expect(paid).toEqual([]);
    });
  });

  describe("watch", () => {
    beforeEach(() => vi.useFakeTimers({ now: Number(t0 + 10n * day) }));
    afterEach(() => vi.useRealTimers());
    const tick = () => vi.advanceTimersByTimeAsync(1000);

    it("reports each change once", async () => {
      const s = make(0);
      const { state, provider } = chain([{ s, holder: BOB }]);
      let supply = "1";
      (provider as unknown as { get: unknown }).get = async () => ({ quantity: supply });
      const hf = await connect(provider);
      const seen: string[] = [];
      const stop = hf.watch(s.nft, (e: WatchEvent) => seen.push(e.amount === undefined ? e.type : `${e.type} ${e.amount}`), { intervalMs: 1000 });
      await tick();
      expect(seen).toEqual([]);
      state.entries = [{ s, locked: 250_000_000n, holder: BOB }];
      await tick();
      state.entries = [{ s: { ...s, pausedAt: t0 + 10n * day }, locked: 250_000_000n, holder: BOB }];
      await tick();
      const moved = { ...s, startTime: t0 + day, cliffTime: t0 + day, endTime: t0 + 31n * day };
      state.entries = [{ s: moved, locked: 250_000_000n, holder: ALICE }];
      await tick();
      state.entries = [{ s: { ...moved, amount: 100_000_000n, endTime: t0 + 12n * day }, locked: 50_000_000n, holder: ALICE }];
      await tick();
      expect(seen).toEqual(["withdrawn 50000000", "paused", "resumed", "transferred", "cancelled"]);
      // The provider loses the stream while its NFT still exists: not closed.
      state.entries = [];
      await tick();
      await tick();
      expect(seen).toHaveLength(5);
      supply = "0";
      await tick();
      await tick();
      expect(seen.slice(5)).toEqual(["closed"]);
      stop();
    });

    it("sees new streams for a recipient, and the cliff and end passing", async () => {
      const { state, provider } = chain([]);
      const hf = await connect(provider);
      const seen: string[] = [];
      const stop = hf.watch({ recipient: BOB }, (e) => seen.push(e.type), { intervalMs: 1000 });
      await tick();
      const now = BigInt(Date.now());
      state.entries = [{ s: make(0, { cliffTime: now + 2500n, endTime: now + 4500n }), holder: BOB }];
      await vi.advanceTimersByTimeAsync(6000);
      expect(seen).toEqual(["created", "cliff", "ended"]);
      stop();
      state.entries.push({ s: make(1), holder: BOB });
      await vi.advanceTimersByTimeAsync(5000);
      expect(seen).toHaveLength(3);
    });
  });

  it("withdrawAll splits by five and skips what isn't due", async () => {
    const start = BigInt(Date.now()) - 10n * day;
    const mk = (i: number, over: Partial<Stream> = {}) => make(i, { startTime: start, cliffTime: start, endTime: start + 30n * day, ...over });
    const hf = await connect(chain([]).provider);
    const list = [...Array.from({ length: 7 }, (_, i) => mk(i)), mk(7, { cliffTime: start + 20n * day })];
    hf.contract.streamsInWallet = async () => list.map((s) => su(s));
    const batches: string[][] = [];
    (hf.build as { withdraw: unknown }).withdraw = async (ids: string[]) => {
      batches.push(ids);
      return { txHash: `w${batches.length}`, tx: { sign: async () => {}, submit: async () => {}, awaitInclusion: async () => {} } };
    };
    expect((await hf.withdrawAll()).txHashes).toEqual(["w1", "w2"]);
    expect(batches.map((b) => b.length)).toEqual([5, 2]);
    hf.contract.streamsInWallet = async () => [];
    expect(await hf.withdrawAll()).toEqual({ txHashes: [], streamIds: [] });
  });
});

describe("HyperStream.value", () => {
  it("uses the stream's own numbers", () => {
    const h = new HyperStream(su(make(0), 200_000_000n), "preview");
    expect(h.value({ rate: 0, hazard: 0 }, t0 + 15n * day)).toMatchObject({ earned: 49_500_000n, waitValue: 198_000_000n });
  });
});
