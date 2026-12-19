import { readFileSync } from "node:fs";
import { DEFAULT_PROTOCOL_PARAMETERS, DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST, toMeshUtxo, type UTxO } from "@meshsdk/core";
import { Transaction, TransactionBody, TransactionId, TransactionInput, TransactionOutput, TxCBOR } from "@meshsdk/core-cst";
import { describe, expect, it } from "vitest";
import { treasuryOf } from "./chain";
import { parseStream, StreamContract, type StreamUtxo, type Treasury } from "./contract";
import { treasury as orgTreasury } from "./org";
import { checkOrgTx } from "./orgCheck";
import type { OrgAction } from "./orgParams";
import { tokenUnit } from "./tokens";


// Offline: transactions an independent security audit forged against the pre-sign check (Dec 2026). Each must be refused.
const blueprint = JSON.parse(readFileSync(new URL("../../../blueprint/plutus.json", import.meta.url), "utf8"));
const code = blueprint.validators.find((v: any) => v.title === "stream.stream.spend").compiledCode;
const kh = (n: number) => n.toString(16).padStart(2, "0").repeat(28);
const org = orgTreasury([kh(1), kh(2), kh(3)], 2, "preprod");
const other = orgTreasury([kh(9)], 1, "preprod");
const COLLATERAL_OWNER = treasuryOf("preprod");
const now = Math.floor(Date.now() / 1000) * 1000;
const USDM = tokenUnit("tUSDM", "preprod");
const USDM_UNIT = USDM.policy + USDM.name;
const sec = (ms: number) => Math.floor(ms / 1000);
const provider = {
  fetchProtocolParameters: async () => DEFAULT_PROTOCOL_PARAMETERS,
  fetchCostModels: async () => [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST],
  fetchAddressUTxOs: async () => [],
} as never;
const utxo = (hash: string, i: number, address: string, amount: { unit: string; quantity: string }[]): UTxO => ({ input: { txHash: hash, outputIndex: i }, output: { address, amount } });

/** Move `lovelace` from the treasury's change output into the first stream output. */
function smuggle(cbor: string, scriptAddr: string, treasuryAddr: string, lovelace: bigint): string {
  const tx = Transaction.fromCbor(TxCBOR(cbor));
  const body = tx.body();
  const outs = body.outputs();
  const addr = (o: any) => o.address().toBech32();
  const s = outs.find((o) => addr(o) === scriptAddr)!;
  const ch = outs.find((o) => addr(o) === treasuryAddr)!;
  const bump = (o: any, d: bigint) => { const core = o.toCore(); core.value = { ...core.value, coins: core.value.coins + d }; return TransactionOutput.fromCore(core); };
  body.setOutputs(outs.map((o) => (o === s ? bump(o, lovelace) : o === ch ? bump(o, -lovelace) : o)));
  tx.setBody(body);
  return tx.toCbor();
}

describe("an independent audit's attacks are refused", () => {
  const c = new StreamContract({ provider, network: "preprod", compiledCode: code, treasury: treasuryOf("preprod"), feeBps: 100 });
  const collateral = utxo("cc".repeat(32), 0, COLLATERAL_OWNER, [{ unit: "lovelace", quantity: "5000000" }]);
  const t = (utxos: UTxO[], validUntil: number): Treasury => ({ ...org, threshold: 2, utxos, collateral, validUntil });
  const funds = [utxo("aa".repeat(32), 0, org.address, [{ unit: "lovelace", quantity: "500000000" }, { unit: USDM_UNIT, quantity: "1000000000" }])];
  const START = sec(now) - 10 * 86400, END = START + 30 * 86400;
  const times = { tokenPolicy: USDM.policy, tokenName: USDM.name, startTime: BigInt(START) * 1000n, cliffTime: BigInt(START) * 1000n, endTime: BigInt(END) * 1000n };
  const until = now + 24 * 3600_000 - 60_000;

  async function made() {
    const { built } = await c.create([{ ...times, recipient: other.address, amount: 40_000_000n, senderKeyHash: org.scriptHash, label: "S" }], t(funds, until));
    const outs = built.outputs.map((o) => toMeshUtxo(o as never));
    const streams: StreamUtxo[] = outs.filter((u) => u.output.address === c.script.address).map(parseStream);
    const change = outs.filter((u) => u.output.address === org.address);
    return { streams, change };
  }

  it("F1: a pause that moves 400 ada of treasury funds into the stream UTxO is refused", async () => {
    const { streams, change } = await made();
    const s = streams[0]!;
    const built = await c.pause([s], now - 60_000, until, t(change, until));
    const evil = smuggle(built.tx, c.script.address, org.address, 400_000_000n);
    await expect(checkOrgTx(c, org, "preprod", evil, { kind: "pause", ids: [s.stream.nft] }, now)).rejects.toThrow(/extra ada/);
  });

  it("F1b: same for a create is refused (extra ada parked in a new stream)", async () => {
    const { built } = await c.create([{ ...times, recipient: other.address, amount: 40_000_000n, senderKeyHash: org.scriptHash, label: "S" }], t(funds, until));
    const evil = smuggle(built.tx, c.script.address, org.address, 300_000_000n);
    const action: OrgAction = { kind: "create", token: "tUSDM", start: START, cliff: START, end: END, streams: [{ recipient: other.address, amount: 40_000_000n, name: "S" }] };
    await expect(checkOrgTx(c, org, "preprod", evil, action, now)).rejects.toThrow(/extra ada/);
  });

  it("F2: a resume dated back to the pause (shift 0) is refused", async () => {
    const { streams, change } = await made();
    const s = streams[0]!;
    const pausedAt = BigInt(now - 5 * 86400_000);
    const p1 = await c.pause([s], Number(pausedAt) - 60_000, Number(pausedAt), t(change, Number(pausedAt)));
    const pouts = (p1 as any).outputs.map((o: any, i: number) => ({ ...toMeshUtxo(o as never), input: { txHash: "dd".repeat(32), outputIndex: i } }));
    const paused = parseStream(pouts.find((u: any) => u.output.address === c.script.address));
    const built = await c.resume([paused], Number(paused.stream.pausedAt), until, t(pouts.filter((u: any) => u.output.address === org.address), until));
    await expect(checkOrgTx(c, org, "preprod", built.tx, { kind: "resume", ids: [s.stream.nft] }, now)).rejects.toThrow(/before it was proposed/);
  });
});

describe("an independent audit's attacks are refused (2)", () => {
  const c = new StreamContract({ provider, network: "preprod", compiledCode: code, treasury: treasuryOf("preprod"), feeBps: 100 });
  const collateral = utxo("cc".repeat(32), 0, COLLATERAL_OWNER, [{ unit: "lovelace", quantity: "5000000" }]);
  const t = (utxos: UTxO[], validUntil: number): Treasury => ({ ...org, threshold: 2, utxos, collateral, validUntil });
  const funds = [utxo("aa".repeat(32), 0, org.address, [{ unit: "lovelace", quantity: "500000000" }, { unit: USDM_UNIT, quantity: "1000000000" }])];
  const START = sec(now) + 3 * 86400, END = START + 30 * 86400;
  const times = { tokenPolicy: USDM.policy, tokenName: USDM.name, startTime: BigInt(START) * 1000n, cliffTime: BigInt(START) * 1000n, endTime: BigInt(END) * 1000n };
  const until = now + 24 * 3600_000 - 60_000;

  it("F3: a 'cancel stream X' proposal that spends a stray UTxO instead, leaving X running, is refused", async () => {
    const { built: mk } = await c.create([{ ...times, recipient: other.address, amount: 40_000_000n, senderKeyHash: org.scriptHash, label: "X" }], t(funds, until));
    const outs = mk.outputs.map((o, i) => ({ ...toMeshUtxo(o as never), input: { txHash: "ee".repeat(32), outputIndex: i } }));
    const X: StreamUtxo = parseStream(outs.find((u) => u.output.address === c.script.address)!);
    const change = outs.filter((u) => u.output.address === org.address);
    const legit = await c.cancel([X], now - 60_000, until, t(change, until));
    // Swap X's input for a stray UTxO at the script (no reference token, datum naming the team as sender), drop the burn.
    const tx = Transaction.fromCbor(TxCBOR(legit.tx));
    const body = tx.body();
    const ins = body.inputs();
    const stray = { txHash: "ff".repeat(32), outputIndex: 0 };
    ins.setValues(ins.values().map((i) => (i.transactionId() === X.utxo.input.txHash && Number(i.index()) === X.utxo.input.outputIndex ? new TransactionInput(TransactionId(stray.txHash), 0n) : i)));
    body.setInputs(ins);
    const core: any = body.toCore(); delete core.mint;
    tx.setBody(TransactionBody.fromCore(core));
    const evil = tx.toCbor();
    const xStillSpent = Transaction.fromCbor(TxCBOR(evil)).body().inputs().values().some((i) => i.transactionId() === X.utxo.input.txHash && Number(i.index()) === X.utxo.input.outputIndex);
    expect(xStillSpent).toBe(false);
    const resolve = async (refs: { txHash: string; outputIndex: number }[]) =>
      refs.map((r) => (r.txHash === stray.txHash ? utxo(r.txHash, r.outputIndex, c.script.address, [{ unit: "lovelace", quantity: "2000000" }]) : r.txHash === collateral.input.txHash ? collateral : utxo(r.txHash, r.outputIndex, org.address, [{ unit: "lovelace", quantity: "1" }])));
    await expect(
      checkOrgTx(c, org, "preprod", evil, { kind: "cancel", ids: [X.stream.nft] }, now, { proposer: (await import("@meshsdk/core")).deserializeAddress(COLLATERAL_OWNER).pubKeyHash, resolve }),
    ).rejects.toThrow(/isn't a stream the proposal names/);
  });
});
