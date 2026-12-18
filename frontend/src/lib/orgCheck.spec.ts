import { readFileSync } from "node:fs";
import { DEFAULT_PROTOCOL_PARAMETERS, DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST, toMeshUtxo, type UTxO } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import { treasuryOf } from "./chain";
import { parseStream, StreamContract, type StreamUtxo, type Treasury } from "./contract";
import { treasury as orgTreasury } from "./org";
import { checkOrgTx, OrgTxRefused } from "./orgCheck";
import type { OrgAction } from "./orgParams";
import { tokenUnit } from "./tokens";

// Offline: real org transactions built against a fake treasury, then read back by the check an admin runs before
// signing. Needs blueprint/plutus.json (an on-chain build); skipped without it (Golden rule 2).
const blueprint = (() => {
  try {
    return JSON.parse(readFileSync(new URL("../../../blueprint/plutus.json", import.meta.url), "utf8")) as { validators: { title: string; compiledCode: string }[] };
  } catch {
    return null;
  }
})();
const code = blueprint?.validators.find((v) => v.title === "stream.stream.spend")?.compiledCode;

const kh = (n: number) => n.toString(16).padStart(2, "0").repeat(28);
const org = orgTreasury([kh(1), kh(2), kh(3)], 2, "preprod");
const other = orgTreasury([kh(9)], 1, "preprod");
const COLLATERAL_OWNER = treasuryOf("preprod");
const RECIPIENT = other.address;
const RECIPIENT_2 = COLLATERAL_OWNER;
const now = Math.floor(Date.now() / 1000) * 1000;
const USDM = tokenUnit("tUSDM", "preprod");
const USDM_UNIT = USDM.policy + USDM.name;
const sec = (ms: number) => Math.floor(ms / 1000);
// Starts after a cancel's 24-hour deadline, so a cancel refunds everything.
const START = sec(now) + 3 * 86400;
const END = START + 30 * 86400;

const provider = {
  fetchProtocolParameters: async () => DEFAULT_PROTOCOL_PARAMETERS,
  fetchCostModels: async () => [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST],
  fetchAddressUTxOs: async () => [],
} as never;

const utxo = (hash: string, i: number, address: string, amount: { unit: string; quantity: string }[]): UTxO => ({
  input: { txHash: hash, outputIndex: i },
  output: { address, amount },
});

describe.skipIf(!code)("checkOrgTx", () => {
  const c = new StreamContract({ provider, network: "preprod", compiledCode: code!, treasury: treasuryOf("preprod"), feeBps: 100 });
  const collateral = utxo("cc".repeat(32), 0, COLLATERAL_OWNER, [{ unit: "lovelace", quantity: "5000000" }]);
  const t = (utxos: UTxO[], validUntil: number): Treasury => ({ ...org, threshold: 2, utxos, collateral, validUntil });
  const funds = [utxo("aa".repeat(32), 0, org.address, [{ unit: "lovelace", quantity: "500000000" }, { unit: USDM_UNIT, quantity: "1000000000" }])];
  const create: Extract<OrgAction, { kind: "create" }> = {
    kind: "create",
    token: "tUSDM",
    start: START,
    cliff: START,
    end: END,
    streams: [
      { recipient: RECIPIENT, amount: 40_000_000n, name: "One" },
      { recipient: RECIPIENT_2, amount: 25_000_000n, name: "Two" },
    ],
  };
  const times = { tokenPolicy: USDM.policy, tokenName: USDM.name, startTime: BigInt(START) * 1000n, cliffTime: BigInt(START) * 1000n, endTime: BigInt(END) * 1000n };
  const newStreams = (list: { recipient: string; amount: bigint }[]) =>
    list.map((s, i) => ({ ...times, recipient: s.recipient, amount: s.amount, senderKeyHash: org.scriptHash, label: `S${i}` }));
  const untilDay = now + 24 * 3600_000 - 60_000;

  async function made() {
    const { built } = await c.create(newStreams(create.streams), t(funds, untilDay));
    const outs = built.outputs.map((o) => toMeshUtxo(o as never));
    const streams: StreamUtxo[] = [];
    for (const u of outs) if (u.output.address === c.script.address) streams.push(parseStream(u));
    const change = outs.filter((u) => u.output.address === org.address);
    return { built, streams, change };
  }

  it("passes a create that is the action, and names each stream's recipient", async () => {
    const { built } = await made();
    const facts = await checkOrgTx(c, org, "preprod", built.tx, create, now);
    expect(facts.streams.map((s) => s.recipient).sort()).toEqual([RECIPIENT, RECIPIENT_2].sort());
    expect(facts.back.lovelace).toBeGreaterThan(0n);
  });

  it("refuses a create whose recipients or amounts differ from the proposal", async () => {
    const { built } = await made();
    const swapped: OrgAction = { ...create, streams: [{ ...create.streams[0]!, amount: 41_000_000n }, create.streams[1]!] } as OrgAction;
    await expect(checkOrgTx(c, org, "preprod", built.tx, swapped, now)).rejects.toBeInstanceOf(OrgTxRefused);
    const other: OrgAction = { ...create, streams: [create.streams[0]!, { ...create.streams[1]!, recipient: RECIPIENT }] } as OrgAction;
    await expect(checkOrgTx(c, org, "preprod", built.tx, other, now)).rejects.toThrow(/recipients or amounts/);
  });

  it("refuses a create with a stream the proposal doesn't name", async () => {
    const extra = await c.create(newStreams([...create.streams, { recipient: RECIPIENT, amount: 30_000_000n }]), t(funds, untilDay));
    await expect(checkOrgTx(c, org, "preprod", extra.built.tx, create, now)).rejects.toBeInstanceOf(OrgTxRefused);
  });

  it("refuses a schedule or token other than the proposal's", async () => {
    const { built } = await made();
    await expect(checkOrgTx(c, org, "preprod", built.tx, { ...create, end: END + 1 } as OrgAction, now)).rejects.toThrow(/schedule/);
    await expect(checkOrgTx(c, org, "preprod", built.tx, { ...create, token: "USDM" } as OrgAction, now)).rejects.toBeInstanceOf(OrgTxRefused);
  });

  it("refuses a deadline further out than the app sets", async () => {
    const { built } = await c.create(newStreams(create.streams), t(funds, now + 30 * 3600_000));
    await expect(checkOrgTx(c, org, "preprod", built.tx, create, now)).rejects.toThrow(/deadline/);
  });

  it("passes a pause of the named stream, and refuses it as a resume, a cancel, or another stream's pause", async () => {
    const { streams, change } = await made();
    const s = streams[0]!;
    const until = now + 24 * 3600_000 - 60_000;
    const built = await c.pause([s], now - 60_000, until, t(change, until));
    const pause: OrgAction = { kind: "pause", ids: [s.stream.nft] };
    const facts = await checkOrgTx(c, org, "preprod", built.tx, pause, now);
    expect(facts.streams[0]!.after.pausedAt).not.toBeNull();
    await expect(checkOrgTx(c, org, "preprod", built.tx, { kind: "resume", ids: [s.stream.nft] }, now)).rejects.toBeInstanceOf(OrgTxRefused);
    await expect(checkOrgTx(c, org, "preprod", built.tx, { kind: "cancel", ids: [s.stream.nft] }, now)).rejects.toBeInstanceOf(OrgTxRefused);
    await expect(checkOrgTx(c, org, "preprod", built.tx, { kind: "pause", ids: [streams[1]!.stream.nft] }, now)).rejects.toThrow(/doesn't name/);
  });

  it("passes a cancel whose refund comes back to the treasury", async () => {
    const { streams, change } = await made();
    const until = now + 24 * 3600_000 - 60_000;
    const ids = streams.map((s) => s.stream.nft);
    const built = await c.cancel(streams, now - 60_000, until, t(change, until));
    const facts = await checkOrgTx(c, org, "preprod", built.tx, { kind: "cancel", ids }, now);
    // Nothing has accrued before the start, so both close and all 65 tUSDM of deposits come back.
    expect(facts.streams).toHaveLength(0);
    expect(facts.back[USDM_UNIT]).toBeGreaterThanOrEqual(65_000_000n);
    await expect(checkOrgTx(c, org, "preprod", built.tx, { kind: "cancel", ids: [ids[0]!] }, now)).rejects.toBeInstanceOf(OrgTxRefused);
  });

  it("passes a split that is the proposal's shares of its total, and refuses other shares", async () => {
    const split: OrgAction = {
      kind: "split",
      token: "tUSDM",
      start: START,
      cliff: START,
      end: END,
      name: "Team",
      total: 100_000_000n,
      recipients: [
        { address: RECIPIENT, shareBps: 6000 },
        { address: RECIPIENT_2, shareBps: 4000 },
      ],
    };
    const { built } = await c.createSplit(
      { ...times, senderKeyHash: org.scriptHash, total: 100_000_000n, recipients: split.recipients.map((r) => ({ recipient: r.address, shareBps: r.shareBps, label: "x" })) },
      t(funds, untilDay),
    );
    const facts = await checkOrgTx(c, org, "preprod", built.tx, split, now);
    expect(facts.streams.map((s) => s.after.amount).sort()).toEqual([40_000_000n, 60_000_000n]);
    const flipped = { ...split, recipients: [{ address: RECIPIENT, shareBps: 4000 }, { address: RECIPIENT_2, shareBps: 6000 }] } as OrgAction;
    await expect(checkOrgTx(c, org, "preprod", built.tx, flipped, now)).rejects.toThrow(/recipients or amounts/);
    await expect(checkOrgTx(c, org, "preprod", built.tx, { ...split, total: 90_000_000n } as OrgAction, now)).rejects.toThrow(/split/);
  });
});

// The check before a signature is sent: it must be the connected admin's, not another account's of the same wallet.
describe.skipIf(!code)("requireSignedBy", () => {
  it("accepts the connected admin's signature and refuses another admin's, naming both", async () => {
    const { MeshWallet, deserializeAddress } = await import("@meshsdk/core");
    const { requireSignedBy } = await import("./witness");
    const wallet = async () => {
      const w = new MeshWallet({ networkId: 0, key: { type: "mnemonic", words: MeshWallet.brew() as string[] } });
      await w.init();
      const address = await w.getChangeAddress();
      return { w, address, keyHash: deserializeAddress(address).pubKeyHash };
    };
    const [me, yashu] = [await wallet(), await wallet()];
    const team = orgTreasury([me.keyHash, yashu.keyHash], 2, "preprod");
    const c = new StreamContract({ provider, network: "preprod", compiledCode: code!, treasury: treasuryOf("preprod"), feeBps: 100 });
    const collateral = utxo("cc".repeat(32), 0, me.address, [{ unit: "lovelace", quantity: "5000000" }]);
    const funds = [utxo("aa".repeat(32), 0, team.address, [{ unit: "lovelace", quantity: "500000000" }, { unit: USDM_UNIT, quantity: "1000000000" }])];
    const { built } = await c.create(
      [{ tokenPolicy: USDM.policy, tokenName: USDM.name, startTime: BigInt(START) * 1000n, cliffTime: BigInt(START) * 1000n, endTime: BigInt(END) * 1000n, senderKeyHash: team.scriptHash, amount: 40_000_000n, recipient: RECIPIENT, label: "One" }],
      { ...team, threshold: 2, utxos: funds, collateral, validUntil: now + 3600_000 },
    );
    const view = { admins: [{ keyHash: me.keyHash, address: me.address, label: "Me" }, { keyHash: yashu.keyHash, address: yashu.address, label: "Yashu" }] } as never;

    const byYashu = await yashu.w.signTx(built.tx, true, false);
    await expect(requireSignedBy(view, built.tx, byYashu, yashu.keyHash)).resolves.toBeUndefined();

    // The wallet shows Yashu but its active account is Me: refused before anything is sent, with both named.
    const byMe = await me.w.signTx(built.tx, true, false);
    await expect(requireSignedBy(view, built.tx, byMe, yashu.keyHash)).rejects.toThrow(/signed as Me .*not as Yashu/);
  });
});
