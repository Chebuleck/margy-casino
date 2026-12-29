// games-ladder.js — «Переход Clover» and «Башня»: one step further or take the money.

const LADDER_GAMES = ["road", "tower"];
const ladder = { bet: 20, level: { road: "easy", tower: "easy" }, round: {}, busy: false };

const ladderPays = (table, level, step) => {
  const [safe, total] = table.levels[level].safe;
  return Math.floor((table.rtp * total ** step * 100) / safe ** step + 1e-7) / 100;
};

const CAR_COLORS = ["#ff5d73", "#5fb2ff", "#ffc053", "#b16bff", "#72e9b5"];
const carSvg = (lane) => `<svg class="road-car" viewBox="0 0 30 54" aria-hidden="true">
  <rect x="3" y="2" width="24" height="50" rx="9" fill="${CAR_COLORS[lane % CAR_COLORS.length]}"/>
  <rect x="7" y="12" width="16" height="11" rx="3" fill="#10202c"/><rect x="7" y="34" width="16" height="8" rx="3" fill="#10202c"/>
  <circle cx="9" cy="48" r="2.4" fill="#fff6c8"/><circle cx="21" cy="48" r="2.4" fill="#fff6c8"/></svg>`;

function roadStage(table, level, round) {
  const data = round?.status === "running" ? round.state : round?.result;
  const done = data?.picks?.length || 0;
  const hit = round?.status === "settled" && data?.win === false ? data.hit : -1;
  const at = hit >= 0 ? hit + 1 : done;
  const lanes = Array.from({ length: table.steps }, (_, i) => {
    const passed = i < done && i !== hit;
    return `<div class="road-lane${passed ? " passed" : ""}${i === hit ? " hit" : ""}" data-lane="${i}">
      ${i === hit ? carSvg(i) : ""}<b>×${ladderPays(table, level, i + 1)}</b></div>`;
  }).join("");
  return `<div class="road" data-at="${at}"><div class="road-kerb"></div>${lanes}<div class="road-kerb end"></div>
    <div class="road-hero${hit >= 0 ? " down" : ""}">${mascot(hit >= 0 ? "sad" : round?.status === "settled" && data?.win ? "happy" : "calm")}</div></div>`;
}

function towerStage(table, level, round) {
  const running = round?.status === "running";
  const data = (running ? round.state : round?.result) || {};
  const picks = data.picks || [];
  const tiles = table.levels[level].safe[1];
  const rows = [];
  for (let floor = table.steps - 1; floor >= 0; floor--) {
    const open = running && floor === picks.length;
    const cells = Array.from({ length: tiles }, (_, i) => {
      const picked = picks[floor] === i;
      const trap = !running && data.traps?.[floor] === i;
      const cls = trap ? (picked ? "trap" : "trap dim") : picked ? "safe" : "";
      const art = trap ? BOMB_SVG : picked ? GEM_SVG : "";
      return `<button type="button" class="tower-tile ${cls}" ${open ? `data-tile="${i}"` : "disabled"} aria-label="Этаж ${floor + 1}, плитка ${i + 1}">${art}</button>`;
    }).join("");
    rows.push(`<div class="tower-row${open ? " open" : ""}" style="--tiles:${tiles}"><b>×${ladderPays(table, level, floor + 1)}</b>${cells}</div>`);
  }
  return `<div class="tower">${rows.join("")}</div>`;
}

// Keep the mascot (or the floor being played) in view.
function ladderFocus(root, animate) {
  const road = $(".road", root);
  if (!road) return;
  const at = Number(road.dataset.at);
  const spot = at === 0 ? $(".road-kerb", road) : $(`[data-lane="${at - 1}"]`, road) || $(".road-kerb.end", road);
  const hero = $(".road-hero", road);
  if (!animate) hero.style.transition = "none";
  hero.style.left = `${spot.offsetLeft + spot.offsetWidth / 2}px`;
  road.scrollTo({ left: spot.offsetLeft - road.clientWidth / 2 + spot.offsetWidth / 2, behavior: animate && !reduceMotion() ? "smooth" : "auto" });
  if (!animate) { void hero.offsetWidth; hero.style.transition = ""; }
}

function renderLadder(moved) {
  const game = S.game;
  if (!LADDER_GAMES.includes(game)) return;
  const cfg = S.data.config;
  const table = cfg.games[game];
  const body = $("#game-body");
  const live = activeRound(game);
  let round = ladder.round[game];
  if (live) round = live;
  else if (round?.demo !== !!S.data.demoMode || (S.data.activeRounds && round?.status === "running")) round = null;
  ladder.round[game] = round;
  const running = round?.status === "running";
  const level = (running ? round.state.level : round?.result?.level) || ladder.level[game];
  const picks = (running ? round.state.picks : round?.result?.picks) || [];
  const take = running ? Math.min(round.state.maxPayout ?? Infinity, Math.floor(round.bet * round.state.multiplier)) : 0;
  const scrolled = $(".road", body)?.scrollLeft;
  const from = $(".road-hero", body)?.style.left;
  body.innerHTML = `
    <div class="ladder" data-game="${game}">${(game === "road" ? roadStage : towerStage)(table, level, round)}</div>
    <div id="ladder-banner">${round && !running ? ladderBanner(game, round) : ""}</div>
    <div class="panel mt14">
      ${running ? `
        <strong>Ставка ${fmt(round.bet)} · ${escapeHtml(table.levels[level].name)}</strong>
        ${game === "road" ? "" : `<p class="sheet-note">Выбери плитку на подсвеченном этаже.</p>`}` : `
        <div class="field"><span>Сложность</span></div>
        <div class="seg" id="ladder-level">${Object.entries(table.levels).map(([id, l]) =>
          `<button type="button" data-level="${id}" class="${ladder.level[game] === id ? "active" : ""}">${escapeHtml(l.name)}</button>`).join("")}</div>`}
      <p class="sheet-note">Лимит выплаты — ${fmt(cfg.maxWin)} фишек.</p>
    </div>
    <div class="game-dock">
      ${running ? `
        <div class="dock-actions">
          <md-filled-tonal-button class="btn btn-tonal btn-lg" id="ladder-cashout" ${picks.length ? "" : "disabled"}>Забрать ${picks.length ? fmt(take) : ""}</md-filled-tonal-button>
          ${game === "road" ? `<md-filled-button class="btn btn-primary btn-lg" id="ladder-step">Шаг вперёд</md-filled-button>` : ""}
        </div>` : `
        ${betRow("ladder-bet", ladder.bet, cfg.minBet, cfg.maxBet)}
        <md-filled-button class="btn btn-primary btn-lg dock-go" id="ladder-start">${round ? "Ещё раз" : "Начать"}</md-filled-button>`}
    </div>`;
  const road = $(".road", body);
  if (road) {
    if (moved && from) {
      road.scrollLeft = scrolled || 0;
      const hero = $(".road-hero", road);
      hero.style.left = from;
      void hero.offsetWidth;
      hero.classList.add("hop");
    }
    ladderFocus(body, !!(moved && from));
  }
  if (!running) {
    wireBetRow(body, "ladder-bet", (v) => (ladder.bet = v));
    $$("#ladder-level button", body).forEach((b) => b.addEventListener("click", () => {
      ladder.level[game] = b.dataset.level;
      ladder.round[game] = null;
      renderLadder();
    }));
    $("#ladder-start", body).addEventListener("click", () => ladderCall(game, "start", { bet: ladder.bet, level: ladder.level[game], idem: crypto.randomUUID() }));
    return;
  }
  $("#ladder-step", body)?.addEventListener("click", () => ladderCall(game, "step", { id: round.id, step: picks.length }));
  $$("[data-tile]", body).forEach((b) => b.addEventListener("click", () => ladderCall(game, "step", { id: round.id, step: picks.length, tile: Number(b.dataset.tile) })));
  $("#ladder-cashout", body).addEventListener("click", () => ladderCall(game, "cashout", { id: round.id }));
}

function ladderBanner(game, round) {
  const r = round.result || {};
  const sub = r.win ? `×${Number(r.multiplier).toFixed(2)} · ${game === "road" ? "полос" : "этажей"}: ${r.picks.length}` : game === "road" ? "Clover сбила машина" : "Ловушка";
  const title = game === "road" ? "Переход Clover" : "Башня";
  return `<div role="status" class="result-banner ${resultTone(round)}">${roundSummary(round)}<div class="rb-sub">${sub}</div>${shareBtnHtml(title, round.payout - round.bet, sub)}</div>`;
}

async function ladderCall(game, action, payload) {
  if (ladder.busy) return;
  ladder.busy = true;
  try {
    if (action === "start") saveLast(game, { bet: ladder.bet, level: ladder.level[game] });
    const data = await api(`/api/games/${game}/${action}`, payload);
    ladder.round[game] = data.round;
    apply(data);
    if (action === "step") {
      const lost = data.round.status === "settled" && !data.round.result.win;
      if (!lost) { sfx("click"); buzz(25); }
    }
    if (S.game === game) renderLadder(action === "step");
  } catch (error) {
    toast(error.message);
    // the reply may have been lost after the server moved on
    await refreshStateOnly();
    if (S.game === game) renderLadder();
  } finally {
    ladder.busy = false;
  }
}
