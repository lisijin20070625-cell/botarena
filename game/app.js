// BotArena UI — five screens over the pure engine in engine.js.
// Everything is computed locally from seeds; there are no network requests.
import {
  RULES, runDuel, flattenSteps, roundRobin, compareVersions, exportLog, importLog,
} from './engine.js';
import { BOT_DEFS, createBot, leagueBots, getBotDef } from './bots.js';

const app = document.getElementById('app');
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));
const fmt = (n, d = 1) => Number(n).toFixed(d);
const signed = (n) => (n > 0 ? `+${n}` : `${n}`);

const ALL_BOTS = BOT_DEFS.flatMap((d) => ['v1', 'v2'].map((v) => createBot(d.id, v)));
const botById = (id) => ALL_BOTS.find((b) => b.id === id) ?? ALL_BOTS[0];
const botOptions = (selected) => ALL_BOTS.map((b) =>
  `<option value="${b.id}"${b.id === selected ? ' selected' : ''}>${esc(b.name)} — ${esc(b.tagline)}</option>`).join('');
const colorOf = (id) => getBotDef(String(id).split('@')[0]).color;

/* ---------------- shared duel playback view ---------------- */

function cumulativeTotals(log, stepIdx) {
  const steps = flattenSteps(log);
  const { leg, round } = steps[stepIdx];
  if (leg === 1) return { a: round.scoreA, b: round.scoreB };
  const leg1 = log.legs[0];
  return { a: leg1.scoreA + round.scoreB, b: leg1.scoreB + round.scoreA };
}

function botPanel({ bot, seat, legScore, total, capacity, bid, valid, check, won, profit, order }) {
  const bidText = bid === null ? 'PASS' : bid;
  const verdict = won
    ? `Wins the order · +${profit} points`
    : bid === null ? 'Passed'
      : !valid ? `Invalid bid (${check.reason.replaceAll('-', ' ')})`
        : 'Valid, but not the lowest';
  return `<section class="panel bot-card${won ? ' winner' : ''}" style="--bot:${bot.color}">
    <div class="bot-name"><span class="dot" style="background:${bot.color}"></span>${esc(bot.name)}</div>
    <div class="bot-tag">${esc(bot.tagline)} · seat ${seat}${seat === 'A' ? ' (tie priority)' : ''}</div>
    <div class="big-score">${total}</div>
    <div class="score-sub">total points · ${legScore} this leg</div>
    <div class="meter"><i style="width:${(capacity / RULES.startCapacity) * 100}%"></i></div>
    <div class="meter-label"><span>Capacity</span><span><b>${capacity}</b> / ${RULES.startCapacity} units</span></div>
    <div class="bid-box${won ? ' win' : ''}${bid !== null && !valid ? ' invalid' : ''}">
      <div class="verdict">Sealed bid on this order</div>
      <div class="bid">${bidText}${bid !== null ? ' <small>pts</small>' : ''}</div>
      <div class="verdict">${esc(verdict)}${bid !== null && valid ? ` · profit if won ${bid - order.cost}` : ''}</div>
    </div>
  </section>`;
}

function orderCard(log, stepIdx) {
  const steps = flattenSteps(log);
  const { leg, round } = steps[stepIdx];
  const pct = (v) => Math.max(0, Math.min(100, (v / RULES.maxCeiling) * 100));
  const mark = (bid, color, label) => bid === null ? '' :
    `<div class="mark" style="left:${pct(bid)}%;background:${color}"><span style="color:${color}">${label} ${bid}</span></div>`;
  const seatABot = botById(log.legs[leg - 1].seatA);
  const seatBBot = botById(log.legs[leg - 1].seatB);
  return `<section class="panel order-card">
    <div class="order-kicker">Leg ${leg} of 2 · seats ${leg === 1 ? 'as drawn' : 'swapped'}</div>
    <div class="order-title">Delivery order #${round.index + 1} <span style="color:var(--muted)">/ ${RULES.ordersPerDuel}</span></div>
    <div class="order-stats">
      <div class="stat"><div class="v">${round.size}</div><div class="k">Capacity units</div></div>
      <div class="stat"><div class="v">${round.ceiling}</div><div class="k">Price ceiling</div></div>
      <div class="stat"><div class="v">${round.cost}</div><div class="k">Cost (3/unit)</div></div>
      <div class="stat"><div class="v">${round.ceiling - round.cost}</div><div class="k">Headroom</div></div>
    </div>
    <div class="scale">
      <div class="track"></div>
      <div class="zone" style="left:${pct(round.cost)}%;width:${pct(round.ceiling) - pct(round.cost)}%"></div>
      <div class="mark" style="left:${pct(round.cost)}%;background:#9aa6c7"><span style="color:#9aa6c7">cost</span></div>
      <div class="mark" style="left:${pct(round.ceiling)}%;background:#fbbf24"><span style="color:#fbbf24">ceiling</span></div>
      ${mark(round.bidA, seatABot.color, 'A')}
      ${mark(round.bidB, seatBBot.color, 'B')}
    </div>
    <div class="scale-labels"><span>0 pts</span><span>valid bids: above cost, at or below ceiling · lowest wins</span><span>${RULES.maxCeiling} pts</span></div>
    <div class="explain">${esc(round.explanation)}</div>
  </section>`;
}

function duelStage(log, stepIdx) {
  const steps = flattenSteps(log);
  const { leg, legInfo, round } = steps[stepIdx];
  const totals = cumulativeTotals(log, stepIdx);
  const botA = botById(log.botA.id);
  const botB = botById(log.botB.id);
  // Seat occupants this leg, mapped back to bot A / bot B panels.
  const seatOf = (bot) => (legInfo.seatA === bot.id ? 'A' : 'B');
  const panelFor = (bot, total) => {
    const seat = seatOf(bot);
    return botPanel({
      bot, seat, total,
      legScore: seat === 'A' ? round.scoreA : round.scoreB,
      capacity: seat === 'A' ? round.capacityA : round.capacityB,
      bid: seat === 'A' ? round.bidA : round.bidB,
      valid: seat === 'A' ? round.validA : round.validB,
      check: seat === 'A' ? round.checkA : round.checkB,
      won: round.winner === seat,
      profit: seat === 'A' ? round.profitA : round.profitB,
      order: round,
    });
  };
  const strip = steps.map((s, i) => {
    const winnerId = s.round.winner === null ? null
      : s.round.winner === 'A' ? s.legInfo.seatA : s.legInfo.seatB;
    const bg = winnerId ? colorOf(winnerId) : '#3a4470';
    return `${i === 30 ? '<span class="strip-gap"></span>' : ''}<i data-step="${i}" title="Leg ${s.leg} order ${s.round.index + 1}" class="${i <= stepIdx ? 'done' : ''}${i === stepIdx ? ' current' : ''}" style="background:${bg}"></i>`;
  }).join('');
  const finished = stepIdx === steps.length - 1;
  const result = finished
    ? `<div class="explain" style="text-align:center"><b>Duel result:</b> ${esc(log.botA.name)} ${log.totals.botA} — ${log.totals.botB} ${esc(log.botB.name)} · ${
      log.winner === 'draw' ? 'a draw' : `<b>${esc(log.winner === 'A' ? log.botA.name : log.botB.name)} wins</b>`}</div>`
    : '';
  return `<div class="duel-grid">${panelFor(botA, totals.a)}${orderCard(log, stepIdx)}${panelFor(botB, totals.b)}</div>
    <div class="strip" aria-label="Order history">${strip}</div>${result}`;
}

function transport(stepIdx, total, playing) {
  return `<div class="transport">
    <button data-act="first" title="First order">⏮</button>
    <button data-act="back" title="Step back (←)">◀ Step</button>
    <button data-act="play" class="primary" title="Play / pause (Space)">${playing ? '⏸ Pause' : '▶ Play'}</button>
    <button data-act="fwd" title="Step forward (→)">Step ▶</button>
    <button data-act="last" title="Final order">⏭</button>
    <input type="range" min="0" max="${total - 1}" value="${stepIdx}" data-act="scrub" aria-label="Order scrubber">
    <span class="step-label">step ${stepIdx + 1} / ${total}</span>
  </div>`;
}

function seedHashChips(log) {
  return `<div class="chips">
    <span class="chip">seed <b>${esc(log.seed)}</b></span>
    <span class="chip">duel log <b>#${esc(log.hash)}</b></span>
  </div>`;
}

/* ---------------- Arena screen ---------------- */

const arena = {
  botA: 'tide@v1', botB: 'vault@v1', seed: '20261228', step: 0, playing: false, timer: null, log: null,
};
function arenaDuel() {
  arena.log = runDuel({ seed: arena.seed, botA: botById(arena.botA), botB: botById(arena.botB) });
}
function renderArena() {
  if (!arena.log) arenaDuel();
  const log = arena.log;
  app.innerHTML = `
  <div class="controls panel" style="padding:12px 16px">
    <div class="field"><label for="a-bot">Bot A</label><select id="a-bot">${botOptions(arena.botA)}</select></div>
    <div class="field"><label for="b-bot">Bot B</label><select id="b-bot">${botOptions(arena.botB)}</select></div>
    <div class="field"><label for="seed">Seed</label><input id="seed" type="text" value="${esc(arena.seed)}" size="12"></div>
    <button id="new-duel" class="primary">New duel</button>
    <button id="random-seed">Random seed</button>
    ${seedHashChips(log)}
  </div>
  <div id="stage">${duelStage(log, arena.step)}</div>
  <div class="panel" style="margin-top:12px;padding:10px 16px">${transport(arena.step, 60, arena.playing)}
    <div class="step-label" style="margin-top:6px">Same seed + same bots = identical duel, hash included. Leg 2 replays the same 30 orders with seats swapped. Keys: ←/→ step, Space play/pause.</div>
  </div>`;
  const restart = () => { stopArena(); arena.step = 0; arenaDuel(); renderArena(); };
  document.getElementById('a-bot').onchange = (e) => { arena.botA = e.target.value; restart(); };
  document.getElementById('b-bot').onchange = (e) => { arena.botB = e.target.value; restart(); };
  document.getElementById('new-duel').onclick = () => {
    arena.seed = document.getElementById('seed').value.trim() || '0'; restart();
  };
  document.getElementById('random-seed').onclick = () => {
    arena.seed = String(Math.floor(Math.random() * 90000000) + 10000000); restart();
  };
  wireTransport(arena, renderArena, stopArena);
}
function stopArena() {
  arena.playing = false;
  if (arena.timer) { clearInterval(arena.timer); arena.timer = null; }
}

function wireTransport(state, render, stop) {
  app.querySelectorAll('[data-act]').forEach((el) => {
    const act = el.dataset.act;
    if (act === 'scrub') {
      el.oninput = () => { stop(); state.step = Number(el.value); render(); };
      return;
    }
    el.onclick = () => {
      if (act === 'play') {
        if (state.playing) { stop(); render(); return; }
        if (state.step >= 59) state.step = 0;
        state.playing = true;
        state.timer = setInterval(() => {
          if (state.step >= 59) { stop(); render(); return; }
          state.step++; render();
        }, 900);
        render();
      } else {
        stop();
        if (act === 'first') state.step = 0;
        if (act === 'last') state.step = 59;
        if (act === 'back') state.step = Math.max(0, state.step - 1);
        if (act === 'fwd') state.step = Math.min(59, state.step + 1);
        render();
      }
    };
  });
  app.querySelectorAll('.strip i').forEach((el) => {
    el.onclick = () => { stop(); state.step = Number(el.dataset.step); render(); };
  });
}

/* ---------------- Replay screen ---------------- */

const replay = {
  botA: 'tide@v1', botB: 'vault@v1', seed: '20261228', step: 0, playing: false, timer: null, log: null, imported: false,
};
function stopReplay() {
  replay.playing = false;
  if (replay.timer) { clearInterval(replay.timer); replay.timer = null; }
}
function renderReplay() {
  if (!replay.log) {
    replay.log = runDuel({ seed: replay.seed, botA: botById(replay.botA), botB: botById(replay.botB) });
  }
  const log = replay.log;
  const steps = flattenSteps(log);
  const rows = steps.map((s, i) => {
    const r = s.round;
    const winnerName = r.winner === null ? '— unfilled —'
      : r.winner === 'A' ? s.legInfo.seatAName : s.legInfo.seatBName;
    const bid = (b, v) => b === null ? 'pass' : v ? `${b}` : `${b} ✗`;
    return `<tr class="clickable${i === replay.step ? ' current' : ''}" data-row="${i}">
      <td>${s.leg}.${r.index + 1}</td><td>${r.size}</td><td>${r.ceiling}</td><td>${r.cost}</td>
      <td>${bid(r.bidA, r.validA)}</td><td>${bid(r.bidB, r.validB)}</td>
      <td style="text-align:left">${esc(winnerName)}</td>
      <td>${r.capacityA}</td><td>${r.capacityB}</td><td>${r.scoreA}–${r.scoreB}</td></tr>`;
  }).join('');
  app.innerHTML = `
  <div class="controls panel" style="padding:12px 16px">
    <div class="field"><label for="r-bot-a">Bot A</label><select id="r-bot-a">${botOptions(replay.botA)}</select></div>
    <div class="field"><label for="r-bot-b">Bot B</label><select id="r-bot-b">${botOptions(replay.botB)}</select></div>
    <div class="field"><label for="r-seed">Seed</label><input id="r-seed" type="text" value="${esc(replay.seed)}" size="12"></div>
    <button id="r-open" class="primary">Open replay</button>
    ${seedHashChips(log)}
  </div>
  <p class="lede">${replay.imported ? 'Showing an <b>imported duel log</b> (hash verified on import). ' : ''}
    Rebuilt purely from the seed — the log hash above must match the Arena's for the same matchup.
    Step through all 60 orders (two legs); each order explains why it was won or lost. Final: <b>${esc(log.botA.name)} ${log.totals.botA} — ${log.totals.botB} ${esc(log.botB.name)}</b>${log.winner === 'draw' ? ' (draw)' : `, ${esc(log.winner === 'A' ? log.botA.name : log.botB.name)} wins`}.</p>
  <div id="stage">${duelStage(log, replay.step)}</div>
  <div class="panel" style="margin-top:12px;padding:10px 16px">${transport(replay.step, 60, replay.playing)}</div>
  <div class="panel" style="margin-top:12px">
    <h3 style="margin-top:0">Full duel log — click a row to jump</h3>
    <div class="scroll"><table>
      <thead><tr><th>Leg.order</th><th>Size</th><th>Ceiling</th><th>Cost</th><th>Bid A</th><th>Bid B</th>
      <th style="text-align:left">Winner</th><th>Cap A</th><th>Cap B</th><th>Leg score</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
  </div>`;
  const reopen = () => {
    stopReplay(); replay.step = 0; replay.imported = false;
    replay.log = runDuel({ seed: replay.seed, botA: botById(replay.botA), botB: botById(replay.botB) });
    renderReplay();
  };
  document.getElementById('r-bot-a').onchange = (e) => { replay.botA = e.target.value; reopen(); };
  document.getElementById('r-bot-b').onchange = (e) => { replay.botB = e.target.value; reopen(); };
  document.getElementById('r-open').onclick = () => {
    replay.seed = document.getElementById('r-seed').value.trim() || '0'; reopen();
  };
  wireTransport(replay, renderReplay, stopReplay);
  app.querySelectorAll('[data-row]').forEach((el) => {
    el.onclick = () => { stopReplay(); replay.step = Number(el.dataset.row); renderReplay(); };
  });
  const cur = app.querySelector('tr.current');
  if (cur) cur.scrollIntoView({ block: 'nearest' });
}

/* ---------------- Leaderboard screen ---------------- */

const league = { seeds: '11, 22, 33, 44, 55' };
function renderLeaderboard() {
  const seeds = league.seeds.split(',').map((s) => s.trim()).filter(Boolean);
  const { standings, duels } = roundRobin(leagueBots(), seeds.length ? seeds : ['11']);
  const maxAvg = Math.max(...standings.map((s) => s.avgScore), 1);
  const rows = standings.map((s, i) => `<tr>
    <td><span class="rank">${i + 1}</span>&nbsp; <span class="dot" style="background:${colorOf(s.id)}"></span><b>${esc(s.name)}</b>
      <span style="color:var(--muted)">${esc(getBotDef(s.id.split('@')[0]).tagline)}</span></td>
    <td>${s.played}</td><td>${s.wins}</td><td>${s.draws}</td><td>${s.losses}</td>
    <td><b>${s.points}</b></td><td>${fmt(s.avgScore)}</td><td class="${s.avgMargin >= 0 ? 'pos' : 'neg'}">${signed(Math.round(s.avgMargin * 10) / 10)}</td></tr>`).join('');
  const bars = standings.map((s) => `<div class="bar-row">
    <span><span class="dot" style="background:${colorOf(s.id)}"></span>${esc(s.name)}</span>
    <div class="meter" style="--bot:${colorOf(s.id)}"><i style="width:${(s.avgScore / maxAvg) * 100}%"></i></div>
    <span>${fmt(s.avgScore)} pts</span></div>`).join('');
  app.innerHTML = `
  <div class="controls panel" style="padding:12px 16px">
    <div class="field"><label for="l-seeds">League seeds (comma-separated)</label>
      <input id="l-seeds" type="text" value="${esc(league.seeds)}" size="30"></div>
    <button id="l-run" class="primary">Run league</button>
    <div class="chips"><span class="chip">${duels.length} duels · ${duels.length * 60} orders</span></div>
  </div>
  <p class="lede">Round-robin: every pair of built-in bots duels on every seed, and each duel already plays
    <b>both seatings</b> (leg 2 swaps seats on the same orders), so seat priority can never decide a pairing.
    League points: win 3, draw 1, loss 0.</p>
  <div class="grid2">
    <section class="panel"><h2>Standings</h2>
      <table><thead><tr><th>Bot</th><th>P</th><th>W</th><th>D</th><th>L</th><th>Pts</th><th>Avg score</th><th>Avg margin</th></tr></thead>
      <tbody>${rows}</tbody></table>
    </section>
    <section class="panel"><h2>Average score per duel</h2>${bars}
      <p class="lede" style="margin-top:12px">Capacity pacing beats raw aggression: 24 capacity against
      ~90 units of orders means <i>which</i> orders you win matters more than how many. Volume and
      random baselines anchor the bottom — that gap is the arena's whole lesson.</p>
    </section>
  </div>`;
  document.getElementById('l-run').onclick = () => {
    league.seeds = document.getElementById('l-seeds').value; renderLeaderboard();
  };
}

/* ---------------- Version comparison screen ---------------- */

const compare = { bot: 'tide', seeds: '101, 202, 303' };
function renderCompare() {
  const seeds = compare.seeds.split(',').map((s) => s.trim()).filter(Boolean);
  const botX = createBot(compare.bot, 'v1');
  const botY = createBot(compare.bot, 'v2');
  const opponents = BOT_DEFS.filter((d) => d.id !== compare.bot).slice(0, 3).map((d) => createBot(d.id, 'v1'));
  const result = compareVersions({ botX, botY, opponents, seeds: seeds.length ? seeds : ['101'] });
  const s = result.summary;
  const resultBadge = (r) => r === 'A' ? '<span class="badge win">WIN</span>'
    : r === 'B' ? '<span class="badge lose">LOSS</span>' : '<span class="badge draw">DRAW</span>';
  const matchupRows = result.matchups.map((m) => `<tr class="${m.scoreDelta > 0 ? 'delta-up' : m.scoreDelta < 0 ? 'delta-down' : ''}">
    <td><span class="dot" style="background:${colorOf(m.opponentId)}"></span>${esc(m.opponentName)}</td>
    <td>${esc(m.seed)}</td>
    <td>${m.xScore}–${m.xAgainst} ${resultBadge(m.xResult)}</td>
    <td>${m.yScore}–${m.yAgainst} ${resultBadge(m.yResult)}</td>
    <td class="${m.scoreDelta > 0 ? 'pos' : m.scoreDelta < 0 ? 'neg' : ''}">${signed(m.scoreDelta)}</td>
    <td>${m.resultChanged ? '<b>result flipped</b>' : 'same result'}</td></tr>`).join('');
  const changedRows = result.changedOrders.slice(0, 40).map((c) => `<tr>
    <td>${esc(c.opponentName)}</td><td>${esc(c.seed)}</td><td>${c.leg}.${c.orderIndex + 1}</td>
    <td>${c.size} / ${c.ceiling}</td>
    <td>${c.bidX ?? 'pass'}${c.wonX ? ' ✓' : ''}</td><td>${c.bidY ?? 'pass'}${c.wonY ? ' ✓' : ''}</td>
    <td>${c.profitX}</td><td>${c.profitY}</td>
    <td class="${c.profitY - c.profitX > 0 ? 'pos' : c.profitY - c.profitX < 0 ? 'neg' : ''}">${signed(c.profitY - c.profitX)}</td></tr>`).join('');
  const def = getBotDef(compare.bot);
  app.innerHTML = `
  <div class="controls panel" style="padding:12px 16px">
    <div class="field"><label for="c-bot">Bot (v1 vs v2)</label>
      <select id="c-bot">${BOT_DEFS.map((d) => `<option value="${d.id}"${d.id === compare.bot ? ' selected' : ''}>${esc(d.name)} — ${esc(d.tagline)}</option>`).join('')}</select></div>
    <div class="field"><label for="c-seeds">Seeds</label><input id="c-seeds" type="text" value="${esc(compare.seeds)}" size="22"></div>
    <button id="c-run" class="primary">Compare versions</button>
    <div class="chips"><span class="chip">same 3 opponents · same seeds</span></div>
  </div>
  <p class="lede"><b>${esc(def.name)} ${esc(def.versions.v1.label)}</b> vs <b>${esc(def.name)} ${esc(def.versions.v2.label)}</b>,
    each dueling ${opponents.map((o) => esc(o.name)).join(', ')} on seeds ${seeds.map(esc).join(', ')}.
    Identical orders, identical opponents — every difference below is caused by the version change alone.</p>
  <div class="grid2">
    <section class="panel"><h2>Summary</h2>
      <table><thead><tr><th></th><th>${esc(botX.name)}</th><th>${esc(botY.name)}</th><th>Δ (v2−v1)</th></tr></thead><tbody>
      <tr><td>Wins / draws (of ${s.duels})</td><td>${s.xWins} / ${s.xDraws}</td><td>${s.yWins} / ${s.yDraws}</td><td>${signed(s.yWins - s.xWins)}</td></tr>
      <tr><td>Avg score</td><td>${fmt(s.xAvgScore)}</td><td>${fmt(s.yAvgScore)}</td>
        <td class="${s.yAvgScore - s.xAvgScore >= 0 ? 'pos' : 'neg'}">${signed(Math.round((s.yAvgScore - s.xAvgScore) * 10) / 10)}</td></tr>
      <tr><td>Avg conceded</td><td>${fmt(s.xAvgAgainst)}</td><td>${fmt(s.yAvgAgainst)}</td>
        <td>${signed(Math.round((s.yAvgAgainst - s.xAvgAgainst) * 10) / 10)}</td></tr>
      <tr><td>Results flipped</td><td colspan="2">${s.changedResults} of ${s.duels} duels</td><td>—</td></tr>
      <tr><td>Orders changed</td><td colspan="2">${s.changedOrderCount} of ${s.duels * 60} orders</td><td>—</td></tr>
      </tbody></table>
    </section>
    <section class="panel"><h2>Per-matchup scores</h2>
      <table><thead><tr><th>Opponent</th><th>Seed</th><th>v1</th><th>v2</th><th>Δ score</th><th></th></tr></thead>
      <tbody>${matchupRows}</tbody></table>
    </section>
  </div>
  <section class="panel" style="margin-top:12px"><h2>Orders whose outcome changed</h2>
    <p class="lede">First ${Math.min(40, result.changedOrders.length)} of ${result.changedOrders.length} changed orders
      (✓ = won the order). Bid, win/loss, or profit differs between versions.</p>
    <div class="scroll"><table>
      <thead><tr><th>Opponent</th><th>Seed</th><th>Leg.order</th><th>Size / ceiling</th>
      <th>v1 bid</th><th>v2 bid</th><th>v1 profit</th><th>v2 profit</th><th>Δ profit</th></tr></thead>
      <tbody>${changedRows || '<tr><td colspan="9">No order changed — the versions behaved identically on these seeds.</td></tr>'}</tbody>
    </table></div>
  </section>`;
  document.getElementById('c-bot').onchange = (e) => { compare.bot = e.target.value; renderCompare(); };
  document.getElementById('c-run').onclick = () => {
    compare.seeds = document.getElementById('c-seeds').value; renderCompare();
  };
}

/* ---------------- Developer screen ---------------- */

function renderDeveloper() {
  const roster = BOT_DEFS.map((d) => `<section class="panel" style="border-top:4px solid ${d.color}">
    <div class="bot-name" style="font-size:16px"><span class="dot" style="background:${d.color}"></span>${esc(d.name)}</div>
    <div class="bot-tag">${esc(d.tagline)}</div>
    <p style="margin:0 0 6px;color:var(--muted)">${esc(d.description)}</p>
    <div style="font-size:12px"><code>${esc(d.versions.v1.label)}</code> <code>${esc(d.versions.v2.label)}</code></div>
  </section>`).join('');
  app.innerHTML = `
  <div class="grid2">
    <section class="panel"><h2>Bot interface</h2>
      <p class="lede">A bot is one deterministic function. It receives only the visible state —
        never the opponent's sealed bid — and returns an integer bid or <code>null</code> to pass.
        A bid is valid only if it is <b>above cost</b> (3 × size), <b>at or below the ceiling</b>,
        and the bot has <b>enough capacity</b>; the lowest valid bid wins, seat A breaks ties.</p>
      <pre>// game/bots.js — add a definition, it joins every screen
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
    //   myCapacity, opponentCapacity, myScore,
    //   opponentScore, history }
    if (state.myCapacity &lt; state.order.size) return null;
    const bid = state.cost + params.markup;
    return bid &lt;= state.order.ceiling ? bid : null;
  },
}</pre>
      <h3>Determinism contract</h3>
      <p class="lede">Bots must not read the clock, <code>Math.random</code>, the DOM, or the network.
        Need randomness? Hash the visible state — see Dice in <code>bots.js</code>, which derives its
        bids from <code>hash53(seed, leg, order, seat)</code>. Same seed + same bots ⇒ byte-identical
        duel log and hash, in the browser and under Node.</p>
      <h3>Engine API (<code>game/engine.js</code>)</h3>
      <pre>runDuel({ seed, botA, botB })      // → full duel log + hash
roundRobin(bots, seeds)            // → standings + duels
compareVersions({ botX, botY,
                  opponents, seeds })
exportLog(log) / importLog(json)   // hash-verified round-trip
validateBid(bid, order, capacity)  // → { valid, reason }</pre>
    </section>
    <section class="panel"><h2>Duel log export / import</h2>
      <p class="lede">Export the current Arena duel as JSON, or paste a log to verify and replay it.
        Import recomputes the log hash — a tampered or corrupted log is rejected.</p>
      <div class="controls" style="margin-bottom:8px">
        <button id="d-export" class="primary">Export Arena duel</button>
        <button id="d-download">Download .json</button>
        <button id="d-import">Import &amp; verify</button>
        <button id="d-replay" disabled>Open in Replay</button>
      </div>
      <textarea id="d-json" spellcheck="false" placeholder="Duel log JSON appears here…"></textarea>
      <div id="d-status" class="status"></div>
      <h3>Rules recap</h3>
      <p class="lede">30 orders (size 1–5, ceiling 8–28) · 24 capacity per leg · cost 3/unit ·
        profit = bid − cost · leg 2 swaps seats on the same orders · higher total wins, equal totals draw.</p>
    </section>
  </div>
  <h3 style="margin-top:16px">Built-in reference bots</h3>
  <div class="roster">${roster}</div>`;
  const area = document.getElementById('d-json');
  const status = document.getElementById('d-status');
  let importedLog = null;
  const setStatus = (msg, ok) => { status.textContent = msg; status.className = `status ${ok ? 'ok' : 'err'}`; };
  document.getElementById('d-export').onclick = () => {
    if (!arena.log) arenaDuel();
    area.value = exportLog(arena.log);
    setStatus(`Exported ${arena.log.botA.name} vs ${arena.log.botB.name}, seed ${arena.log.seed}, log #${arena.log.hash}.`, true);
  };
  document.getElementById('d-download').onclick = () => {
    if (!area.value) document.getElementById('d-export').click();
    const blob = new Blob([area.value], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'botarena-duel.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  document.getElementById('d-import').onclick = () => {
    try {
      importedLog = importLog(area.value);
      document.getElementById('d-replay').disabled = false;
      setStatus(`Verified: ${importedLog.botA.name} ${importedLog.totals.botA} — ${importedLog.totals.botB} ${importedLog.botB.name}, seed ${importedLog.seed}, log #${importedLog.hash}.`, true);
    } catch (err) {
      importedLog = null;
      document.getElementById('d-replay').disabled = true;
      setStatus(`Import rejected: ${err.message}`, false);
    }
  };
  document.getElementById('d-replay').onclick = () => {
    if (!importedLog) return;
    stopReplay();
    replay.log = importedLog;
    replay.seed = importedLog.seed;
    replay.botA = importedLog.botA.id;
    replay.botB = importedLog.botB.id;
    replay.step = 0;
    replay.imported = true;
    location.hash = '#replay';
  };
}

/* ---------------- routing + keyboard + screenshot states ---------------- */

const SCREENS = { arena: renderArena, replay: renderReplay, leaderboard: renderLeaderboard, compare: renderCompare, developer: renderDeveloper };
function currentScreen() {
  const name = location.hash.replace('#', '');
  return SCREENS[name] ? name : 'arena';
}
function route() {
  stopArena(); stopReplay();
  const name = currentScreen();
  document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('active', a.dataset.screen === name));
  SCREENS[name]();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
document.addEventListener('keydown', (e) => {
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? '')) return;
  const screen = currentScreen();
  const state = screen === 'arena' ? arena : screen === 'replay' ? replay : null;
  if (!state) return;
  if (e.key === 'ArrowRight') { (screen === 'arena' ? stopArena : stopReplay)(); state.step = Math.min(59, state.step + 1); route(); }
  if (e.key === 'ArrowLeft') { (screen === 'arena' ? stopArena : stopReplay)(); state.step = Math.max(0, state.step - 1); route(); }
  if (e.key === ' ') {
    e.preventDefault();
    const btn = app.querySelector('[data-act="play"]');
    if (btn) btn.click();
  }
});

// Deterministic screenshot states (also handy for sharing a specific moment):
//   ?shot=arena | replay | leaderboard | compare
if (shot === 'arena') { arena.step = 17; location.hash = '#arena'; }
else if (shot === 'replay') { replay.step = 41; location.hash = '#replay'; }
else if (shot === 'leaderboard') location.hash = '#leaderboard';
else if (shot === 'compare') location.hash = '#compare';
route();
