import Link from "next/link";
import type { ReactNode } from "react";
import r from "@/components/region/Region.module.css";
import { PageHead } from "@/components/region/PageHead";
import { CodeBlock } from "./CodeBlock";
import s from "./Docs.module.css";
import { ForAgents } from "./ForAgents";
import { LiveDeployment } from "./LiveDeployment";
import { type Recipe, Recipes } from "./Recipes";
import { Toc } from "./Toc";

/**
 * /docs: how to build on Hyperfluid with the stream SDK (off-chain/, published as @hyperfluid-cardano/sdk). Every
 * sample uses the SDK's real API (off-chain/src/hyperfluid.ts, stream.ts, tokens.ts and off-chain/README.md); keep
 * them in step with it.
 */

const PKG = "@hyperfluid-cardano/sdk";
const REPO = "https://github.com/snehaa-eth/cardano-defi";

const SECTIONS = [
  { id: "overview", label: "Overview" },
  { id: "install", label: "Install" },
  { id: "quickstart", label: "Quick start" },
  { id: "recipes", label: "Recipes" },
  { id: "units", label: "Amounts, tokens, time" },
  { id: "access", label: "Charge by the second" },
  { id: "reads", label: "Reading streams" },
  { id: "writes", label: "Actions" },
  { id: "safety", label: "Safety checks" },
  { id: "react", label: "React" },
  { id: "unsigned", label: "Unsigned transactions" },
  { id: "errors", label: "Errors" },
  { id: "advanced", label: "Own deployment and Node" },
  { id: "limits", label: "Limits" },
];

const INSTALL = `$ npm install ${PKG} @meshsdk/core@2.0.1`;

const CONNECT = `import { BrowserWallet } from "@meshsdk/core";
import { Hyperfluid } from "${PKG}";

// A CIP-30 wallet: Eternl, Lace, Vespr, Yoroi…
const browser = await BrowserWallet.enable("eternl");

const hf = await Hyperfluid.connect({
  network: "preprod",                         // "preview" | "preprod" | "mainnet"
  wallet: browser.walletInstance,              // the CIP-30 api signs
  provider: { blockfrost: "<project id>" },    // or any Mesh provider: Koios, Maestro, Yaci…
  partner: "acme-payroll",                     // optional: tags your transactions
});`;

const FIRST_STREAM = `const { txHash, streamId, nft, costs } = await hf.create({
  recipient: "addr_test1qz…",
  token: "USDM",               // from the token registry, matched by policy id
  amount: "1000",              // a string, never a float
  start: "now",
  end: { days: 30 },
  cliff: { days: 7 },          // optional
  name: "Monthly salary",      // the NFT's name in wallets
});

console.log(streamId, txHash, costs.networkFee);`;

const RECIPES: Recipe[] = [
  {
    id: "payroll",
    label: "Batch payroll",
    intro: "Pay a whole team. Five streams fit in one transaction; a longer list is split, and each part is signed and confirmed in turn.",
    code: `hf.batchSize(12); // { transactions: 3, perTransaction: 5 }: three signatures

const { txHashes, streamIds } = await hf.createBatch(
  {
    token: "USDCx",
    duration: { days: 30 },
    name: "Payroll · March",
    recipients: [
      { address: "addr_test1qa…", amount: "1200" },
      { address: "addr_test1qb…", amount: "900" },
    ],
  },
  (done, total) => console.log(\`signed \${done} of \${total}\`),
);`,
  },
  {
    id: "resume",
    label: "Payroll retry",
    intro: "A long batch can stop half way: a declined signature, a lost connection. Resume it and nobody is paid twice.",
    code: `import { isBatchError, parseRecipients } from "${PKG}";

// A pasted sheet or CSV. Show \`skipped\`: each line is someone who won't be paid.
const { recipients, skipped } = parseRecipients(csvText, "preprod");

try {
  await hf.createBatch({ token: "USDM", duration: { days: 30 }, recipients });
} catch (e) {
  if (!isBatchError(e)) throw e;
  e.state.completed;   // paid
  e.state.remaining;   // not paid
  e.state.uncertain;   // might still land: resumeBatch looks it up first
  await hf.resumeBatch(e);
}`,
  },
  {
    id: "templates",
    label: "Templates",
    intro: "Ready-made schedules for the common cases: a monthly salary, vesting with a cliff, and a grant.",
    code: `await hf.templates.monthlySalary({ recipient, token: "USDM", amount: "3000" });

await hf.templates.vesting({
  recipient: advisor,
  token: "USDM",
  amount: "120000",
  years: 1,
  cliffMonths: 3,   // nothing withdrawable for 90 days
});

await hf.templates.grant({ recipient: team, token: "DJED", amount: "50000", days: 180 });`,
  },
  {
    id: "claim",
    label: "Claim",
    intro: "The recipient takes everything accrued, across all their streams. 1% goes to the treasury.",
    code: `// Everything due, five streams per transaction.
const { txHashes, streamIds } = await hf.withdrawAll();

// Or pick the streams yourself.
const { txHash, costs } = await hf.withdraw(streamId);
console.log(costs.protocolFee); // [{ display: "2.5 USDM", … }]`,
  },
  {
    id: "manage",
    label: "Pause, resume, cancel",
    intro: "Only the sender can do these. Cancel refunds what hasn't accrued; the recipient keeps everything they've earned.",
    code: `await hf.pause(streamId);    // freeze accrual
await hf.resume(streamId);   // carry on where it stopped
await hf.cancel(streamId);   // refund the unstreamed part

// Hand over the rest of a stream: the NFT is the stream.
await hf.transfer(streamId, "addr_test1qnew…");`,
  },
  {
    id: "status",
    label: "Live status",
    intro: "Read a stream and show its numbers. They're worked out exactly as the validator does, so showing them costs no chain calls.",
    code: `const s = await hf.get(streamId);

s.status;            // "scheduled" | "cliff" | "streaming" | "paused" | "ended"
s.holder;            // who holds the NFT: the recipient
s.accrued();         // earned so far, withdrawn or not
s.claimableNow();    // what a withdraw would pay now
s.ratePerSecond();   // base units per second
s.format(s.claimableNow()); // "412.5"`,
  },
  {
    id: "quote",
    label: "Quote",
    intro: "Show the rate, the fee and the dates before anyone connects a wallet.",
    code: `import { quote } from "${PKG}";

const q = quote("preprod", { token: "USDM", amount: "1000", end: { days: 30 }, cliff: { days: 7 } });

q.format(q.perDay);        // "33.333333"
q.format(q.atCliff);       // "233.333333", unlocked at once on day 7
q.format(q.recipientGets); // "990", after the 1% fee`,
  },
  {
    id: "history",
    label: "History and watch",
    intro: "What happened to a stream, also after it closed, and what happens next.",
    code: `const { outcome, paidOut, events } = await hf.history(streamId);
// events: created, withdrawn, paused, resumed, cancelled, each with txHash and time

const stop = hf.watch({ recipient: myAddress }, (e) => {
  if (e.type === "created") notify(\`New stream: \${e.stream.name}\`);
  if (e.type === "paused") notify("A sender paused your stream");
});`,
  },
  {
    id: "dao",
    label: "DAO or multisig sender",
    intro: "A stream's sender can be a script. Its actions are authorized by the script's own withdraw-0, which you pass in.",
    code: `import { withdrawal } from "@meshsdk/core";

// Create with the DAO as sender.
await hf.build.createMany([{ ...stream, senderKeyHash: daoScriptHash, senderIsScript: true }]);

// Cancel: build it unsigned with the DAO's withdraw-0, then collect signatures.
const { cbor, costs } = await hf.build.cancel(streamId, {
  authorize: [withdrawal.native({ script: daoScript, amount: 0n })],
});`,
  },
];

const UNSIGNED = `const prepared = await hf.build.cancel(streamId);

prepared.cbor;    // the unsigned transaction, CBOR hex
prepared.txHash;
prepared.costs;   // { networkFee, protocolFee, deposit }

// Sign it here…
await prepared.tx.sign();
await prepared.tx.submit();
// …or hand prepared.cbor to a multisig, a DAO tool or a backend signer.`;

const ERRORS = `import { isStreamError } from "${PKG}";

try {
  await hf.withdraw(streamId);
} catch (e) {
  if (isStreamError(e, "NOTHING_ACCRUED")) toast("Nothing to claim yet");
  else if (isStreamError(e, "NOT_HOLDER")) toast("This wallet doesn't hold the stream's NFT");
  else if (isStreamError(e, "WRONG_NETWORK")) toast("Switch your wallet to Preprod");
  else throw e; // wallet, provider and node errors pass through unchanged
}`;

const OWN = `import { StreamContract, validityWindow } from "${PKG}";

// Your own treasury (a key address) and fee: your own script, address and NFT policy.
const mine = new StreamContract({ provider, network: "preprod", wallet, treasury: "addr_test1q…", feeBps: 50 });

// StreamContract is the layer under Hyperfluid: base units and POSIX milliseconds.
const { built, ids } = await mine.create([{ recipient, tokenPolicy, tokenName, amount: 1_000_000_000n, startTime, cliffTime, endTime }]);
const { from, until } = validityWindow();
await mine.withdraw(await mine.streamsHeldBy(me), from, until);`;

const NODE = `import { MeshWallet } from "@meshsdk/core";
import { Hyperfluid } from "${PKG}";
import { createProvider, loadEnv } from "${PKG}/node";

// Reads CARDANO_NETWORK, MNEMONIC, and DEMETER_API_KEY (or a local devnet's INDEXER_URL).
const env = loadEnv();
if (!env.ok) throw new Error(\`Missing \${env.missing.join(", ")}\`);

const provider = createProvider(env.env.provider);
const wallet = new MeshWallet({ networkId: env.env.networkId, fetcher: provider, submitter: provider, key: { type: "mnemonic", words: env.env.mnemonic } });
await wallet.init();

const hf = await Hyperfluid.connect({ network: env.env.network, provider, wallet });`;

const ACCESS = `// On your server, on every request or on a timer.
const ok = await hf.isPaying({
  to: myTreasury,
  from: customerAddress,
  token: "USDM",                                // required
  minRate: { amount: "10", per: { days: 30 } }, // optional, summed over their streams
});

if (!ok) lockAccess(customer);`;

const REACT = `import { StreamTicker, useClaimable, useStream } from "${PKG}/react";

function Salary({ hf, streamId, me }) {
  const { data: stream, loading, error } = useStream(hf, streamId);
  const { streams } = useClaimable(hf, me);
  if (!stream) return loading ? "Loading…" : "Couldn't load the stream";
  return (
    <p>
      Earned so far: <StreamTicker stream={stream} /> {stream.token?.symbol}
      {streams.length > 0 && <button onClick={() => hf.withdrawAll()}>Claim</button>}
    </p>
  );
}`;

function Section({ id, title, kicker, children }: { id: string; title: string; kicker?: string; children: ReactNode }) {
  return (
    <section id={id} className={s.section} aria-labelledby={`${id}-h`}>
      {kicker && <span className={s.kicker}>{kicker}</span>}
      <h2 id={`${id}-h`} className={s.h2}>
        {title}
      </h2>
      {children}
    </section>
  );
}

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className={s.tableWrap}>
      <table className={s.table}>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const C = ({ children }: { children: ReactNode }) => <code className={s.inline}>{children}</code>;

export function DocsView() {
  return (
    <main className={`${r.page} ${s.root}`}>
      <PageHead
        kicker={`Developers · SDK v0.1.0`}
        live={false}
        title="Build on Hyperfluid"
        sub="Add per-second token streams to any Cardano app in a few lines: payroll, vesting, grants and subscriptions. No datums, no transaction building: the SDK does that, and the user's wallet signs."
        actions={
          <>
            <a className={s.headLink} href={`${REPO}/tree/main/off-chain`} target="_blank" rel="noreferrer">
              Source on GitHub ↗
            </a>
            <Link className={s.headLinkPrimary} href="/create">
              Try it in the app →
            </Link>
          </>
        }
      />

      <ForAgents />

      <div className={s.layout}>
        <Toc items={SECTIONS} />

        <article className={s.body}>
          <Section id="overview" title="Money that moves by the second" kicker="Overview">
            <p className={s.lead}>
              A sender locks tokens in the stream contract. They accrue to the recipient every second, and the recipient
              withdraws whenever they like. Each stream is a CIP-68 NFT, and whoever holds it receives the stream.
            </p>
            <div className={s.cards}>
              <div className={s.card} style={{ background: "var(--hf-mint)" }}>
                <b>Stablecoins</b>
                <span>USDM, USDCx, DJED and iUSD from the registry, or any native token, with an optional cliff.</span>
              </div>
              <div className={s.card} style={{ background: "var(--hf-pink)" }}>
                <b>Streams are NFTs</b>
                <span>Send the NFT and the rest of the stream goes with it, to a person, a DAO or a market.</span>
              </div>
              <div className={s.card} style={{ background: "var(--hf-blue)" }}>
                <b>Non-custodial</b>
                <span>The SDK builds and checks each transaction. The user&apos;s wallet signs; keys never reach the SDK.</span>
              </div>
            </div>
            <LiveDeployment />
          </Section>

          <Section id="install" title="Install" kicker="Step 1">
            <CodeBlock lang="sh" code={INSTALL} />
            <p className={s.note}>
              <b>Pre-release.</b> Version 0.1.0 isn&apos;t on npm yet. Until it is, build it from{" "}
              <a href={`${REPO}/tree/main/off-chain`} target="_blank" rel="noreferrer">
                off-chain/
              </a>{" "}
              with <C>npm pack</C> and install the tarball. <C>@meshsdk/core</C> is a peer dependency, so your app and the
              SDK share one copy.
            </p>
          </Section>

          <Section id="quickstart" title="Create your first stream" kicker="Step 2">
            <p>
              Connect. The SDK loads the deployment for the network, and refuses a wallet on the other network.
            </p>
            <CodeBlock code={CONNECT} title="connect.ts" />
            <p>Then stream 1,000 USDM over 30 days, with a 7-day cliff:</p>
            <CodeBlock code={FIRST_STREAM} title="create.ts" />
            <p className={s.note}>
              The wallet asks the sender to sign once. The recipient gets the stream&apos;s NFT straight away; open{" "}
              <Link href="/streams">Streams</Link> in the app on the same network to watch it.
            </p>
          </Section>

          <Section id="recipes" title="Recipes" kicker="Common tasks">
            <Recipes recipes={RECIPES} />
          </Section>

          <Section id="units" title="Amounts, tokens and time" kicker="Read this once">
            <ul className={s.list}>
              <li>
                <b>Amounts</b> are decimal strings in token units, <C>&quot;1000.5&quot;</C>, or a <C>bigint</C> of base
                units. Never a float. Commas only group thousands, and more decimals than the token has is an error, not a rounding.
              </li>
              <li>
                <b>Tokens</b> come from the registry by ticker: <C>USDM</C>, <C>USDCx</C>, <C>DJED</C>, <C>iUSD</C> (the
                faucet&apos;s test tokens on Preview and Preprod, the real ones on Mainnet). They&apos;re matched by policy
                id and asset name, never by name alone. Any other token: <C>{"{ policyId, assetName, decimals }"}</C>.
              </li>
              <li>
                <b>Ada can&apos;t be streamed.</b> The validator counts every lovelace in the stream as streamed funds, so
                the ledger&apos;s minimum ada would be paid out.
              </li>
              <li>
                <b>Time:</b> <C>start</C> is <C>&quot;now&quot;</C>, a <C>Date</C> or milliseconds. <C>end</C> and{" "}
                <C>cliff</C> also take a duration after the start, <C>{"{ days: 30 }"}</C>. Everything lands on whole
                seconds.
              </li>
              <li>
                Accrual is linear and rounded down, exactly as on chain: <C>amount × (t − start) / (end − start)</C>, and
                nothing before the cliff.
              </li>
            </ul>
          </Section>

          <Section id="access" title="Charge by the second" kicker="Subscriptions and access">
            <p>
              <C>isPaying</C> tells whether someone is streaming to you right now, so access can last exactly as long as the
              payment does.
            </p>
            <CodeBlock code={ACCESS} title="access.ts" />
            <ul className={s.list}>
              <li>
                <b>Check again on a timer.</b> The sender can pause or cancel at any moment.
              </li>
              <li>
                <b>Prove who&apos;s asking.</b> Anyone can see on chain who pays you, so have the customer sign a message with{" "}
                <C>from</C>&apos;s wallet first.
              </li>
              <li>
                Paused, scheduled, ended and still-in-cliff streams don&apos;t count. A provider outage can read as &quot;not
                paying&quot;, so allow a short grace period.
              </li>
            </ul>
          </Section>

          <Section id="reads" title="Reading streams" kicker="API">
            <p>Reads work without a wallet.</p>
            <Table
              head={["Call", "Returns"]}
              rows={[
                [<C key="c">hf.get(id)</C>, <>One <C>HyperStream</C>, with its holder. <C>STREAM_NOT_FOUND</C> once closed.</>],
                [<C key="c">{"hf.list({ recipient })"}</C>, "The streams paying an address: the NFTs it holds"],
                [<C key="c">{"hf.list({ sender })"}</C>, "The streams an address funds"],
                [<C key="c">hf.list()</C>, "Every live stream of the deployment"],
                [<C key="c">hf.mine()</C>, "The streams the connected wallet receives"],
                [<C key="c">hf.isPaying(query)</C>, "Whether a payment is flowing right now"],
                [<C key="c">hf.history(id)</C>, "Every event of a stream, also once closed (Blockfrost-compatible providers)"],
                [<C key="c">hf.watch(target, onEvent)</C>, "Calls you back on changes; returns a stop function"],
                [<C key="c">hf.shareUrl(id)</C>, "The stream's public page"],
              ]}
            />
            <p>
              A <C>HyperStream</C> has <C>id</C>, <C>sender</C>, <C>holder</C>, <C>token</C>, <C>amount</C>, <C>start</C>,{" "}
              <C>cliff</C>, <C>end</C>, <C>pausedAt</C>, <C>name</C>, <C>withdrawn</C> and <C>locked</C>, and works out{" "}
              <C>accrued(now?)</C>, <C>claimable(now?)</C>, <C>claimableNow()</C>, <C>ratePerSecond()</C>, <C>status</C>,{" "}
              <C>value()</C> (what it would fetch today, an estimate) and <C>format(units)</C>.
            </p>
          </Section>

          <Section id="writes" title="Actions" kicker="API">
            <p>
              Each action builds, checks, signs with the connected wallet and submits. It returns{" "}
              <C>{"{ txHash, costs }"}</C>.
            </p>
            <Table
              head={["Call", "Who", "What it does"]}
              rows={[
                [<C key="c">hf.create(spec)</C>, "Sender", <>One stream. Returns <C>streamId</C> and <C>nft</C> too.</>],
                [<C key="c">hf.createBatch(spec, onProgress?)</C>, "Sender", "Many streams, five per transaction, signed in turn."],
                [<C key="c">hf.resumeBatch(error)</C>, "Sender", "Carries on a batch that stopped, without paying anyone twice."],
                [<C key="c">hf.templates.*</C>, "Sender", "monthlySalary, vesting, grant."],
                [<C key="c">hf.withdraw(id | ids)</C>, "Holder", "Pays what has accrued, less 1%. The last withdrawal burns the NFT."],
                [<C key="c">hf.withdrawAll()</C>, "Holder", "Everything due on all their streams, five per transaction."],
                [<C key="c">hf.pause(id)</C>, "Sender", "Freezes accrual."],
                [<C key="c">hf.resume(id)</C>, "Sender", "Restarts it. The schedule moves out by the time paused."],
                [<C key="c">hf.cancel(id)</C>, "Sender", "Refunds what hasn't accrued. What has accrued stays, fully vested, for the holder."],
                [<C key="c">hf.transfer(id, to)</C>, "Holder", "Sends the NFT, and the rest of the stream with it."],
              ]}
            />
          </Section>

          <Section id="safety" title="Checks before anything is signed" kicker="Safety">
            <ul className={s.list}>
              <li>
                <b>Network:</b> a wallet on the other network is refused at <C>connect</C> (<C>WRONG_NETWORK</C>), and the
                SDK refuses to run if its validator isn&apos;t the deployed one (<C>BLUEPRINT_MISMATCH</C>).
              </li>
              <li>
                <b>Inputs:</b> schedule, amount, token and recipient are checked against the validator&apos;s rules, and the
                sender and holder against the wallet (<C>NOT_SENDER</C>, <C>NOT_HOLDER</C>).
              </li>
              <li>
                <b>Simulation:</b> every transaction&apos;s scripts are evaluated while it&apos;s built, so one the
                validator would refuse fails before the wallet opens.
              </li>
              <li>
                <b>The holder rule:</b> after building a pause, resume or cancel, the SDK reads the transaction back and
                refuses it if the recipient could claim less than they had earned (<C>UNSAFE_FOR_HOLDER</C>).
              </li>
              <li>
                <b>Validity ranges</b> are set for you on whole seconds, and Cancel&apos;s is capped at the stream&apos;s end
                and its pause, as the validator requires.
              </li>
              <li>
                <b>Costs up front:</b> every result has <C>costs</C>: the network fee, the protocol fee per token, and the ada
                deposit locked in new stream and NFT outputs, which isn&apos;t spent.
              </li>
            </ul>
          </Section>

          <Section id="react" title="React" kicker="Hooks">
            <p>
              Live numbers in a few lines, from <C>{`${PKG}/react`}</C>. The chain is read every 30 seconds; the digits in
              between come from the stream&apos;s own maths.
            </p>
            <CodeBlock code={REACT} title="Salary.tsx" />
          </Section>

          <Section id="unsigned" title="Unsigned transactions" kicker="DAOs, multisigs, backends">
            <p>
              Every action is also on <C>hf.build</C>, which stops before signing and returns a <C>Prepared</C>{" "}
              transaction, with the same checks.
            </p>
            <CodeBlock code={UNSIGNED} title="unsigned.ts" />
          </Section>

          <Section id="errors" title="Errors" kicker="API">
            <p>
              Every check throws a <C>StreamError</C> with a stable <C>code</C>, before anything is signed.
            </p>
            <CodeBlock code={ERRORS} title="errors.ts" />
            <Table
              head={["Code", "When"]}
              rows={[
                ["WRONG_NETWORK", "The wallet, or an address to pay, is on the other network"],
                ["NO_WALLET", "An action without a wallet"],
                ["NOT_SENDER", "Pause, resume or cancel from a wallet that isn't the sender"],
                ["NOT_HOLDER", "Withdraw or transfer from a wallet that doesn't hold the NFT"],
                ["NOTHING_ACCRUED", "Withdraw before the start, inside the cliff, or with nothing new"],
                ["STREAM_NOT_FOUND", "No live stream with this id"],
                ["TOKEN_NOT_SUPPORTED", "An unlisted ticker, or ada"],
                ["BAD_AMOUNT", "An amount that isn't exact, or a negative duration"],
                ["BAD_STREAM", "A schedule or recipient the validator would refuse"],
                ["BATCH_SIZE", "No streams, or more than five in one build"],
                ["BATCH_INCOMPLETE / BATCH_PENDING", "A batch stopped part way: pass the error to resumeBatch"],
                ["HISTORY_UNAVAILABLE", "The provider can't list an asset's transactions"],
                ["WRONG_STATE", "Pause a paused stream, or resume a running one"],
                ["NEEDS_AUTHORIZATION", "A script sender's action without its withdraw-0"],
                ["UNSAFE_FOR_HOLDER", "The built transaction would short the recipient"],
                ["NO_SEED", "The wallet has no UTxO to seed the NFT ids: fund it with some ada"],
                ["BAD_PARAMS / NO_BLUEPRINT / BLUEPRINT_MISMATCH", "Setup: a bad parameter, or a build without (or with the wrong) validator"],
              ].map(([code, when]) => [<C key="c">{code}</C>, when])}
            />
          </Section>

          <Section id="advanced" title="Your own deployment, and Node" kicker="Advanced">
            <p>
              <C>Hyperfluid</C> uses the shared deployment: its streams are visible to this app and every other
              integrator, with a 1% fee. <C>StreamContract</C>, the layer under it, can run your own with your treasury and
              fee, and gives full control in base units and milliseconds.
            </p>
            <CodeBlock code={OWN} title="own-deployment.ts" />
            <p>For payroll jobs, bots and scripts, wire a mnemonic wallet in Node. Keep it out of browser bundles.</p>
            <CodeBlock code={NODE} title="payroll-job.ts" />
          </Section>

          <Section id="limits" title="Limits" kicker="Before you ship">
            <ul className={s.list}>
              <li>
                <b>Not audited.</b> The contract has 84 tests and an on-chain smoke test on Preview and Preprod. Mainnet is a
                beta, so keep amounts small.
              </li>
              <li>
                There&apos;s no top-up: adding funds to a running stream needs a new validator. Create a second stream
                instead.
              </li>
              <li>
                A cancelled stream looks like one that ended on its own, so <C>status</C> has no &quot;cancelled&quot;.
              </li>
              <li>
                Each new stream locks about 6 ada of deposit (the stream&apos;s UTxO carries the NFT&apos;s metadata). It
                comes back when the stream closes.
              </li>
              <li>
                The full rules are in the{" "}
                <a href={`${REPO}/blob/main/spec/stream.md`} target="_blank" rel="noreferrer">
                  stream specification
                </a>
                .
              </li>
            </ul>
          </Section>
        </article>
      </div>
    </main>
  );
}
