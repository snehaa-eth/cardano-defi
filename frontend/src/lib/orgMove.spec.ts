import { readFileSync } from "node:fs";
import { serializeData, DEFAULT_PROTOCOL_PARAMETERS, DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST, output, spend, validity, type UTxO } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import { treasuryOf } from "./chain";
import { defaultMetadata, nftId, stateJson, StreamContract, type OnchainStream } from "./contract";
import { treasury as orgTreasury } from "./org";
import { buildMove } from "./orgActions";
import { checkOrgTx, OrgTxRefused } from "./orgCheck";
import type { OrgView } from "./orgClient";
import type { OrgAction } from "./orgParams";
import { tokenUnit } from "./tokens";

// Offline: "send money" and "change admins" proposals built against a fake treasury, then read back by the check an
// admin runs before signing, and tampered with to see that the check refuses them. Needs blueprint/plutus.json.
const code = (() => {
  try {
    const b = JSON.parse(readFileSync(new URL("../../../blueprint/plutus.json", import.meta.url), "utf8")) as { validators: { title: string; compiledCode: string }[] };
    return b.validators.find((v) => v.title === "stream.stream.spend")?.compiledCode;
  } catch {
    return undefined;
  }
})();

// Real preprod key addresses (enterprise), so the admins are wallets, not scripts.
const kh = (n: number) => n.toString(16).padStart(2, "0").repeat(28);
const addr = (n: number) => orgTreasury([kh(n)], 1, "preprod").address; // a script address: only as a payee
const KEYS = [1, 2, 3, 4].map((n) => kh(n));
const keyAddr = (k: string) => {
  // An enterprise key address for key hash k, on preprod (header 0x60).
  const { serializeAddressObj, pubKeyAddress } = require("@meshsdk/core") as typeof import("@meshsdk/core");
  return serializeAddressObj(pubKeyAddress(k), 0);
};
const ADMINS = KEYS.map(keyAddr);
const t = orgTreasury(KEYS.slice(0, 3), 2, "preprod");
const org: OrgView = {
  id: "org",
  name: "Acme",
  description: null,
  logo: null,
  email: null,
  network: "preprod",
  address: t.address,
  scriptHash: t.scriptHash,
  scriptCbor: t.scriptCbor,
  threshold: 2,
  admins: ADMINS.slice(0, 3).map((a, i) => ({ address: a, keyHash: KEYS[i]!, label: null, joined: true })),
  warnings: [],
  createdAt: "",
  movedTo: null,
  movedFrom: null,
};
const USDM = tokenUnit("tUSDM", "preprod");
const UNIT = USDM.policy + USDM.name;
const NFT = "ab".repeat(28) + "000de140" + "cd".repeat(28);
const funds: UTxO[] = [
  { input: { txHash: "aa".repeat(32), outputIndex: 0 }, output: { address: t.address, amount: [{ unit: "lovelace", quantity: "50000000" }, { unit: UNIT, quantity: "900000000" }] } },
  { input: { txHash: "aa".repeat(32), outputIndex: 1 }, output: { address: t.address, amount: [{ unit: "lovelace", quantity: "2000000" }, { unit: NFT, quantity: "1" }] } },
];
/** Streams the team sends, at the stream script: set per test. */
let atScript: UTxO[] = [];
const provider = {
  fetchProtocolParameters: async () => DEFAULT_PROTOCOL_PARAMETERS,
  fetchCostModels: async () => [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST],
  fetchAddressUTxOs: async (a: string) => (a === t.address ? funds : atScript.filter((u) => u.output.address === a)),
} as never;
const now = Math.floor(Date.now() / 1000) * 1000;
const until = now + 3600_000;

describe.skipIf(!code)("send money and change admins", () => {
  const c = new StreamContract({ provider, network: "preprod", compiledCode: code!, treasury: treasuryOf("preprod"), feeBps: 100 });
  const send: OrgAction = { kind: "transfer", to: ADMINS[3]!, token: "tUSDM", amount: 250_000_000n };

  it("builds a send that the check passes, paying exactly the amount", async () => {
    const built = await buildMove(org, c, send as never, until, "");
    const facts = await checkOrgTx(c, org, "preprod", built.unsignedTx, send, now, { proposer: KEYS[0], resolve: async () => funds });
    expect(facts.pays).toHaveLength(1);
    expect(facts.pays[0]!.value[UNIT]).toBe(250_000_000n);
    expect(facts.back[UNIT]).toBe(650_000_000n);
  });

  it("refuses a send read as a different amount or payee", async () => {
    const built = await buildMove(org, c, send as never, until, "");
    await expect(checkOrgTx(c, org, "preprod", built.unsignedTx, { ...send, amount: 1n } as OrgAction, now)).rejects.toThrow(/exactly the amount/);
    await expect(checkOrgTx(c, org, "preprod", built.unsignedTx, { ...send, to: ADMINS[2]! } as OrgAction, now)).rejects.toBeInstanceOf(OrgTxRefused);
  });

  it("refuses a send that also pays someone else", async () => {
    const tampered = await c.builder.build(
      [
        ...funds.map((utxo) => spend.native({ utxo, script: org.scriptCbor })),
        output({ address: ADMINS[3]!, value: { [UNIT]: 250_000_000n, lovelace: 1_500_000n } }),
        output({ address: addr(9), value: { lovelace: 10_000_000n } }),
        validity({ until }),
      ],
      { payer: { changeAddress: org.address, utxos: [] }, extraKeyWitnesses: 2 },
    );
    await expect(checkOrgTx(c, org, "preprod", tampered.tx, send, now)).rejects.toThrow(/doesn't name/);
  });

  const move: OrgAction = { kind: "migrate", admins: [ADMINS[0]!, ADMINS[1]!, ADMINS[3]!].map((address) => ({ address })), threshold: 2, keep: 0n };

  it("moves everything, NFTs included, to the treasury the new admins make", async () => {
    const built = await buildMove(org, c, move as never, until, "");
    const facts = await checkOrgTx(c, org, "preprod", built.unsignedTx, { ...move, ...(built.params as object), keep: BigInt((built.params as { keep: string }).keep) } as OrgAction, now);
    const next = orgTreasury([KEYS[0]!, KEYS[1]!, KEYS[3]!], 2, "preprod").address;
    expect(facts.pays.map((p) => p.address)).toEqual([next]);
    expect(facts.pays[0]!.value[UNIT]).toBe(900_000_000n);
    expect(facts.pays[0]!.value[NFT]).toBe(1n);
    expect(Object.keys(facts.back)).toHaveLength(0);
  });

  it("refuses a move whose proposal names other admins than the transaction pays", async () => {
    const built = await buildMove(org, c, move as never, until, "");
    const other = { ...move, admins: [ADMINS[0]!, ADMINS[2]!, ADMINS[3]!].map((address) => ({ address })) } as OrgAction;
    await expect(checkOrgTx(c, org, "preprod", built.unsignedTx, other, now)).rejects.toThrow(/doesn't name/);
  });

  it("refuses a move that keeps tokens back, or more ada than it says", async () => {
    const next = orgTreasury([KEYS[0]!, KEYS[1]!, KEYS[3]!], 2, "preprod").address;
    const sneaky = await c.builder.build(
      [...funds.map((utxo) => spend.native({ utxo, script: org.scriptCbor })), output({ address: org.address, value: { lovelace: 30_000_000n } }), validity({ until })],
      { payer: { changeAddress: next, utxos: [] }, extraKeyWitnesses: 2 },
    );
    await expect(checkOrgTx(c, org, "preprod", sneaky.tx, { ...move, keep: 15_000_000n } as OrgAction, now)).rejects.toThrow(/keeps more/);
  });

  it("refuses a send that also spends a co-signer's own wallet", async () => {
    const theirs: UTxO = { input: { txHash: "ee".repeat(32), outputIndex: 0 }, output: { address: ADMINS[1]!, amount: [{ unit: "lovelace", quantity: "80000000" }] } };
    const tampered = await c.builder.build(
      [
        ...[...funds, theirs].map((utxo) => (utxo === theirs ? spend.pubKey({ utxo }) : spend.native({ utxo, script: org.scriptCbor }))),
        output({ address: ADMINS[3]!, value: { [UNIT]: 250_000_000n, lovelace: 1_500_000n } }),
        validity({ until }),
      ],
      { payer: { changeAddress: org.address, utxos: [] }, extraKeyWitnesses: 3 },
    );
    const resolve = async () => [...funds, theirs];
    await expect(checkOrgTx(c, org, "preprod", tampered.tx, send, now, { proposer: KEYS[0], resolve })).rejects.toThrow(/wallet other than the treasury/);
  });

  it("refuses a treasury address that its admins don't make", async () => {
    const built = await buildMove(org, c, send as never, until, "");
    const lying = { ...org, admins: org.admins.slice(0, 2) };
    await expect(checkOrgTx(c, lying, "preprod", built.unsignedTx, send, now)).rejects.toThrow(/doesn't match its admins/);
  });

  it("hands the team's running streams to the new treasury in the same move", async () => {
    const s: OnchainStream = {
      senderKeyHash: org.scriptHash,
      senderIsScript: true,
      nft: nftId({ txHash: "dd".repeat(32), outputIndex: 0 }),
      tokenPolicy: USDM.policy,
      tokenName: USDM.name,
      amount: 100_000_000n,
      startTime: BigInt(now - 86_400_000),
      cliffTime: BigInt(now - 86_400_000),
      endTime: BigInt(now + 29 * 86_400_000),
      pausedAt: null,
      group: null,
      shareBps: 10_000,
    };
    atScript = [
      {
        input: { txHash: "dd".repeat(32), outputIndex: 0 },
        output: {
          address: c.script.address,
          amount: [{ unit: "lovelace", quantity: "3500000" }, { unit: UNIT, quantity: "100000000" }, { unit: c.refUnit(s), quantity: "1" }],
          plutusData: serializeData(stateJson(defaultMetadata(s, "Maya"), 1n, s) as never, "JSON"),
        },
      },
    ];
    const collateral: UTxO = { input: { txHash: "cc".repeat(32), outputIndex: 0 }, output: { address: ADMINS[0]!, amount: [{ unit: "lovelace", quantity: "5000000" }] } };
    try {
      const built = await buildMove(org, c, move as never, until, "", collateral);
      const action = { ...(built.params as object), keep: 0n } as OrgAction;
      expect((built.params as { ids: string[] }).ids).toEqual([s.nft]);
      const resolve = async () => [...funds, ...atScript, collateral];
      const facts = await checkOrgTx(c, org, "preprod", built.unsignedTx, action, now, { proposer: KEYS[0], resolve });
      const next = orgTreasury([KEYS[0]!, KEYS[1]!, KEYS[3]!], 2, "preprod");
      expect(facts.streams[0]!.after.senderKeyHash).toBe(next.scriptHash);
      expect(facts.streams[0]!.locked).toBe(100_000_000n);
      // Read as a move that names no streams, the same transaction is refused.
      await expect(checkOrgTx(c, org, "preprod", built.unsignedTx, { ...action, ids: [] } as OrgAction, now)).rejects.toBeInstanceOf(OrgTxRefused);
      // Read as a move to other admins, too.
      const other = { ...action, admins: [ADMINS[0]!, ADMINS[2]!, ADMINS[3]!].map((address) => ({ address })) } as OrgAction;
      await expect(checkOrgTx(c, org, "preprod", built.unsignedTx, other, now)).rejects.toBeInstanceOf(OrgTxRefused);
    } finally {
      atScript = [];
    }
  });

  it("refuses to build a change that changes nothing", async () => {
    const same: OrgAction = { kind: "migrate", admins: ADMINS.slice(0, 3).map((address) => ({ address })), threshold: 2, keep: 0n };
    await expect(buildMove(org, c, same as never, until, "")).rejects.toThrow(/Nothing changes/);
  });
});
