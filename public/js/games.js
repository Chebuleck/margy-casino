// games.js — game screens and their render/action logic.

function rebetBtn(game) {
  return loadLast(game) ? `<md-outlined-button class="btn btn-outline btn-sm" data-rebet="${game}" type="button">Повторить ставку</md-outlined-button>` : "";
}

function reduceMotion() {
  return document.documentElement.dataset.motion === "off" ||
    (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
}

function roundSummary(round) {
  const net = Number(round.payout || 0) - Number(round.bet);
  const label = net === 0 ? "Возврат ставки" : (net > 0 ? "+" : "−") + fmt(Math.abs(net));
  return '<div class="rb-title">' + label + '</div><div class="rb-sub">Ставка ' +
    fmt(round.bet) + ' · Выплата ' + fmt(round.payout) + '</div>';
}

function resultTone(round) {
  return round.payout > round.bet ? "win" : round.payout < round.bet ? "lose" : "neutral";
}

function shareBtnHtml(title, net, sub) {
  if (!(net > 0)) return "";
  const amount = "+" + fmt(net);
  return `<md-filled-tonal-button class="btn btn-tonal btn-sm share-btn" data-share="1" data-title="${escapeAttr(title)}" data-amount="${escapeAttr(amount)}" data-sub="${escapeAttr(sub)}" type="button">Поделиться</md-filled-tonal-button>`;
}

function applyRebet(game) {
  const last = loadLast(game);
  if (!last) return;
  if (game === "dice") Object.assign(S.dice, { bet: last.bet, target: last.target, direction: last.direction });
  else if (game === "slots") S.slots.bet = last.bet;
  else if (game === "hilo") S.hilo.bet = last.bet;
  else if (game === "blackjack") S.bj.bet = last.bet;
  else if (game === "mines") Object.assign(S.mines, { bet: last.bet, mines: last.mines });
  else if (game === "roulette") S.roulette.bets = JSON.parse(JSON.stringify(last.bets || []));
  else if (game === "crash") S.crash.bet = last.bet;
  else if (LADDER_GAMES.includes(game)) { ladder.bet = last.bet; ladder.level[game] = last.level; }
  renderGame();
  toast("Ставка повторена — жми кнопку игры");
}

function renderRouletteRecent() {
  const box = $("#ro-recent");
  if (!box || !S.data) return;
  const nowSec = Math.floor(Date.now() / 1000);
  const rows = (Array.isArray(S.data.recentRounds) ? S.data.recentRounds : []).filter(
    (r) => r.game === "roulette" && !r.demo && nowSec - r.createdAt <= 300
  ).slice(0, 6);
  box.innerHTML = rows.length
    ? `<div class="ro-recent-title">Недавние ставки игроков</div>` + rows.map((r) => `<span class="ro-recent-chip">${escapeHtml(r.nickname || r.handle || "?")} · ${fmt(r.bet)} → <b>${fmt(r.payout)}</b>${r.demo ? " · демо" : ""}</span>`).join("")
    : "";
}

function scheduleFeeRefresh() {
  clearTimeout(S.feeTimer);
  const at = S.data && S.data.config ? S.data.config.withdrawFeeRefreshAt : 0;
  if (!at) return;
  if (at * 1000 <= Date.now()) {
    S.feeStale = (S.feeStale || 0) + 1;
    if (S.feeStale > 3) return;
  } else {
    S.feeStale = 0;
  }
  const ms = Math.max(1500, at * 1000 - Date.now() + 1500);
  S.feeTimer = setTimeout(async () => {
    try {
      if (!S.data) return;
      apply(await api("/api/state"));
    } catch {}
  }, ms);
}

const groups = {cards:["blackjack","hilo","suit","duel"], table:["dice","roulette","upgrade","wheel"], arcade:["road","tower","scratch","crash","mines","slots","cases","pickaxe","plinko"]};

function filterCatalog(key) {
  const ids = groups[key];
  for (const card of $$("#game-grid [data-game]")) {
    card.hidden = !!ids && !ids.includes(card.dataset.game);
    card.classList.toggle("wide", card.dataset.game === "crash" && !ids);
  }
  for (const control of $$("#catalog-filters button")) {
    control.setAttribute("aria-pressed", String(control.dataset.filter === key));
  }
  $("#game-grid").dataset.filter = key;
}

function renderGameGrid() {
  const grid = $("#game-grid");
  // The catalog is static. Retain the focused card across balance updates.
  if (!grid || grid.dataset.ready) return;
  grid.innerHTML = GAMES.map(
    (g) => `
    <button class="game-card ${g.wide ? "wide" : ""}" data-game="${g.id}">
      <img class="game-art" src="/art/${g.id}.svg" alt="" width="200" height="146">
      <span class="gname">${g.name}</span>
      <span class="gsub">${g.sub}</span>
    </button>`
  ).join("");
  $$("[data-game]", grid).forEach((b) => b.addEventListener("click", () => openGame(b.dataset.game)));
  $$("#catalog-filters button").forEach(b => b.addEventListener("click", () => filterCatalog(b.dataset.filter)));
  grid.dataset.ready = "1";
  if (!grid.classList.contains("entered")) {
    setTimeout(() => grid.classList.add("entered"), 1000);
  }
}

function openGame(id) {
  const meta = GAMES.find((g) => g.id === id);
  if (!meta) return;
  openGame.trigger = document.activeElement;
  S.game = id;
  $("#game-title").textContent = meta.name;
  $("#game").dataset.kind = id;
  $("#game").style.setProperty("--cover", "url(/art/" + id + ".svg)");
  $("#game").hidden = false;
  $("#app").inert = true;
  $("#game-back").focus({preventScroll:true});
  $("#game-body").scrollTop = 0;
  renderGame();
  noteGameOpened(id);
  if (typeof juiceOpen === "function") juiceOpen();
}

function closeGame() {
  if (typeof juiceClose === "function" && !$("#game").hidden) juiceClose();
  cancelRouletteAnimation();
  stopCrash();
  clearInterval(S.dice.timer);
  clearInterval(S.slots.timer);
  $("#game").hidden = true;
  S.game = null;
  $("#app").inert = false;
  openGame.trigger?.focus({preventScroll:true});
}

function renderGame() {
  if (S.game === "dice") renderDice();
  else if (S.game === "crash") renderCrash();
  else if (S.game === "mines") renderMines();
  else if (S.game === "slots") renderSlots();
  else if (S.game === "roulette") renderRoulette();
  else if (S.game === "blackjack") renderBlackjack();
  else if (S.game === "hilo") renderHilo();
  else if (LADDER_GAMES.includes(S.game)) renderLadder();
  else if (MODERN_GAMES.includes(S.game)) renderModern();
}

function betRow(id, value, min, max, step = 10) {
  return `
    <div class="bet-row">
      <md-icon-button class="stepper" aria-label="Уменьшить ставку" data-step="-1"><svg><use href="#i-minus"/></svg></md-icon-button>
      <input class="bet-input" aria-label="Ставка в фишках" id="${id}" type="number" inputmode="numeric" value="${value}" min="${min}" max="${max}">
      <md-icon-button class="stepper" aria-label="Увеличить ставку" data-step="1"><svg><use href="#i-plus"/></svg></md-icon-button>
    </div>
    <div class="quick">
      ${[10, 25, 50, 100].map((v) => `<button class="chipbtn" data-bet="${v}">${v}</button>`).join("")}
      <button class="chipbtn" data-bet="max">макс</button>
    </div>`;
}

function wireBetRow(scope, inputId, onChange) {
  const input = $(`#${inputId}`, scope);
  const min = Number(input.min) || 1;
  const max = Number(input.max) || 100;
  const clamp = () => {
    const v = Math.min(max, Math.max(min, Math.floor(Number(input.value) || min)));
    input.value = v;
    onChange(v);
  };
  $$(".stepper", scope).forEach((b) =>
    b.addEventListener("click", () => {
      input.value = Math.min(max, Math.max(min, Number(input.value) + Number(b.dataset.step) * 10));
      clamp();
    })
  );
  $$("[data-bet]", scope).forEach((b) =>
    b.addEventListener("click", () => {
      input.value = b.dataset.bet === "max" ? max : b.dataset.bet;
      clamp();
    })
  );
  input.addEventListener("change", clamp);
  return clamp;
}

function activeRound(game) {
  return (S.data.activeRounds ?? S.data.rounds ?? []).find(r =>
    r.game === game && r.status === "running" && !!r.demo === !!S.data.demoMode);
}

function restoreHand(game, previous) {
  const live = activeRound(game);
  if (live && (game === "hilo" ? live.state?.baseCard : live.state?.player?.length)) return live;
  if (!previous || previous.demo !== !!S.data.demoMode) return null;
  if (previous.status === "running" && S.data.activeRounds) {
    return S.data.rounds?.find(r => r.id === previous.id && r.status === "settled") ?? null;
  }
  return previous;
}
