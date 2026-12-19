import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

import { BuiltTx, deserializeAddress, MeshWallet, output, stringToHex } from "@meshsdk/core";

import { createProvider, loadEnv, resolveNetwork } from "./node.js";
import { NewStream, StreamContract, StreamUtxo, testTokenPolicy } from "./stream.js";

// Deploy the stream validator and prove it on chain.
//
//   npx tsx src/deploy-stream.ts            # network from CARDANO_NETWORK (preview)
//   CARDANO_NETWORK=preprod npx tsx src/deploy-stream.ts
//   npx tsx src/deploy-stream.ts sweep     # cancel this signer's leftover streams
//
// 1. Applies the parameters (treasury = TREASURY_ADDRESS, fee 1%) and prints
//    the script hash (also the stream NFT policy id) and address. The script
//    is attached per transaction: no reference-script UTxO is needed.
// 2. Mints tUSDM / tUSDCx test tokens under the signer's one-sig policy (once).
// 3. Smoke test, one stream: Create (mints its NFT) -> Withdraw -> Pause ->
//    Resume -> Cancel -> the NFT is sold to the treasury wallet -> the new
//    holder makes the final withdrawal, which burns the NFT.
// 4. Batch: three streams created in one transaction, then cancelled before
//    they start (each closes and burns its NFT).
// 5. Split: one payment split 50/30/20 between three recipients (the signer,
//    the treasury wallet and the signer's account 1) in one transaction; each
//    recipient withdraws their own share, the sender cancels the whole group
//    in one transaction, and each holder's final withdrawal burns their NFT.
// 6. Writes deployments/<network>.json.

const DECIMALS = 1_000_000n;
const TEST_SUPPLY = 1_000_000n * DECIMALS;

const sec = (ms: number) => Math.floor(ms / 1000) * 1000;
const now = () => sec(Date.now());
const window = () => ({ from: now() - 60_000, until: now() + 5 * 60_000 });

let provider: ReturnType<typeof createProvider>;

/** Poll the indexer for the tx's outputs: Mesh's awaitInclusion misses some. */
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

async function run(label: string, built: Promise<BuiltTx>): Promise<string> {
  const tx = await built;
  await tx.sign();
  process.stdout.write(`  ${label.padEnd(9)} ${tx.txHash} … `);
  await tx.submit();
  await landed(tx.txHash);
  console.log("in a block");
  // Let the indexer settle, so the next build does not pick a spent input.
  await new Promise((r) => setTimeout(r, 10_000));
  return tx.txHash;
}

const sleepUntil = async (ms: number) => {
  while (Date.now() < ms) await new Promise((r) => setTimeout(r, 2_000));
};

async function main() {
  const loaded = loadEnv();
  if (!loaded.ok) throw new Error(`Missing: ${loaded.missing.join(", ")}`);
  const env = loaded.env;
  const treasury = (process.env.TREASURY_ADDRESS ?? "").trim();
  if (!treasury) throw new Error("Missing: TREASURY_ADDRESS");

  provider = createProvider(env.provider);
  const network = await resolveNetwork(env, provider);
  const compiledCode = process.env.STREAM_CODE_FROM
    ? (JSON.parse(readFileSync(process.env.STREAM_CODE_FROM, "utf8")).validators as { title: string; compiledCode: string }[]).find((v) => v.title === "stream.stream.spend")!.compiledCode
    : undefined;
  const walletOf = async (words: string[], accountIndex = 0) => {
    const w = new MeshWallet({
      networkId: env.networkId,
      fetcher: provider,
      submitter: provider,
      key: { type: "mnemonic", words },
      accountIndex,
    });
    await w.init();
    return w;
  };
  const wallet = await walletOf(env.mnemonic);
  const contract = new StreamContract({ provider, network, wallet, treasury, compiledCode });
  const me = await wallet.getChangeAddress();
  const myKey = deserializeAddress(me).pubKeyHash;
  const { policyId } = testTokenPolicy(myKey);

  console.log(`Network   ${env.network}`);
  console.log(`Script    ${contract.script.hash}  (also the stream NFT policy)`);
  console.log(`Address   ${contract.script.address}`);
  console.log(`Treasury  ${treasury}`);
  console.log(`Fee       ${contract.script.feeBps} bps`);
  console.log(`Tokens    ${policyId} (tUSDM, tUSDCx)`);
  console.log("");

  const streamsIn = async (txHash: string): Promise<StreamUtxo[]> => {
    // Retry: the provider errors briefly on a tx it has only just indexed.
    for (let i = 0; i < 12; i++) {
      try {
        const found = await contract.streamsIn(txHash);
        if (found.length > 0) return found;
      } catch {
        // retry below
      }
      await new Promise((r) => setTimeout(r, 5_000));
    }
    throw new Error(`No stream output in ${txHash}`);
  };

  // The treasury wallet plays the buyer of a stream NFT.
  const treasuryWords = (process.env.TREASURY_MNEMONIC ?? "").trim().split(/\s+/);
  const buyer = new StreamContract({ provider, network, wallet: await walletOf(treasuryWords), treasury, compiledCode });
  // The signer's account 1 plays the third recipient of a split.
  const thirdWallet = await walletOf(env.mnemonic, 1);
  const third = new StreamContract({ provider, network, wallet: thirdWallet, treasury, compiledCode });
  const thirdAddress = await thirdWallet.getChangeAddress();

  // Close a stream: cancel it if it is still running, then the NFT holder
  // (signer or treasury wallet) makes the final withdrawal, burning the NFT.
  // The chain's clock lags the wall clock, so wait a minute past the end.
  const close = async (su: StreamUtxo, label = "") => {
    let cur: StreamUtxo | undefined = su;
    if (Number(cur.stream.endTime) > now() - 60_000) {
      const tx = await run(`${label}cancel`, contract.cancel(cur, now() - 60_000, now() + 90_000));
      cur = (await contract.streamsIn(tx).catch(() => []))[0];
      if (!cur) return;
    }
    const holder = (await contract.nftHolding(cur.stream))
      ? contract
      : (await buyer.nftHolding(cur.stream))
        ? buyer
        : (await third.nftHolding(cur.stream))
          ? third
          : null;
    if (!holder) return;
    const end = Number(cur.stream.endTime);
    await sleepUntil(end + 60_000);
    return run("withdraw", holder.withdraw(cur, end, now() + 300_000));
  };

  // `sweep`: close every stream this signer sent (left over from earlier runs).
  if (process.argv.includes("sweep")) {
    for (const su of await contract.streams()) {
      if (su.stream.senderKeyHash === myKey) await close(su);
    }
    return;
  }

  const txs: Record<string, string> = {};
  const tUSDM = policyId + stringToHex("tUSDM");
  const held = (await wallet.getBalance()).find((a) => a.unit === tUSDM);
  if (!held) {
    txs.mint = await run("mint", contract.mintTestTokens(myKey, { tUSDM: TEST_SUPPLY, tUSDCx: TEST_SUPPLY }));
  } else {
    console.log(`  mint      skipped: already holds ${held.quantity} tUSDM`);
  }

  // 100 tUSDM over 10 minutes, started a minute ago; the NFT to the signer.
  const start = BigInt(now() - 60_000);
  const stream = (amount: bigint, from: bigint): NewStream => ({
    senderKeyHash: myKey,
    recipient: me,
    tokenPolicy: policyId,
    tokenName: stringToHex("tUSDM"),
    amount,
    startTime: from,
    cliffTime: from,
    endTime: from + 600_000n,
  });

  const created = await contract.create([stream(100n * DECIMALS, start)]);
  console.log(`  NFT       ${contract.policyId}.000de140${created.ids[0]}`);
  txs.create = await run("create", Promise.resolve(created.built));
  const step = async (label: string, prev: string, f: (su: StreamUtxo, w: { from: number; until: number }) => Promise<BuiltTx>) => {
    const [su] = await streamsIn(prev);
    // The wallet's view of its UTxOs (the NFT) can lag the block by a few seconds.
    for (let i = 0; ; i++) {
      try {
        const built = await f(su!, window());
        return await run(label, Promise.resolve(built));
      } catch (e) {
        if (i >= 8 || !String(e).includes("does not hold")) throw e;
        await new Promise((r) => setTimeout(r, 5_000));
      }
    }
  };
  txs.withdraw = await step("withdraw", txs.create, (su, w) => contract.withdraw(su, w.from, w.until));
  txs.pause = await step("pause", txs.withdraw, (su, w) => contract.pause(su, w.from, w.until));
  txs.resume = await step("resume", txs.pause, (su, w) => contract.resume(su, w.from, w.until));
  // A short window: the cancelled stream ends at `until`, then closes below.
  txs.cancel = await step("cancel", txs.resume, (su, w) => contract.cancel(su, w.from, now() + 90_000));

  // Sell the stream: send the NFT to the treasury wallet, which then withdraws.
  const [afterCancel] = await streamsIn(txs.cancel);
  const nftUnit = contract.userUnit(afterCancel!.stream);
  txs.transfer = await run(
    "transfer",
    contract.builder.build([output({ address: treasury, value: { lovelace: 5_000_000n, [nftUnit]: 1n } })], { payer: wallet }),
  );
  const end = Number(afterCancel!.stream.endTime);
  await sleepUntil(end + 60_000);
  txs.holderWithdraw = await run("withdraw", buyer.withdraw(afterCancel!, end, now() + 300_000));

  // Batch: three streams in one transaction, starting in an hour, then cancelled.
  const later = BigInt(now() + 3_600_000);
  const batch = await contract.create([stream(10n * DECIMALS, later), stream(20n * DECIMALS, later), stream(30n * DECIMALS, later)]);
  txs.batchCreate = await run("batch", Promise.resolve(batch.built));
  const batchStreams = await streamsIn(txs.batchCreate);
  for (const [i, su] of batchStreams.entries()) {
    const w = window();
    txs[`batchCancel${i}`] = await run("cancel", contract.cancel(su, w.from, w.until));
  }

  // Split: 90 tUSDM over 10 minutes, 50/30/20 between three recipients, in one transaction. The third recipient
  // also gets 10 ada, for its withdrawal's fee and collateral.
  const splitStart = BigInt(now() - 60_000);
  const { recipient: _r, amount: _a, ...shared } = stream(1n, splitStart);
  const split = await contract.createSplit(
    {
      ...shared,
      total: 90n * DECIMALS,
      recipients: [
        { recipient: me, shareBps: 5000, label: "Hyperfluid split 50%" },
        { recipient: treasury, shareBps: 3000, label: "Hyperfluid split 30%" },
        { recipient: thirdAddress, shareBps: 2000, label: "Hyperfluid split 20%" },
      ],
    },
    [output({ address: thirdAddress, value: { lovelace: 10_000_000n } })],
  );
  console.log(`  group     ${split.group}  amounts ${split.amounts.join(" / ")}`);
  txs.splitCreate = await run("split", Promise.resolve(split.built));
  // Each recipient withdraws their own share, from their own UTxO.
  for (const [i, who] of [contract, buyer, third].entries()) {
    const id = split.ids[i]!;
    for (let tries = 0; ; tries++) {
      try {
        const su = await who.stream(id);
        if (!su) throw new Error(`split member ${i} not found`);
        const w = window();
        txs[`splitWithdraw${i}`] = await run("withdraw", who.withdraw(su, w.from, w.until));
        break;
      } catch (e) {
        if (tries >= 8 || !/does not hold|not found/.test(String(e))) throw e;
        await new Promise((r) => setTimeout(r, 5_000));
      }
    }
  }
  // The sender cancels the whole group in one transaction; each holder keeps what they earned.
  const members = await contract.group(split.group);
  if (members.length !== 3) throw new Error(`expected 3 live split members, found ${members.length}`);
  txs.splitCancel = await run("cancel", contract.cancel(members, now() - 60_000, now() + 90_000));
  for (const [i, su] of (await streamsIn(txs.splitCancel)).entries()) {
    const tx = await close(su);
    if (tx) txs[`splitClose${i}`] = tx;
  }

  const record = {
    network: env.network,
    validator: "stream.stream (spend + mint)",
    scriptHash: contract.script.hash,
    nftPolicyId: contract.policyId,
    scriptAddress: contract.script.address,
    treasury,
    feeBps: contract.script.feeBps,
    testTokens: { policyId, tUSDM: stringToHex("tUSDM"), tUSDCx: stringToHex("tUSDCx") },
    smokeTest: txs,
    deployedAt: new Date().toISOString(),
  };
  mkdirSync("deployments", { recursive: true });
  writeFileSync(`deployments/${env.network}.json`, JSON.stringify(record, null, 2) + "\n");
  console.log(`\nWrote deployments/${env.network}.json`);
}

main().catch((err) => {
  console.error(err instanceof Error ? (err.stack ?? err.message) : err);
  for (let c = err?.cause; c; c = c.cause) console.error("cause:", c?.message ?? c, c?.details ?? c?.data ?? "");
  if (err?.details) console.error("details:", JSON.stringify(err.details, (_k, v) => (typeof v === "bigint" ? `${v}` : v)));
  process.exit(1);
});
