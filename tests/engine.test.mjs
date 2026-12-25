// BotArena engine tests — run with: node --test tests/
// Pure Node, no dependencies, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RULES, generateOrders, validateBid, runDuel, runLeg, roundRobin,
  compareVersions, exportLog, importLog, duelLogHash,
} from '../game/engine.js';
import { BOT_DEFS, createBot, leagueBots } from '../game/bots.js';

const fixedBot = (id, bid) => ({ id, name: id, bid: () => bid });

test('orders: exactly 30, sizes 1-5, ceilings 8-28, cost = 3*size', () => {
  for (const seed of ['1', '20261228', 'abc', '']) {
    const orders = generateOrders(seed);
    assert.equal(orders.length, 30);
    for (const o of orders) {
      assert.ok(o.size >= 1 && o.size <= 5, `size ${o.size}`);
      assert.ok(o.ceiling >= 8 && o.ceiling <= 28, `ceiling ${o.ceiling}`);
      assert.equal(o.cost, o.size * 3);
    }
  }
});

test('determinism: same seed + same bots => identical log and hash', () => {
  const a = runDuel({ seed: '20261228', botA: createBot('tide'), botB: createBot('dice') });
  const b = runDuel({ seed: '20261228', botA: createBot('tide'), botB: createBot('dice') });
  assert.equal(a.hash, b.hash);
  assert.equal(exportLog(a), exportLog(b));
  const c = runDuel({ seed: '20261229', botA: createBot('tide'), botB: createBot('dice') });
  assert.notEqual(a.hash, c.hash);
  // Every built-in bot (both versions) is deterministic against every other.
  for (const d of BOT_DEFS) {
    for (const v of ['v1', 'v2']) {
      const x = runDuel({ seed: '777', botA: createBot(d.id, v), botB: createBot('echo') });
      const y = runDuel({ seed: '777', botA: createBot(d.id, v), botB: createBot('echo') });
      assert.equal(x.hash, y.hash, `${d.id}@${v} not deterministic`);
    }
  }
});

test('bid validity: above cost, at/below ceiling, capacity, integer, pass', () => {
  const order = { size: 2, ceiling: 20, cost: 6 };
  assert.deepEqual(validateBid(null, order, 24), { valid: false, reason: 'pass' });
  assert.equal(validateBid(6, order, 24).reason, 'at-or-below-cost'); // equal to cost is invalid
  assert.equal(validateBid(5, order, 24).reason, 'at-or-below-cost');
  assert.equal(validateBid(21, order, 24).reason, 'above-ceiling');
  assert.equal(validateBid(20, order, 24).valid, true); // ceiling itself is valid
  assert.equal(validateBid(7, order, 24).valid, true);
  assert.equal(validateBid(7.5, order, 24).reason, 'not-integer');
  assert.equal(validateBid(10, order, 1).reason, 'insufficient-capacity');
  assert.equal(validateBid(10, order, 2).valid, true);
});

test('lowest valid bid wins; profit = bid - cost; winner spends capacity', () => {
  const orders = [{ index: 0, size: 2, ceiling: 20, cost: 6 }];
  const leg = runLeg({ seed: 's', leg: 1, orders, botSeatA: fixedBot('A', 12), botSeatB: fixedBot('B', 9) });
  const r = leg.rounds[0];
  assert.equal(r.winner, 'B');
  assert.equal(r.profitB, 3);
  assert.equal(r.profitA, 0);
  assert.equal(r.capacityB, RULES.startCapacity - 2);
  assert.equal(r.capacityA, RULES.startCapacity);
  assert.equal(leg.scoreB, 3);
});

test('tie is decided by fixed seat priority (seat A)', () => {
  const orders = [{ index: 0, size: 1, ceiling: 20, cost: 3 }];
  const leg = runLeg({ seed: 's', leg: 1, orders, botSeatA: fixedBot('A', 10), botSeatB: fixedBot('B', 10) });
  assert.equal(leg.rounds[0].winner, 'A');
  assert.match(leg.rounds[0].explanation, /seat priority/);
});

test('invalid bids and passes cannot win; unfilled order spends nothing', () => {
  const orders = [{ index: 0, size: 5, ceiling: 8, cost: 15 }]; // ceiling below cost: no valid bid exists
  const leg = runLeg({ seed: 's', leg: 1, orders, botSeatA: fixedBot('A', 8), botSeatB: fixedBot('B', null) });
  const r = leg.rounds[0];
  assert.equal(r.winner, null);
  assert.equal(r.capacityA, 24);
  assert.equal(r.capacityB, 24);
  assert.equal(leg.scoreA + leg.scoreB, 0);
});

test('capacity exhaustion: a bot that runs out cannot win further orders', () => {
  const orders = Array.from({ length: 30 }, (_, i) => ({ index: i, size: 5, ceiling: 28, cost: 15 }));
  const leg = runLeg({ seed: 's', leg: 1, orders, botSeatA: fixedBot('A', 16), botSeatB: fixedBot('B', null) });
  // 24 capacity / 5 per order = 4 wins, then 4 left < 5: bids become invalid.
  assert.equal(leg.rounds.filter((r) => r.winner === 'A').length, 4);
  assert.equal(leg.capacityA, 4);
  assert.equal(leg.rounds[4].checkA.reason, 'insufficient-capacity');
});

test('duel: same orders both legs, seats swapped, totals and winner add up', () => {
  const log = runDuel({ seed: '42', botA: createBot('hawk'), botB: createBot('echo') });
  assert.equal(log.legs.length, 2);
  assert.equal(log.legs[0].seatA, 'hawk@v1');
  assert.equal(log.legs[0].seatB, 'echo@v1');
  assert.equal(log.legs[1].seatA, 'echo@v1'); // swapped
  assert.equal(log.legs[1].seatB, 'hawk@v1');
  for (let i = 0; i < 30; i++) {
    assert.equal(log.legs[0].rounds[i].size, log.orders[i].size);
    assert.equal(log.legs[1].rounds[i].size, log.orders[i].size);
    assert.equal(log.legs[1].rounds[i].ceiling, log.orders[i].ceiling);
  }
  assert.equal(log.totals.botA, log.legs[0].scoreA + log.legs[1].scoreB);
  assert.equal(log.totals.botB, log.legs[0].scoreB + log.legs[1].scoreA);
  const expected = log.totals.botA > log.totals.botB ? 'A' : log.totals.botB > log.totals.botA ? 'B' : 'draw';
  assert.equal(log.winner, expected);
  assert.equal(log.hash, duelLogHash(log));
  assert.match(log.hash, /^[0-9a-f]{12}$/);
});

test('draw: identical passive bots draw 0-0', () => {
  const log = runDuel({ seed: '9', botA: fixedBot('x@v1', null), botB: fixedBot('y@v1', null) });
  assert.deepEqual(log.totals, { botA: 0, botB: 0 });
  assert.equal(log.winner, 'draw');
});

test('at least four built-in bots with distinct behavior', () => {
  assert.ok(BOT_DEFS.length >= 4);
  // Distinct behavior: on the same seed, no two v1 bots produce the same
  // bid sequence against a passive opponent.
  const sequences = new Set();
  for (const d of BOT_DEFS) {
    const log = runDuel({ seed: '20261228', botA: createBot(d.id), botB: fixedBot('ghost@v1', null) });
    sequences.add(log.legs[0].rounds.map((r) => r.bidA ?? 'p').join(','));
  }
  assert.equal(sequences.size, BOT_DEFS.length);
});

test('leaderboard: round-robin math (played, W/D/L, points, averages)', () => {
  const bots = leagueBots();
  const seeds = [11, 22, 33, 44, 55];
  const { standings, duels } = roundRobin(bots, seeds);
  const pairs = (bots.length * (bots.length - 1)) / 2;
  assert.equal(duels.length, pairs * seeds.length);
  assert.equal(standings.length, bots.length);
  for (const s of standings) {
    assert.equal(s.played, (bots.length - 1) * seeds.length);
    assert.equal(s.wins + s.draws + s.losses, s.played);
    assert.equal(s.points, s.wins * 3 + s.draws);
    assert.ok(Math.abs(s.avgScore - s.scoreFor / s.played) < 1e-9);
  }
  const totalWins = standings.reduce((n, s) => n + s.wins, 0);
  const totalLosses = standings.reduce((n, s) => n + s.losses, 0);
  assert.equal(totalWins, totalLosses);
  for (let i = 1; i < standings.length; i++) {
    assert.ok(standings[i - 1].points >= standings[i].points, 'standings sorted by points');
  }
});

test('version comparison: same opponents/seeds, changed orders listed', () => {
  const opponents = [createBot('sprint'), createBot('vault'), createBot('hawk')];
  const result = compareVersions({
    botX: createBot('tide', 'v1'), botY: createBot('tide', 'v2'),
    opponents, seeds: [101, 202, 303],
  });
  assert.equal(result.matchups.length, 9); // 3 opponents x 3 seeds
  assert.equal(result.summary.duels, 9);
  assert.ok(result.changedOrders.length > 0, 'v1 vs v2 must differ somewhere');
  assert.equal(result.summary.changedOrderCount, result.changedOrders.length);
  for (const c of result.changedOrders) {
    assert.ok(c.bidX !== c.bidY || c.wonX !== c.wonY || c.profitX !== c.profitY);
    assert.ok(c.leg === 1 || c.leg === 2);
    assert.ok(c.orderIndex >= 0 && c.orderIndex < 30);
  }
  // Comparing a version with itself changes nothing.
  const same = compareVersions({
    botX: createBot('tide', 'v1'), botY: createBot('tide', 'v1'),
    opponents, seeds: [101],
  });
  assert.equal(same.changedOrders.length, 0);
  assert.ok(same.matchups.every((m) => m.scoreDelta === 0 && !m.resultChanged));
});

test('JSON export/import round-trip, tamper detection', () => {
  const log = runDuel({ seed: '20261228', botA: createBot('tide'), botB: createBot('vault') });
  const text = exportLog(log);
  const back = importLog(text);
  assert.equal(back.hash, log.hash);
  assert.deepEqual(back.totals, log.totals);
  assert.equal(exportLog(back), text);
  const tampered = text.replace(`"botA": ${log.totals.botA}`, `"botA": ${log.totals.botA + 1}`);
  assert.throws(() => importLog(tampered), /Hash mismatch/);
  assert.throws(() => importLog('not json'), /Not valid JSON/);
  assert.throws(() => importLog('{"format":"other"}'), /Unsupported format/);
});
