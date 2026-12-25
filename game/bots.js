// BotArena reference bots — six deterministic strategies, each with two
// versions (v1 / v2) so the Version Comparison screen has something real to
// diff. A bot is a plain function: bid(state) → integer bid, or null to pass.
// No bot reads the clock, Math.random, the DOM, or the network; the seeded
// bot derives its "randomness" from a hash of the visible state, so every
// duel is perfectly replayable from its seed.

import { hash53 } from './engine.js';

/** Smallest legal bid for this state, or null if no legal bid exists. */
function floorBid(state) {
  if (state.myCapacity < state.order.size) return null;
  const floor = state.cost + 1;
  return floor <= state.order.ceiling ? floor : null;
}

/** Clamp a desired bid into the legal range; null if no legal bid exists. */
function legal(state, desired) {
  const floor = floorBid(state);
  if (floor === null) return null;
  return Math.min(state.order.ceiling, Math.max(floor, Math.round(desired)));
}

export const BOT_DEFS = [
  {
    id: 'sprint',
    name: 'Sprint',
    tagline: 'Low-price volume',
    color: '#38bdf8',
    description:
      'Bids one point above cost on almost everything and tries to fill the warehouse before capacity runs out. Wins early, starves late.',
    versions: {
      v1: { label: 'v1 · markup +3', params: { markup: 3 } },
      v2: { label: 'v2 · markup +3, skips thin ceilings', params: { markup: 3, minHeadroom: 4 } },
    },
    bid(state, p) {
      if (p.minHeadroom && state.order.ceiling - state.cost < p.minHeadroom) return null;
      return legal(state, state.cost + p.markup);
    },
  },
  {
    id: 'vault',
    name: 'Vault',
    tagline: 'Margin keeper',
    color: '#fbbf24',
    description:
      'Only bids when the ceiling leaves a fat margin, and bids high. Loses most head-to-heads, but every win pays well and capacity lasts.',
    versions: {
      v1: { label: 'v1 · needs +8 profit', params: { minProfit: 8, ask: 10 } },
      v2: { label: 'v2 · needs +6 profit', params: { minProfit: 6, ask: 8 } },
    },
    bid(state, p) {
      if (state.order.ceiling - state.cost < p.minProfit) return null;
      return legal(state, state.cost + p.ask);
    },
  },
  {
    id: 'tide',
    name: 'Tide',
    tagline: 'Capacity pacer',
    color: '#34d399',
    description:
      'Paces capacity against the orders left: spends freely while capacity is plentiful relative to the remaining orders, raises its markup and gets picky as capacity tightens, then dumps leftover capacity at the end.',
    versions: {
      v1: { label: 'v1 · steady pacing', params: { lateDump: 4, scarceMarkup: 7 } },
      v2: { label: 'v2 · later dump, greedier when scarce', params: { lateDump: 2, scarceMarkup: 9 } },
    },
    bid(state, p) {
      const floor = floorBid(state);
      if (floor === null) return null;
      const perOrder = state.myCapacity / state.ordersLeft; // capacity per remaining order
      const headroom = state.order.ceiling - state.cost;
      if (state.ordersLeft <= p.lateDump) return legal(state, state.cost + 2); // endgame: use it or lose it
      if (perOrder >= 1.6) return legal(state, state.cost + 3); // flush: buy volume
      if (perOrder >= 1.0) return headroom >= 5 ? legal(state, state.cost + 4) : null;
      // Scarce: only small, profitable orders, at a real markup.
      if (state.order.size > 3 || headroom < p.scarceMarkup) return null;
      return legal(state, state.cost + p.scarceMarkup);
    },
  },
  {
    id: 'dice',
    name: 'Dice',
    tagline: 'Seeded gambler',
    color: '#f472b6',
    description:
      'Pseudo-random bids derived from a hash of (seed, leg, order, seat) — unpredictable to opponents, perfectly deterministic for replays. Passes about one order in five.',
    versions: {
      v1: { label: 'v1 · pass 15%, bids floor +0–4', params: { passRate: 0.15, spread: 4 } },
      v2: { label: 'v2 · pass 8%, bids floor +0–3', params: { passRate: 0.08, spread: 3 } },
    },
    bid(state, p) {
      const floor = floorBid(state);
      if (floor === null) return null;
      const h = hash53(`dice:${state.seed}:${state.leg}:${state.orderIndex}:${state.seat}:${state.botId}`);
      const r1 = (h % 10000) / 10000;
      const r2 = (Math.floor(h / 10000) % 10000) / 10000;
      if (r1 < p.passRate) return null;
      // Even a gambler stops spraying capacity when it is nearly gone.
      if (state.ordersLeft > 10 && state.myCapacity < 10 && state.order.ceiling - state.cost < 8) return null;
      const range = Math.min(p.spread, state.order.ceiling - floor);
      return floor + Math.floor(r2 * (range + 1));
    },
  },
  {
    id: 'hawk',
    name: 'Hawk',
    tagline: 'Ceiling sniper',
    color: '#a78bfa',
    description:
      'Ignores ordinary orders and snipes the ones with a high ceiling relative to cost, bidding just enough to beat a volume bot while keeping most of the margin.',
    versions: {
      v1: { label: 'v1 · headroom ≥ 7, markup +4', params: { minHeadroom: 7, markup: 4, maxSize: 4 } },
      v2: { label: 'v2 · headroom ≥ 5, markup +3', params: { minHeadroom: 5, markup: 3, maxSize: 5 } },
    },
    bid(state, p) {
      if (state.order.ceiling - state.cost < p.minHeadroom) return null;
      if (state.order.size > p.maxSize) return null;
      return legal(state, state.cost + p.markup);
    },
  },
  {
    id: 'echo',
    name: 'Echo',
    tagline: 'Value hunter',
    color: '#fb923c',
    description:
      'Ranks orders by profit density — headroom per capacity unit — and bids a share of the headroom proportional to that density. Skips low-density orders entirely.',
    versions: {
      v1: { label: 'v1 · density ≥ 1.0', params: { minDensity: 1.0, share: 0.5 } },
      v2: { label: 'v2 · density ≥ 0.7, smaller share', params: { minDensity: 0.7, share: 0.4 } },
    },
    bid(state, p) {
      const headroom = state.order.ceiling - state.cost;
      if (headroom / state.order.size < p.minDensity) return null;
      return legal(state, state.cost + Math.max(1, Math.ceil(headroom * p.share)));
    },
  },
];

export const BOT_IDS = BOT_DEFS.map((b) => b.id);

export function getBotDef(id) {
  const def = BOT_DEFS.find((b) => b.id === id);
  if (!def) throw new Error(`Unknown bot: ${id}`);
  return def;
}

/**
 * Instantiate a bot version as an engine-ready { id, name, bid(state) }.
 * id is "base@version" (e.g. "tide@v2"); display name is "Tide v2".
 */
export function createBot(id, version = 'v1') {
  const def = getBotDef(id);
  const v = def.versions[version];
  if (!v) throw new Error(`Unknown version ${version} for bot ${id}`);
  return {
    id: `${def.id}@${version}`,
    baseId: def.id,
    version,
    name: `${def.name} ${version}`,
    tagline: def.tagline,
    color: def.color,
    bid: (state) => def.bid(state, v.params),
  };
}

/** The default league roster: every bot at v1. */
export function leagueBots() {
  return BOT_DEFS.map((d) => createBot(d.id, 'v1'));
}
