// BotArena engine — pure, deterministic, no DOM, no network, no dependencies.
// The same module runs in the browser (game/app.js) and under Node (tests/).
//
// Rules (sealed-bid delivery orders):
//   * A duel is exactly 30 delivery orders, generated from the seed.
//   * Each order needs 1–5 capacity units and has a price ceiling of 8–28 points.
//   * Each bot starts a leg with 24 capacity. Fulfilling an order costs
//     3 points per capacity unit.
//   * For every order both bots see the order size, the price ceiling and their
//     own remaining capacity, then submit one hidden integer bid or pass.
//   * A bid is valid only if it is an integer above cost, at or below the
//     ceiling, and the bot has enough capacity for the order.
//   * The lowest valid bid wins the order; a tie is decided by fixed seat
//     priority (seat A). The winner spends the capacity and scores
//     bid − cost points.
//   * The same order sequence is then replayed with the seats swapped.
//     The higher total score wins the duel; equal totals are a draw.

export const RULES = Object.freeze({
  ordersPerDuel: 30,
  startCapacity: 24,
  costPerUnit: 3,
  minSize: 1,
  maxSize: 5,
  minCeiling: 8,
  maxCeiling: 28,
  seatPriority: 'A', // fixed tie-break seat
});

/** cyrb53 string hash → unsigned 53-bit integer. Deterministic everywhere. */
export function hash53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** Short hex hash of a string (12 hex chars), used for the duel-log fingerprint. */
export function shortHash(str) {
  const a = hash53(str, 0x9e3779b9);
  const b = hash53(str, 0x85ebca6b);
  return (a.toString(16).padStart(14, '0') + b.toString(16).padStart(14, '0')).slice(0, 12);
}

/** mulberry32 PRNG seeded from any string/number seed. */
export function rngFromSeed(seed) {
  let t = hash53(`botarena:${String(seed)}`) >>> 0;
  return function next() {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** The 30 delivery orders for a seed. Same seed → same sequence, always. */
export function generateOrders(seed) {
  const rng = rngFromSeed(seed);
  const orders = [];
  for (let i = 0; i < RULES.ordersPerDuel; i++) {
    const size = RULES.minSize + Math.floor(rng() * (RULES.maxSize - RULES.minSize + 1));
    const ceiling =
      RULES.minCeiling + Math.floor(rng() * (RULES.maxCeiling - RULES.minCeiling + 1));
    orders.push({ index: i, size, ceiling, cost: size * RULES.costPerUnit });
  }
  return orders;
}

/**
 * Validate one bid. Returns { valid, reason } where reason is a stable code:
 * 'pass' | 'not-integer' | 'at-or-below-cost' | 'above-ceiling' |
 * 'insufficient-capacity' | 'ok'.
 */
export function validateBid(bid, order, capacity) {
  if (bid === null || bid === undefined) return { valid: false, reason: 'pass' };
  if (!Number.isInteger(bid)) return { valid: false, reason: 'not-integer' };
  if (capacity < order.size) return { valid: false, reason: 'insufficient-capacity' };
  if (bid <= order.cost) return { valid: false, reason: 'at-or-below-cost' };
  if (bid > order.ceiling) return { valid: false, reason: 'above-ceiling' };
  return { valid: true, reason: 'ok' };
}

function explainRound(r, nameA, nameB) {
  const cap = (n) => `${n} capacity`;
  if (!r.validA && !r.validB) {
    const why = (v, bid) =>
      v.reason === 'pass' ? 'passed' : `bid ${bid} was invalid (${v.reason.replaceAll('-', ' ')})`;
    return `No valid bid: ${nameA} ${why(r.checkA, r.bidA)}, ${nameB} ${why(r.checkB, r.bidB)}. Order unfilled, no capacity spent.`;
  }
  if (r.validA && r.validB && r.bidA === r.bidB) {
    const w = r.winner === 'A' ? nameA : nameB;
    const l = r.winner === 'A' ? nameB : nameA;
    return `Tie at ${r.bidA} points — fixed seat priority gives the order to ${w} (seat ${r.winner}). ${w} spends ${cap(r.size)} and scores ${r.bidA} − ${r.cost} cost = ${r.bidA - r.cost}; ${l} keeps its capacity.`;
  }
  const wName = r.winner === 'A' ? nameA : nameB;
  const lName = r.winner === 'A' ? nameB : nameA;
  const wBid = r.winner === 'A' ? r.bidA : r.bidB;
  const lBid = r.winner === 'A' ? r.bidB : r.bidA;
  const lValid = r.winner === 'A' ? r.validB : r.validA;
  const lCheck = r.winner === 'A' ? r.checkB : r.checkA;
  const lWhy = !lValid
    ? lCheck.reason === 'pass'
      ? `${lName} passed`
      : `${lName}'s bid ${lBid} was invalid (${lCheck.reason.replaceAll('-', ' ')})`
    : `${lName} bid higher (${lBid})`;
  return `${wName} wins with the lowest valid bid ${wBid}; ${lWhy}. ${wName} spends ${cap(r.size)} and scores ${wBid} − ${r.cost} cost = ${wBid - r.cost} points.`;
}

/**
 * Play one leg: botSeatA in seat A (tie priority), botSeatB in seat B,
 * over the given order sequence. Bots are { id, name, bid(state) } where
 * bid returns an integer bid or null to pass.
 */
export function runLeg({ seed, leg, orders, botSeatA, botSeatB }) {
  let capA = RULES.startCapacity;
  let capB = RULES.startCapacity;
  let scoreA = 0;
  let scoreB = 0;
  const rounds = [];

  for (const order of orders) {
    const base = {
      seed: String(seed),
      leg,
      orderIndex: order.index,
      ordersTotal: orders.length,
      ordersLeft: orders.length - order.index, // including current order
      order: { size: order.size, ceiling: order.ceiling },
      cost: order.cost,
      history: rounds.map((r) => ({ ...r })),
    };
    const bidA = botSeatA.bid({
      ...base, seat: 'A', botId: botSeatA.id,
      myCapacity: capA, opponentCapacity: capB, myScore: scoreA, opponentScore: scoreB,
    });
    const bidB = botSeatB.bid({
      ...base, seat: 'B', botId: botSeatB.id,
      myCapacity: capB, opponentCapacity: capA, myScore: scoreB, opponentScore: scoreA,
    });
    const checkA = validateBid(bidA, order, capA);
    const checkB = validateBid(bidB, order, capB);

    let winner = null;
    if (checkA.valid && checkB.valid) {
      winner = bidA < bidB ? 'A' : bidB < bidA ? 'B' : RULES.seatPriority;
    } else if (checkA.valid) winner = 'A';
    else if (checkB.valid) winner = 'B';

    let profitA = 0;
    let profitB = 0;
    if (winner === 'A') { capA -= order.size; profitA = bidA - order.cost; scoreA += profitA; }
    if (winner === 'B') { capB -= order.size; profitB = bidB - order.cost; scoreB += profitB; }

    const round = {
      index: order.index, size: order.size, ceiling: order.ceiling, cost: order.cost,
      bidA: bidA ?? null, bidB: bidB ?? null,
      validA: checkA.valid, validB: checkB.valid, checkA, checkB,
      winner, profitA, profitB,
      capacityA: capA, capacityB: capB, scoreA, scoreB,
    };
    round.explanation = explainRound(round, botSeatA.name, botSeatB.name);
    rounds.push(round);
  }
  return {
    leg, seatA: botSeatA.id, seatB: botSeatB.id,
    seatAName: botSeatA.name, seatBName: botSeatB.name,
    rounds, scoreA, scoreB, capacityA: capA, capacityB: capB,
  };
}

/** Canonical JSON (sorted keys) so hashes are stable across runs and imports. */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

/** Fingerprint of a duel log (the log's own `hash` field is excluded). */
export function duelLogHash(log) {
  const { hash, ...rest } = log;
  return shortHash(canonicalJson(rest));
}

/**
 * A full duel: leg 1 with botA in seat A, leg 2 with the same order sequence
 * and seats swapped. Deterministic in (seed, botA, botB).
 */
export function runDuel({ seed, botA, botB }) {
  const orders = generateOrders(seed);
  const leg1 = runLeg({ seed, leg: 1, orders, botSeatA: botA, botSeatB: botB });
  const leg2 = runLeg({ seed, leg: 2, orders, botSeatA: botB, botSeatB: botA });
  const totalA = leg1.scoreA + leg2.scoreB;
  const totalB = leg1.scoreB + leg2.scoreA;
  const log = {
    format: 'botarena-duel/v1',
    seed: String(seed),
    botA: { id: botA.id, name: botA.name },
    botB: { id: botB.id, name: botB.name },
    rules: { ...RULES },
    orders,
    legs: [leg1, leg2],
    totals: { botA: totalA, botB: totalB },
    winner: totalA > totalB ? 'A' : totalB > totalA ? 'B' : 'draw',
  };
  log.hash = duelLogHash(log);
  return log;
}

/** Flatten a duel log into 60 playback steps (leg 1 then leg 2). */
export function flattenSteps(log) {
  const steps = [];
  for (const leg of log.legs) {
    for (const round of leg.rounds) steps.push({ leg: leg.leg, legInfo: leg, round });
  }
  return steps;
}

/**
 * Round-robin league: every pair duels on each seed (each duel already plays
 * both seatings). League points: win 3, draw 1, loss 0.
 */
export function roundRobin(bots, seeds) {
  const table = new Map(bots.map((b) => [b.id, {
    id: b.id, name: b.name, played: 0, wins: 0, draws: 0, losses: 0,
    points: 0, scoreFor: 0, scoreAgainst: 0, avgScore: 0, avgMargin: 0,
  }]));
  const duels = [];
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      for (const seed of seeds) {
        const log = runDuel({ seed, botA: bots[i], botB: bots[j] });
        duels.push(log);
        const a = table.get(bots[i].id);
        const b = table.get(bots[j].id);
        a.played++; b.played++;
        a.scoreFor += log.totals.botA; a.scoreAgainst += log.totals.botB;
        b.scoreFor += log.totals.botB; b.scoreAgainst += log.totals.botA;
        if (log.winner === 'A') { a.wins++; b.losses++; a.points += 3; }
        else if (log.winner === 'B') { b.wins++; a.losses++; b.points += 3; }
        else { a.draws++; b.draws++; a.points += 1; b.points += 1; }
      }
    }
  }
  const standings = [...table.values()].map((r) => ({
    ...r,
    avgScore: r.played ? r.scoreFor / r.played : 0,
    avgMargin: r.played ? (r.scoreFor - r.scoreAgainst) / r.played : 0,
  })).sort((x, y) => y.points - x.points || y.avgMargin - x.avgMargin || y.avgScore - x.avgScore || x.name.localeCompare(y.name));
  return { standings, duels };
}

/**
 * Version comparison: botX vs botY each duel the same opponents on the same
 * seeds. Reports per-matchup score deltas and every order whose outcome
 * (winner or the compared bot's bid/profit) changed between versions.
 */
export function compareVersions({ botX, botY, opponents, seeds }) {
  const matchups = [];
  const changedOrders = [];
  let xWins = 0, yWins = 0, xDraws = 0, yDraws = 0, xScore = 0, yScore = 0, oppScoreX = 0, oppScoreY = 0;

  for (const opponent of opponents) {
    for (const seed of seeds) {
      const logX = runDuel({ seed, botA: botX, botB: opponent });
      const logY = runDuel({ seed, botA: botY, botB: opponent });
      const row = {
        opponentId: opponent.id, opponentName: opponent.name, seed: String(seed),
        xScore: logX.totals.botA, xAgainst: logX.totals.botB, xResult: logX.winner,
        yScore: logY.totals.botA, yAgainst: logY.totals.botB, yResult: logY.winner,
        scoreDelta: logY.totals.botA - logX.totals.botA,
        resultChanged: logX.winner !== logY.winner,
        hashX: logX.hash, hashY: logY.hash,
      };
      matchups.push(row);
      xScore += row.xScore; yScore += row.yScore;
      oppScoreX += row.xAgainst; oppScoreY += row.yAgainst;
      if (row.yResult === 'A') yWins++;
      if (row.yResult === 'draw') yDraws++;
      if (row.xResult === 'A') xWins++;
      if (row.xResult === 'draw') xDraws++;

      for (let legIdx = 0; legIdx < 2; legIdx++) {
        const roundsX = logX.legs[legIdx].rounds;
        const roundsY = logY.legs[legIdx].rounds;
        for (let i = 0; i < roundsX.length; i++) {
          const rx = roundsX[i];
          const ry = roundsY[i];
          // The compared bot sits in seat A in leg 1, seat B in leg 2.
          const seat = legIdx === 0 ? 'A' : 'B';
          const bidX = seat === 'A' ? rx.bidA : rx.bidB;
          const bidY = seat === 'A' ? ry.bidA : ry.bidB;
          const profitX = seat === 'A' ? rx.profitA : rx.profitB;
          const profitY = seat === 'A' ? ry.profitA : ry.profitB;
          const wonX = rx.winner === seat;
          const wonY = ry.winner === seat;
          if (bidX !== bidY || wonX !== wonY || profitX !== profitY) {
            changedOrders.push({
              opponentId: opponent.id, opponentName: opponent.name, seed: String(seed),
              leg: legIdx + 1, orderIndex: i, size: rx.size, ceiling: rx.ceiling, cost: rx.cost,
              bidX, bidY, wonX, wonY, profitX, profitY,
            });
          }
        }
      }
    }
  }
  return {
    botX: { id: botX.id, name: botX.name },
    botY: { id: botY.id, name: botY.name },
    matchups, changedOrders,
    summary: {
      duels: matchups.length, xWins, yWins, xDraws, yDraws,
      xAvgScore: matchups.length ? xScore / matchups.length : 0,
      yAvgScore: matchups.length ? yScore / matchups.length : 0,
      xAvgAgainst: matchups.length ? oppScoreX / matchups.length : 0,
      yAvgAgainst: matchups.length ? oppScoreY / matchups.length : 0,
      changedOrderCount: changedOrders.length,
      changedResults: matchups.filter((m) => m.resultChanged).length,
    },
  };
}

/** Serialize a duel log for export (pretty JSON, hash included). */
export function exportLog(log) {
  return JSON.stringify(log, null, 2);
}

/**
 * Parse and validate an imported duel log. Verifies structure and that the
 * embedded hash matches the recomputed fingerprint. Throws on any problem.
 */
export function importLog(text) {
  let log;
  try { log = JSON.parse(text); } catch { throw new Error('Not valid JSON.'); }
  if (!log || typeof log !== 'object') throw new Error('Log must be a JSON object.');
  if (log.format !== 'botarena-duel/v1') throw new Error(`Unsupported format: ${log.format ?? '(missing)'}`);
  if (typeof log.seed !== 'string') throw new Error('Log is missing its seed.');
  if (!Array.isArray(log.orders) || log.orders.length !== RULES.ordersPerDuel) {
    throw new Error(`Log must contain exactly ${RULES.ordersPerDuel} orders.`);
  }
  if (!Array.isArray(log.legs) || log.legs.length !== 2) throw new Error('Log must contain two legs.');
  for (const leg of log.legs) {
    if (!Array.isArray(leg.rounds) || leg.rounds.length !== RULES.ordersPerDuel) {
      throw new Error(`Each leg must contain exactly ${RULES.ordersPerDuel} rounds.`);
    }
  }
  if (!log.totals || typeof log.totals.botA !== 'number' || typeof log.totals.botB !== 'number') {
    throw new Error('Log is missing numeric totals.');
  }
  const recomputed = duelLogHash(log);
  if (log.hash !== recomputed) {
    throw new Error(`Hash mismatch: log says ${log.hash ?? '(none)'}, recomputed ${recomputed}. The log was modified or corrupted.`);
  }
  return log;
}
