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

const groups = {cards:["blackjack","hilo"], table:["dice","roulette"], arcade:["crash","mines","slots"]};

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
      <span class="game-arrow" aria-hidden="true">↗</span>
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
}

function closeGame() {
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

function dicePreview(direction, target, bet) {
  // Strict comparison across 00.00–99.99. Pricing uses rounded odds.
  const wins = direction === "over" ? 9999 - target * 100 : target * 100;
  const pricedChance = Math.round(wins / 100) / 100;
  const mult = Math.max(1, Math.floor((0.97 / pricedChance) * 10000) / 10000);
  return { wins, mult, payout: Math.floor(bet * mult) };
}

function diceBanner(round) {
  const {roll, target, direction, multiplier, win} = round.result;
  const relation = roll === target ? "=" : roll > target ? ">" : "<";
  const choice = direction === "over" ? "выше" : "ниже";
  return `<div role="status" class="result-banner ${resultTone(round)}">${roundSummary(round)}
    <div class="rb-sub">${Number(roll).toFixed(2)} ${relation} ${Number(target)} · выбор «${choice}»</div>
    ${win ? shareBtnHtml("Dice", round.payout - round.bet, "×" + Number(multiplier) + " в dice") : ""}</div>`;
}

function renderDice() {
  const cfg = S.data.config;
  const d = S.dice;
  const body = $("#game-body");
  body.innerHTML = `
    <div class="panel dice-panel">
      <div class="dice-stage">
        <div class="dice-glow"></div>
        <div class="dice-face" id="dice-face"><span class="dice-value">—</span><span class="dice-label">результат 0–99,99</span></div>
        <div class="dice-track" id="dice-track">
          <div class="dice-zone" id="dice-zone"></div>
          <div class="dice-threshold" id="dice-threshold"><i></i></div>
          <div class="dice-marker" id="dice-marker" hidden><i></i></div>
          <span class="dice-tick" style="left:0%">0</span>
          <span class="dice-tick" style="left:50%">50</span>
          <span class="dice-tick" style="left:100%">100</span>
        </div>
        <div class="dice-hint" id="dice-hint"></div>
      </div>
      <div id="dice-banner"></div>
      <div class="field mt14"><span>Ставка</span></div>
      ${betRow("dice-bet", d.bet, cfg.minBet, cfg.maxBet)}
    </div>
    <div class="panel">
      <div class="field">
        <label for="dice-target">Порог: <b id="dice-target-label">${d.target}</b></label>
        <input class="slider" id="dice-target" type="range" min="2" max="98" value="${d.target}">
      </div>
      <div class="seg" id="dice-dir">
        <button data-dir="over" class="${d.direction === "over" ? "active" : ""}">Больше порога</button>
        <button data-dir="under" class="${d.direction === "under" ? "active" : ""}">Меньше порога</button>
      </div>
      <div class="stat-grid">
        <div class="stat"><div class="k">Шанс</div><div class="v" id="dice-chance"></div></div>
        <div class="stat"><div class="k">Множитель</div><div class="v" id="dice-mult"></div></div>
        <div class="stat"><div class="k">До лимита</div><div class="v" id="dice-payout"></div></div>
      </div>
      <p class="sheet-note">При равенстве ставка проигрывает. Для расчёта выплаты шанс округляется до целого процента. Действует лимит выплаты.</p>
    </div>
    <md-filled-button class="btn btn-primary btn-lg" id="dice-roll">Бросить</md-filled-button>
    ${rebetBtn("dice")}`;

  const input = $("#dice-bet", body);
  const clampBet = wireBetRow(body, "dice-bet", (v) => {
    d.bet = v;
    update();
  });
  const slider = $("#dice-target", body);
  const update = () => {
    d.bet = Number(input.value) || cfg.minBet;
    d.target = Number(slider.value);
    slider.style.setProperty("--fill", `${((d.target - 2) / 96) * 100}%`);
    $("#dice-target-label", body).textContent = d.target;
    const { wins, mult, payout } = dicePreview(d.direction, d.target, d.bet);
    $("#dice-chance", body).textContent = (wins / 100).toLocaleString("ru-RU") + "%";
    $("#dice-mult", body).textContent = mult.toLocaleString("ru-RU", {maximumFractionDigits:4}) + "×";
    $("#dice-payout", body).textContent = fmt(payout);
    $$("#dice-dir button", body).forEach(b => b.setAttribute("aria-pressed", String(b.dataset.dir === d.direction)));
    const zone = $("#dice-zone", body);
    const threshold = $("#dice-threshold", body);
    const hint = $("#dice-hint", body);
    if (zone) {
      zone.style.left = d.direction === "over" ? `${d.target}%` : "0%";
      zone.style.width = d.direction === "over" ? `${100 - d.target}%` : `${d.target}%`;
    }
    if (threshold) threshold.style.left = `${d.target}%`;
    if (hint) hint.textContent = d.direction === "over" ? `Победа при результате выше ${d.target}` : `Победа при результате ниже ${d.target}`;
  };
  slider.addEventListener("input", update);
  input.addEventListener("input", update);
  $$("#dice-dir button", body).forEach((b) =>
    b.addEventListener("click", () => {
      d.direction = b.dataset.dir;
      $$("#dice-dir button", body).forEach((x) => x.classList.toggle("active", x === b));
      update();
    })
  );
  clampBet();
  update();

  $("#dice-roll", body).addEventListener("click", async () => {
    if (d.busy) return;
    clampBet();
    saveLast("dice", { bet: d.bet, target: d.target, direction: d.direction });
    d.busy = true;
    const button = $("#dice-roll", body);
    button.disabled = true;
    const face = $("#dice-face", body);
    const value = $(".dice-value", face);
    const marker = $("#dice-marker", body);
    face.classList.remove("win", "lose");
    face.classList.add("rolling");
    if (marker) marker.hidden = true;
    if (!reduceMotion()) S.dice.timer = setInterval(() => (value.textContent = (Math.random() * 100).toFixed(2)), 60);
    try {
      const [data] = await Promise.all([
        api("/api/games/dice", { bet: d.bet, target: d.target, direction: d.direction, idem: crypto.randomUUID() }),
        sleep(reduceMotion() ? 0 : 650),
      ]);
      clearInterval(S.dice.timer);
      face.classList.remove("rolling");
      apply(data);
      const round = data.round;
      value.textContent = Number(round.result.roll).toFixed(2);
      face.classList.add(round.result.win ? "win" : "lose");
      if (marker) {
        marker.hidden = false;
        marker.style.left = `${Math.max(0.5, Math.min(99.5, Number(round.result.roll)))}%`;
        marker.classList.toggle("miss", !round.result.win);
      }
      if (S.game !== "dice" || !button.isConnected) return;
      $("#dice-banner", body).innerHTML = diceBanner(round);
    } catch (error) {
      clearInterval(S.dice.timer);
      face.classList.remove("rolling");
      if (marker) marker.hidden = true;
      toast(error.message);
    } finally {
      d.busy = false;
      button.disabled = false;
    }
  });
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

function crashHistoryPills() {
  const rounds = (S.data.rounds || []).filter((r) => r.game === "crash" && r.status === "settled").slice(0, 12);
  return rounds.map((r) => `<span class="crash-pill ${r.result.crashPoint >= 5 ? "hot" : ""}">${Number(r.result.crashPoint).toFixed(2)}x</span>`).join("");
}

function renderCrash() {
  const cfg = S.data.config;
  const body = $("#game-body");
  body.innerHTML = `
    <div class="crash-history" id="crash-history">${crashHistoryPills()}</div>
    <div class="crash-stage" id="crash-stage">
      <canvas class="crash-canvas" id="crash-canvas"></canvas>
      <div class="crash-mult"><div class="m" id="crash-mult">1.00x</div><div class="s" id="crash-status">готов к запуску</div></div>
    </div>
    <div class="panel">
      <div class="field"><span>Ставка</span></div>
      ${betRow("crash-bet", S.crash.bet || 20, cfg.minBet, cfg.maxBet)}
      <md-outlined-text-field class="mt14" id="crash-auto" type="number" step="0.1" min="1.01" max="1000" label="Авто-кэшаут × (пусто — выкл)" style="width:100%"></md-outlined-text-field>
      <md-filled-button class="btn btn-primary btn-lg mt14" id="crash-action">Запустить</md-filled-button>
      ${rebetBtn("crash")}
    </div>
    <div id="crash-banner"></div>`;
  S.crash.bet = S.crash.bet || 20;
  const input = $("#crash-bet", body);
  const clamp = wireBetRow(body, "crash-bet", (v) => (S.crash.bet = v));
  clamp();

  const action = $("#crash-action", body);
  if (!S.crash.alive) {
    const live = activeRound("crash");
    if (live) {
      S.crash.id = live.id;
      S.crash.startAt = live.state.startAt;
      S.crash.alive = true;
    }
  }
  if (S.crash.id && S.crash.alive) startCrashUi();

  action.addEventListener("click", () => {
    if (S.crash.alive) return cashoutCrash();
    return startCrash();
  });
}

function crashMultiplier(elapsed) {
  return Math.round(Math.pow(2, Math.max(0, elapsed) / 2200) * 100) / 100;
}

function drawCrashCurve(elapsed) {
  const canvas = $("#crash-canvas");
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  const w = rect.width;
  const h = rect.height;
  const span = Math.max(4000, elapsed);
  const top = Math.max(2, crashMultiplier(elapsed));
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(143,227,164,.08)";
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 7]);
  for (let i = 1; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(0, (h / 4) * i);
    ctx.lineTo(w, (h / 4) * i);
    ctx.stroke();
  }
  for (let i = 1; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo((w / 6) * i, 0);
    ctx.lineTo((w / 6) * i, h);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  const points = [];
  for (let t = 0; t <= elapsed; t += 32) {
    points.push({ x: (t / span) * w, y: h - (crashMultiplier(t) / top) * h * 0.82 - h * 0.06 });
  }
  const endX = (elapsed / span) * w;
  const endY = h - (crashMultiplier(elapsed) / top) * h * 0.82 - h * 0.06;
  points.push({ x: endX, y: endY });
  const area = ctx.createLinearGradient(0, 0, 0, h);
  area.addColorStop(0, "rgba(143,227,164,.38)");
  area.addColorStop(0.65, "rgba(143,227,164,.10)");
  area.addColorStop(1, "rgba(143,227,164,0)");
  ctx.beginPath();
  ctx.moveTo(0, h);
  points.forEach((p) => ctx.lineTo(p.x, p.y));
  ctx.lineTo(endX, h);
  ctx.closePath();
  ctx.fillStyle = area;
  ctx.fill();
  const stroke = ctx.createLinearGradient(0, 0, endX + 1, 0);
  stroke.addColorStop(0, "rgba(143,227,164,.55)");
  stroke.addColorStop(0.7, "#8fe3a4");
  stroke.addColorStop(1, "#edc76a");
  ctx.beginPath();
  points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2.6;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.shadowColor = "rgba(143,227,164,.55)";
  ctx.shadowBlur = 12;
  ctx.stroke();
  ctx.shadowBlur = 0;
  const prev = points[points.length - 2] || points[0];
  const angle = Math.atan2(endY - prev.y, endX - prev.x || 0.001);
  ctx.save();
  ctx.translate(endX, endY);
  ctx.rotate(angle);
  ctx.fillStyle = "rgba(237,199,106,.85)";
  ctx.beginPath();
  ctx.moveTo(-14, 0);
  ctx.lineTo(-4, 4.5);
  ctx.lineTo(-4, -4.5);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#e9fff0";
  ctx.shadowColor = "#8fe3a4";
  ctx.shadowBlur = 14;
  ctx.beginPath();
  ctx.moveTo(8, 0);
  ctx.lineTo(-5, 4.6);
  ctx.lineTo(-2.5, 0);
  ctx.lineTo(-5, -4.6);
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#0b120e";
  ctx.beginPath();
  ctx.arc(0.6, 0, 1.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function startCrashUi() {
  stopCrash();
  S.crash.alive = true;
  const stage = $("#crash-stage");
  if (!stage) return;
  stage.classList.remove("crashed", "cashed");
  $("#crash-status").textContent = S.crash.autoTarget ? `растёт · авто ×${Number(S.crash.autoTarget).toFixed(2)}` : "растёт";
  const action = $("#crash-action");
  action.textContent = "Забрать";
  action.classList.remove("btn-outline");
  action.classList.add("btn-primary");
  const tick = () => {
    if (!S.crash.alive) return;
    const elapsed = Date.now() - S.crash.startAt;
    const mult = crashMultiplier(elapsed);
    const label = $("#crash-mult");
    if (label) label.textContent = `${mult.toFixed(2)}x`;
    if (action) action.textContent = `Забрать ${fmt(Math.floor(S.crash.bet * mult))}`;
    drawCrashCurve(elapsed);
    S.crash.raf = requestAnimationFrame(tick);
  };
  S.crash.raf = requestAnimationFrame(tick);
  const poll = async () => {
    if (!S.crash.alive || !S.crash.id) return;
    const watchedId = S.crash.id;
    try {
      const status = await api(`/api/games/crash/status?id=${encodeURIComponent(S.crash.id)}`);
      S.crash.pollErrors = 0;
      if (S.crash.id !== watchedId || !S.crash.alive) return;
      if (!status.alive) return crashEnded(status.round?.result?.crashPoint || 0);
    } catch {
      S.crash.pollErrors = (S.crash.pollErrors || 0) + 1;
      if (S.crash.pollErrors > 10 || !S.crash.alive || S.crash.id !== watchedId) return;
      S.crash.poll = setTimeout(poll, 350 * Math.min(5, S.crash.pollErrors));
      return;
    }
    S.crash.poll = setTimeout(poll, 350);
  };
  S.crash.poll = setTimeout(poll, 350);
}

function stopCrash() {
  S.crash.alive = false;
  cancelAnimationFrame(S.crash.raf);
  clearTimeout(S.crash.poll);
  clearTimeout(S.crash.timer);
}

function crashEnded(point) {
  if (!S.crash.alive) return;
  stopCrash();
  const stage = $("#crash-stage");
  if (!stage) return;
  stage.classList.add("crashed");
  $("#crash-mult").textContent = `${Number(point).toFixed(2)}x`;
  $("#crash-status").textContent = "краш";
  const action = $("#crash-action");
  action.textContent = "Запустить";
  action.disabled = false;
  $("#crash-banner").innerHTML = `<div class="result-banner lose"><div class="rb-title">Краш на ${Number(point).toFixed(2)}x</div><div class="rb-sub">Ставка ${fmt(S.crash.bet)} фишек сгорела</div></div>`;
  S.crash.id = null;
  api("/api/state")
    .then((data) => {
      apply(data);
      const hist = $("#crash-history");
      if (hist) hist.innerHTML = crashHistoryPills();
    })
    .catch(() => {});
}

async function startCrash() {
  const bet = Number($("#crash-bet").value);
  if (!bet) return;
  const action = $("#crash-action");
  action.disabled = true;
  try {
    const autoRaw = $("#crash-auto")?.value || "";
    const autoVal = autoRaw ? Number(autoRaw) : 0;
    saveLast("crash", { bet });
    const data = await api("/api/games/crash/start", { bet, idem: crypto.randomUUID(), ...(autoVal ? { autoCashout: autoVal } : {}) });
    S.crash.autoTarget = data.round?.state?.autoTarget || 0;
    apply(data);
    const round = data.round;
    if (round.status === "settled") {
      S.crash.id = null;
      const stage = $("#crash-stage");
      stage.classList.add("crashed");
      $("#crash-mult").textContent = `${Number(round.result.crashPoint).toFixed(2)}x`;
      $("#crash-status").textContent = "мгновенный краш";
      $("#crash-banner").innerHTML = `<div class="result-banner lose"><div class="rb-title">Мгновенный краш</div><div class="rb-sub">В этот раз не повезло</div></div>`;
      action.textContent = "Запустить";
      action.disabled = false;
      const hist = $("#crash-history");
      if (hist) hist.innerHTML = crashHistoryPills();
      return;
    }
    S.crash.id = round.id;
    S.crash.startAt = round.state.startAt;
    S.crash.bet = bet;
    $("#crash-banner").innerHTML = "";
    startCrashUi();
    action.disabled = false;
  } catch (error) {
    toast(error.message);
    action.disabled = false;
  }
}

async function cashoutCrash() {
  if (!S.crash.id || S.crash.busy) return;
  S.crash.busy = true;
  try {
    const data = await api("/api/games/crash/cashout", { id: S.crash.id });
    const round = data.round;
    stopCrash();
    apply(data);
    if (data.busted) {
      S.crash.id = null;
      return crashEnded(round.result.crashPoint);
    }
    const stage = $("#crash-stage");
    if (stage) {
      stage.classList.add("cashed");
      $("#crash-mult").textContent = `${Number(round.result.cashout).toFixed(2)}x`;
      $("#crash-status").textContent = "забрал";
    }
    $("#crash-banner").innerHTML = `<div role="status" class="result-banner ${resultTone(round)}">${roundSummary(round)}<div class="rb-sub">Забрал на ${Number(round.result.cashout).toFixed(2)}x, краш был на ${Number(round.result.crashPoint).toFixed(2)}x</div></div>`;
    const action = $("#crash-action");
    if (action) {
      action.textContent = "Запустить";
      action.disabled = false;
    }
    const hist = $("#crash-history");
    if (hist) hist.innerHTML = crashHistoryPills();
    S.crash.id = null;
  } catch (error) {
    toast(error.message);
    stopCrash();
    const action = $("#crash-action");
    if (action) {
      action.textContent = "Запустить";
      action.disabled = false;
    }
  } finally {
    S.crash.busy = false;
  }
}

function renderMines() {
  if (S.game !== "mines") return;
  const cfg = S.data.config;
  const body = $("#game-body");
  const live = activeRound("mines");
  if (live) S.mines.round = live;
  else if (S.mines.round?.demo !== !!S.data.demoMode ||
    (S.data.activeRounds && S.mines.round?.status === "running")) S.mines.round = null;
  const round = S.mines.round;
  const running = round && round.status === "running";
  body.innerHTML = `
    <div class="panel">
      ${running ? `<strong>Ставка ${fmt(round.bet)} · Мин на поле ${Number(round.state.mines)}</strong>` : `
      <div class="field"><span>Ставка</span></div>
      ${betRow("mines-bet", S.mines.bet, cfg.minBet, cfg.maxBet)}
      <div class="field mt14"><span>Мины</span></div>
      <div class="seg" id="mines-count">
        ${[3, 5, 10, 20].map((m) => `<button data-mines="${m}" class="${S.mines.mines === m ? "active" : ""}" ${S.mines.round && S.mines.round.status === "running" ? "disabled" : ""}>${m}</button>`).join("")}
      </div>
      <md-filled-button class="btn btn-primary btn-lg mt14" id="mines-start">Начать</md-filled-button>
      ${rebetBtn("mines")}`}
    </div>
    <div id="mines-area"></div>`;

  if (!running) wireBetRow(body, "mines-bet", (v) => (S.mines.bet = v));
  $$("#mines-count button", body).forEach((b) =>
    b.addEventListener("click", () => {
      if (running) return;
      S.mines.mines = Number(b.dataset.mines);
      $$("#mines-count button", body).forEach((x) => x.classList.toggle("active", x === b));
    })
  );
  const startBtn = $("#mines-start");
  if (startBtn)
    startBtn.addEventListener("click", async () => {
      if (S.mines.busy) return;
      S.mines.busy = true;
      startBtn.disabled = true;
      try {
        saveLast("mines", { bet: S.mines.bet, mines: S.mines.mines });
        const data = await api("/api/games/mines/start", { bet: S.mines.bet, mines: S.mines.mines, idem: crypto.randomUUID() });
        S.mines.round = data.round;
        apply(data);
        renderMines();
      } catch (error) {
        toast(error.message);
        startBtn.disabled = false;
      } finally {
        S.mines.busy = false;
      }
    });

  renderMinesArea();
}

function renderMinesArea() {
  const area = $("#mines-area");
  if (!area) return;
  const round = S.mines.round;
  if (!round) {
    area.innerHTML = `<div class="empty">Выбери ставку и количество мин, затем открой первую клетку. Чем больше мин — тем выше множитель.</div>`;
    return;
  }
  const running = round.status === "running";
  const state = (running ? round.state : round.result) || {};
  const picks = state.picks || [];
  const ended = !running;
  const result = round.result || {};
  const deck = result.deck || [];
  const hit = result.hit;
  const nextMult = running ? state.nextMultiplier : 0;
  const mult = running ? state.multiplier : result.multiplier || 0;
  const cells = [];
  for (let i = 0; i < 25; i++) {
    let cls = "";
    let content = "";
    const isPick = picks.includes(i);
    if (isPick) {
      cls = "safe";
      content = `<span class="gem">${GEM_SVG}</span>`;
    }
    if (ended) {
      if (i === hit) {
        cls = "bomb";
        content = `<span class="bomb">${BOMB_SVG}</span>`;
      } else if (deck[i]) {
        cls = "bomb dim";
        content = `<span class="bomb">${BOMB_SVG}</span>`;
      } else if (!isPick) {
        cls = "dim";
        content = `<span class="dot-mark"></span>`;
      }
    }
    const label = isPick ? "открыта" : running ? "закрыта" : i === hit ? "подрыв" : deck[i] ? "мина" : "безопасна";
    cells.push(`<button class="mine-cell ${cls}" data-cell="${i}" aria-label="Клетка ${i+1}, ${label}" ${running && !isPick ? "" : "disabled"}>${content}</button>`);
  }
  area.innerHTML = `
    <div class="stat-grid">
      <div class="stat"><div class="k">Множитель</div><div class="v">${Number(mult).toFixed(2)}x</div></div>
      <div class="stat"><div class="k">Следующий</div><div class="v">${running ? Number(nextMult).toFixed(2) + "x" : "—"}</div></div>
      <div class="stat"><div class="k">Открыто</div><div class="v">${picks.length} / ${25 - (state.mines || S.mines.mines)}</div></div>
    </div>
    <div class="mines-grid">${cells.join("")}</div>
    ${running
      ? `<md-filled-button class="btn btn-primary btn-lg" id="mines-cashout" ${picks.length ? "" : "disabled"}>Забрать ${fmt(Math.min(state.maxPayout ?? Infinity, Math.floor(round.bet * mult)))}</md-filled-button>`
      : `<md-outlined-button class="btn btn-outline btn-lg" id="mines-new">Новая игра</md-outlined-button>`}
    <div id="mines-banner"></div>`;

  $$(".mine-cell[data-cell]", area).forEach((cell) =>
    cell.addEventListener("click", () => pickMine(Number(cell.dataset.cell)))
  );
  const cash = $("#mines-cashout");
  if (cash) cash.addEventListener("click", cashoutMines);
  const again = $("#mines-new");
  if (again)
    again.addEventListener("click", () => {
      S.mines.round = null;
      renderMines();
    });

  if (ended) {
    const banner = $("#mines-banner");
    if (result.win) {
      banner.innerHTML = `<div role="status" class="result-banner ${resultTone(round)}">${roundSummary(round)}<div class="rb-sub">Забрал на ${Number(result.multiplier).toFixed(2)}x · открыто ${result.picks.length}</div></div>`;
    } else {
      banner.innerHTML = `<div role="status" class="result-banner lose">${roundSummary(round)}<div class="rb-sub">Мина · открыто ${picks.length}</div></div>`;
    }
  }
}

async function pickMine(cell) {
  if (!S.mines.round || S.mines.round.status !== "running" || S.mines.busy) return;
  S.mines.busy = true;
  try {
    const data = await api("/api/games/mines/pick", { id: S.mines.round.id, cell });
    S.mines.round = data.round;
    apply(data);
    renderMines();
  } catch (error) {
    toast(error.message);
  } finally {
    S.mines.busy = false;
  }
}

async function cashoutMines() {
  if (!S.mines.round || S.mines.busy) return;
  S.mines.busy = true;
  try {
    const data = await api("/api/games/mines/cashout", { id: S.mines.round.id });
    S.mines.round = data.round;
    apply(data);
    renderMines();
  } catch (error) {
    toast(error.message);
  } finally {
    S.mines.busy = false;
  }
}

function renderSlots() {
  const cfg = S.data.config;
  const body = $("#game-body");
  const last = S.slots.last;
  body.innerHTML = `
    <div class="slot-cabinet">
      <div class="slots-machine">
        <div class="reel" id="reel0">${SYMBOLS.cherry}</div>
        <div class="reel" id="reel1">${SYMBOLS.bell}</div>
        <div class="reel" id="reel2">${SYMBOLS.star}</div>
        <div class="slot-payline"><i></i><i></i><i></i></div>
      </div>
      <div class="slot-base"><span>7·7·7</span> CLOVER <span>3 reels</span></div>
    </div>
    <div id="slots-banner">${last ? slotsBanner(last) : ""}</div>
    <div class="panel mt14">
      <div class="field"><span>Ставка</span></div>
      ${betRow("slots-bet", S.slots.bet, cfg.minBet, cfg.maxBet)}
      <md-filled-button class="btn btn-primary btn-lg mt14" id="slots-spin">Крутить</md-filled-button>
    </div>
    <div class="panel">
      <div class="panel-title">Выплаты за линию</div>
      <div class="paytable">
        ${Object.entries(SYMBOLS).map(([k, v]) => `<span class="pay"><b>${v}</b><em>×3 · ${[5, 7, 11, 17, 28, 60][Object.keys(SYMBOLS).indexOf(k)]}x</em></span>`).join("")}
      </div>
      <div class="paytable-note">Два одинаковых символа платят меньше, RTP ≈ 94.8%</div>
    </div>`;
  wireBetRow(body, "slots-bet", (v) => (S.slots.bet = v));
  if (last) highlightReels(last.result.symbols);
  $("#slots-spin", body).addEventListener("click", spinSlots);
}

function bjCardHtml(card) {
  const red = card.suit === "♥" || card.suit === "♦";
  return `<span class="bj-card${red ? " red" : ""}"><b>${escapeHtml(card.rank)}</b><i>${escapeHtml(card.suit)}</i></span>`;
}

function bjBanner(round) {
  if (!round || round.status !== "settled") return "";
  const r = round.result || {};
  const titles = {
    blackjack: "Блэкджек!",
    win: "Выигрыш",
    push: "Ничья — ставка возвращена",
    bust: "Перебор",
    lose: "Проигрыш дилеру",
  };
  const win = (round.payout || 0) > round.bet;
  const title = titles[r.outcome] || "Итог";
  const sub = `ты ${r.playerValue} · дилер ${r.dealerValue}${r.blackjack ? " · блэкджек платит 3:2" : ""}`;
  return `<div role="status" class="result-banner ${resultTone(round)}">${roundSummary(round)}<div class="rb-sub">${escapeHtml(title)}</div><div class="rb-sub">${escapeHtml(sub)}</div>${win ? shareBtnHtml("Blackjack", round.payout - round.bet, sub) : ""}</div>`;
}

function renderBlackjack() {
  const cfg = S.data.config;
  const body = $("#game-body");
  const round = S.bj.round = restoreHand("blackjack", S.bj.round);
  const running = round && round.status === "running";
  const st = running ? round.state || {} : null;
  const res = round && round.status === "settled" ? round.result || {} : null;
  const dealerCards = running
    ? [st.dealerUp, ...Array(Math.max(0, (st.dealerCount || 1) - 1)).fill(null)]
    : res?.dealer || [];
  const dealerValue = running ? "?" : res ? res.dealerValue : "";
  const playerCards = running ? st.player || [] : res?.player || [];
  const playerValue = running ? st.playerValue : res ? res.playerValue : "";
  body.innerHTML = `
    <div class="bj-table">
      <div class="bj-row">
        <span class="bj-label">Дилер ${dealerValue !== "" ? `<b>${dealerValue}</b>` : ""}</span>
        <span class="bj-cards">${dealerCards.map((c) => (c ? bjCardHtml(c) : `<span class="bj-card back"></span>`)).join("") || `<span class="bj-empty">—</span>`}</span>
      </div>
      <div class="bj-row">
        <span class="bj-label">Ты ${playerValue !== "" ? `<b>${playerValue}</b>` : ""}</span>
        <span class="bj-cards">${playerCards.map(bjCardHtml).join("") || `<span class="bj-empty">—</span>`}</span>
      </div>
    </div>
    <div id="bj-banner">${round ? bjBanner(round) : ""}</div>
    <div class="panel mt14">
      <div class="field"><span>Ставка</span></div>
      ${running ? `
        <strong>${fmt(round.bet)} фишек</strong>
        <div class="bj-actions mt14">
          <md-filled-tonal-button class="btn btn-tonal btn-lg" id="bj-hit">Ещё</md-filled-tonal-button>
          <md-outlined-button class="btn btn-outline btn-lg" id="bj-stand">Хватит</md-outlined-button>
          ${playerCards.length === 2 ? `<md-filled-tonal-button class="btn btn-tonal btn-lg" id="bj-double"
            ${S.data.chips < round.bet ? "disabled" : ""}>Удвоить до ${fmt(round.bet * 2)}</md-filled-tonal-button>` : ""}
        </div>
        ${playerCards.length === 2 && S.data.chips < round.bet ? '<p class="sheet-note">Для удвоения не хватает фишек.</p>' : ""}
      ` : `
        ${betRow("bj-bet", S.bj.bet, cfg.minBet, cfg.maxBet)}
        <md-filled-button class="btn btn-primary btn-lg mt14" id="bj-start">Раздать</md-filled-button>
        ${rebetBtn("blackjack")}`}
      <p class="sheet-note">Блэкджек платит 3:2, дилер останавливается на 17. Лимит выплаты — ${fmt(st?.maxPayout ?? cfg.maxWin)} фишек.</p>
    </div>`;
  if (!running) {
    wireBetRow(body, "bj-bet", (v) => (S.bj.bet = v));
    $("#bj-start", body).addEventListener("click", bjStart);
  } else {
    for (const move of ["hit", "double", "stand"]) {
      $("#bj-" + move, body)?.addEventListener("click", () => bjMove(move));
    }
  }
}

async function bjStart() {
  if (S.bj.busy) return;
  S.bj.busy = true;
  saveLast("blackjack", { bet: S.bj.bet });
  try {
    const data = await api("/api/games/blackjack/start", { bet: S.bj.bet, idem: crypto.randomUUID() });
    apply(data);
    S.bj.round = data.round;
    if (S.game === "blackjack") renderBlackjack();
  } catch (error) {
    toast(error.message);
  } finally {
    S.bj.busy = false;
  }
}

async function bjMove(kind) {
  if (S.bj.busy || !S.bj.round || S.bj.round.status !== "running") return;
  S.bj.busy = true;
  try {
    const data = await api(`/api/games/blackjack/${kind}`, { id: S.bj.round.id });
    apply(data);
    S.bj.round = data.round;
    if (S.game === "blackjack") renderBlackjack();
  } catch (error) {
    toast(error.message);
  } finally {
    S.bj.busy = false;
  }
}


function hiloOption(round, dir) {
  const higher = dir === "higher";
  const label = higher ? "Выше" : "Ниже";
  const state = round.state;
  const count = higher ? state.higherCount : state.lowerCount;
  const mult = Number(higher ? state.multHigher : state.multLower);
  if (!mult) return `<button data-dir="${dir}" disabled>${label}<small>Нет карт</small></button>`;
  const odds = count == null ? "" : `<small>${count} из 51 · ${(100 * count / 51).toFixed(2).replace(".", ",")}%</small>`;
  const payout = Math.min(Math.floor(round.bet * mult), state.maxPayout ?? Infinity);
  return `<button data-dir="${dir}">${label} ×${mult.toFixed(2)}${odds}<small>Выплата ${fmt(payout)}</small></button>`;
}

function renderHilo() {
  const cfg = S.data.config;
  const body = $("#game-body");
  const round = S.hilo.round = restoreHand("hilo", S.hilo.round);
  const running = round && round.status === "running";
  const baseCard = running ? round.state?.baseCard : round?.status === "settled" ? round.result?.baseCard : null;
  const secondCard = round && round.status === "settled" ? round.result?.secondCard : null;
  body.innerHTML = `
    <div class="hilo-stage">
      <div class="hilo-side">
        <span class="bj-label">Карта</span>
        ${baseCard ? bjCardHtml(baseCard) : `<span class="bj-card back"></span>`}
      </div>
      <div class="hilo-vs">→</div>
      <div class="hilo-side">
        <span class="bj-label">Следующая</span>
        ${secondCard ? bjCardHtml(secondCard) : `<span class="bj-card back"></span>`}
      </div>
    </div>
    <div id="hilo-banner">${round && round.status === "settled" ? hiloBanner(round) : ""}</div>
    <div class="panel mt14">
      <div class="field"><span>Ставка</span></div>
      ${running ? `<strong>${fmt(round.bet)} фишек</strong>` : betRow("hilo-bet", S.hilo.bet, cfg.minBet, cfg.maxBet)}
      ${running ? `
      <div class="field mt14"><span>Следующая карта</span></div>
      <div class="seg" id="hilo-guess">
        ${hiloOption(round, "lower")}
        ${hiloOption(round, "higher")}
      </div>` : `<md-filled-button class="btn btn-primary btn-lg mt14" id="hilo-start">Раздать карту</md-filled-button> ${rebetBtn("hilo")}`}
      <p class="sheet-note">Туз — младшая карта, король — старшая. Три карты того же достоинства из 51 означают проигрыш.</p>
    </div>`;
  if (!running) wireBetRow(body, "hilo-bet", (v) => (S.hilo.bet = v));
  const startBtn = $("#hilo-start", body);
  if (startBtn) startBtn.addEventListener("click", hiloStart);
  $$("#hilo-guess button", body).forEach((b) => b.addEventListener("click", () => hiloGuess(b.dataset.dir)));
}

function hiloBanner(round) {
  const r = round.result || {};
  if (r.win) {
    return `<div role="status" class="result-banner ${resultTone(round)}">${roundSummary(round)}<div class="rb-sub">${escapeHtml(r.baseCard.rank)} → ${escapeHtml(r.secondCard.rank)} · ×${Number(r.multiplier).toFixed(2)}</div>${shareBtnHtml("Hi-Lo", round.payout - round.bet, `${r.baseCard.rank} → ${r.secondCard.rank} · ×${Number(r.multiplier).toFixed(2)}`)}</div>`;
  }
  return `<div role="status" class="result-banner lose">${roundSummary(round)}<div class="rb-sub">${escapeHtml(r.baseCard.rank)} → ${escapeHtml(r.secondCard.rank)} · ${r.tie ? "Равные карты" : "Мимо"}</div></div>`;
}

async function hiloStart() {
  if (S.hilo.busy) return;
  saveLast("hilo", { bet: S.hilo.bet });
  S.hilo.busy = true;
  try {
    const data = await api("/api/games/hilo/start", { bet: S.hilo.bet, idem: crypto.randomUUID() });
    apply(data);
    S.hilo.round = data.round;
    if (S.game === "hilo") renderHilo();
  } catch (error) {
    toast(error.message);
  } finally {
    S.hilo.busy = false;
  }
}

async function hiloGuess(dir) {
  if (S.hilo.busy || !S.hilo.round || S.hilo.round.status !== "running") return;
  S.hilo.busy = true;
  try {
    const data = await api("/api/games/hilo/guess", { id: S.hilo.round.id, dir });
    apply(data);
    S.hilo.round = data.round;
    if (S.game === "hilo") renderHilo();
  } catch (error) {
    toast(error.message);
  } finally {
    S.hilo.busy = false;
  }
}

function slotsBanner(round) {
  if (round.result.win) {
    return `<div role="status" class="result-banner ${resultTone(round)}">${roundSummary(round)}<div class="rb-sub">${round.result.symbols.map((s) => SYMBOLS[s] || SYMBOLS.star).join(" · ")} · ${round.result.pay}x</div>${shareBtnHtml("Slots", round.payout - round.bet, `${round.result.pay}x на слотах`)}</div>`;
  }
  return `<div class="result-banner lose"><div class="rb-title">Пусто</div><div class="rb-sub">${round.result.symbols.map((s) => SYMBOLS[s] || SYMBOLS.star).join(" · ")}</div></div>`;
}

function highlightReels(symbols) {
  symbols.forEach((sym, i) => {
    const reel = $(`#reel${i}`);
    if (!reel) return;
    reel.innerHTML = SYMBOLS[Object.hasOwn(SYMBOLS, sym) ? sym : "star"];
    const counts = symbols.filter((s) => s === sym).length;
    reel.classList.toggle("hit", counts >= 2);
  });
}

async function spinSlots() {
  if (S.slots.busy) return;
  saveLast("slots", { bet: S.slots.bet });
  S.slots.busy = true;
  const button = $("#slots-spin");
  button.disabled = true;
  const reels = [$("#reel0"), $("#reel1"), $("#reel2")];
  const instant = reduceMotion();
  if (!instant) reels.forEach((r) => r.classList.add("spinning"));
  const keys = Object.keys(SYMBOLS);
  if (!instant) S.slots.timer = setInterval(() => {
    reels.forEach((r) => (r.innerHTML = SYMBOLS[keys[Math.floor(Math.random() * keys.length)]]));
  }, 90);
  try {
    const data = await api("/api/games/slots", { bet: S.slots.bet, idem: crypto.randomUUID() });
    const round = data.round;
    const symbols = round.result.symbols;
    if (!instant) await sleep(500);
    clearInterval(S.slots.timer);
    for (let i = 0; i < 3; i++) {
      reels[i].classList.remove("spinning");
      reels[i].innerHTML = SYMBOLS[Object.hasOwn(SYMBOLS, symbols[i]) ? symbols[i] : "star"];
      if (!instant && i < 2) await sleep(240);
    }
    clearInterval(S.slots.timer);
    S.slots.last = round;
    apply(data);
    if (S.game !== "slots" || !button.isConnected) return;
    $("#slots-banner").innerHTML = slotsBanner(round);
    highlightReels(symbols);
  } catch (error) {
    clearInterval(S.slots.timer);
    reels.forEach((r) => r.classList.remove("spinning"));
    toast(error.message);
  } finally {
    S.slots.busy = false;
    button.disabled = false;
  }
}

const WHEEL_ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 37, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];

const WHEEL_STEP = 360 / WHEEL_ORDER.length;

function wheelPoint(angle, radius) {
  const rad = (angle * Math.PI) / 180;
  return [160 + Math.sin(rad) * radius, 160 - Math.cos(rad) * radius];
}

function pocketSector(a0, a1, r0, r1) {
  const [x0, y0] = wheelPoint(a0, r1);
  const [x1, y1] = wheelPoint(a1, r1);
  const [x2, y2] = wheelPoint(a1, r0);
  const [x3, y3] = wheelPoint(a0, r0);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r1} ${r1} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}L${x2.toFixed(2)} ${y2.toFixed(2)}A${r0} ${r0} 0 0 0 ${x3.toFixed(2)} ${y3.toFixed(2)}Z`;
}

function wheelColor(n) {
  return n === 37 ? "dgreen" : n === 0 ? "green" : RED.has(n) ? "red" : "black";
}

function rouletteLabel(n) {
  return Number(n) === 37 ? "00" : String(Number(n));
}

function rouletteWheelMarkup() {
  const pockets = WHEEL_ORDER.map((n, i) => {
    const a0 = i * WHEEL_STEP - WHEEL_STEP / 2;
    return `<path id="wheel-pocket-${n}" class="wpocket ${wheelColor(n)}" d="${pocketSector(a0, a0 + WHEEL_STEP, 80, 146)}"/>`;
  }).join("");
  const separators = WHEEL_ORDER.map((_, i) => {
    const a = i * WHEEL_STEP - WHEEL_STEP / 2;
    const [x0, y0] = wheelPoint(a, 80);
    const [x1, y1] = wheelPoint(a, 146);
    return `<line class="wsep" x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}"/>`;
  }).join("");
  const numbers = WHEEL_ORDER.map((n, i) => {
    const a = i * WHEEL_STEP;
    const [x, y] = wheelPoint(a, 134);
    return `<text class="wnum" x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" dominant-baseline="central" transform="rotate(${a.toFixed(2)} ${x.toFixed(1)} ${y.toFixed(1)})">${rouletteLabel(n)}</text>`;
  }).join("");
  const deflectors = [0, 45, 90, 135, 180, 225, 270, 315].map((a) => {
    const [x, y] = wheelPoint(a + 4.8, 96);
    return `<circle class="wdeflector" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.4"/>`;
  }).join("");
  const rimTicks = Array.from({ length: 72 }, (_, i) => {
    const a = i * 5;
    const [x0, y0] = wheelPoint(a, 147.5);
    const [x1, y1] = wheelPoint(a, 151.5);
    return `<line class="wrim-tick" x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}"/>`;
  }).join("");
  const screws = Array.from({ length: 12 }, (_, i) => {
    const [x, y] = wheelPoint(i * 30 + 15, 150);
    return `<circle class="wscrew" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.7"/>`;
  }).join("");
  return `<svg id="roulette-wheel" class="roulette-wheel" viewBox="0 0 320 320" role="img" aria-label="Американское колесо рулетки">
    <defs>
      <radialGradient id="wrimGrad" cx="38%" cy="28%" r="78%">
        <stop offset="0" stop-color="#3b5a42"/><stop offset=".55" stop-color="#1d3224"/><stop offset="1" stop-color="#0d1710"/>
      </radialGradient>
      <radialGradient id="wtrackGrad" cx="50%" cy="42%" r="62%">
        <stop offset="0" stop-color="#22362a"/><stop offset="1" stop-color="#080d09"/>
      </radialGradient>
      <linearGradient id="whubGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#e7cf8a"/><stop offset=".45" stop-color="#9b7c39"/><stop offset="1" stop-color="#4d3a14"/>
      </linearGradient>
      <radialGradient id="wcapGrad" cx="35%" cy="30%" r="75%">
        <stop offset="0" stop-color="#fff2c6"/><stop offset=".5" stop-color="#e3bd63"/><stop offset="1" stop-color="#8a6524"/>
      </radialGradient>
      <radialGradient id="wballGrad" cx="34%" cy="30%" r="75%">
        <stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#f4f0e4"/><stop offset="1" stop-color="#bdb5a2"/>
      </radialGradient>
      <filter id="wballShadow" x="-200%" y="-200%" width="400%" height="400%">
        <feDropShadow dx="1" dy="2" stdDeviation="1.6" flood-color="#000" flood-opacity=".65"/>
      </filter>
      <filter id="wglow" x="-60%" y="-60%" width="220%" height="220%">
        <feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>
    </defs>
    <circle class="wrim" cx="160" cy="160" r="153"/>
    <circle class="wrim-inner" cx="160" cy="160" r="148"/>
    <circle class="wtrack-ring" cx="160" cy="160" r="147"/>
    ${rimTicks}
    ${screws}
    <g id="wheel-rotor" class="wheel-rotor">
      <circle cx="160" cy="160" r="146" fill="url(#wtrackGrad)"/>
      ${pockets}
      ${separators}
      ${numbers}
      <circle class="winnertrack" cx="160" cy="160" r="80"/>
      ${deflectors}
      <circle class="whub" cx="160" cy="160" r="76"/>
      <circle class="whub-mid" cx="160" cy="160" r="58"/>
      <g class="wspokes">
        <line x1="160" y1="106" x2="160" y2="132"/><line x1="160" y1="188" x2="160" y2="214"/>
        <line x1="106" y1="160" x2="132" y2="160"/><line x1="188" y1="160" x2="214" y2="160"/>
        <line x1="122" y1="122" x2="137" y2="137"/><line x1="183" y1="183" x2="198" y2="198"/>
        <line x1="198" y1="122" x2="183" y2="137"/><line x1="137" y1="183" x2="122" y2="198"/>
      </g>
      <circle class="wcap" cx="160" cy="160" r="26"/>
      <text class="wcap-mark" x="160" y="166" text-anchor="middle">M</text>
    </g>
    <g id="ball-orbit" class="wball-orbit">
      <g id="wheel-ball" class="wheel-ball">
        <circle class="wball-shadow" cx="160" cy="50" r="7.4"/>
        <circle class="wball" cx="160" cy="50" r="6.6"/>
        <circle class="wball-shine" cx="157.6" cy="47.4" r="1.7"/>
      </g>
    </g>
    <g class="wpointer"><path d="M160 1 L150 21 L170 21 Z"/><circle cx="160" cy="23" r="2.4"/></g>
  </svg>`;
}

function rouletteHistoryMarkup() {
  const rounds = (S.data.rounds || []).filter((r) => r.game === "roulette" && r.status === "settled").slice(0, 12);
  if (!rounds.length) return `<span class="rhist-empty">История ещё пуста</span>`;
  return rounds.map((r) => `<span class="rhist ${wheelColor(Number(r.result.number))}">${rouletteLabel(r.result.number)}</span>`).join("");
}

function syncRouletteWheel() {
  const rotor = $("#wheel-rotor");
  const orbit = $("#ball-orbit");
  const ball = $("#wheel-ball");
  if (rotor) rotor.style.transform = `rotate(${S.roulette.wheelAngle || 0}deg)`;
  if (orbit) orbit.style.transform = `rotate(${S.roulette.ballAngle || 0}deg)`;
  if (ball) ball.setAttribute("transform", "translate(0 0)");
}

function cancelRouletteAnimation() {
  S.roulette.animSeq += 1;
  const wrap = $("#roulette-wheel-wrap");
  if (wrap) wrap.classList.remove("spinning");
}

function animateRoulette(number) {
  const rotor = $("#wheel-rotor");
  const orbit = $("#ball-orbit");
  const ball = $("#wheel-ball");
  const wrap = $("#roulette-wheel-wrap");
  if (!rotor || !orbit || !ball) return Promise.resolve();
  const seq = S.roulette.animSeq;
  const base = S.roulette.wheelAngle || 0;
  const index = Math.max(0, WHEEL_ORDER.indexOf(Number(number)));
  const targetMod = ((-index * WHEEL_STEP) % 360 + 360) % 360;
  const currentMod = ((base % 360) + 360) % 360;
  let align = targetMod - currentMod;
  if (align < 0) align += 360;
  const turns = 4 + Math.floor(Math.random() * 2);
  const endWheel = base + turns * 360 + align;
  const startBall = S.roulette.ballAngle || 0;
  const endBall = startBall - (6 + Math.floor(Math.random() * 2)) * 360;
  const reduced = reduceMotion();
  const duration = reduced ? 900 : 5200;
  const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (cb) => setTimeout(() => cb(performance.now()), 16);
  const start = performance.now();
  if (wrap) wrap.classList.add("spinning");
  return new Promise((resolve) => {
    const frame = (now) => {
      if (seq !== S.roulette.animSeq) return resolve();
      const t = reduced ? 1 : Math.min(1, (now - start) / duration);
      const ew = 1 - Math.pow(1 - t, 5);
      const eb = 1 - Math.pow(1 - t, 4);
      rotor.style.transform = `rotate(${(base + (endWheel - base) * ew).toFixed(2)}deg)`;
      orbit.style.transform = `rotate(${(startBall + (endBall - startBall) * eb).toFixed(2)}deg)`;
      let drop = 0;
      if (t > 0.64) {
        const q = (t - 0.64) / 0.36;
        drop = 20 * Math.min(1, q * q);
      }
      const lift = t < 0.07 ? -20 * (t / 0.07) : -20;
      ball.setAttribute("transform", `translate(0 ${(lift + drop).toFixed(2)})`);
      if (t < 1) return raf(frame);
      S.roulette.wheelAngle = ((endWheel % 360) + 360) % 360;
      S.roulette.ballAngle = 0;
      S.roulette.ballRadius = 116;
      syncRouletteWheel();
      if (wrap) wrap.classList.remove("spinning");
      resolve();
    };
    raf(frame);
  });
}

function rouletteBetWins(type, value, number) {
  switch (type) {
    case "straight": return Number(value) === number;
    case "red": return RED.has(number) && number !== 0;
    case "black": return number >= 1 && number <= 36 && !RED.has(number);
    case "even": return number >= 1 && number <= 36 && number % 2 === 0;
    case "odd": return number >= 1 && number <= 36 && number % 2 === 1;
    case "low": return number >= 1 && number <= 18;
    case "high": return number >= 19 && number <= 36;
    case "dozen": return number >= 1 + 12 * (Number(value) - 1) && number <= 12 * Number(value);
    case "column": return number >= 1 && number <= 36 && ((number - 1) % 3) + 1 === Number(value);
    default: return false;
  }
}

function markRouletteResult(number) {
  $$("#roulette-felt [data-type]").forEach((b) => {
    if (rouletteBetWins(b.dataset.type, Number(b.dataset.value), number)) b.classList.add("win");
  });
  const pocket = $(`#wheel-pocket-${number}`);
  if (pocket) pocket.classList.add("win");
}

function rouletteBets() {
  return S.roulette.bets;
}

function betTotal() {
  return rouletteBets().reduce((sum, b) => sum + b.amount, 0);
}

function addRouletteBet(type, value) {
  if (S.roulette.busy) return;
  const amount = S.roulette.chip;
  const existing = S.roulette.bets.find((b) => b.type === type && Number(b.value || 0) === Number(value || 0));
  if (existing) existing.amount += amount;
  else S.roulette.bets.push({ type, value: value || 0, amount });
  renderRouletteFelt();
}

function renderRoulette() {
  cancelRouletteAnimation();
  const body = $("#game-body");
  body.innerHTML = `
    <div class="roulette-history" id="roulette-history">${rouletteHistoryMarkup()}</div>
    <div class="roulette-stage">
      <div class="roulette-wheel-wrap" id="roulette-wheel-wrap">
        ${rouletteWheelMarkup()}
      </div>
      <div class="wheel-caption" id="roulette-caption">Американское колесо · 38 секторов</div>
    </div>
    <div class="roulette-felt" id="roulette-felt"></div>
    <div class="ro-recent" id="ro-recent"></div>
    <div class="panel roulette-controls">
      <div class="roulette-total-row">
        <div class="bets-total">Ставка: <b id="roulette-total">0</b> фишек</div>
        <div class="roulette-mini">
          <md-outlined-button class="btn btn-sm btn-outline" id="roulette-undo">Отменить</md-outlined-button>
          <md-outlined-button class="btn btn-sm btn-outline" id="roulette-clear">Сброс</md-outlined-button>
          ${rebetBtn("roulette")}
        </div>
      </div>
      <div class="field"><span>Фишка</span></div>
      <div class="quick" id="roulette-chips">
        ${[5, 10, 25, 50, 100].map((v) => `<button class="chipbtn ${S.roulette.chip === v ? "sel" : ""}" data-chip="${v}">${v}</button>`).join("")}
      </div>
      <md-filled-button class="btn btn-primary btn-lg mt14" id="roulette-spin">Крутить колесо</md-filled-button>
    </div>
    <div id="roulette-banner"></div>`;
  syncRouletteWheel();
  $$("#roulette-chips [data-chip]", body).forEach((b) =>
    b.addEventListener("click", () => {
      S.roulette.chip = Number(b.dataset.chip);
      $$("#roulette-chips [data-chip]", body).forEach((x) => x.classList.toggle("sel", x === b));
    })
  );
  $("#roulette-undo", body).addEventListener("click", () => {
    S.roulette.bets.pop();
    renderRouletteFelt();
  });
  $("#roulette-clear", body).addEventListener("click", () => {
    S.roulette.bets = [];
    renderRouletteFelt();
  });
  $("#roulette-spin", body).addEventListener("click", spinRoulette);
  renderRouletteFelt();
}

function stackMark(stacks, type, value) {
  const amount = stacks[`${type}:${value || 0}`];
  return amount ? `<span class="bet-mark">${amount >= 1000 ? (amount / 1000).toFixed(1) + "k" : amount}</span>` : "";
}

function renderRouletteFelt() {
  const felt = $("#roulette-felt");
  if (!felt) return;
  const stacks = {};
  rouletteBets().forEach((b) => {
    const key = `${b.type}:${b.value || 0}`;
    stacks[key] = (stacks[key] || 0) + b.amount;
  });
  const rows = [[], [], []];
  for (let n = 3; n <= 36; n += 3) rows[0].push(n);
  for (let n = 2; n <= 35; n += 3) rows[1].push(n);
  for (let n = 1; n <= 34; n += 3) rows[2].push(n);
  const numberCells = rows.flat().map((n) => {
    const color = RED.has(n) ? "red" : "black";
    return `<button class="rnum ${color}" data-type="straight" data-value="${n}" title="Прямая ставка на ${n}">${n}${stackMark(stacks, "straight", n)}</button>`;
  }).join("");
  const columns = [3, 2, 1].map((c) => `<button class="rcol" data-type="column" data-value="${c}" title="Колонка ${c}">2:1${stackMark(stacks, "column", c)}</button>`).join("");
  const dozens = [1, 2, 3].map((d) => `<button class="rdoz" data-type="dozen" data-value="${d}" title="Дюжина ${d}">${d === 1 ? "1–12" : d === 2 ? "13–24" : "25–36"}${stackMark(stacks, "dozen", d)}</button>`).join("");
  const outside = [
    ["low", "1–18", ""],
    ["even", "Чёт", ""],
    ["red", "Красное", "red"],
    ["black", "Чёрное", "black"],
    ["odd", "Нечет", ""],
    ["high", "19–36", ""],
  ].map(([type, label, cls]) => `<button class="robet ${cls}" data-type="${type}" data-value="0" title="${label}">${label}${stackMark(stacks, type, 0)}</button>`).join("");
  felt.innerHTML = `
    <div class="rtable">
      <div class="rtable-main">
        <div class="rzero-pair">
          <button class="rzero" data-type="straight" data-value="0" title="Прямая ставка на 0">0${stackMark(stacks, "straight", 0)}</button>
          <button class="rzero rzero-double" data-type="straight" data-value="37" title="Прямая ставка на 00">00${stackMark(stacks, "straight", 37)}</button>
        </div>
        <div class="rgrid">${numberCells}</div>
        <div class="rcols">${columns}</div>
      </div>
      <div class="rdozens">${dozens}</div>
      <div class="routside">${outside}</div>
    </div>`;
  $$("[data-type]", felt).forEach((b) =>
    b.addEventListener("click", () => addRouletteBet(b.dataset.type, Number(b.dataset.value)))
  );
  const total = $("#roulette-total");
  if (total) total.textContent = fmt(betTotal());
}

async function spinRoulette() {
  if (S.roulette.busy) return;
  if (!S.roulette.bets.length) return toast("Поставь хотя бы одну фишку");
  if (betTotal() > S.data.chips) return toast("Недостаточно фишек");
  S.roulette.busy = true;
  saveLast("roulette", { bets: S.roulette.bets.map((b) => ({ ...b })) });
  const button = $("#roulette-spin");
  const felt = $("#roulette-felt");
  const banner = $("#roulette-banner");
  const caption = $("#roulette-caption");
  if (button) {
    button.disabled = true;
    button.textContent = "Крутится…";
  }
  if (banner) banner.innerHTML = "";
  $$(".wpocket.win").forEach((p) => p.classList.remove("win"));
  if (felt) felt.classList.add("locked");
  if (caption) caption.textContent = "Шарик в игре…";
  const bets = S.roulette.bets.map((b) => ({ ...b }));
  try {
    const data = await api("/api/games/roulette", { bets, idem: crypto.randomUUID() });
    const round = data.round;
    const number = Number(round.result.number);
    apply(data);
    await animateRoulette(number);
    S.roulette.bets = [];
    if (felt) felt.classList.remove("locked");
    renderRouletteFelt();
    markRouletteResult(number);
    const history = $("#roulette-history");
    if (history) history.innerHTML = rouletteHistoryMarkup();
    const color = number === 37 || number === 0 ? "зелёное" : RED.has(number) ? "красное" : "чёрное";
    const numberLabel = rouletteLabel(number);
    if (caption) caption.textContent = `Выпало ${numberLabel} · ${color}`;
    if (banner) {
      const net = round.payout - round.bet;
      const label = numberLabel + " · " + color;
      banner.innerHTML = '<div role="status" class="result-banner ' + resultTone(round) + '">' +
        roundSummary(round) + '<div class="rb-sub">' + label + '</div>' +
        (net > 0 ? shareBtnHtml("Roulette", net, label) : "") + '</div>';
    }
  } catch (error) {
    if (felt) felt.classList.remove("locked");
    toast(error.message);
  } finally {
    S.roulette.busy = false;
    if (button) {
      button.disabled = false;
      button.textContent = "Крутить колесо";
    }
  }
}
