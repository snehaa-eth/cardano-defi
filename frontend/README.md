# Hyperfluid — streaming tokens on Cardano

The v1 streaming product on Cardano, live on **Preview and Preprod**. The wallet is a CIP-30 extension (Eternl, Lace,
Nami, Flint, Typhon, or any other installed) through MeshJS; every stream is read from the chain and every action is a
real transaction the wallet signs. There is no mock data and no demo wallet.

```bash
just -f frontend/Justfile dev     # http://localhost:3000
just -f frontend/Justfile test    # the stream maths
```

**Network switch.** The navbar switches between Preview and Preprod; every stream is re-read from that chain. Both
testnets report network id 0 to a CIP-30 wallet, so the app finds the wallet's testnet from one of its UTxOs: on connect
it follows the wallet, and if they differ later a banner offers to switch. Signing is refused while they differ.

**Setup** (`frontend/.env.local`, gitignored, server-only):

```bash
DEMETER_API_KEY_PREVIEW=…   # Demeter Blockfrost-compatible keys, one per network
DEMETER_API_KEY_PREPROD=…   # (or one shared DEMETER_API_KEY)
DEMETER_API_KEY_MAINNET=…   # mainnet project key (the shared key is never used for mainnet)
NEXT_PUBLIC_ENABLE_MAINNET=1  # show Mainnet in the network switch (real funds: beta)
FAUCET_MNEMONIC=…           # optional: the test-token policy's key (off-chain MNEMONIC); turns on "Get test tokens"
```

The contract comes from `../blueprint/plutus.json` (run `just build` at the root). Without it the app says so and stays
read-only. The script hash, and so the address, is the same on both testnets, and the script travels with every
transaction, so nothing has to be deployed before a network is used.

| Route | What it shows |
|---|---|
| `/` | Landing page: what Hyperfluid is, how a stream works, use cases and security. Layout and motion adapted from [Accord](https://github.com/Temitope15/Accord) (MIT, see `src/app/(landing)/NOTICE.md`) |
| `/dashboard` | 1 · Dashboard: locked in streams, active streams, accrued, withdrawable now, fees in the treasury (all on chain) |
| (modal) | 2 · Wallet: CIP-30 picker, address, which testnet it is on, ₳ tADA and every test stablecoin, test tokens |
| `/create` | 3 · Create stream: name, recipient address, token, amount, dates, cliff 0/7/30, rate + fee + NFT preview |
| `/streams/[id]` | 4 · Stream detail: live accrued, fee on withdraw, role-gated Withdraw / Pause / Cancel, on-chain ledger |
| `/streams` | 5 · My streams: Received / Sent / Finished, claimable now, cliff status, Withdraw All (up to 5 in one tx) |
| `/payroll` | 6 · Batch payroll: up to 5 addresses, one chosen stablecoin over 30 days, one transaction |
| `/streams/[id]/nft` | 7 · Stream NFT: CIP-68 card and metadata; transfer by sending the (222) token from the wallet |
| `/admin` | 8 · Admin: pause or resume one stream or a whole batch, in one transaction |

Fees: 1% of each withdrawal to the treasury, shown before signing. Streams carry tUSDM, tUSDCx, tDJED or tiUSD (the
pinned test policy, listed in `src/lib/tokens.ts`); ada is not streamable, because the validator would count the UTxO's minimum ada as streamed funds.

A stream shows to its sender (by payment key) and to whoever holds its NFT. A stream that closes on chain (last
withdrawal, or cancel with nothing owed) stays under Finished from this browser's memory.

## Where things live

- `src/lib/contract.ts`: the stream transactions (create with CIP-68 mint, withdraw, cancel, pause, resume), built
  with MeshJS `TxBuilder` from the blueprint's validator. Mirrors `off-chain/src/stream.ts`. The frontend never
  imports `off-chain/` (Golden rule 5), so keep the two in step with `on-chain/validators/stream.ak`.
- `src/lib/live.ts`: decoding stream UTxOs into the UI model, NFT holders and history, treasury fees (loaded on demand).
- `src/lib/store.tsx`: network, wallet, chain reads every 30 s, and build → sign → submit → wait for each action.
- `src/lib/stream.ts`: the UI model of the datum and the accrual maths the validator agrees with; `stream.test.ts`.
- `src/lib/wallet.ts`: CIP-30 through MeshJS: detect, enable, balances, held assets, the signer.
- `src/lib/chain.ts`, `src/lib/networks.ts`: the proxy reads, network detection, the deployment parameters.
- `src/app/api/chain/[...path]` (`/api/chain/<network>/…`): the read-only proxy to Demeter (plus tx submit and evaluate), key kept server-side.
- `src/app/api/blueprint`: serves the validator from `../blueprint/plutus.json`; 503 when it isn't built.
- `src/app/api/faucet`: mints test tokens to a wallet when `FAUCET_MNEMONIC` is set; once per 10 min per address.
- `src/components/ahead/`: the design system (ticket, meter, chips, buttons), kept from the UI kit this started from.
- `src/lib/brand.ts`: the product name, Hyperfluid.
