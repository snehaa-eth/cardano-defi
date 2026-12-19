import { mkdirSync, writeFileSync } from "node:fs";

import { type BuiltTx, deserializeAddress, MeshWallet, output, stringToHex, type UTxO, validity } from "@meshsdk/core";

import { createProvider, loadEnv, resolveNetwork } from "./node.js";
import { addAdminWitnesses, adminsSigned, createOrg, pickCollateral, selectTreasuryUtxos, STREAM_LOVELACE, type Org } from "./org.js";
import { type NewStream, StreamContract, type StreamUtxo, testTokenPolicy, type Treasury } from "./stream.js";

// The organisation path, end to end on a testnet: a 3-of-5 native multisig
// treasury pays and controls streams, every action signed by 3 admins.
//
//   CARDANO_NETWORK=preprod npx tsx src/deploy-org.ts
//
// The five admins are accounts 0..4 of MNEMONIC (account 0, the deploy wallet,
// proposes and puts up the collateral). Each proposal is built unsigned, signed
// separately by admins 0, 2 and 3 (CIP-30 partial signing, as each admin's
// wallet would), the witnesses merged into the unchanged body, checked, and
// submitted. Steps:
//  1. createOrg: the treasury's address, no transaction.
//  2. Fund the treasury (no signatures needed to receive).
//  3. The org creates a stream               (proposal: 3 signatures)
//  4. The org creates a 3-way split           (proposal)
//  5. The org pauses the whole split group    (proposal)
//  6. The org cancels one split member        (proposal): its unearned part
//     returns to the treasury in a tagged output, as the validator requires.
//  7. A stream sent TO the org: the org withdraws it (proposal: the NFT's
//     treasury UTxO is spent with the native script).
//  8. The org cancels its other streams; every remainder back at the treasury.
//  9. Writes deployments/<network>-org.json.
//
// With APP_URL (e.g. http://localhost:3000, the frontend with a MONGODB_URI), the org and every proposal go
// through the app instead: admins sign in with CIP-30 signData, join by invite, the proposer posts the unsigned tx
// with their signature, the others sign through the API, and the app merges the witnesses and submits.

const sec = (ms: number) => Math.floor(ms / 1000) * 1000;
const now = () => sec(Date.now());
const window = () => ({ from: now() - 60_000, until: now() + 5 * 60_000 });
const THRESHOLD = 3;

let provider: ReturnType<typeof createProvider>;

async function landed(txHash: string, timeoutMs = 300_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      if ((await provider.fetchUTxOs(txHash)).length > 0) return;
    } catch {
      // not indexed yet
    }
    await new Promise((r) => setTimeout(r, 5_000));
  }
  throw new Error(`${txHash} not seen on chain within ${timeoutMs / 1000}s`);
}

const settle = () => new Promise((r) => setTimeout(r, 10_000));

/** One admin's browser session with the app (APP_URL mode). */
class AppSession {
  private cookie = "";
  constructor(private readonly base: string) {}
  async call<T = Record<string, unknown>>(method: string, path: string, body?: unknown): Promise<T> {
    const r = await fetch(this.base + path, { method, headers: { "content-type": "application/json", cookie: this.cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = r.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0]!;
    const json = (await r.json()) as T & { error?: string };
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${json.error ?? ""}`);
    return json;
  }
  async signIn(w: MeshWallet, address: string) {
    const { message } = await this.call<{ message: string }>("POST", "/api/auth/nonce", { address });
    await this.call("POST", "/api/auth/session", { address, ...(await w.signData(message, address)) });
  }
}

async function main() {
  const loaded = loadEnv();
  if (!loaded.ok) throw new Error(`Missing: ${loaded.missing.join(", ")}`);
  const env = loaded.env;
  provider = createProvider(env.provider);
  const network = await resolveNetwork(env, provider);
  if (network === "mainnet") throw new Error("The org smoke test runs on a testnet only.");

  const walletOf = async (accountIndex: number) => {
    const w = new MeshWallet({ networkId: env.networkId, fetcher: provider, submitter: provider, key: { type: "mnemonic", words: env.mnemonic }, accountIndex });
    await w.init();
    return w;
  };
  const admins = await Promise.all([0, 1, 2, 3, 4].map(walletOf));
  const adminAddresses = await Promise.all(admins.map((w) => w.getChangeAddress()));
  const deployer = admins[0]!;
  const me = adminAddresses[0]!;
  const myKey = deserializeAddress(me).pubKeyHash;
  // The canonical deployment for this network (the bundled validator must hash to it).
  const contract = StreamContract.forNetwork(network as "preview" | "preprod", { provider, wallet: deployer });
  const { policyId } = testTokenPolicy(myKey);
  const tUSDM = policyId + stringToHex("tUSDM");

  // 1. The org: no transaction.
  const org: Org = createOrg({ name: "Hyperfluid smoke-test org", admins: adminAddresses, threshold: THRESHOLD, network: network as "preview" | "preprod" });
  const adminKeys = org.admins.map((a) => a.keyHash);
  console.log(`Network   ${env.network}`);
  console.log(`Stream    ${contract.script.hash}`);
  console.log(`Org       ${org.threshold} of ${org.admins.length}, script ${org.scriptHash}`);
  console.log(`Treasury  ${org.address}\n`);

  // APP_URL: the org lives in the app; admins 0, 2 and 3 sign in and join.
  const appUrl = (process.env.APP_URL ?? "").trim().replace(/\/$/, "");
  const sessions = new Map<number, AppSession>();
  let orgId = "";
  if (appUrl) {
    for (const i of [0, 2, 3]) {
      const s = new AppSession(appUrl);
      await s.signIn(admins[i]!, adminAddresses[i]!);
      sessions.set(i, s);
    }
    const made = await sessions
      .get(0)!
      .call<{ org: { id: string; address: string }; invites: { address: string; token: string }[] }>("POST", "/api/teams", {
        name: `${org.name} ${new Date().toISOString().slice(0, 16)}`,
        network,
        threshold: THRESHOLD,
        admins: adminAddresses.map((address, i) => ({ address, label: `Admin ${i}` })),
      })
      .catch(async (e: Error) => {
        if (!String(e.message).includes(" 409 ")) throw e;
        // Same admins and threshold as an earlier run: the same treasury, already in the app.
        const { orgs } = await sessions.get(0)!.call<{ orgs: { id: string; address: string }[] }>("GET", `/api/teams?network=${network}`);
        return { org: orgs.find((o) => o.address === org.address)!, invites: [] };
      });
    if (made.org.address !== org.address) throw new Error("The app's treasury address differs from the SDK's");
    orgId = made.org.id;
    for (const i of [2, 3]) {
      const inv = made.invites.find((v) => v.address === adminAddresses[i]);
      if (inv) await sessions.get(i)!.call("POST", "/api/teams/join", { token: inv.token });
    }
    console.log(`App       ${appUrl}, org ${orgId}`);
  }

  const txs: Record<string, string> = {};
  const record = (label: string, hash: string) => {
    txs[label] = hash;
  };

  /** A plain transaction from the deploy wallet (funding, a stream to the org). */
  const direct = async (label: string, built: Promise<BuiltTx>) => {
    const tx = await built;
    await tx.sign();
    process.stdout.write(`  ${label.padEnd(14)} ${tx.txHash} … `);
    await tx.submit();
    await landed(tx.txHash);
    console.log("in a block");
    record(label, tx.txHash);
    await settle();
    return tx.txHash;
  };

  /**
   * A proposal: built unsigned, signed by admins 0, 2 and 3 each on the unsigned body (as three separate wallets
   * would, each with signTx(tx, true)), merged, checked against the body hash, then submitted.
   */
  const proposal = async (label: string, build: () => Promise<BuiltTx>) => {
    const built = await build();
    if (appUrl) {
      const kind = label.replace("org ", "").split(" ")[0];
      const signed0 = await admins[0]!.signTx(built.tx, true);
      const { proposal: p } = await sessions.get(0)!.call<{ proposal: { id: string } }>("POST", `/api/teams/${orgId}/proposals`, {
        kind,
        params: { label },
        unsignedTx: built.tx,
        summary: `Smoke test: ${label}`,
        signed: signed0,
      });
      for (const i of [2, 3]) {
        await sessions.get(i)!.call("POST", `/api/teams/${orgId}/proposals/${p.id}/sign`, { signed: await admins[i]!.signTx(built.tx, true) });
      }
      process.stdout.write(`  ${label.padEnd(14)} ${built.txHash} (app: 3 of ${org.admins.length} signed) … `);
      const { proposal: done } = await sessions.get(2)!.call<{ proposal: { submittedTxHash: string } }>("POST", `/api/teams/${orgId}/proposals/${p.id}/submit`);
      if (done.submittedTxHash !== built.txHash) throw new Error(`${label}: the app submitted ${done.submittedTxHash}`);
      await landed(built.txHash);
      console.log("in a block");
      record(label, built.txHash);
      await settle();
      return built.txHash;
    }
    let tx = built.tx;
    for (const i of [0, 2, 3]) tx = await addAdminWitnesses(tx, await admins[i]!.signTx(built.tx, true));
    const signed = await adminsSigned(tx, adminKeys);
    if (signed.length < THRESHOLD) throw new Error(`${label}: only ${signed.length} valid admin signatures`);
    process.stdout.write(`  ${label.padEnd(14)} ${built.txHash} (${signed.length} of ${org.admins.length} signed) … `);
    const hash = await provider.submitTx(tx);
    if (hash !== built.txHash) throw new Error(`${label}: submitted ${hash}, built ${built.txHash}`);
    await landed(hash);
    console.log("in a block");
    record(label, hash);
    await settle();
    return hash;
  };

  /**
   * The deployer's collateral: a pure-ada UTxO of 5 ada or more. The deployer's own transactions (funding, the stream
   * to the org) may spend the one it had, so one is made again whenever it's missing.
   */
  const collateral = async (): Promise<UTxO> => {
    const found = pickCollateral(await deployer.getUtxos());
    if (found) return found;
    await direct("collateral", contract.builder.build([output({ address: me, value: { lovelace: 6_000_000n } })], { payer: deployer }));
    const made = pickCollateral(await deployer.getUtxos());
    if (!made) throw new Error("The deploy wallet needs a pure-ada UTxO of 5 ada or more for collateral");
    return made;
  };

  /** The treasury for an action: the UTxOs it needs, and the deployer's collateral. */
  const treasury = async (need: Record<string, bigint> = {}): Promise<Treasury> => {
    const utxos = await provider.fetchAddressUTxOs(org.address);
    return { scriptCbor: org.scriptCbor, scriptHash: org.scriptHash, address: org.address, threshold: org.threshold, utxos: selectTreasuryUtxos(utxos, need), collateral: await collateral() };
  };

  const streamsIn = async (txHash: string): Promise<StreamUtxo[]> => {
    for (let i = 0; i < 12; i++) {
      const found = await contract.streamsIn(txHash).catch(() => []);
      if (found.length > 0) return found;
      await new Promise((r) => setTimeout(r, 5_000));
    }
    throw new Error(`No stream output in ${txHash}`);
  };

  /** tUSDM paid to the treasury by `txHash`'s outputs tagged with a stream's input (the validator's refund rule). */
  /** The provider can answer 404 for a transaction it has just shown (replicas index at their own pace): retry. */
  const outputsOf = async (txHash: string): Promise<UTxO[]> => {
    for (let i = 0; ; i++) {
      try {
        return await provider.fetchUTxOs(txHash);
      } catch (e) {
        if (i >= 11) throw e;
        await new Promise((r) => setTimeout(r, 5_000));
      }
    }
  };
  const refundedBy = async (txHash: string) =>
    (await outputsOf(txHash))
      .filter((u: UTxO) => u.output.address === org.address && u.output.plutusData)
      .reduce((t, u) => t + BigInt(u.output.amount.find((a) => a.unit === tUSDM)?.quantity ?? "0"), 0n);

  // Collateral: make sure the deployer has a pure-ada UTxO.
  await collateral();

  // 2. Fund the treasury: up to 80 ada and 400 tUSDM (the streams below lock about 8 ada each until closed).
  const funds = await provider.fetchAddressUTxOs(org.address);
  const sum = (unit: string) => funds.reduce((t, u) => t + BigInt(u.output.amount.find((a) => a.unit === unit)?.quantity ?? "0"), 0n);
  const top = {
    lovelace: sum("lovelace") < 80_000_000n ? 80_000_000n - sum("lovelace") : 0n,
    [tUSDM]: sum(tUSDM) < 200_000_000n ? 400_000_000n - sum(tUSDM) : 0n,
  };
  if (top.lovelace > 0n || top[tUSDM]! > 0n) {
    await direct("fund", contract.builder.build([output({ address: org.address, value: { lovelace: top.lovelace > 2_000_000n ? top.lovelace : 2_000_000n, ...(top[tUSDM]! > 0n ? { [tUSDM]: top[tUSDM]! } : {}) } })], { payer: deployer }));
  } else {
    console.log(`  fund           skipped: the treasury holds ${sum("lovelace")} lovelace, ${sum(tUSDM)} tUSDM`);
  }

  const tokenFields = { tokenPolicy: policyId, tokenName: stringToHex("tUSDM") };
  // A proposal always has a deadline: creating streams has no validity range of its own, so give it one.
  const deadline = () => [validity({ until: now() + 30 * 60_000 })];
  const later = (min: number) => BigInt(now() + min * 60_000);

  // 3. The org creates a stream: 60 tUSDM over 30 minutes to admin 1's wallet (an employee, say).
  const single: NewStream = { ...tokenFields, recipient: adminAddresses[1]!, amount: 60_000_000n, startTime: later(-1), cliffTime: later(-1), endTime: later(30), label: "Org payroll" };
  const createTx = await proposal("org create", async () => (await contract.create([single], deadline(), { treasury: await treasury({ [tUSDM]: single.amount, lovelace: STREAM_LOVELACE }) })).built);
  const [orgStream] = await streamsIn(createTx);
  if (!orgStream?.stream.senderIsScript || orgStream.stream.senderKeyHash !== org.scriptHash) throw new Error("The org's stream doesn't name the treasury as sender");

  // 4. The org creates a 3-way split: 90 tUSDM, 50/30/20, over 30 minutes.
  const splitTx = await proposal("org split", async () => {
    const t = await treasury({ [tUSDM]: 90_000_000n, lovelace: 3n * STREAM_LOVELACE });
    return (
      await contract.createSplit(
        {
          ...tokenFields,
          total: 90_000_000n,
          startTime: later(-1),
          cliffTime: later(-1),
          endTime: later(30),
          recipients: [
            { recipient: adminAddresses[1]!, shareBps: 5000, label: "Grant · 50%" },
            { recipient: adminAddresses[2]!, shareBps: 3000, label: "Grant · 30%" },
            { recipient: adminAddresses[4]!, shareBps: 2000, label: "Grant · 20%" },
          ],
        },
        deadline(),
        { treasury: t },
      )
    ).built;
  });
  let members = await streamsIn(splitTx);
  if (members.length !== 3) throw new Error(`The split made ${members.length} streams`);

  // 5. The org pauses the whole group.
  const pauseTx = await proposal("org pause ×3", async () => {
    const w = window();
    return contract.pause(members, w.from, w.until, { treasury: await treasury() });
  });
  members = await streamsIn(pauseTx);

  // 6. The org cancels one member; its unearned part must come back to the treasury.
  const one = members[0]!;
  const unearnedOne = contract.status(one, now() + 5 * 60_000).refundable;
  const cancelOneTx = await proposal("org cancel 1", async () => {
    const w = window();
    return contract.cancel(one, w.from, w.until, { treasury: await treasury() });
  });
  const back = await refundedBy(cancelOneTx);
  console.log(`  refund         ${back} tUSDM back at the treasury (expected about ${unearnedOne})`);
  if (back <= 0n) throw new Error("No tagged refund at the treasury");

  // 7. A stream TO the org: 10 tUSDM over 2 minutes from the deployer, NFT to the treasury; the org withdraws it.
  const toOrg: NewStream = { ...tokenFields, senderKeyHash: myKey, recipient: org.address, amount: 10_000_000n, startTime: later(-1), cliffTime: later(-1), endTime: later(2), label: "Paid to the org" };
  const inTx = await direct("stream to org", contract.create([toOrg]).then((r) => r.built));
  const [incoming] = await streamsIn(inTx);
  await new Promise((r) => setTimeout(r, 30_000));
  await proposal("org withdraw", async () => {
    const w = window();
    return contract.withdraw(incoming!, w.from, w.until, [], { treasury: await treasury({ [contract.userUnit(incoming!.stream)]: 1n }) });
  });

  // 8. The org cancels the rest: the two paused members and the single stream.
  const rest = [...members.slice(1), orgStream];
  const cancelRestTx = await proposal("org cancel 3", async () => {
    const w = window();
    return contract.cancel(rest, w.from, w.until, { treasury: await treasury() });
  });
  console.log(`  refund         ${await refundedBy(cancelRestTx)} tUSDM back at the treasury`);

  // 9. (App only) An expired proposal and a stale one, each rebuilt from scratch, signed again and landed; then the
  //    three streams they made are cancelled back to the treasury.
  if (appUrl) {
    type P = { id: string; status: string; submittedTxHash: string | null };
    const s0 = sessions.get(0)!;
    const base = `/api/teams/${orgId}/proposals`;
    const statusOf = async (id: string) => (await s0.call<{ proposal: P }>("GET", `${base}/${id}`)).proposal.status;
    const small = (label: string): NewStream => ({ ...tokenFields, recipient: adminAddresses[4]!, amount: 5_000_000n, startTime: later(1), cliffTime: later(1), endTime: later(30), label });
    const buildSmall = async (label: string, until: number) =>
      (await contract.create([small(label)], [validity({ until })], { treasury: await treasury({ [tUSDM]: 5_000_000n, lovelace: STREAM_LOVELACE }) })).built;
    const body = async (built: BuiltTx, label: string) => ({ unsignedTx: built.tx, summary: `Smoke test: ${label}`, signed: await admins[0]!.signTx(built.tx, true) });
    const open = async (built: BuiltTx, label: string) =>
      (await s0.call<{ proposal: P }>("POST", base, { kind: "create", params: { label }, ...(await body(built, label)) })).proposal;
    /** Admins 2 and 3 sign, admin 2 submits, and the transaction lands. */
    const finish = async (id: string, built: BuiltTx, label: string) => {
      for (const i of [2, 3]) await sessions.get(i)!.call("POST", `${base}/${id}/sign`, { signed: await admins[i]!.signTx(built.tx, true) });
      process.stdout.write(`  ${label.padEnd(14)} ${built.txHash} (app: 3 of ${org.admins.length} signed) … `);
      const { proposal: done } = await sessions.get(2)!.call<{ proposal: P }>("POST", `${base}/${id}/submit`);
      if (done.submittedTxHash !== built.txHash) throw new Error(`${label}: the app submitted ${done.submittedTxHash}`);
      await landed(built.txHash);
      console.log("in a block");
      record(label, built.txHash);
      await settle();
      return built.txHash;
    };
    const waitFor = async (id: string, want: string, label: string) => {
      for (let i = 0; i < 40; i++) {
        const st = await statusOf(id);
        if (st === want) return console.log(`  ${label.padEnd(14)} the app shows it ${want}`);
        await new Promise((r) => setTimeout(r, 10_000));
      }
      throw new Error(`${label}: never became ${want}`);
    };
    const made: string[] = [];

    // Expired: a 90-second deadline that nobody signs in time.
    const shortUntil = now() + 90_000;
    const expiring = await open(await buildSmall("Expiring", shortUntil), "expiring");
    await new Promise((r) => setTimeout(r, Math.max(0, shortUntil - now()) + 5_000));
    await waitFor(expiring.id, "expired", "expired");
    const fresh = await buildSmall("Rebuilt (expired)", now() + 30 * 60_000);
    const { proposal: re1 } = await s0.call<{ proposal: P }>("POST", `${base}/${expiring.id}/rebuild`, await body(fresh, "rebuilt (expired)"));
    if ((await statusOf(expiring.id)) !== "rebuilt") throw new Error("The expired proposal wasn't marked rebuilt");
    made.push(await finish(re1.id, fresh, "rebuilt exp."));

    // Stale: two proposals over the same treasury UTxOs; the first lands, so the second can't.
    const a = await buildSmall("Stale A", now() + 30 * 60_000);
    const b = await buildSmall("Stale B", now() + 30 * 60_000);
    const pa = await open(a, "stale A");
    const pb = await open(b, "stale B");
    made.push(await finish(pa.id, a, "stale A"));
    await waitFor(pb.id, "stale", "stale B");
    const b2 = await buildSmall("Rebuilt (stale)", now() + 30 * 60_000);
    const { proposal: re2 } = await s0.call<{ proposal: P }>("POST", `${base}/${pb.id}/rebuild`, await body(b2, "rebuilt (stale)"));
    made.push(await finish(re2.id, b2, "rebuilt stale"));

    const tests = (await Promise.all(made.map(streamsIn))).flat();
    await proposal("org cancel tests", async () => {
      const w = window();
      return contract.cancel(tests, w.from, w.until, { treasury: await treasury() });
    });
  }

  mkdirSync("deployments", { recursive: true });
  const out = {
    network: env.network,
    streamScriptHash: contract.script.hash,
    org: { scriptHash: org.scriptHash, address: org.address, threshold: org.threshold, admins: org.admins.length },
    via: appUrl ? "app" : "sdk",
    txs,
  };
  writeFileSync(`deployments/${env.network}-org.json`, JSON.stringify(out, null, 2) + "\n");
  console.log(`\nWrote deployments/${env.network}-org.json`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
