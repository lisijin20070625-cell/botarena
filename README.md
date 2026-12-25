# botarena

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/lisijin20070625-cell/botarena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/lisijin20070625-cell/botarena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

# BotArena — a replayable duel arena for autonomous bots

Two deterministic bots fight over **30 sealed-bid delivery orders**. Each order
needs 1–5 capacity units and has a price ceiling of 8–28 points; fulfilling it
costs 3 points per unit. Each bot starts a leg with 24 capacity, sees the order
size, ceiling, and its own remaining capacity, and submits one hidden integer
bid or passes. A bid is valid only if it is **above cost**, **at or below the
ceiling**, and the bot has **enough capacity**. The lowest valid bid wins
(ties go to fixed seat priority, seat A), the winner spends the capacity and
scores `bid − cost`. The same order sequence is then replayed with the seats
swapped; the higher total wins the duel, equal totals draw.

**Determinism is the product:** the same seed and the same two bots always
produce the identical duel log, identified by a short hash shown on the Arena
and Replay screens. No network, no build step, no external assets.

## Open it

- **Directly:** open `game/index.html` in a desktop browser (works from
  `file://`, fully offline).
- **Local server:** `node serve.ts` then visit <http://localhost:8080>
  (Node 22+, standard library only).
- **Hand-in check:** `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`
  copies `game/` and `screenshots/` to `out/` and writes `out/dossier.json`.
  (`vendor/dossier.ts` is a local placeholder — swap in the kit's vendored
  library before submitting; see the note in that file.)
- **Tests:** `node --test tests/engine.test.mjs` — determinism, bid rules,
  capacity/profit accounting, seat swap, draws, leaderboard math, version
  comparison, and JSON export/import with tamper detection.

## The five screens

1. **Arena** — pick bot A, bot B, and a seed; play/pause/step/scrub through
   all 60 orders with both sealed bids, capacity bars, live totals, a
   bid-scale visualization, and a per-order explanation. `←`/`→` step,
   `Space` plays/pauses.
2. **Replay** — reopen any finished duel from its seed (or an imported log),
   step order by order, and read why each order was won or lost, with the
   full 60-row log table. Seed and log hash are shown for verification.
3. **Leaderboard** — round-robin over all built-in bots on a seed set; every
   duel plays both seatings. Wins/draws/losses, league points (3/1/0), and
   average score/margin.
4. **Version compare** — a bot's v1 vs v2 against the same three opponents on
   the same seeds: per-matchup score deltas, flipped results, and every order
   whose bid/win/profit changed.
5. **Developer** — the bot interface, determinism contract, engine API, the
   reference-bot roster, and duel-log JSON export/import (hash-verified).

Screenshot states: `game/index.html?shot=arena|replay|leaderboard|compare`.

## Bot interface

A bot is a plain deterministic function — no clock, no `Math.random`, no DOM,
no network. Need randomness? Hash the visible state (see Dice).

```js
// game/bots.js — add a definition and it joins every screen
{
  id: 'mybot', name: 'MyBot', tagline: '…', color: '#7dd3fc',
  description: 'What it does and why.',
  versions: {
    v1: { label: 'v1 · …', params: { markup: 3 } },
    v2: { label: 'v2 · …', params: { markup: 4 } },
  },
  bid(state, params) {
    // state: { seed, leg, orderIndex, ordersTotal, ordersLeft,
    //   order: { size, ceiling }, cost, seat, botId,
    //   myCapacity, opponentCapacity, myScore, opponentScore, history }
    if (state.myCapacity < state.order.size) return null; // pass
    const bid = state.cost + params.markup;
    return bid <= state.order.ceiling ? bid : null;
  },
}
```

### Adding a bot

1. Append a definition like the above to `BOT_DEFS` in `game/bots.js`
   (give it two versions so Version Compare has something to diff).
2. That's it — Arena/Replay selectors, the leaderboard roster, and the
   Developer roster are all generated from `BOT_DEFS`.
3. Run `node --test tests/engine.test.mjs`; the distinct-behavior and
   determinism tests cover new bots automatically.

### Built-in reference bots

| Bot | Strategy |
| --- | --- |
| Sprint | Low-price volume: bids just above cost, fills early, starves late |
| Vault | Margin keeper: only fat ceilings, bids high, capacity lasts |
| Tide | Capacity pacer: markup adapts to capacity per remaining order |
| Dice | Seeded gambler: hash-derived pseudo-random bids, still deterministic |
| Hawk | Ceiling sniper: ignores ordinary orders, snipes high headroom |
| Echo | Value hunter: ranks by profit density per capacity unit |

## Layout

```
game/index.html   page shell (open this)
game/style.css    arena styling
game/engine.js    pure duel engine (browser + Node, no dependencies)
game/bots.js      reference bot definitions (v1/v2 each)
game/app.js       the five screens
tests/            Node test suite for the engine
screenshots/      1280×720 captures (arena, replay, leaderboard, compare)
main.ts           hand-in entrypoint (copies game/ + screenshots/, writes dossier)
serve.ts          local static server for game/
vendor/           dossier placeholder — replace with the kit library to submit
```

## License

MIT — see [LICENSE](LICENSE).
