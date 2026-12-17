import assert from "node:assert/strict";
import { test } from "node:test";
import { addMonths, byDay, calendarEvents, dayKey, monthGrid, upcoming } from "./calendar.ts";
import { claimSummary, nextUnlock, SETTLE_LAG_S, sumByToken, worthReminding } from "./claim.ts";
import { toRaw } from "./format.ts";
import { feeOn, withdrawable, type Stream } from "./stream.ts";

const DAY = 86_400;
const T0 = 1_800_000_000;
const ME = "addr_test1me";
const OTHER = "addr_test1other";

let n = 0;
function stream(over: Partial<Stream> = {}): Stream {
  n += 1;
  return {
    id: `id${String(n).padStart(4, "0")}`,
    name: `s${n}`,
    sender: OTHER,
    recipient: ME,
    token: "USDM",
    deposit: toRaw("3000"),
    start: T0,
    end: T0 + 30 * DAY,
    cliff: T0,
    withdrawn: 0n,
    pausedAt: null,
    cancelledAt: null,
    nft: { policyId: "p", assetName: "a", burned: false },
    batch: null,
    group: null,
    shareBps: 10_000,
    events: [],
    ...over,
  };
}

test("sumByToken: per-token gross, per-stream floored fee, net", () => {
  const a = stream({ deposit: 199n, end: T0 + 1 });
  const b = stream({ deposit: 199n, end: T0 + 1 });
  const c = stream({ token: "USDCx", deposit: toRaw("10"), end: T0 + 1 });
  const totals = sumByToken([a, b, c], (s) => withdrawable(s, T0 + 2));
  const usdm = totals.find((t) => t.token === "USDM")!;
  assert.equal(usdm.gross, 398n);
  // 1% of 199 floors to 1 for each stream: 2, not floor(398 / 100) = 3.
  assert.equal(usdm.fee, 2n);
  assert.equal(usdm.net, 396n);
  assert.equal(usdm.count, 2);
  assert.equal(totals.find((t) => t.token === "USDCx")!.fee, feeOn(toRaw("10")));
});

test("claimSummary: only held, unfinished streams; largest first; batch of 5 and the rest", () => {
  const now = T0 + 15 * DAY;
  const mine = Array.from({ length: 7 }, (_, i) => stream({ deposit: toRaw(String(1000 + i * 100)) }));
  const sentByMe = stream({ sender: ME, recipient: OTHER });
  const done = stream({ end: T0 + DAY, withdrawn: toRaw("3000") });
  const s = claimSummary([...mine, sentByMe, done], ME, now);
  assert.equal(s.received.length, 7);
  assert.equal(s.claimable.length, 7);
  assert.equal(s.batch.length, 5);
  assert.equal(s.more, 2);
  // Largest deposit (1600) accrues most: first in the batch.
  assert.equal(s.batch[0], mine[6]!.id);
  const all = s.totals[0]!;
  assert.equal(all.gross, mine.reduce((t, x) => t + withdrawable(x, now), 0n));
  assert.equal(s.batchTotals[0]!.count, 5);
});

test("claimSummary: nothing before the cliff; a stream just past its cliff waits for the settle lag", () => {
  const cliff = stream({ cliff: T0 + 10 * DAY });
  assert.equal(claimSummary([cliff], ME, T0 + 5 * DAY).claimable.length, 0);
  const just = claimSummary([cliff], ME, T0 + 10 * DAY + SETTLE_LAG_S / 2);
  assert.equal(just.claimable.length, 1);
  assert.equal(just.batch.length, 0);
  assert.equal(just.more, 1);
});

test("claimSummary: paused streams are listed, and what they accrued stays claimable", () => {
  const p = stream({ pausedAt: T0 + 10 * DAY });
  const s = claimSummary([p], ME, T0 + 20 * DAY);
  assert.equal(s.paused.length, 1);
  assert.equal(s.totals[0]!.gross, toRaw("1000"));
  assert.equal(claimSummary([p], null, T0 + 20 * DAY).claimable.length, 0);
});

test("nextUnlock: earliest future cliff (with its lump) or start; paused streams skipped", () => {
  const later = stream({ start: T0 + 2 * DAY, cliff: T0 + 12 * DAY, end: T0 + 32 * DAY });
  const sooner = stream({ start: T0 + DAY, cliff: T0 + DAY, end: T0 + 31 * DAY });
  const paused = stream({ start: T0, cliff: T0 + 3 * DAY, pausedAt: T0 + DAY / 2 });
  const u = nextUnlock([later, sooner, paused], ME, T0 + DAY / 2 + 1);
  assert.equal(u?.stream.id, sooner.id);
  assert.equal(u?.kind, "start");
  const c = nextUnlock([later], ME, T0 + 5 * DAY);
  assert.equal(c?.kind, "cliff");
  assert.equal(c?.at, T0 + 12 * DAY);
  assert.equal(c?.amount, toRaw("1000"));
  assert.equal(nextUnlock([paused], ME, T0 + DAY), null);
});

test("worthReminding: any token at or over the threshold", () => {
  assert.equal(worthReminding([], 1n), false);
  assert.equal(worthReminding(sumByToken([stream({ end: T0 + 1, deposit: toRaw("0.5") })], (s) => withdrawable(s, T0 + 2)), toRaw("1")), false);
  assert.equal(worthReminding(sumByToken([stream({ end: T0 + 1, deposit: toRaw("2") })], (s) => withdrawable(s, T0 + 2)), toRaw("1")), true);
});

test("calendarEvents: start, cliff only when distinct, end, paused; filtered by direction", () => {
  const recv = stream({ cliff: T0 + 5 * DAY });
  const sent = stream({ sender: ME, recipient: OTHER, start: T0 + DAY, cliff: T0 + DAY, end: T0 + 9 * DAY, pausedAt: T0 + 2 * DAY });
  const self = stream({ sender: ME, recipient: ME, start: T0 + 3 * DAY, cliff: T0 + 3 * DAY, end: T0 + 4 * DAY });
  const foreign = stream({ recipient: OTHER });
  const all = calendarEvents([recv, sent, self, foreign], ME);
  assert.deepEqual(
    all.map((e) => `${e.name}:${e.kind}`),
    [`${recv.name}:start`, `${sent.name}:start`, `${sent.name}:paused`, `${self.name}:start`, `${self.name}:end`, `${recv.name}:cliff`, `${sent.name}:end`, `${recv.name}:end`],
  );
  assert.ok(all.filter((e) => e.streamId === sent.id).every((e) => e.paused));
  assert.deepEqual(new Set(calendarEvents([recv, sent, self], ME, "receiving").map((e) => e.streamId)), new Set([recv.id, self.id]));
  assert.deepEqual(new Set(calendarEvents([recv, sent, self], ME, "sending").map((e) => e.streamId)), new Set([sent.id, self.id]));
  assert.equal(calendarEvents([recv], null).length, 0);
});

test("upcoming: from now, in order, capped, without a paused stream's undated end", () => {
  const recv = stream({ cliff: T0 + 5 * DAY });
  const paused = stream({ start: T0 + DAY, end: T0 + 20 * DAY, cliff: T0 + DAY, pausedAt: T0 + 2 * DAY });
  const ev = calendarEvents([recv, paused], ME);
  const next = upcoming(ev, T0 + DAY + 1);
  assert.deepEqual(next.map((e) => e.kind), ["paused", "cliff", "end"]);
  assert.equal(upcoming(ev, T0, 2).length, 2);
  assert.equal(byDay(ev).get(dayKey(T0 + 5 * DAY))?.[0]?.kind, "cliff");
});

test("monthGrid: whole Monday-first weeks; addMonths wraps years", () => {
  // December 2026 starts on a Tuesday: one leading day (Mon 30 Nov), 31 days, ends Thu: 35 cells.
  const g = monthGrid({ year: 2026, month: 11 });
  assert.equal(g.length, 35);
  assert.equal(g[0]!.key, "2026-11-30");
  assert.equal(g[0]!.inMonth, false);
  assert.equal(g[1]!.key, "2026-12-01");
  assert.equal(g.filter((d) => d.inMonth).length, 31);
  assert.deepEqual(addMonths({ year: 2026, month: 11 }, 1), { year: 2027, month: 0 });
  assert.deepEqual(addMonths({ year: 2026, month: 0 }, -1), { year: 2025, month: 11 });
});
