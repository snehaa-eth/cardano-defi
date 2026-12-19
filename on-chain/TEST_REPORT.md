# Stream validator: test report

Generated 2026-12-17 19:53 UTC by `node scripts/test-report.mjs` with aiken v1.1.24+unknown.
Validator: [`validators/stream.ak`](validators/stream.ak). Spec: [`spec/stream.md`](../spec/stream.md).

**130 of 130 tests pass.**

| | Count |
|---|---|
| Tests | 130 |
| Passed | 130 |
| Failed | 0 |
| Cases that must succeed (valid transactions, correct maths) | 45 |
| Attacks and mistakes that must be rejected | 85 |

A test marked **must reject** passes when the validator refuses the transaction. Cost is the execution budget the test used;
for an accepted transaction that is close to what the script costs on chain. Limits per transaction: 14,000,000 memory, 10,000,000,000 CPU.

Most expensive accepted case: `split_three_ways_remainder_to_first`, 5.84% of the CPU limit;
most memory: `split_three_ways_remainder_to_first`, 12.67% of the memory limit.

## By area

| Area | Tests | Must accept | Must reject | Passed |
|---|---|---|---|---|
| NFT id | 2 | 1 | 1 | 2 / 2 |
| Accrual | 3 | 3 | 0 | 3 / 3 |
| Mint | 19 | 3 | 16 | 19 / 19 |
| Withdraw | 29 | 9 | 20 | 29 / 29 |
| Cancel | 20 | 9 | 11 | 20 / 20 |
| Pause / resume | 11 | 2 | 9 | 11 / 11 |
| Split streams (groups) | 22 | 8 | 14 | 22 / 22 |
| Pause cap, and Cancel -> Pause -> Cancel | 5 | 3 | 2 | 5 / 5 |
| Organisation treasuries | 19 | 7 | 12 | 19 / 19 |

## NFT id

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`nft_id_matches_offchain`](validators/stream.ak#L473) | Same vector in off-chain/src/stream.test.ts. | must accept | 0.05% | 0.11% |
| ✅ | [`nft_id_rejects_index_over_255`](validators/stream.ak#L481) | Nft id rejects index over 255. | must reject | 0.01% | 0.00% |

## Accrual

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`accrued_is_linear_and_clamped`](validators/stream.ak#L487) | Accrued is linear and clamped. | must accept | 0.30% | 0.58% |
| ✅ | [`accrued_matches_the_frontend_figure`](validators/stream.ak#L497) | 10.26504 days into 30: the UI's 342.17 USDM. | must accept | 0.12% | 0.23% |
| ✅ | [`cliff_accrues_nothing`](validators/stream.ak#L502) | Cliff accrues nothing. | must accept | 0.19% | 0.37% |

## Mint

Covers spec invariant 6 (see [spec/stream.md](../spec/stream.md#invariants)).

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`mint_one_stream`](validators/stream.ak#L531) | Mint one stream. | must accept | 1.56% | 3.49% |
| ✅ | [`mint_batch_of_two_from_one_seed`](validators/stream.ak#L536) | Mint batch of two from one seed. | must accept | 3.16% | 7.04% |
| ✅ | [`mint_batch_missing_a_stream_fails`](validators/stream.ak#L549) | Mint batch missing a stream fails. | must reject | 2.01% | 4.52% |
| ✅ | [`mint_zero_streams_fails`](validators/stream.ak#L557) | Mint zero streams fails. | must reject | 0.07% | 0.20% |
| ✅ | [`mint_without_spending_seed_fails`](validators/stream.ak#L561) | Mint without spending seed fails. | must reject | 0.56% | 1.36% |
| ✅ | [`mint_two_user_tokens_fails`](validators/stream.ak#L570) | Mint two user tokens fails. | must reject | 0.65% | 1.55% |
| ✅ | [`mint_ref_token_elsewhere_fails`](validators/stream.ak#L575) | Mint ref token elsewhere fails. | must reject | 0.72% | 1.66% |
| ✅ | [`mint_underfunded_stream_fails`](validators/stream.ak#L584) | Mint underfunded stream fails. | must reject | 1.20% | 2.72% |
| ✅ | [`mint_bad_schedule_fails`](validators/stream.ak#L589) | Mint bad schedule fails. | must reject | 1.05% | 2.41% |
| ✅ | [`mint_extra_id_fails`](validators/stream.ak#L594) | Count says one, but a second pair (id 1) is minted too. | must reject | 0.88% | 2.06% |
| ✅ | [`burn_user_token`](validators/stream.ak#L600) | Burn user token. | must accept | 0.17% | 0.44% |
| ✅ | [`burn_redeemer_cannot_mint`](validators/stream.ak#L604) | Burn redeemer cannot mint. | must reject | 0.15% | 0.37% |
| ✅ | [`mint_paused_stream_fails`](validators/stream.ak#L1759) | Mint paused stream fails. | must reject | 1.14% | 2.57% |
| ✅ | [`mint_zero_amount_fails`](validators/stream.ak#L1764) | Mint zero amount fails. | must reject | 0.98% | 2.26% |
| ✅ | [`mint_cliff_before_start_fails`](validators/stream.ak#L1769) | Mint cliff before start fails. | must reject | 1.07% | 2.42% |
| ✅ | [`mint_junk_on_stream_output_fails`](validators/stream.ak#L1774) | Mint junk on stream output fails. | must reject | 1.65% | 3.77% |
| ✅ | [`mint_datum_for_another_id_fails`](validators/stream.ak#L1788) | The output holds stream 0's reference token under stream 1's datum. | must reject | 1.16% | 2.71% |
| ✅ | [`mint_without_inline_datum_fails`](validators/stream.ak#L1799) | Mint without inline datum fails. | must reject | 0.79% | 1.81% |
| ✅ | [`burn_mixed_with_a_mint_fails`](validators/stream.ak#L1805) | BurnNfts may only burn: one burn can't cover a fresh user token. | must reject | 0.25% | 0.61% |

## Withdraw

Covers spec invariants 2, 3, 4, 5 (see [spec/stream.md](../spec/stream.md#invariants)).

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`withdraw_before_start_fails`](validators/stream.ak#L614) | Withdraw before start fails. | must reject | 0.97% | 2.28% |
| ✅ | [`withdraw_during_cliff_fails`](validators/stream.ak#L630) | Withdraw during cliff fails. | must reject | 1.05% | 2.43% |
| ✅ | [`withdraw_halfway_pays_half_minus_fee`](validators/stream.ak#L647) | Withdraw halfway pays half minus fee. | must accept | 2.06% | 4.37% |
| ✅ | [`withdraw_short_fee_fails`](validators/stream.ak#L668) | Withdraw short fee fails. | must reject | 1.94% | 4.14% |
| ✅ | [`withdraw_over_accrued_fails`](validators/stream.ak#L685) | Withdraw over accrued fails. | must reject | 1.78% | 3.84% |
| ✅ | [`withdraw_without_nft_fails`](validators/stream.ak#L702) | Signed by the original recipient, but the NFT is not in the inputs. | must reject | 0.76% | 1.82% |
| ✅ | [`withdraw_by_new_holder_after_transfer`](validators/stream.ak#L720) | The NFT was sold: the buyer, now holding it, withdraws. | must accept | 1.94% | 4.14% |
| ✅ | [`second_withdraw_pays_only_the_new_accrual`](validators/stream.ak#L738) | 500 already taken; at day 21, 700 has accrued: 200 more, fee 2. | must accept | 1.94% | 4.12% |
| ✅ | [`final_withdraw_burns_the_nft`](validators/stream.ak#L756) | Final withdraw burns the nft. | must accept | 1.36% | 3.14% |
| ✅ | [`final_withdraw_keeping_the_nft_fails`](validators/stream.ak#L769) | Final withdraw keeping the nft fails. | must reject | 1.02% | 2.39% |
| ✅ | [`final_withdraw_burning_only_the_ref_fails`](validators/stream.ak#L786) | The holder's user token must burn with the reference token. | must reject | 1.14% | 2.68% |
| ✅ | [`junk_token_on_continuation_fails`](validators/stream.ak#L800) | Junk token on continuation fails. | must reject | 1.88% | 4.12% |
| ✅ | [`continuation_without_ref_token_fails`](validators/stream.ak#L822) | Continuation without ref token fails. | must reject | 1.54% | 3.29% |
| ✅ | [`two_streams_one_fee_output_fails`](validators/stream.ak#L840) | Stream 1 can't count the fee output tagged for stream 0. | must reject | 2.71% | 5.59% |
| ✅ | [`two_streams_each_tagged`](validators/stream.ak#L868) | The same batch, with a fee output for each stream: stream 1 passes. | must accept | 2.93% | 6.03% |
| ✅ | [`withdraw_at_day_15_baseline`](validators/stream.ak#L1201) | The unchanged transaction passes, so each failing case below fails only because of the one thing it changes. | must accept | 1.94% | 4.14% |
| ✅ | [`withdraw_fee_to_wrong_address_fails`](validators/stream.ak#L1216) | The fee goes to the holder's own wallet, tagged, instead of the treasury. | must reject | 1.85% | 3.96% |
| ✅ | [`withdraw_untagged_fee_fails`](validators/stream.ak#L1233) | Right amount, right address, but no tag: it can't be tied to this stream. | must reject | 1.86% | 3.96% |
| ✅ | [`withdraw_fee_tagged_for_another_stream_fails`](validators/stream.ak#L1247) | Withdraw fee tagged for another stream fails. | must reject | 1.88% | 3.97% |
| ✅ | [`withdraw_without_lower_bound_fails`](validators/stream.ak#L1260) | No validity start: `now` is unknown, so nothing can be claimed. | must reject | 1.04% | 2.43% |
| ✅ | [`withdraw_rewriting_the_datum_fails`](validators/stream.ak#L1273) | The continuation moves the end out a day: not the same stream any more. | must reject | 1.45% | 3.07% |
| ✅ | [`withdraw_continuation_to_other_stake_address_fails`](validators/stream.ak#L1288) | Same script, but the continuation adds a stake key: a different full address. | must reject | 1.38% | 3.02% |
| ✅ | [`withdraw_continuation_with_reference_script_fails`](validators/stream.ak#L1303) | Withdraw continuation with reference script fails. | must reject | 1.46% | 3.08% |
| ✅ | [`withdraw_with_another_streams_nft_fails`](validators/stream.ak#L1319) | The signer holds the NFT of stream 1, not of this stream. | must reject | 0.99% | 2.42% |
| ✅ | [`withdraw_nothing_new_fails`](validators/stream.ak#L1338) | 500 already taken at day 15; a second claim at day 15 has nothing to pay. | must reject | 1.04% | 2.43% |
| ✅ | [`withdraw_exactly_at_cliff`](validators/stream.ak#L1356) | The cliff opens at day 7: the 7 days accrued so far are all claimable. | must accept | 1.98% | 4.20% |
| ✅ | [`withdraw_dust_needs_no_fee_output`](validators/stream.ak#L1374) | A claim under 100 base units floors the 1% fee to zero: no treasury output. | must accept | 1.79% | 3.84% |
| ✅ | [`fee_is_floored`](validators/stream.ak#L1397) | Fee is floored. | must accept | 0.02% | 0.06% |
| ✅ | [`two_identical_streams_one_continuation_fails`](validators/stream.ak#L1405) | Two inputs under the same datum can't be settled into one output (contracts-library anti-merge: k inputs need k continuations). | must reject | 1.70% | 3.60% |

## Cancel

Covers spec invariant 2 (see [spec/stream.md](../spec/stream.md#invariants)).

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`cancel_by_non_sender_fails`](validators/stream.ak#L903) | Cancel by non sender fails. | must reject | 0.78% | 1.83% |
| ✅ | [`cancel_halfway_keeps_earned_for_holder`](validators/stream.ak#L920) | Day 15: the 500 earned stays locked for the holder, fully vested; the sender takes the other 500. | must accept | 1.73% | 3.69% |
| ✅ | [`withdraw_after_cancel_pays_the_rest`](validators/stream.ak#L947) | After that cancel the holder takes the 500 (less 1%), and the stream closes. | must accept | 1.40% | 3.21% |
| ✅ | [`cancel_shorting_the_holder_fails`](validators/stream.ak#L962) | Cancel shorting the holder fails. | must reject | 1.48% | 3.18% |
| ✅ | [`cancel_rewriting_the_amount_fails`](validators/stream.ak#L979) | Cancel rewriting the amount fails. | must reject | 1.11% | 2.31% |
| ✅ | [`cancel_before_cliff_closes_and_burns_ref`](validators/stream.ak#L996) | Cancel before cliff closes and burns ref. | must accept | 0.87% | 2.02% |
| ✅ | [`cancel_before_cliff_without_burn_fails`](validators/stream.ak#L1009) | Cancel before cliff without burn fails. | must reject | 0.79% | 1.83% |
| ✅ | [`dao_script_sender_can_cancel`](validators/stream.ak#L1026) | A script credential authorizes by running as a withdraw-0. | must accept | 1.59% | 3.34% |
| ✅ | [`stray_funds_go_back_to_the_sender`](validators/stream.ak#L1051) | No reference token: not a stream. The sender takes it back. | must accept | 0.57% | 1.37% |
| ✅ | [`stray_funds_cannot_be_withdrawn`](validators/stream.ak#L1068) | Stray funds cannot be withdrawn. | must reject | 0.55% | 1.34% |
| ✅ | [`cancel_without_upper_bound_fails`](validators/stream.ak#L1430) | No validity end: the sender could claim to cancel at any time. | must reject | 0.77% | 1.82% |
| ✅ | [`cancel_after_partial_withdraw_keeps_only_whats_owed`](validators/stream.ak#L1447) | 500 withdrawn; at day 21, 700 has accrued, so 200 is owed and stays locked. The sender takes the other 300. | must accept | 1.57% | 3.37% |
| ✅ | [`cancel_paused_stream_freezes_at_the_pause`](validators/stream.ak#L1469) | Paused at day 10, cancelled at day 20: only the 10 days before the pause are owed, and the schedule ends at the pause, so they are fully vested. | must accept | 1.85% | 3.93% |
| ✅ | [`cancel_after_end_leaves_everything_to_the_holder`](validators/stream.ak#L1495) | Fully accrued: cancel takes nothing back and the end doesn't move. | must accept | 1.50% | 3.20% |
| ✅ | [`cancel_stretching_an_ended_stream_fails`](validators/stream.ak#L1541) | 30 days, all 1,000 earned. The second cancel would take about 47. | must reject | 1.27% | 2.62% |
| ✅ | [`cancel_stretching_an_ended_one_day_stream_fails`](validators/stream.ak#L1547) | Worst on short streams: the second cancel would take about 600 of 1,000. | must reject | 1.30% | 2.69% |
| ✅ | [`cancel_stretching_a_paused_stream_fails`](validators/stream.ak#L1553) | Paused at day 10 of 30: accrual stopped there, well before `end_time`. | must reject | 1.35% | 2.82% |
| ✅ | [`cancel_far_ahead_keeps_earned_withdrawable`](validators/stream.ak#L1560) | The same far bound is fine when the end stays where accrual stopped, and the holder can then take everything owed at once. | must accept | 4.87% | 10.54% |
| ✅ | [`stray_funds_by_non_sender_fails`](validators/stream.ak#L1586) | Stray funds by non sender fails. | must reject | 0.58% | 1.40% |
| ✅ | [`stray_funds_cannot_be_paused`](validators/stream.ak#L1602) | Stray funds cannot be paused. | must reject | 0.55% | 1.32% |

## Pause / resume

Covers spec invariant 7 (see [spec/stream.md](../spec/stream.md#invariants)).

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`pause_freezes_accrual`](validators/stream.ak#L1086) | Pause freezes accrual. | must accept | 1.57% | 3.34% |
| ✅ | [`pause_by_holder_fails`](validators/stream.ak#L1107) | Pause by holder fails. | must reject | 0.79% | 1.83% |
| ✅ | [`pause_draining_funds_fails`](validators/stream.ak#L1124) | Pause draining funds fails. | must reject | 1.40% | 3.00% |
| ✅ | [`resume_shifts_schedule_and_keeps_accrued`](validators/stream.ak#L1141) | Resume shifts schedule and keeps accrued. | must accept | 1.63% | 3.45% |
| ✅ | [`withdraw_while_paused_is_frozen`](validators/stream.ak#L1169) | Paused at day 10 (333.33 accrued); at day 20 the holder can't take 500. | must reject | 1.83% | 3.94% |
| ✅ | [`pause_twice_fails`](validators/stream.ak#L1620) | Pause twice fails. | must reject | 0.78% | 1.83% |
| ✅ | [`pause_rewriting_the_schedule_fails`](validators/stream.ak#L1638) | A pause may only set `paused_at`; here it also moves the end out. | must reject | 1.04% | 2.16% |
| ✅ | [`pause_changing_the_nft_metadata_fails`](validators/stream.ak#L1661) | The CIP-68 metadata must carry over unchanged. | must reject | 1.05% | 2.18% |
| ✅ | [`resume_when_not_paused_fails`](validators/stream.ak#L1688) | Resume when not paused fails. | must reject | 0.70% | 1.67% |
| ✅ | [`resume_by_holder_fails`](validators/stream.ak#L1705) | Resume by holder fails. | must reject | 0.84% | 1.98% |
| ✅ | [`resume_with_the_wrong_shift_fails`](validators/stream.ak#L1730) | Paused two days, but the schedule moves out only one: the holder would be credited a day that never streamed. | must reject | 1.08% | 2.24% |

## Split streams (groups)

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`group_id_matches_offchain`](validators/stream.ak#L1836) | Same vector in off-chain/src/split.test.ts. | must accept | 0.02% | 0.05% |
| ✅ | [`group_id_is_not_a_stream_id`](validators/stream.ak#L1841) | Group id is not a stream id. | must accept | 0.05% | 0.10% |
| ✅ | [`split_two_ways`](validators/stream.ak#L1845) | Split two ways. | must accept | 3.81% | 8.29% |
| ✅ | [`split_three_ways_remainder_to_first`](validators/stream.ak#L1849) | 1,000.000001 USDM split 50/30/20: the floors leave 1 unit over, and it goes to the first recipient; the amounts add up to the total. | must accept | 5.84% | 12.67% |
| ✅ | [`split_remainder_to_last_fails`](validators/stream.ak#L1861) | Split remainder to last fails. | must reject | 5.84% | 12.66% |
| ✅ | [`split_of_one_is_whole`](validators/stream.ak#L1871) | Split of one is whole. | must accept | 1.92% | 4.20% |
| ✅ | [`split_shares_9999_fails`](validators/stream.ak#L1875) | Split shares 9999 fails. | must reject | 3.36% | 7.54% |
| ✅ | [`split_shares_10001_fails`](validators/stream.ak#L1879) | Split shares 10001 fails. | must reject | 3.36% | 7.54% |
| ✅ | [`split_zero_share_fails`](validators/stream.ak#L1883) | Split zero share fails. | must reject | 3.63% | 7.97% |
| ✅ | [`split_four_ways_fails`](validators/stream.ak#L1887) | Split four ways fails. | must reject | 6.89% | 15.42% |
| ✅ | [`split_amounts_off_the_shares_fails`](validators/stream.ak#L1898) | 70/30 by amount, 60/40 by share. | must reject | 3.81% | 8.28% |
| ✅ | [`split_different_end_fails`](validators/stream.ak#L1903) | Split different end fails. | must reject | 3.80% | 8.26% |
| ✅ | [`split_different_token_fails`](validators/stream.ak#L1912) | Split different token fails. | must reject | 3.69% | 8.10% |
| ✅ | [`split_different_sender_fails`](validators/stream.ak#L1931) | Split different sender fails. | must reject | 3.66% | 8.00% |
| ✅ | [`split_wrong_group_id_fails`](validators/stream.ak#L1943) | Split wrong group id fails. | must reject | 3.66% | 8.03% |
| ✅ | [`split_mixed_with_a_single_stream_fails`](validators/stream.ak#L1952) | Split mixed with a single stream fails. | must reject | 3.40% | 7.61% |
| ✅ | [`batch_with_a_partial_share_fails`](validators/stream.ak#L1961) | Batch with a partial share fails. | must reject | 3.35% | 7.46% |
| ✅ | [`cancel_whole_group_in_one_tx`](validators/stream.ak#L2001) | Cancel whole group in one tx. | must accept | 4.14% | 8.14% |
| ✅ | [`cancel_group_dropping_one_continuation_fails`](validators/stream.ak#L2009) | Member 1's continuation is missing: its 250 went to the sender. | must reject | 1.92% | 3.88% |
| ✅ | [`cancel_group_by_non_sender_fails`](validators/stream.ak#L2025) | Cancel group by non sender fails. | must reject | 1.58% | 3.67% |
| ✅ | [`script_sender_cancels_group`](validators/stream.ak#L2030) | Script sender cancels group. | must accept | 4.27% | 8.25% |
| ✅ | [`pause_whole_group_in_one_tx`](validators/stream.ak#L2052) | Pause whole group in one tx. | must accept | 3.36% | 6.51% |

## Pause cap, and Cancel -> Pause -> Cancel

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`pause_after_end_is_capped_at_the_end`](validators/stream.ak#L2071) | Pause after end is capped at the end. | must accept | 1.42% | 3.03% |
| ✅ | [`pause_after_end_at_the_upper_bound_fails`](validators/stream.ak#L2088) | Pause after end at the upper bound fails. | must reject | 1.02% | 2.14% |
| ✅ | [`cancel_pause_cancel_takes_nothing_earned`](validators/stream.ak#L2110) | The judges' sequence on an ended stream, nothing withdrawn, each step with an upper bound 30 days out. Every step leaves the holder all 1,000. | must accept | 4.41% | 9.39% |
| ✅ | [`cancel_pause_cancel_clawing_back_fails`](validators/stream.ak#L2159) | The last cancel tries to keep only half for the holder. | must reject | 1.30% | 2.73% |
| ✅ | [`cancel_mid_stream_then_again_keeps_real_earnings`](validators/stream.ak#L2182) | Cancel at day 1 with an upper bound at day 29: the holder's curve is the original one up to day 29. A second cancel at day 2 leaves them exactly what the original stream had earned by day 2. | must accept | 1.97% | 4.15% |

## Organisation treasuries

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`org_cancels_with_a_treasury_input`](validators/stream.ak#L2252) | Org cancels with a treasury input. | must accept | 2.02% | 4.16% |
| ✅ | [`org_cancel_without_a_treasury_input_fails`](validators/stream.ak#L2261) | Org cancel without a treasury input fails. | must reject | 0.85% | 1.98% |
| ✅ | [`org_cancel_with_another_scripts_input_fails`](validators/stream.ak#L2270) | Org cancel with another scripts input fails. | must reject | 0.93% | 2.13% |
| ✅ | [`org_cancel_refund_to_an_admin_fails`](validators/stream.ak#L2280) | Org cancel refund to an admin fails. | must reject | 1.24% | 2.71% |
| ✅ | [`org_cancel_untagged_refund_fails`](validators/stream.ak#L2292) | Org cancel untagged refund fails. | must reject | 1.25% | 2.71% |
| ✅ | [`org_cancel_short_refund_fails`](validators/stream.ak#L2301) | Org cancel short refund fails. | must reject | 1.33% | 2.89% |
| ✅ | [`org_refund_may_land_at_any_stake_address_of_the_treasury`](validators/stream.ak#L2310) | Org refund may land at any stake address of the treasury. | must accept | 2.03% | 4.17% |
| ✅ | [`org_cancel_keeping_less_for_the_holder_fails`](validators/stream.ak#L2323) | The holder earned 500; the org tries to take 1 of it back. | must reject | 1.97% | 4.05% |
| ✅ | [`org_cancel_before_the_cliff_closes_and_refunds_all`](validators/stream.ak#L2344) | Org cancel before the cliff closes and refunds all. | must accept | 1.20% | 2.60% |
| ✅ | [`org_closing_cancel_without_refund_fails`](validators/stream.ak#L2357) | Org closing cancel without refund fails. | must reject | 1.06% | 2.31% |
| ✅ | [`org_pauses_with_a_treasury_input`](validators/stream.ak#L2370) | Org pauses with a treasury input. | must accept | 1.56% | 3.27% |
| ✅ | [`org_pause_without_a_treasury_input_fails`](validators/stream.ak#L2387) | Org pause without a treasury input fails. | must reject | 0.75% | 1.68% |
| ✅ | [`org_resumes_with_a_treasury_input`](validators/stream.ak#L2404) | Org resumes with a treasury input. | must accept | 1.66% | 3.45% |
| ✅ | [`the_stream_script_is_never_a_treasury`](validators/stream.ak#L2434) | A datum naming the stream script itself as sender: its own input must not count, or anyone could pause any such stream. | must reject | 0.72% | 1.67% |
| ✅ | [`org_cancels_whole_group_in_one_tx`](validators/stream.ak#L2483) | Org cancels whole group in one tx. | must accept | 5.38% | 10.13% |
| ✅ | [`org_group_one_refund_counted_for_two_streams_fails`](validators/stream.ak#L2499) | Member 1's 250 went to an admin; member 0's refund can't stand in for it. | must reject | 2.30% | 4.97% |
| ✅ | [`org_group_dropping_one_continuation_fails`](validators/stream.ak#L2513) | Org group dropping one continuation fails. | must reject | 2.56% | 4.98% |
| ✅ | [`org_as_holder_withdraws_through_its_treasury`](validators/stream.ak#L2528) | The org holds the stream NFT: spending the treasury UTxO that holds it (M of N signatures) is the holder's authorization, as for any wallet. | must accept | 1.94% | 4.13% |
| ✅ | [`key_sender_ignores_a_treasury_input`](validators/stream.ak#L2557) | A key sender is still a signature: spending some script's input instead authorizes nothing. | must reject | 0.77% | 1.82% |

## Reproduce

```sh
cd on-chain
aiken check                      # run every test
aiken check -m cancel           # only tests whose name matches
node scripts/test-report.mjs     # regenerate this report
```
