const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const fmt = (n) => Number(n || 0).toLocaleString("ru-RU");
const num = (v) => Math.max(0, Math.floor(Number(v) || 0));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const GAMES = [
  { id: "crash", name: "Crash", sub: "Успей забрать до краша", tag: "до 1000x", icon: "i-crash", wide: true },
  { id: "dice", name: "Dice", sub: "Порог и множитель", tag: "шанс до 98%", icon: "i-dice" },
  { id: "mines", name: "Mines", sub: "Открывай клетки", tag: "5×5", icon: "i-bomb" },
  { id: "slots", name: "Slots", sub: "Три барабана", tag: "RTP 94.8%", icon: "i-slots" },
  { id: "roulette", name: "Roulette", sub: "Европейская, 0–36", tag: "шанс 48.6%", icon: "i-roulette" },
];

const SYMBOLS = { cherry: "🍒", lemon: "🍋", bell: "🔔", star: "⭐", diamond: "💎", seven: "7️⃣" };
const SLOT_WEIGHTS = { cherry: 30, lemon: 24, bell: 18, star: 12, diamond: 8, seven: 4 };
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

const S = {
  data: null,
  tab: "games",
  game: null,
  dice: { bet: 20, target: 50, direction: "over", busy: false },
  crash: { id: null, startAt: 0, alive: false, timer: 0, poll: 0, raf: 0, point: 0, busy: false },
  mines: { bet: 20, mines: 3, round: null, busy: false },
  slots: { bet: 20, busy: false },
  roulette: { chip: 10, bets: [], busy: false },
};

class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function api(path, body, method = "GET") {
  const response = await fetch(path, {
    method: body === undefined ? method : "POST",
    credentials: "same-origin",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (response.status === 401) {
    showLogin();
    throw new ApiError("Нужен вход", 401);
  }
  if (!response.ok) throw new ApiError((data && data.error) || "Ошибка запроса", response.status);
  return data;
}

function toast(text) {
  const box = $("#toast");
  box.textContent = text;
  box.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => box.classList.remove("show"), 2600);
}

function showLogin() {
  $("#login").hidden = false;
  $("#app").hidden = true;
  $("#game").hidden = true;
}

function showApp() {
  $("#login").hidden = true;
  $("#app").hidden = false;
}

function apply(data) {
  if (!data || !data.ok) return;
  S.data = data;
  renderBalances();
  renderGameGrid();
  renderDaily();
  if (S.tab === "wallet") renderWallet();
  if (S.tab === "history") renderHistory();
  if (S.tab === "fair") renderFair();
}

function renderBalances() {
  if (!S.data) return;
  const chips = fmt(S.data.chips);
  const coins = fmt(S.data.coins);
  $("#chips-value").textContent = chips;
  $("#coins-value").textContent = coins;
  $("#hero-chips").textContent = chips;
  $("#hero-coins").textContent = coins;
  $("#game-chips").textContent = chips;
}

function renderGameGrid() {
  const grid = $("#game-grid");
  if (!grid) return;
  grid.innerHTML = GAMES.map(
    (g) => `
    <button class="game-card ${g.wide ? "wide" : ""}" data-game="${g.id}">
      <span class="gicon"><svg><use href="#${g.icon}"/></svg></span>
      <span class="gname">${g.name}</span>
      <span class="gsub">${g.sub}</span>
      <span class="gtag">${g.tag}</span>
    </button>`
  ).join("");
  $$("[data-game]", grid).forEach((b) => b.addEventListener("click", () => openGame(b.dataset.game)));
}

function renderDaily() {
  if (!S.data) return;
  const day = S.data.day;
  const pct = day.limit ? Math.min(100, (day.wagered / day.limit) * 100) : 0;
  $("#daily-card").innerHTML = `
    <div style="display:flex;justify-content:space-between"><span>Дневной лимит ставок</span><b>${fmt(day.wagered)} / ${fmt(day.limit)}</b></div>
    <div class="bar"><i style="width:${pct}%"></i></div>
    <div>Осталось ${fmt(Math.max(0, day.limit - day.wagered))} фишек на сегодня</div>`;
}

function setTab(tab) {
  S.tab = tab;
  $$(".navbtn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  $$(".tab").forEach((s) => (s.hidden = s.id !== `tab-${tab}`));
  if (tab === "wallet") renderWallet();
  if (tab === "history") renderHistory();
  if (tab === "fair") renderFair();
}

function openGame(id) {
  const meta = GAMES.find((g) => g.id === id);
  if (!meta) return;
  S.game = id;
  $("#game-title").textContent = meta.name;
  $("#game").hidden = false;
  $("#game-body").scrollTop = 0;
  renderGame();
}

function closeGame() {
  stopCrash();
  $("#game").hidden = true;
  S.game = null;
}

function renderGame() {
  if (S.game === "dice") renderDice();
  else if (S.game === "crash") renderCrash();
  else if (S.game === "mines") renderMines();
  else if (S.game === "slots") renderSlots();
  else if (S.game === "roulette") renderRoulette();
}

function betRow(id, value, min, max, step = 10) {
  return `
    <div class="bet-row">
      <button class="stepper" data-step="-1"><svg><use href="#i-minus"/></svg></button>
      <input class="bet-input" id="${id}" type="number" inputmode="numeric" value="${value}" min="${min}" max="${max}">
      <button class="stepper" data-step="1"><svg><use href="#i-plus"/></svg></button>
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

function renderDice() {
  const cfg = S.data.config;
  const d = S.dice;
  const body = $("#game-body");
  body.innerHTML = `
    <div class="panel">
      <div class="dice-display"><div class="dice-face" id="dice-face">—</div></div>
      <div id="dice-banner"></div>
      <div class="field mt14"><span>Ставка</span></div>
      ${betRow("dice-bet", d.bet, cfg.minBet, cfg.maxBet)}
    </div>
    <div class="panel">
      <div class="field">
        <span>Порог: <b id="dice-target-label">${d.target}</b></span>
        <input class="slider" id="dice-target" type="range" min="2" max="98" value="${d.target}">
      </div>
      <div class="seg" id="dice-dir">
        <button data-dir="over" class="${d.direction === "over" ? "active" : ""}">Больше порога</button>
        <button data-dir="under" class="${d.direction === "under" ? "active" : ""}">Меньше порога</button>
      </div>
      <div class="stat-grid">
        <div class="stat"><div class="k">Шанс</div><div class="v" id="dice-chance"></div></div>
        <div class="stat"><div class="k">Множитель</div><div class="v" id="dice-mult"></div></div>
        <div class="stat"><div class="k">Выплата</div><div class="v" id="dice-payout"></div></div>
      </div>
    </div>
    <button class="btn btn-primary btn-lg" id="dice-roll">Бросить</button>`;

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
    const chance = d.direction === "over" ? Math.round((99.99 - d.target)) / 100 : Math.round(d.target) / 100;
    const mult = Math.max(1, Math.floor((0.97 / chance) * 10000) / 10000);
    $("#dice-chance", body).textContent = `${Math.round(chance * 100)}%`;
    $("#dice-mult", body).textContent = `${mult.toFixed(2)}x`;
    $("#dice-payout", body).textContent = fmt(Math.floor(d.bet * mult));
  };
  slider.addEventListener("input", update);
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
    d.busy = true;
    const button = $("#dice-roll", body);
    button.disabled = true;
    const face = $("#dice-face", body);
    face.classList.add("rolling");
    const tick = setInterval(() => (face.textContent = (Math.random() * 100).toFixed(2)), 60);
    try {
      const [data] = await Promise.all([
        api("/api/games/dice", { bet: d.bet, target: d.target, direction: d.direction, idem: crypto.randomUUID() }),
        sleep(650),
      ]);
      clearInterval(tick);
      face.classList.remove("rolling");
      apply(data);
      const round = data.round;
      face.textContent = Number(round.result.roll).toFixed(2);
      const banner = $("#dice-banner", body);
      if (round.result.win) {
        banner.innerHTML = `<div class="result-banner win"><div class="rb-title">+${fmt(round.payout)}</div><div class="rb-sub">${round.result.roll} ${d.direction === "over" ? ">" : "<"} ${d.target} · ${round.result.multiplier.toFixed(2)}x</div></div>`;
      } else {
        banner.innerHTML = `<div class="result-banner lose"><div class="rb-title">Мимо</div><div class="rb-sub">${round.result.roll} ${d.direction === "over" ? ">" : "<"} ${d.target}</div></div>`;
      }
    } catch (error) {
      clearInterval(tick);
      face.classList.remove("rolling");
      toast(error.message);
    } finally {
      d.busy = false;
      button.disabled = false;
    }
  });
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
      <button class="btn btn-primary btn-lg" id="crash-action">Запустить</button>
    </div>
    <div id="crash-banner"></div>`;
  S.crash.bet = S.crash.bet || 20;
  const input = $("#crash-bet", body);
  const clamp = wireBetRow(body, "crash-bet", (v) => (S.crash.bet = v));
  clamp();

  const action = $("#crash-action", body);
  if (!S.crash.alive) {
    const live = (S.data.rounds || []).find((r) => r.game === "crash" && r.status === "running");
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
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "rgba(143,227,164,.35)");
  grad.addColorStop(1, "rgba(143,227,164,0)");
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let t = 0; t <= elapsed; t += 40) {
    const x = (t / span) * w;
    const y = h - (crashMultiplier(t) / top) * h * 0.82 - h * 0.06;
    ctx.lineTo(x, y);
  }
  const endX = (elapsed / span) * w;
  const endY = h - (crashMultiplier(elapsed) / top) * h * 0.82 - h * 0.06;
  ctx.lineTo(endX, h);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.beginPath();
  for (let t = 0; t <= elapsed; t += 40) {
    const x = (t / span) * w;
    const y = h - (crashMultiplier(t) / top) * h * 0.82 - h * 0.06;
    if (t === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.lineTo(endX, endY);
  ctx.strokeStyle = "#8fe3a4";
  ctx.lineWidth = 2.5;
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(endX, endY, 4, 0, Math.PI * 2);
  ctx.fillStyle = "#8fe3a4";
  ctx.fill();
}

function startCrashUi() {
  stopCrash();
  S.crash.alive = true;
  const stage = $("#crash-stage");
  if (!stage) return;
  stage.classList.remove("crashed", "cashed");
  $("#crash-status").textContent = "растёт";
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
    try {
      const status = await api(`/api/games/crash/status?id=${encodeURIComponent(S.crash.id)}`);
      if (!status.alive) return crashEnded(status.round?.result?.crashPoint || 0);
    } catch {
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
    const data = await api("/api/games/crash/start", { bet, idem: crypto.randomUUID() });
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
    $("#crash-banner").innerHTML = `<div class="result-banner win"><div class="rb-title">+${fmt(round.payout)}</div><div class="rb-sub">Забрал на ${Number(round.result.cashout).toFixed(2)}x, краш был на ${Number(round.result.crashPoint).toFixed(2)}x</div></div>`;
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
  const cfg = S.data.config;
  const body = $("#game-body");
  if (!S.mines.round) {
    const live = (S.data.rounds || []).find((r) => r.game === "mines" && r.status === "running");
    if (live) S.mines.round = live;
  }
  const round = S.mines.round;
  const running = round && round.status === "running";
  const state = running ? round.state : null;
  body.innerHTML = `
    <div class="panel">
      <div class="field"><span>Ставка</span></div>
      ${betRow("mines-bet", S.mines.bet, cfg.minBet, cfg.maxBet)}
      <div class="field mt14"><span>Мины</span></div>
      <div class="seg" id="mines-count">
        ${[1, 3, 5, 10].map((m) => `<button data-mines="${m}" class="${S.mines.mines === m ? "active" : ""}">${m}</button>`).join("")}
      </div>
      ${running ? "" : `<button class="btn btn-primary btn-lg mt14" id="mines-start">Начать</button>`}
    </div>
    <div id="mines-area"></div>`;

  wireBetRow(body, "mines-bet", (v) => (S.mines.bet = v));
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
  const state = round.state || {};
  const picks = (state.picks || []).concat(running ? [] : []);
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
      content = "💎";
    }
    if (ended) {
      if (i === hit) {
        cls = "bomb";
        content = "💥";
      } else if (deck[i]) {
        cls = "bomb dim";
        content = "💣";
      } else if (!isPick) {
        cls = "dim";
      }
    }
    cells.push(`<button class="mine-cell ${cls}" data-cell="${i}" ${running ? "" : "disabled"}>${content}</button>`);
  }
  area.innerHTML = `
    <div class="stat-grid">
      <div class="stat"><div class="k">Множитель</div><div class="v">${Number(mult).toFixed(2)}x</div></div>
      <div class="stat"><div class="k">Следующий</div><div class="v">${running ? Number(nextMult).toFixed(2) + "x" : "—"}</div></div>
      <div class="stat"><div class="k">Открыто</div><div class="v">${picks.length} / ${25 - (state.mines || S.mines.mines)}</div></div>
    </div>
    <div class="mines-grid">${cells.join("")}</div>
    ${running
      ? `<button class="btn btn-primary btn-lg" id="mines-cashout" ${picks.length ? "" : "disabled"}>Забрать ${fmt(Math.floor(round.bet * mult))}</button>`
      : `<button class="btn btn-outline btn-lg" id="mines-new">Новая игра</button>`}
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
      banner.innerHTML = `<div class="result-banner win"><div class="rb-title">+${fmt(round.payout)}</div><div class="rb-sub">Забрал на ${Number(result.multiplier).toFixed(2)}x · открыто ${result.picks.length}</div></div>`;
    } else {
      banner.innerHTML = `<div class="result-banner lose"><div class="rb-title">Мина</div><div class="rb-sub">Ставка ${fmt(round.bet)} фишек сгорела</div></div>`;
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
    <div class="slots-machine">
      <div class="reel" id="reel0">🍒</div>
      <div class="reel" id="reel1">🔔</div>
      <div class="reel" id="reel2">⭐</div>
    </div>
    <div id="slots-banner">${last ? slotsBanner(last) : ""}</div>
    <div class="panel mt14">
      <div class="field"><span>Ставка</span></div>
      ${betRow("slots-bet", S.slots.bet, cfg.minBet, cfg.maxBet)}
      <button class="btn btn-primary btn-lg mt14" id="slots-spin">Крутить</button>
    </div>
    <div class="panel">
      <div class="panel-title">Выплаты за линию</div>
      <div class="paytable">
        ${Object.entries(SYMBOLS).map(([k, v]) => `<span>${v} ×3 — ${[5, 7, 11, 17, 28, 60][Object.keys(SYMBOLS).indexOf(k)]}x</span>`).join("")}
      </div>
    </div>`;
  wireBetRow(body, "slots-bet", (v) => (S.slots.bet = v));
  if (last) highlightReels(last.result.symbols);
  $("#slots-spin", body).addEventListener("click", spinSlots);
}

function slotsBanner(round) {
  if (round.result.win) {
    return `<div class="result-banner win"><div class="rb-title">+${fmt(round.payout)}</div><div class="rb-sub">${round.result.symbols.map((s) => SYMBOLS[s]).join(" · ")} · ${round.result.pay}x</div></div>`;
  }
  return `<div class="result-banner lose"><div class="rb-title">Пусто</div><div class="rb-sub">${round.result.symbols.map((s) => SYMBOLS[s]).join(" · ")}</div></div>`;
}

function highlightReels(symbols) {
  symbols.forEach((sym, i) => {
    const reel = $(`#reel${i}`);
    if (!reel) return;
    reel.textContent = SYMBOLS[sym];
    const counts = symbols.filter((s) => s === sym).length;
    reel.classList.toggle("hit", counts >= 2);
  });
}

async function spinSlots() {
  if (S.slots.busy) return;
  S.slots.busy = true;
  const button = $("#slots-spin");
  button.disabled = true;
  const reels = [$("#reel0"), $("#reel1"), $("#reel2")];
  reels.forEach((r) => r.classList.add("spinning"));
  const keys = Object.keys(SYMBOLS);
  const timer = setInterval(() => {
    reels.forEach((r) => (r.textContent = SYMBOLS[keys[Math.floor(Math.random() * keys.length)]]));
  }, 90);
  try {
    const data = await api("/api/games/slots", { bet: S.slots.bet, idem: crypto.randomUUID() });
    const round = data.round;
    const symbols = round.result.symbols;
    await sleep(500);
    for (let i = 0; i < 3; i++) {
      reels[i].classList.remove("spinning");
      reels[i].textContent = SYMBOLS[symbols[i]];
      await sleep(240);
    }
    clearInterval(timer);
    S.slots.last = round;
    apply(data);
    $("#slots-banner").innerHTML = slotsBanner(round);
    highlightReels(symbols);
  } catch (error) {
    clearInterval(timer);
    reels.forEach((r) => r.classList.remove("spinning"));
    toast(error.message);
  } finally {
    S.slots.busy = false;
    button.disabled = false;
  }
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
  const cfg = S.data.config;
  const body = $("#game-body");
  body.innerHTML = `
    <div class="roulette-head">
      <div class="bets-total">Ставка: <b id="roulette-total">0</b> фишек</div>
      <div style="display:flex;gap:6px">
        <button class="btn btn-sm btn-outline" id="roulette-undo">Отменить</button>
        <button class="btn btn-sm btn-outline" id="roulette-clear">Сброс</button>
      </div>
    </div>
    <div id="roulette-felt"></div>
    <div class="panel">
      <div class="field"><span>Фишка</span></div>
      <div class="quick" id="roulette-chips">
        ${[5, 10, 25, 50, 100].map((v) => `<button class="chipbtn ${S.roulette.chip === v ? "sel" : ""}" data-chip="${v}">${v}</button>`).join("")}
      </div>
      <button class="btn btn-primary btn-lg mt14" id="roulette-spin">Крутить</button>
    </div>
    <div id="roulette-banner"></div>`;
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

function renderRouletteFelt() {
  const felt = $("#roulette-felt");
  if (!felt) return;
  const stacks = {};
  rouletteBets().forEach((b) => {
    const key = `${b.type}:${b.value || 0}`;
    stacks[key] = (stacks[key] || 0) + b.amount;
  });
  const cells = [`<button class="rnum zero ${stacks["straight:0"] ? "hit" : ""}" data-type="straight" data-value="0">0 ${stacks["straight:0"] ? `<span class="stack">${stacks["straight:0"]}</span>` : ""}</button>`];
  for (let n = 1; n <= 36; n++) {
    const color = RED.has(n) ? "red" : "black";
    const stack = stacks[`straight:${n}`];
    cells.push(`<button class="rnum ${color}" data-type="straight" data-value="${n}">${n}${stack ? `<span class="stack">${stack}</span>` : ""}</button>`);
  }
  const outside = [
    ["red", "Красное", "red"],
    ["black", "Чёрное", ""],
    ["even", "Чёт", ""],
    ["odd", "Нечет", ""],
    ["low", "1–18", ""],
    ["high", "19–36", ""],
    ["dozen", "1-я дюжина", "", 1],
    ["dozen", "2-я дюжина", "", 2],
    ["dozen", "3-я дюжина", "", 3],
    ["column", "1-я колонка", "", 1],
    ["column", "2-я колонка", "", 2],
    ["column", "3-я колонка", "", 3],
  ];
  felt.innerHTML = `
    <div class="roulette-grid">${cells.join("")}</div>
    <div class="outside">
      ${outside
        .map(([type, label, cls, value]) => {
          const key = `${type}:${value || 0}`;
          return `<button class="obet ${cls}" data-type="${type}" data-value="${value || 0}">${label}${stacks[key] ? `<span class="stack">${stacks[key]}</span>` : ""}</button>`;
        })
        .join("")}
    </div>
    <div id="roulette-result"></div>`;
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
  const button = $("#roulette-spin");
  button.disabled = true;
  const bets = S.roulette.bets.map((b) => ({ ...b }));
  try {
    const data = await api("/api/games/roulette", { bets, idem: crypto.randomUUID() });
    const round = data.round;
    const number = round.result.number;
    apply(data);
    $$(".rnum", $("#roulette-felt")).forEach((c) => {
      if (Number(c.dataset.value) === number) c.classList.add("hit");
    });
    const banner = $("#roulette-banner");
    const color = number === 0 ? "зелёное" : RED.has(number) ? "красное" : "чёрное";
    if (round.result.win) {
      banner.innerHTML = `<div class="result-banner win"><div class="rb-title">${number} · ${color}</div><div class="rb-sub">Выплата ${fmt(round.payout)} фишек</div></div>`;
    } else {
      banner.innerHTML = `<div class="result-banner lose"><div class="rb-title">${number} · ${color}</div><div class="rb-sub">Ставка ${fmt(round.bet)} фишек</div></div>`;
    }
    S.roulette.bets = [];
    renderRouletteFelt();
  } catch (error) {
    toast(error.message);
  } finally {
    S.roulette.busy = false;
    button.disabled = false;
  }
}

function renderWallet() {
  if (!S.data) return;
  const d = S.data;
  $("#wallet-coins").textContent = fmt(d.coins);
  $("#wallet-chips").textContent = fmt(d.chips);
  const queued = (d.withdrawals || []).filter((w) => w.status === "queued" || w.status === "processing");
  const box = $("#queue-box");
  if (queued.length) {
    const first = queued[0];
    box.hidden = false;
    box.innerHTML = `<div>В очереди на вывод: <b>${fmt(queued.reduce((s, w) => s + w.coins, 0))} M</b></div>
      <div style="margin-top:4px">Позиция: <b>#${d.queuePosition || 1}</b> · выплата автоматически, когда пополнится банк казино.</div>
      <button class="btn btn-sm btn-outline mt8" data-cancel="${first.id}">Отменить последнюю заявку</button>`;
    $$("[data-cancel]", box).forEach((b) =>
      b.addEventListener("click", async () => {
        try {
          const data = await api("/api/wallet/cancel", { id: b.dataset.cancel });
          apply(data);
          toast("Заявка отменена, фишки вернулись");
        } catch (error) {
          toast(error.message);
        }
      })
    );
  } else {
    box.hidden = true;
  }
  const day = d.day;
  const pct = day.limit ? Math.min(100, (day.wagered / day.limit) * 100) : 0;
  $("#limit-card").innerHTML = `
    <div class="row"><span>Оборот за сегодня</span><b>${fmt(day.wagered)} / ${fmt(day.limit)}</b></div>
    <div class="bar"><i style="width:${pct}%"></i></div>
    <div class="row"><span>Выигрыш</span><b>${fmt(day.won)}</b></div>
    <div class="row"><span>Проигрыш</span><b>${fmt(day.lost)}</b></div>
    <div class="row" style="margin-top:6px"><span>Максимальный выигрыш за раунд</span><b>${fmt(d.config.maxWin)}</b></div>`;
  $("#mock-tools").hidden = !d.config.mock;
}

function openSheet(title, html) {
  $("#sheet-title").textContent = title;
  $("#sheet-body").innerHTML = html;
  $("#sheet").hidden = false;
  $$("[data-close]", $("#sheet")).forEach((b) =>
    b.addEventListener("click", () => ($("#sheet").hidden = true))
  );
}

function closeSheet() {
  $("#sheet").hidden = true;
}

function depositSheet() {
  const cfg = S.data.config;
  openSheet(
    "Пополнить фишки",
    `
    <p class="fine" style="margin-top:0">1 коин Margy ID = 1 фишка. Коины списываются с твоего кошелька и попадают в банк казино.</p>
    <div class="quick" id="deposit-presets">
      ${[100, 500, 1000, 2000].map((v) => `<button class="chipbtn" data-amount="${v}">${v}</button>`).join("")}
    </div>
    <label class="field mt14"><span>Сумма, M</span><input class="input" id="deposit-amount" type="number" inputmode="numeric" min="${cfg.minDeposit}" value="${cfg.minDeposit}"></label>
    <button class="btn btn-primary" id="deposit-go">Пополнить</button>
    <p class="sheet-note">Минимум ${cfg.minDeposit} M. Фишки можно вывести обратно с комиссией ${(cfg.withdrawFeeBps / 100).toFixed(0)}%.</p>`
  );
  $$("#deposit-presets [data-amount]").forEach((b) =>
    b.addEventListener("click", () => ($("#deposit-amount").value = b.dataset.amount))
  );
  $("#deposit-go").addEventListener("click", async () => {
    const amount = num($("#deposit-amount").value);
    if (amount < cfg.minDeposit) return toast(`Минимум ${cfg.minDeposit} M`);
    const button = $("#deposit-go");
    button.disabled = true;
    try {
      const data = await api("/api/wallet/deposit", { amount, idem: crypto.randomUUID() });
      apply(data);
      closeSheet();
      toast(`Зачислено ${fmt(amount)} фишек`);
    } catch (error) {
      toast(error.message);
      button.disabled = false;
    }
  });
}

function withdrawSheet() {
  const cfg = S.data.config;
  openSheet(
    "Вывести в коины",
    `
    <p class="fine" style="margin-top:0">Фишки сгорают, коины зачисляются в кошелёк Margy ID. Комиссия ${(cfg.withdrawFeeBps / 100).toFixed(0)}%.</p>
    <label class="field"><span>Сколько фишек</span><input class="input" id="withdraw-amount" type="number" inputmode="numeric" min="${cfg.minWithdraw}" value="${Math.max(cfg.minWithdraw, Math.min(S.data.chips, 500))}"></label>
    <div class="amount-preview"><span>Комиссия</span><b id="withdraw-fee">0</b></div>
    <div class="amount-preview"><span>Получишь</span><b id="withdraw-net">0</b></div>
    <button class="btn btn-primary" id="withdraw-go">Вывести</button>
    <p class="sheet-note">Если в банке казино не хватает коинов, заявка встанет в очередь и выплатится автоматически. Фишки блокируются до выплаты.</p>`
  );
  const input = $("#withdraw-amount");
  const update = () => {
    const amount = num(input.value);
    const fee = Math.floor((amount * cfg.withdrawFeeBps) / 10000);
    $("#withdraw-fee").textContent = `${fmt(fee)} M`;
    $("#withdraw-net").textContent = `${fmt(amount - fee)} M`;
  };
  input.addEventListener("input", update);
  update();
  $("#withdraw-go").addEventListener("click", async () => {
    const amount = num(input.value);
    if (amount < cfg.minWithdraw) return toast(`Минимум ${cfg.minWithdraw} фишек`);
    if (amount > S.data.chips) return toast("Недостаточно фишек");
    const button = $("#withdraw-go");
    button.disabled = true;
    try {
      const data = await api("/api/wallet/withdraw", { amount, idem: crypto.randomUUID() });
      apply(data);
      closeSheet();
      const wd = (data.withdrawals || [])[0];
      toast(wd && wd.status === "queued" ? `Заявка в очереди, позиция #${data.queuePosition || 1}` : `Выведено ${fmt(wd ? wd.coins : amount)} M`);
    } catch (error) {
      toast(error.message);
      button.disabled = false;
    }
  });
}

function renderHistory() {
  if (!S.data) return;
  const rounds = S.data.rounds || [];
  const list = $("#history-list");
  if (!rounds.length) {
    list.innerHTML = `<div class="empty">Пока нет ставок. Начни с любого стола.</div>`;
  } else {
    list.innerHTML = rounds
      .map((r) => {
        const meta = GAMES.find((g) => g.id === r.game) || { name: r.game, icon: "i-dice" };
        const win = r.payout > 0;
        const sub = [timeText(r.createdAt), r.multiplier ? `${Number(r.multiplier).toFixed(2)}x` : "", r.status === "running" ? "в игре" : ""]
          .filter(Boolean)
          .join(" · ");
        return `<div class="list-item">
          <span class="li-icon"><svg><use href="#${meta.icon}"/></svg></span>
          <div class="li-main"><div class="li-title">${meta.name} · ${fmt(r.bet)} фишек</div><div class="li-sub">${sub}</div></div>
          <div class="li-amount ${win ? "win" : "lose"}">${win ? "+" + fmt(r.payout) : "−" + fmt(r.bet)}</div>
        </div>`;
      })
      .join("");
  }
  const withdrawals = S.data.withdrawals || [];
  const wlist = $("#withdraw-list");
  if (!withdrawals.length) {
    wlist.innerHTML = `<div class="empty">Выводов ещё не было.</div>`;
  } else {
    wlist.innerHTML = withdrawals
      .map((w) => {
        const status = { paid: "выплачено", queued: "в очереди", processing: "обрабатывается", cancelled: "отменено", failed: "ошибка" }[w.status] || w.status;
        return `<div class="list-item">
          <span class="li-icon"><svg><use href="#i-wallet"/></svg></span>
          <div class="li-main"><div class="li-title">${fmt(w.chips)} фишек → ${fmt(w.coins)} M</div><div class="li-sub">${timeText(w.createdAt)} · комиссия ${fmt(w.fee)}</div></div>
          <span class="pill ${w.status}">${status}</span>
        </div>`;
      })
      .join("");
  }
}

function renderFair() {
  if (!S.data) return;
  const user = S.data.user;
  $("#client-seed").value = user.clientSeed || "";
  $("#profile-name").textContent = user.nickname || "Игрок";
  $("#profile-handle").textContent = user.handle ? `@${user.handle}` : "";
  const avatar = $("#profile-avatar");
  const avatarUrl = /^https?:\/\//.test(user.avatar || "") ? escapeAttr(user.avatar) : "";
  avatar.innerHTML = avatarUrl ? `<img src="${avatarUrl}" alt="">` : `<svg><use href="#i-user"/></svg>`;
  const last = (S.data.rounds || []).find((r) => r.status === "settled" && r.serverSeed);
  const box = $("#fair-last");
  if (!last) {
    box.innerHTML = `<div class="fair-title">Последний расчёт</div><p class="fine">Сыграй раунд, чтобы увидеть серверный seed и хеш.</p>`;
  } else {
    box.innerHTML = `
      <div class="fair-title">Последний расчёт · ${gameName(last.game)}</div>
      <div class="seed-line"><span>Хеш серверного seed</span><code>${shortHex(last.serverSeedHash)}</code></div>
      <div class="seed-line"><span>Серверный seed</span><code>${shortHex(last.serverSeed)}</code></div>
      <div class="seed-line"><span>Клиентский seed</span><code>${escapeHtml(last.clientSeed)}</code></div>
      <div class="seed-line"><span>Nonce</span><code>${last.nonce}</code></div>`;
  }
  $("#save-seed").onclick = async () => {
    const seed = $("#client-seed").value.trim();
    if (!seed) return toast("Введи seed");
    try {
      const data = await api("/api/seed", { seed });
      apply(data);
      toast("Клиентский seed сохранён");
    } catch (error) {
      toast(error.message);
    }
  };
  $("#verify-last").onclick = async () => {
    const target = (S.data.rounds || []).find((r) => r.status === "settled" && r.serverSeed);
    if (!target) return toast("Нет рассчитанных раундов");
    const out = $("#verify-out");
    out.textContent = "Считаю…";
    try {
      out.textContent = await verifyRound(target);
    } catch (error) {
      out.textContent = `Ошибка проверки: ${error.message}`;
    }
  };
  $("#self-exclude").onclick = async () => {
    if (!confirm("Заблокировать игру на 24 часа?")) return;
    try {
      const data = await api("/api/self-exclude", { days: 1 });
      apply(data);
      toast("Самоисключение включено на 24 часа");
    } catch (error) {
      toast(error.message);
    }
  };
  $("#logout").onclick = async () => {
    try {
      await api("/api/logout", {});
    } catch {}
    location.reload();
  };
}

function gameName(id) {
  return (GAMES.find((g) => g.id === id) || { name: id }).name;
}

function timeText(sec) {
  if (!sec) return "";
  return new Date(sec * 1000).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
}

function shortHex(value) {
  if (!value) return "—";
  return value.length > 24 ? `${value.slice(0, 10)}…${value.slice(-8)}` : value;
}

function escapeAttr(value) {
  return String(value).replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function escapeHtml(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function hex(bytes) {
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return hex(digest);
}

async function hmac(key, message) {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(message));
  return hex(signature);
}

async function floats(serverSeed, clientSeed, nonce, count) {
  const out = [];
  let block = 0;
  while (out.length < count) {
    const digest = await hmac(serverSeed, `${clientSeed}:${nonce}:${block}`);
    for (let i = 0; i + 8 <= digest.length && out.length < count; i += 8) {
      out.push(parseInt(digest.slice(i, i + 8), 16) / 4294967296);
    }
    block++;
  }
  return out;
}

function clientCrashPoint(f) {
  if (f >= 0.999999) return 1000;
  const raw = 0.97 / (1 - f);
  const capped = Math.min(1000, Math.floor(raw * 100) / 100);
  return Math.max(1, capped);
}

function clientSlotSymbol(f) {
  let pick = f * 96;
  for (const [name, weight] of Object.entries(SLOT_WEIGHTS)) {
    pick -= weight;
    if (pick < 0) return name;
  }
  return "seven";
}

function clientMinesDeck(stream, mines) {
  const cells = Array.from({ length: 25 }, (_, i) => i);
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(stream[i % stream.length] * (i + 1));
    const tmp = cells[i];
    cells[i] = cells[j];
    cells[j] = tmp;
  }
  const mineCells = new Set(cells.slice(0, mines));
  return Array.from({ length: 25 }, (_, i) => mineCells.has(i));
}

async function verifyRound(round) {
  const lines = [];
  const hash = await sha256(round.serverSeed);
  lines.push(`hash: ${hash === round.serverSeedHash ? "совпал ✓" : "не совпал ✗"}`);
  const stream = await floats(round.serverSeed, round.clientSeed, round.nonce, 25);
  if (round.game === "dice") {
    const roll = Math.floor(stream[0] * 10000) / 100;
    lines.push(`бросок: ${roll.toFixed(2)} · в раунде ${Number(round.result.roll).toFixed(2)} ${Math.abs(roll - round.result.roll) < 0.0001 ? "✓" : "✗"}`);
  } else if (round.game === "crash") {
    const point = clientCrashPoint(stream[0]);
    lines.push(`краш: ${point.toFixed(2)}x · в раунде ${Number(round.result.crashPoint).toFixed(2)}x ${Math.abs(point - round.result.crashPoint) < 0.0001 ? "✓" : "✗"}`);
  } else if (round.game === "roulette") {
    const number = Math.min(36, Math.floor(stream[0] * 37));
    lines.push(`число: ${number} · в раунде ${round.result.number} ${number === round.result.number ? "✓" : "✗"}`);
  } else if (round.game === "slots") {
    const symbols = [clientSlotSymbol(stream[0]), clientSlotSymbol(stream[1]), clientSlotSymbol(stream[2])];
    const same = symbols.every((s, i) => s === round.result.symbols[i]);
    lines.push(`барабаны: ${symbols.map((s) => SYMBOLS[s]).join(" ")} ${same ? "✓" : "✗"}`);
  } else if (round.game === "mines") {
    const deck = clientMinesDeck(stream, round.result.mines);
    const serverDeck = round.result.deck || [];
    const same = deck.every((v, i) => v === serverDeck[i]);
    lines.push(`мины: ${deck.filter(Boolean).map((v, i) => v ? i : null).filter((v) => v !== null).join(", ")} ${same ? "✓" : "✗"}`);
  }
  return lines.join("\n");
}

async function init() {
  try {
    const health = await fetch("/api/health").then((r) => r.json());
    $("#mock-box").hidden = !health.mock;
  } catch {}
  try {
    const data = await api("/api/state");
    apply(data);
    showApp();
    setTab("games");
  } catch (error) {
    if (error.status !== 401) toast(error.message);
  }
}

$("#mock-login").addEventListener("click", async () => {
  const name = ($("#mock-name").value || "tester").trim().slice(0, 24);
  location.href = `/api/mock/login?user=${encodeURIComponent(name)}`;
});

$$(".navbtn").forEach((b) => b.addEventListener("click", () => setTab(b.dataset.tab)));
$("#game-back").addEventListener("click", closeGame);
$("#hero-deposit").addEventListener("click", () => {
  setTab("wallet");
  depositSheet();
});
$("#open-deposit").addEventListener("click", depositSheet);
$("#open-withdraw").addEventListener("click", withdrawSheet);
$("#chips-pill").addEventListener("click", () => setTab("wallet"));
$("#coins-pill").addEventListener("click", () => setTab("wallet"));
$("#faucet").addEventListener("click", async () => {
  try {
    const data = await api("/api/wallet/faucet", {});
    apply(data);
    toast("Начислено 5000 демо-коинов");
  } catch (error) {
    toast(error.message);
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (!$("#sheet").hidden) closeSheet();
    else if (S.game) closeGame();
  }
});

init();
