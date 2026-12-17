# Stream validator: test report

Generated 2026-12-17 18:35 UTC by `node scripts/test-report.mjs` with aiken v1.1.24+unknown.
Validator: [`validators/stream.ak`](validators/stream.ak). Spec: [`spec/stream.md`](../spec/stream.md).

**111 of 111 tests pass.**

| | Count |
|---|---|
| Tests | 111 |
| Passed | 111 |
| Failed | 0 |
| Cases that must succeed (valid transactions, correct maths) | 38 |
| Attacks and mistakes that must be rejected | 73 |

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

## NFT id

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`nft_id_matches_offchain`](validators/stream.ak#L454) | Same vector in off-chain/src/stream.test.ts. | must accept | 0.05% | 0.11% |
| ✅ | [`nft_id_rejects_index_over_255`](validators/stream.ak#L462) | Nft id rejects index over 255. | must reject | 0.01% | 0.00% |

## Accrual

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`accrued_is_linear_and_clamped`](validators/stream.ak#L468) | Accrued is linear and clamped. | must accept | 0.30% | 0.58% |
| ✅ | [`accrued_matches_the_frontend_figure`](validators/stream.ak#L478) | 10.26504 days into 30: the UI's 342.17 USDM. | must accept | 0.12% | 0.23% |
| ✅ | [`cliff_accrues_nothing`](validators/stream.ak#L483) | Cliff accrues nothing. | must accept | 0.19% | 0.37% |

## Mint

Covers spec invariant 6 (see [spec/stream.md](../spec/stream.md#invariants)).

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`mint_one_stream`](validators/stream.ak#L512) | Mint one stream. | must accept | 1.56% | 3.49% |
| ✅ | [`mint_batch_of_two_from_one_seed`](validators/stream.ak#L517) | Mint batch of two from one seed. | must accept | 3.16% | 7.04% |
| ✅ | [`mint_batch_missing_a_stream_fails`](validators/stream.ak#L530) | Mint batch missing a stream fails. | must reject | 2.01% | 4.52% |
| ✅ | [`mint_zero_streams_fails`](validators/stream.ak#L538) | Mint zero streams fails. | must reject | 0.07% | 0.20% |
| ✅ | [`mint_without_spending_seed_fails`](validators/stream.ak#L542) | Mint without spending seed fails. | must reject | 0.56% | 1.36% |
| ✅ | [`mint_two_user_tokens_fails`](validators/stream.ak#L551) | Mint two user tokens fails. | must reject | 0.65% | 1.55% |
| ✅ | [`mint_ref_token_elsewhere_fails`](validators/stream.ak#L556) | Mint ref token elsewhere fails. | must reject | 0.72% | 1.66% |
| ✅ | [`mint_underfunded_stream_fails`](validators/stream.ak#L565) | Mint underfunded stream fails. | must reject | 1.20% | 2.72% |
| ✅ | [`mint_bad_schedule_fails`](validators/stream.ak#L570) | Mint bad schedule fails. | must reject | 1.05% | 2.41% |
| ✅ | [`mint_extra_id_fails`](validators/stream.ak#L575) | Count says one, but a second pair (id 1) is minted too. | must reject | 0.88% | 2.06% |
| ✅ | [`burn_user_token`](validators/stream.ak#L581) | Burn user token. | must accept | 0.17% | 0.44% |
| ✅ | [`burn_redeemer_cannot_mint`](validators/stream.ak#L585) | Burn redeemer cannot mint. | must reject | 0.15% | 0.37% |
| ✅ | [`mint_paused_stream_fails`](validators/stream.ak#L1740) | Mint paused stream fails. | must reject | 1.14% | 2.57% |
| ✅ | [`mint_zero_amount_fails`](validators/stream.ak#L1745) | Mint zero amount fails. | must reject | 0.98% | 2.26% |
| ✅ | [`mint_cliff_before_start_fails`](validators/stream.ak#L1750) | Mint cliff before start fails. | must reject | 1.07% | 2.42% |
| ✅ | [`mint_junk_on_stream_output_fails`](validators/stream.ak#L1755) | Mint junk on stream output fails. | must reject | 1.65% | 3.77% |
| ✅ | [`mint_datum_for_another_id_fails`](validators/stream.ak#L1769) | The output holds stream 0's reference token under stream 1's datum. | must reject | 1.16% | 2.71% |
| ✅ | [`mint_without_inline_datum_fails`](validators/stream.ak#L1780) | Mint without inline datum fails. | must reject | 0.79% | 1.81% |
| ✅ | [`burn_mixed_with_a_mint_fails`](validators/stream.ak#L1786) | BurnNfts may only burn: one burn can't cover a fresh user token. | must reject | 0.25% | 0.61% |

## Withdraw

Covers spec invariants 2, 3, 4, 5 (see [spec/stream.md](../spec/stream.md#invariants)).

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`withdraw_before_start_fails`](validators/stream.ak#L595) | Withdraw before start fails. | must reject | 0.97% | 2.28% |
| ✅ | [`withdraw_during_cliff_fails`](validators/stream.ak#L611) | Withdraw during cliff fails. | must reject | 1.05% | 2.43% |
| ✅ | [`withdraw_halfway_pays_half_minus_fee`](validators/stream.ak#L628) | Withdraw halfway pays half minus fee. | must accept | 2.06% | 4.34% |
| ✅ | [`withdraw_short_fee_fails`](validators/stream.ak#L649) | Withdraw short fee fails. | must reject | 1.94% | 4.11% |
| ✅ | [`withdraw_over_accrued_fails`](validators/stream.ak#L666) | Withdraw over accrued fails. | must reject | 1.78% | 3.83% |
| ✅ | [`withdraw_without_nft_fails`](validators/stream.ak#L683) | Signed by the original recipient, but the NFT is not in the inputs. | must reject | 0.76% | 1.82% |
| ✅ | [`withdraw_by_new_holder_after_transfer`](validators/stream.ak#L701) | The NFT was sold: the buyer, now holding it, withdraws. | must accept | 1.94% | 4.11% |
| ✅ | [`second_withdraw_pays_only_the_new_accrual`](validators/stream.ak#L719) | 500 already taken; at day 21, 700 has accrued: 200 more, fee 2. | must accept | 1.93% | 4.10% |
| ✅ | [`final_withdraw_burns_the_nft`](validators/stream.ak#L737) | Final withdraw burns the nft. | must accept | 1.36% | 3.12% |
| ✅ | [`final_withdraw_keeping_the_nft_fails`](validators/stream.ak#L750) | Final withdraw keeping the nft fails. | must reject | 1.02% | 2.38% |
| ✅ | [`final_withdraw_burning_only_the_ref_fails`](validators/stream.ak#L767) | The holder's user token must burn with the reference token. | must reject | 1.14% | 2.67% |
| ✅ | [`junk_token_on_continuation_fails`](validators/stream.ak#L781) | Junk token on continuation fails. | must reject | 1.87% | 4.11% |
| ✅ | [`continuation_without_ref_token_fails`](validators/stream.ak#L803) | Continuation without ref token fails. | must reject | 1.54% | 3.28% |
| ✅ | [`two_streams_one_fee_output_fails`](validators/stream.ak#L821) | Stream 1 can't count the fee output tagged for stream 0. | must reject | 2.70% | 5.56% |
| ✅ | [`two_streams_each_tagged`](validators/stream.ak#L849) | The same batch, with a fee output for each stream: stream 1 passes. | must accept | 2.92% | 6.00% |
| ✅ | [`withdraw_at_day_15_baseline`](validators/stream.ak#L1182) | The unchanged transaction passes, so each failing case below fails only because of the one thing it changes. | must accept | 1.94% | 4.11% |
| ✅ | [`withdraw_fee_to_wrong_address_fails`](validators/stream.ak#L1197) | The fee goes to the holder's own wallet, tagged, instead of the treasury. | must reject | 1.85% | 3.93% |
| ✅ | [`withdraw_untagged_fee_fails`](validators/stream.ak#L1214) | Right amount, right address, but no tag: it can't be tied to this stream. | must reject | 1.86% | 3.93% |
| ✅ | [`withdraw_fee_tagged_for_another_stream_fails`](validators/stream.ak#L1228) | Withdraw fee tagged for another stream fails. | must reject | 1.87% | 3.95% |
| ✅ | [`withdraw_without_lower_bound_fails`](validators/stream.ak#L1241) | No validity start: `now` is unknown, so nothing can be claimed. | must reject | 1.04% | 2.43% |
| ✅ | [`withdraw_rewriting_the_datum_fails`](validators/stream.ak#L1254) | The continuation moves the end out a day: not the same stream any more. | must reject | 1.45% | 3.06% |
| ✅ | [`withdraw_continuation_to_other_stake_address_fails`](validators/stream.ak#L1269) | Same script, but the continuation adds a stake key: a different full address. | must reject | 1.38% | 3.00% |
| ✅ | [`withdraw_continuation_with_reference_script_fails`](validators/stream.ak#L1284) | Withdraw continuation with reference script fails. | must reject | 1.46% | 3.07% |
| ✅ | [`withdraw_with_another_streams_nft_fails`](validators/stream.ak#L1300) | The signer holds the NFT of stream 1, not of this stream. | must reject | 0.96% | 2.28% |
| ✅ | [`withdraw_nothing_new_fails`](validators/stream.ak#L1319) | 500 already taken at day 15; a second claim at day 15 has nothing to pay. | must reject | 1.04% | 2.43% |
| ✅ | [`withdraw_exactly_at_cliff`](validators/stream.ak#L1337) | The cliff opens at day 7: the 7 days accrued so far are all claimable. | must accept | 1.97% | 4.17% |
| ✅ | [`withdraw_dust_needs_no_fee_output`](validators/stream.ak#L1355) | A claim under 100 base units floors the 1% fee to zero: no treasury output. | must accept | 1.79% | 3.83% |
| ✅ | [`fee_is_floored`](validators/stream.ak#L1378) | Fee is floored. | must accept | 0.02% | 0.06% |
| ✅ | [`two_identical_streams_one_continuation_fails`](validators/stream.ak#L1386) | Two inputs under the same datum can't be settled into one output (contracts-library anti-merge: k inputs need k continuations). | must reject | 1.70% | 3.58% |

## Cancel

Covers spec invariant 2 (see [spec/stream.md](../spec/stream.md#invariants)).

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`cancel_by_non_sender_fails`](validators/stream.ak#L884) | Cancel by non sender fails. | must reject | 0.77% | 1.82% |
| ✅ | [`cancel_halfway_keeps_earned_for_holder`](validators/stream.ak#L901) | Day 15: the 500 earned stays locked for the holder, fully vested; the sender takes the other 500. | must accept | 1.70% | 3.62% |
| ✅ | [`withdraw_after_cancel_pays_the_rest`](validators/stream.ak#L928) | After that cancel the holder takes the 500 (less 1%), and the stream closes. | must accept | 1.39% | 3.19% |
| ✅ | [`cancel_shorting_the_holder_fails`](validators/stream.ak#L943) | Cancel shorting the holder fails. | must reject | 1.46% | 3.11% |
| ✅ | [`cancel_rewriting_the_amount_fails`](validators/stream.ak#L960) | Cancel rewriting the amount fails. | must reject | 1.08% | 2.25% |
| ✅ | [`cancel_before_cliff_closes_and_burns_ref`](validators/stream.ak#L977) | Cancel before cliff closes and burns ref. | must accept | 0.84% | 1.96% |
| ✅ | [`cancel_before_cliff_without_burn_fails`](validators/stream.ak#L990) | Cancel before cliff without burn fails. | must reject | 0.76% | 1.76% |
| ✅ | [`dao_script_sender_can_cancel`](validators/stream.ak#L1007) | A script credential authorizes by running as a withdraw-0. | must accept | 1.51% | 3.20% |
| ✅ | [`stray_funds_go_back_to_the_sender`](validators/stream.ak#L1032) | No reference token: not a stream. The sender takes it back. | must accept | 0.57% | 1.36% |
| ✅ | [`stray_funds_cannot_be_withdrawn`](validators/stream.ak#L1049) | Stray funds cannot be withdrawn. | must reject | 0.55% | 1.34% |
| ✅ | [`cancel_without_upper_bound_fails`](validators/stream.ak#L1411) | No validity end: the sender could claim to cancel at any time. | must reject | 0.74% | 1.68% |
| ✅ | [`cancel_after_partial_withdraw_keeps_only_whats_owed`](validators/stream.ak#L1428) | 500 withdrawn; at day 21, 700 has accrued, so 200 is owed and stays locked. The sender takes the other 300. | must accept | 1.54% | 3.31% |
| ✅ | [`cancel_paused_stream_freezes_at_the_pause`](validators/stream.ak#L1450) | Paused at day 10, cancelled at day 20: only the 10 days before the pause are owed, and the schedule ends at the pause, so they are fully vested. | must accept | 1.83% | 3.87% |
| ✅ | [`cancel_after_end_leaves_everything_to_the_holder`](validators/stream.ak#L1476) | Fully accrued: cancel takes nothing back and the end doesn't move. | must accept | 1.49% | 3.16% |
| ✅ | [`cancel_stretching_an_ended_stream_fails`](validators/stream.ak#L1522) | 30 days, all 1,000 earned. The second cancel would take about 47. | must reject | 1.26% | 2.58% |
| ✅ | [`cancel_stretching_an_ended_one_day_stream_fails`](validators/stream.ak#L1528) | Worst on short streams: the second cancel would take about 600 of 1,000. | must reject | 1.29% | 2.65% |
| ✅ | [`cancel_stretching_a_paused_stream_fails`](validators/stream.ak#L1534) | Paused at day 10 of 30: accrual stopped there, well before `end_time`. | must reject | 1.33% | 2.75% |
| ✅ | [`cancel_far_ahead_keeps_earned_withdrawable`](validators/stream.ak#L1541) | The same far bound is fine when the end stays where accrual stopped, and the holder can then take everything owed at once. | must accept | 4.82% | 10.42% |
| ✅ | [`stray_funds_by_non_sender_fails`](validators/stream.ak#L1567) | Stray funds by non sender fails. | must reject | 0.57% | 1.37% |
| ✅ | [`stray_funds_cannot_be_paused`](validators/stream.ak#L1583) | Stray funds cannot be paused. | must reject | 0.55% | 1.31% |

## Pause / resume

Covers spec invariant 7 (see [spec/stream.md](../spec/stream.md#invariants)).

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`pause_freezes_accrual`](validators/stream.ak#L1067) | Pause freezes accrual. | must accept | 1.57% | 3.33% |
| ✅ | [`pause_by_holder_fails`](validators/stream.ak#L1088) | Pause by holder fails. | must reject | 0.78% | 1.83% |
| ✅ | [`pause_draining_funds_fails`](validators/stream.ak#L1105) | Pause draining funds fails. | must reject | 1.40% | 2.99% |
| ✅ | [`resume_shifts_schedule_and_keeps_accrued`](validators/stream.ak#L1122) | Resume shifts schedule and keeps accrued. | must accept | 1.63% | 3.44% |
| ✅ | [`withdraw_while_paused_is_frozen`](validators/stream.ak#L1150) | Paused at day 10 (333.33 accrued); at day 20 the holder can't take 500. | must reject | 1.83% | 3.93% |
| ✅ | [`pause_twice_fails`](validators/stream.ak#L1601) | Pause twice fails. | must reject | 0.78% | 1.83% |
| ✅ | [`pause_rewriting_the_schedule_fails`](validators/stream.ak#L1619) | A pause may only set `paused_at`; here it also moves the end out. | must reject | 1.03% | 2.14% |
| ✅ | [`pause_changing_the_nft_metadata_fails`](validators/stream.ak#L1642) | The CIP-68 metadata must carry over unchanged. | must reject | 1.04% | 2.17% |
| ✅ | [`resume_when_not_paused_fails`](validators/stream.ak#L1669) | Resume when not paused fails. | must reject | 0.70% | 1.67% |
| ✅ | [`resume_by_holder_fails`](validators/stream.ak#L1686) | Resume by holder fails. | must reject | 0.83% | 1.98% |
| ✅ | [`resume_with_the_wrong_shift_fails`](validators/stream.ak#L1711) | Paused two days, but the schedule moves out only one: the holder would be credited a day that never streamed. | must reject | 1.08% | 2.23% |

## Split streams (groups)

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`group_id_matches_offchain`](validators/stream.ak#L1817) | Same vector in off-chain/src/split.test.ts. | must accept | 0.02% | 0.05% |
| ✅ | [`group_id_is_not_a_stream_id`](validators/stream.ak#L1822) | Group id is not a stream id. | must accept | 0.05% | 0.10% |
| ✅ | [`split_two_ways`](validators/stream.ak#L1826) | Split two ways. | must accept | 3.81% | 8.29% |
| ✅ | [`split_three_ways_remainder_to_first`](validators/stream.ak#L1830) | 1,000.000001 USDM split 50/30/20: the floors leave 1 unit over, and it goes to the first recipient; the amounts add up to the total. | must accept | 5.84% | 12.67% |
| ✅ | [`split_remainder_to_last_fails`](validators/stream.ak#L1842) | Split remainder to last fails. | must reject | 5.84% | 12.66% |
| ✅ | [`split_of_one_is_whole`](validators/stream.ak#L1852) | Split of one is whole. | must accept | 1.92% | 4.20% |
| ✅ | [`split_shares_9999_fails`](validators/stream.ak#L1856) | Split shares 9999 fails. | must reject | 3.36% | 7.54% |
| ✅ | [`split_shares_10001_fails`](validators/stream.ak#L1860) | Split shares 10001 fails. | must reject | 3.36% | 7.54% |
| ✅ | [`split_zero_share_fails`](validators/stream.ak#L1864) | Split zero share fails. | must reject | 3.63% | 7.97% |
| ✅ | [`split_four_ways_fails`](validators/stream.ak#L1868) | Split four ways fails. | must reject | 6.89% | 15.42% |
| ✅ | [`split_amounts_off_the_shares_fails`](validators/stream.ak#L1879) | 70/30 by amount, 60/40 by share. | must reject | 3.81% | 8.28% |
| ✅ | [`split_different_end_fails`](validators/stream.ak#L1884) | Split different end fails. | must reject | 3.80% | 8.26% |
| ✅ | [`split_different_token_fails`](validators/stream.ak#L1893) | Split different token fails. | must reject | 3.69% | 8.10% |
| ✅ | [`split_different_sender_fails`](validators/stream.ak#L1912) | Split different sender fails. | must reject | 3.66% | 8.00% |
| ✅ | [`split_wrong_group_id_fails`](validators/stream.ak#L1924) | Split wrong group id fails. | must reject | 3.66% | 8.03% |
| ✅ | [`split_mixed_with_a_single_stream_fails`](validators/stream.ak#L1933) | Split mixed with a single stream fails. | must reject | 3.40% | 7.61% |
| ✅ | [`batch_with_a_partial_share_fails`](validators/stream.ak#L1942) | Batch with a partial share fails. | must reject | 3.35% | 7.46% |
| ✅ | [`cancel_whole_group_in_one_tx`](validators/stream.ak#L1982) | Cancel whole group in one tx. | must accept | 4.09% | 8.02% |
| ✅ | [`cancel_group_dropping_one_continuation_fails`](validators/stream.ak#L1990) | Member 1's continuation is missing: its 250 went to the sender. | must reject | 1.90% | 3.82% |
| ✅ | [`cancel_group_by_non_sender_fails`](validators/stream.ak#L2006) | Cancel group by non sender fails. | must reject | 1.58% | 3.67% |
| ✅ | [`script_sender_cancels_group`](validators/stream.ak#L2011) | Script sender cancels group. | must accept | 4.06% | 7.89% |
| ✅ | [`pause_whole_group_in_one_tx`](validators/stream.ak#L2033) | Pause whole group in one tx. | must accept | 3.35% | 6.48% |

## Pause cap, and Cancel -> Pause -> Cancel

| | Test | What it checks | Expect | CPU | Memory |
|---|---|---|---|---|---|
| ✅ | [`pause_after_end_is_capped_at_the_end`](validators/stream.ak#L2052) | Pause after end is capped at the end. | must accept | 1.41% | 3.02% |
| ✅ | [`pause_after_end_at_the_upper_bound_fails`](validators/stream.ak#L2069) | Pause after end at the upper bound fails. | must reject | 1.02% | 2.12% |
| ✅ | [`cancel_pause_cancel_takes_nothing_earned`](validators/stream.ak#L2091) | The judges' sequence on an ended stream, nothing withdrawn, each step with an upper bound 30 days out. Every step leaves the holder all 1,000. | must accept | 4.38% | 9.31% |
| ✅ | [`cancel_pause_cancel_clawing_back_fails`](validators/stream.ak#L2140) | The last cancel tries to keep only half for the holder. | must reject | 1.29% | 2.69% |
| ✅ | [`cancel_mid_stream_then_again_keeps_real_earnings`](validators/stream.ak#L2163) | Cancel at day 1 with an upper bound at day 29: the holder's curve is the original one up to day 29. A second cancel at day 2 leaves them exactly what the original stream had earned by day 2. | must accept | 1.94% | 4.08% |

## Reproduce

```sh
cd on-chain
aiken check                      # run every test
aiken check -m cancel           # only tests whose name matches
node scripts/test-report.mjs     # regenerate this report
```
