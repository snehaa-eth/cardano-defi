# frontend — streaming tokens (mock overview)

A clickable overview of the v1 streaming product on Cardano. Every number and transaction is mock data held in the
browser; no wallet, validator or chain is involved yet.

```bash
just -f frontend/Justfile dev     # http://localhost:3000
just -f frontend/Justfile test    # the stream maths
```

| Route | What it shows |
|---|---|
| `/` | 1 · Dashboard: streamed this month, active streams, live accrued, withdrawable now, fees collected |
| (modal) | 2 · Connect wallet: CIP-30 picker (Eternl, Lace, Nami, Flint, Typhon), address, Preprod, balances |
| `/create` | 3 · Create stream: recipient, token, amount, dates, cliff 0/7/30, live rate + fee + NFT preview |
| `/streams/[id]` | 4 · Stream detail: live accrued, progress, fee on withdraw, role-gated Withdraw / Pause / Cancel |
| `/streams` | 5 · My streams: Received / Sent / Finished, claimable now, cliff status, Withdraw All |
| `/payroll` | 6 · Batch payroll: 5 recipients, total locked, batch fee, one transaction |
| `/streams/[id]/nft` | 7 · Stream NFT: CIP-68 card and metadata, burned on finish or cancel, Transfer disabled (Phase 2) |
| `/admin` | 8 · Admin: pause, resume, rebalance, clawback (DAO vote, mock), with a reason and refund figures |

Fees: 1% of each withdrawal to the treasury, 0.50 per stream in a batch, always shown before signing.

The demo wallet sends some streams and receives others, so every action can be tried. "Reset demo" in the wallet menu
puts the seeded streams back.

## Where things live

- `src/lib/stream.ts`: the stream datum, `streamed = base + (deposit − base) × elapsed ÷ duration`, and each
  redeemer's transition. The validator has to agree with this file; `stream.test.ts` pins it down.
- `src/lib/mock.ts`, `src/lib/store.tsx`: seeded streams, the fake wallet, and the pretend block wait. Swap
  `StoreProvider` for MeshJS + CIP-30 when the contracts exist, reading `../blueprint/plutus.json` and `../.env`.
- `src/components/ahead/`: the design system (ticket, meter, chips, buttons), kept from the UI kit this started from.
- `src/lib/brand.ts`: the product name. "Sluice" is a working name.
