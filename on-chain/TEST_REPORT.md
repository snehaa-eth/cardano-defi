# Stream validator: test report

Generated 2026-12-15 13:53 UTC by `node scripts/test-report.mjs` with aiken v1.1.24+unknown.
Validator: [`validators/stream.ak`](validators/stream.ak). Spec: [`spec/stream.md`](../spec/stream.md).

**84 of 84 tests pass.**

| | Count |
|---|---|
| Tests | 84 |
| Passed | 84 |
| Failed | 0 |
| Cases that must succeed (valid transactions, correct maths) | 27 |
| Attacks and mistakes that must be rejected | 57 |

A test marked **must reject** passes when the validator refuses the transaction. Cost is the execution budget the test used;
for an accepted transaction that is close to what the script costs on chain. Limits per transaction: 14,000,000 memory, 10,000,000,000 CPU.

Most expensive accepted case: `cancel_far_ahead_keeps_earned_withdrawable`, 4.78% of the CPU limit;
most memory: `cancel_far_ahead_keeps_earned_withdrawable`, 10.37% of the memory limit.

## By area

| Area | Tests | Must accept | Must reject | Passed |
|---|---|---|---|---|
| NFT id | 2 | 1 | 1 | 2 / 2 |
| Accrual | 3 | 3 | 0 | 3 / 3 |
| Mint | 19 | 3 | 16 | 19 / 19 |
| Withdraw | 29 | 9 | 20 | 29 / 29 |
| Cancel | 20 | 9 | 11 | 20 / 20 |
| Pause / resume | 11 | 2 | 9 | 11 / 11 |

## NFT id

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`nft_id_matches_offchain`](validators/stream.ak#L408) | Same vector in off-chain/src/stream.test.ts. | must accept | 0.05% | 0.11% |
| ✅ | [`nft_id_rejects_index_over_255`](validators/stream.ak#L416) | Nft id rejects index over 255. | must reject | 0.01% | 0.00% |

## Accrual

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`accrued_is_linear_and_clamped`](validators/stream.ak#L422) | Accrued is linear and clamped. | must accept | 0.30% | 0.58% |
| ✅ | [`accrued_matches_the_frontend_figure`](validators/stream.ak#L432) | 10.26504 days into 30: the UI's 342.17 USDM. | must accept | 0.11% | 0.23% |
| ✅ | [`cliff_accrues_nothing`](validators/stream.ak#L437) | Cliff accrues nothing. | must accept | 0.18% | 0.36% |

## Mint

Covers spec invariant 6 (see [spec/stream.md](../spec/stream.md#invariants)).

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`mint_one_stream`](validators/stream.ak#L466) | Mint one stream. | must accept | 1.43% | 3.23% |
| ✅ | [`mint_batch_of_two_from_one_seed`](validators/stream.ak#L471) | Mint batch of two from one seed. | must accept | 2.93% | 6.60% |
| ✅ | [`mint_batch_missing_a_stream_fails`](validators/stream.ak#L484) | Mint batch missing a stream fails. | must reject | 1.97% | 4.45% |
| ✅ | [`mint_zero_streams_fails`](validators/stream.ak#L492) | Mint zero streams fails. | must reject | 0.07% | 0.19% |
| ✅ | [`mint_without_spending_seed_fails`](validators/stream.ak#L496) | Mint without spending seed fails. | must reject | 0.56% | 1.34% |
| ✅ | [`mint_two_user_tokens_fails`](validators/stream.ak#L505) | Mint two user tokens fails. | must reject | 0.65% | 1.52% |
| ✅ | [`mint_ref_token_elsewhere_fails`](validators/stream.ak#L510) | Mint ref token elsewhere fails. | must reject | 0.71% | 1.65% |
| ✅ | [`mint_underfunded_stream_fails`](validators/stream.ak#L519) | Mint underfunded stream fails. | must reject | 1.15% | 2.60% |
| ✅ | [`mint_bad_schedule_fails`](validators/stream.ak#L524) | Mint bad schedule fails. | must reject | 1.02% | 2.34% |
| ✅ | [`mint_extra_id_fails`](validators/stream.ak#L529) | Count says one, but a second pair (id 1) is minted too. | must reject | 0.87% | 2.04% |
| ✅ | [`burn_user_token`](validators/stream.ak#L535) | Burn user token. | must accept | 0.17% | 0.42% |
| ✅ | [`burn_redeemer_cannot_mint`](validators/stream.ak#L539) | Burn redeemer cannot mint. | must reject | 0.14% | 0.35% |
| ✅ | [`mint_paused_stream_fails`](validators/stream.ak#L1694) | Mint paused stream fails. | must reject | 1.10% | 2.48% |
| ✅ | [`mint_zero_amount_fails`](validators/stream.ak#L1699) | Mint zero amount fails. | must reject | 0.94% | 2.16% |
| ✅ | [`mint_cliff_before_start_fails`](validators/stream.ak#L1704) | Mint cliff before start fails. | must reject | 1.04% | 2.38% |
| ✅ | [`mint_junk_on_stream_output_fails`](validators/stream.ak#L1709) | Mint junk on stream output fails. | must reject | 1.63% | 3.74% |
| ✅ | [`mint_datum_for_another_id_fails`](validators/stream.ak#L1723) | The output holds stream 0's reference token under stream 1's datum. | must reject | 1.12% | 2.62% |
| ✅ | [`mint_without_inline_datum_fails`](validators/stream.ak#L1734) | Mint without inline datum fails. | must reject | 0.75% | 1.66% |
| ✅ | [`burn_mixed_with_a_mint_fails`](validators/stream.ak#L1740) | BurnNfts may only burn: one burn can't cover a fresh user token. | must reject | 0.25% | 0.59% |

## Withdraw

Covers spec invariants 2, 3, 4, 5 (see [spec/stream.md](../spec/stream.md#invariants)).

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`withdraw_before_start_fails`](validators/stream.ak#L549) | Withdraw before start fails. | must reject | 0.97% | 2.28% |
| ✅ | [`withdraw_during_cliff_fails`](validators/stream.ak#L565) | Withdraw during cliff fails. | must reject | 1.04% | 2.43% |
| ✅ | [`withdraw_halfway_pays_half_minus_fee`](validators/stream.ak#L582) | Withdraw halfway pays half minus fee. | must accept | 2.05% | 4.34% |
| ✅ | [`withdraw_short_fee_fails`](validators/stream.ak#L603) | Withdraw short fee fails. | must reject | 1.93% | 4.11% |
| ✅ | [`withdraw_over_accrued_fails`](validators/stream.ak#L620) | Withdraw over accrued fails. | must reject | 1.77% | 3.82% |
| ✅ | [`withdraw_without_nft_fails`](validators/stream.ak#L637) | Signed by the original recipient, but the NFT is not in the inputs. | must reject | 0.76% | 1.82% |
| ✅ | [`withdraw_by_new_holder_after_transfer`](validators/stream.ak#L655) | The NFT was sold: the buyer, now holding it, withdraws. | must accept | 1.93% | 4.11% |
| ✅ | [`second_withdraw_pays_only_the_new_accrual`](validators/stream.ak#L673) | 500 already taken; at day 21, 700 has accrued: 200 more, fee 2. | must accept | 1.92% | 4.09% |
| ✅ | [`final_withdraw_burns_the_nft`](validators/stream.ak#L691) | Final withdraw burns the nft. | must accept | 1.36% | 3.11% |
| ✅ | [`final_withdraw_keeping_the_nft_fails`](validators/stream.ak#L704) | Final withdraw keeping the nft fails. | must reject | 1.02% | 2.37% |
| ✅ | [`final_withdraw_burning_only_the_ref_fails`](validators/stream.ak#L721) | The holder's user token must burn with the reference token. | must reject | 1.14% | 2.66% |
| ✅ | [`junk_token_on_continuation_fails`](validators/stream.ak#L735) | Junk token on continuation fails. | must reject | 1.87% | 4.10% |
| ✅ | [`continuation_without_ref_token_fails`](validators/stream.ak#L757) | Continuation without ref token fails. | must reject | 1.53% | 3.27% |
| ✅ | [`two_streams_one_fee_output_fails`](validators/stream.ak#L775) | Stream 1 can't count the fee output tagged for stream 0. | must reject | 2.69% | 5.55% |
| ✅ | [`two_streams_each_tagged`](validators/stream.ak#L803) | The same batch, with a fee output for each stream: stream 1 passes. | must accept | 2.91% | 5.99% |
| ✅ | [`withdraw_at_day_15_baseline`](validators/stream.ak#L1136) | The unchanged transaction passes, so each failing case below fails only because of the one thing it changes. | must accept | 1.93% | 4.11% |
| ✅ | [`withdraw_fee_to_wrong_address_fails`](validators/stream.ak#L1151) | The fee goes to the holder's own wallet, tagged, instead of the treasury. | must reject | 1.84% | 3.93% |
| ✅ | [`withdraw_untagged_fee_fails`](validators/stream.ak#L1168) | Right amount, right address, but no tag: it can't be tied to this stream. | must reject | 1.85% | 3.93% |
| ✅ | [`withdraw_fee_tagged_for_another_stream_fails`](validators/stream.ak#L1182) | Withdraw fee tagged for another stream fails. | must reject | 1.86% | 3.94% |
| ✅ | [`withdraw_without_lower_bound_fails`](validators/stream.ak#L1195) | No validity start: `now` is unknown, so nothing can be claimed. | must reject | 1.04% | 2.43% |
| ✅ | [`withdraw_rewriting_the_datum_fails`](validators/stream.ak#L1208) | The continuation moves the end out a day: not the same stream any more. | must reject | 1.44% | 3.05% |
| ✅ | [`withdraw_continuation_to_other_stake_address_fails`](validators/stream.ak#L1223) | Same script, but the continuation adds a stake key: a different full address. | must reject | 1.38% | 3.00% |
| ✅ | [`withdraw_continuation_with_reference_script_fails`](validators/stream.ak#L1238) | Withdraw continuation with reference script fails. | must reject | 1.45% | 3.06% |
| ✅ | [`withdraw_with_another_streams_nft_fails`](validators/stream.ak#L1254) | The signer holds the NFT of stream 1, not of this stream. | must reject | 0.95% | 2.28% |
| ✅ | [`withdraw_nothing_new_fails`](validators/stream.ak#L1273) | 500 already taken at day 15; a second claim at day 15 has nothing to pay. | must reject | 1.04% | 2.43% |
| ✅ | [`withdraw_exactly_at_cliff`](validators/stream.ak#L1291) | The cliff opens at day 7: the 7 days accrued so far are all claimable. | must accept | 1.96% | 4.17% |
| ✅ | [`withdraw_dust_needs_no_fee_output`](validators/stream.ak#L1309) | A claim under 100 base units floors the 1% fee to zero: no treasury output. | must accept | 1.78% | 3.82% |
| ✅ | [`fee_is_floored`](validators/stream.ak#L1332) | Fee is floored. | must accept | 0.02% | 0.06% |
| ✅ | [`two_identical_streams_one_continuation_fails`](validators/stream.ak#L1340) | Two inputs under the same datum can't be settled into one output (contracts-library anti-merge: k inputs need k continuations). | must reject | 1.69% | 3.57% |

## Cancel

Covers spec invariant 2 (see [spec/stream.md](../spec/stream.md#invariants)).

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`cancel_by_non_sender_fails`](validators/stream.ak#L838) | Cancel by non sender fails. | must reject | 0.77% | 1.82% |
| ✅ | [`cancel_halfway_keeps_earned_for_holder`](validators/stream.ak#L855) | Day 15: the 500 earned stays locked for the holder, fully vested; the sender takes the other 500. | must accept | 1.69% | 3.60% |
| ✅ | [`withdraw_after_cancel_pays_the_rest`](validators/stream.ak#L882) | After that cancel the holder takes the 500 (less 1%), and the stream closes. | must accept | 1.39% | 3.17% |
| ✅ | [`cancel_shorting_the_holder_fails`](validators/stream.ak#L897) | Cancel shorting the holder fails. | must reject | 1.44% | 3.09% |
| ✅ | [`cancel_rewriting_the_amount_fails`](validators/stream.ak#L914) | Cancel rewriting the amount fails. | must reject | 1.07% | 2.23% |
| ✅ | [`cancel_before_cliff_closes_and_burns_ref`](validators/stream.ak#L931) | Cancel before cliff closes and burns ref. | must accept | 0.84% | 1.95% |
| ✅ | [`cancel_before_cliff_without_burn_fails`](validators/stream.ak#L944) | Cancel before cliff without burn fails. | must reject | 0.76% | 1.76% |
| ✅ | [`dao_script_sender_can_cancel`](validators/stream.ak#L961) | A script credential authorizes by running as a withdraw-0. | must accept | 1.50% | 3.18% |
| ✅ | [`stray_funds_go_back_to_the_sender`](validators/stream.ak#L986) | No reference token: not a stream. The sender takes it back. | must accept | 0.56% | 1.35% |
| ✅ | [`stray_funds_cannot_be_withdrawn`](validators/stream.ak#L1003) | Stray funds cannot be withdrawn. | must reject | 0.55% | 1.33% |
| ✅ | [`cancel_without_upper_bound_fails`](validators/stream.ak#L1365) | No validity end: the sender could claim to cancel at any time. | must reject | 0.73% | 1.68% |
| ✅ | [`cancel_after_partial_withdraw_keeps_only_whats_owed`](validators/stream.ak#L1382) | 500 withdrawn; at day 21, 700 has accrued, so 200 is owed and stays locked. The sender takes the other 300. | must accept | 1.53% | 3.29% |
| ✅ | [`cancel_paused_stream_freezes_at_the_pause`](validators/stream.ak#L1404) | Paused at day 10, cancelled at day 20: only the 10 days before the pause are owed, and the schedule ends at the pause, so they are fully vested. | must accept | 1.81% | 3.84% |
| ✅ | [`cancel_after_end_leaves_everything_to_the_holder`](validators/stream.ak#L1430) | Fully accrued: cancel takes nothing back and the end doesn't move. | must accept | 1.47% | 3.14% |
| ✅ | [`cancel_stretching_an_ended_stream_fails`](validators/stream.ak#L1476) | 30 days, all 1,000 earned. The second cancel would take about 47. | must reject | 1.24% | 2.56% |
| ✅ | [`cancel_stretching_an_ended_one_day_stream_fails`](validators/stream.ak#L1482) | Worst on short streams: the second cancel would take about 600 of 1,000. | must reject | 1.27% | 2.63% |
| ✅ | [`cancel_stretching_a_paused_stream_fails`](validators/stream.ak#L1488) | Paused at day 10 of 30: accrual stopped there, well before `end_time`. | must reject | 1.31% | 2.73% |
| ✅ | [`cancel_far_ahead_keeps_earned_withdrawable`](validators/stream.ak#L1495) | The same far bound is fine when the end stays where accrual stopped, and the holder can then take everything owed at once. | must accept | 4.78% | 10.37% |
| ✅ | [`stray_funds_by_non_sender_fails`](validators/stream.ak#L1521) | Stray funds by non sender fails. | must reject | 0.57% | 1.37% |
| ✅ | [`stray_funds_cannot_be_paused`](validators/stream.ak#L1537) | Stray funds cannot be paused. | must reject | 0.54% | 1.31% |

## Pause / resume

Covers spec invariant 7 (see [spec/stream.md](../spec/stream.md#invariants)).

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`pause_freezes_accrual`](validators/stream.ak#L1021) | Pause freezes accrual. | must accept | 1.54% | 3.28% |
| ✅ | [`pause_by_holder_fails`](validators/stream.ak#L1042) | Pause by holder fails. | must reject | 0.78% | 1.83% |
| ✅ | [`pause_draining_funds_fails`](validators/stream.ak#L1059) | Pause draining funds fails. | must reject | 1.37% | 2.94% |
| ✅ | [`resume_shifts_schedule_and_keeps_accrued`](validators/stream.ak#L1076) | Resume shifts schedule and keeps accrued. | must accept | 1.61% | 3.40% |
| ✅ | [`withdraw_while_paused_is_frozen`](validators/stream.ak#L1104) | Paused at day 10 (333.33 accrued); at day 20 the holder can't take 500. | must reject | 1.82% | 3.92% |
| ✅ | [`pause_twice_fails`](validators/stream.ak#L1555) | Pause twice fails. | must reject | 0.75% | 1.68% |
| ✅ | [`pause_rewriting_the_schedule_fails`](validators/stream.ak#L1573) | A pause may only set `paused_at`; here it also moves the end out. | must reject | 1.00% | 2.09% |
| ✅ | [`pause_changing_the_nft_metadata_fails`](validators/stream.ak#L1596) | The CIP-68 metadata must carry over unchanged. | must reject | 1.01% | 2.12% |
| ✅ | [`resume_when_not_paused_fails`](validators/stream.ak#L1623) | Resume when not paused fails. | must reject | 0.67% | 1.52% |
| ✅ | [`resume_by_holder_fails`](validators/stream.ak#L1640) | Resume by holder fails. | must reject | 0.79% | 1.83% |
| ✅ | [`resume_with_the_wrong_shift_fails`](validators/stream.ak#L1665) | Paused two days, but the schedule moves out only one: the holder would be credited a day that never streamed. | must reject | 1.06% | 2.20% |

## Reproduce

```sh
cd on-chain
aiken check                      # run every test
aiken check -m cancel           # only tests whose name matches
node scripts/test-report.mjs     # regenerate this report
```
