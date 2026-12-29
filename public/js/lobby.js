// lobby.js — quick access row, favourites, game rules and weekly statistics.

const QUICK_MAX = 6;

function loadIds(key) {
  try {
    const ids = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(ids) ? ids.filter((id) => GAMES.some((g) => g.id === id)) : [];
  } catch {
    return [];
  }
}

// Kept in memory too, so it works for the session when storage is unavailable.
const lobby = { fav: loadIds("clover_fav"), recent: loadIds("clover_recent") };

function saveIds(key, ids) {
  try { localStorage.setItem(key, JSON.stringify(ids)); } catch {}
}

function renderResume() {
  const button = $("#resume-game");
  if (!button) return;
  const game = GAMES.find((g) => g.id === lobby.recent[0]);
  button.hidden = !game;
  if (!game) return;
  button.dataset.game = game.id;
  $("img", button).src = `/art/${game.id}.svg`;
  $("b", button).textContent = game.name;
}

function renderQuickRow() {
  renderResume();
  const row = $("#quick-row");
  if (!row) return;
  const ids = lobby.fav;
  row.hidden = !ids.length;
  $(".quick-title", row).textContent = "Избранное";
  $(".quick-list", row).innerHTML = ids
    .map((id) => {
      const game = GAMES.find((g) => g.id === id);
      const star = lobby.fav.includes(id) ? '<svg class="quick-star" aria-label="в избранном"><use href="#i-star"/></svg>' : "";
      return `<button type="button" class="quick-item" data-quick="${id}"><img src="/art/${id}.svg" alt="" width="64" height="46"><span>${game.name}</span>${star}</button>`;
    })
    .join("");
  $$("[data-quick]", row).forEach((b) => b.addEventListener("click", () => openGame(b.dataset.quick)));
}

function syncFavButton() {
  const on = lobby.fav.includes(S.game);
  const button = $("#game-fav");
  button.classList.toggle("on", on);
  button.setAttribute("aria-pressed", String(on));
  button.setAttribute("aria-label", on ? "Убрать из избранного" : "В избранное");
}

function noteGameOpened(id) {
  lobby.recent = [id, ...lobby.recent.filter((other) => other !== id)].slice(0, QUICK_MAX + 1);
  saveIds("clover_recent", lobby.recent);
  syncFavButton();
  renderQuickRow();
}

function toggleFavourite() {
  if (!S.game) return;
  const on = lobby.fav.includes(S.game);
  lobby.fav = on ? lobby.fav.filter((id) => id !== S.game) : [...lobby.fav, S.game];
  saveIds("clover_fav", lobby.fav);
  syncFavButton();
  renderQuickRow();
  toast(on ? "Убрано из избранного" : "Закреплено на главной");
}

// ---- How to play. Numbers follow src/games.js and the server game tables. ----

const percent = (x) => (Math.round(x * 1000) / 10).toString().replace(".", ",") + "%";

function weightedReturn(rows) {
  return rows.reduce((a, [m, w]) => a + m * w, 0) / rows.reduce((a, [, w]) => a + w, 0);
}

const GAME_RULES = {
  road: (t) => [`Clover переходит дорогу из ${t.road.steps} полос. После каждой пройденной можно забрать выигрыш, а машина сжигает ставку.`,
    Object.values(t.road.levels).map((l) => `${l.name}: шанс пройти полосу ${percent(l.safe[0] / l.safe[1])}`).concat("Множитель равен 0,97 / шанс пройти так далеко")],
  tower: (t) => [`Башня из ${t.tower.steps} этажей. На каждом выберите плитку: под одной из них ловушка.`,
    Object.values(t.tower.levels).map((l) => `${l.name}: плиток на этаже ${l.safe[1]}, ловушка одна`).concat("Забрать можно после любого пройденного этажа", "Множитель равен 0,97 / шанс пройти так высоко")],
  scratch: (t) => ["Купите билет и сотрите защитный слой. Три одинаковых картинки умножают ставку.",
    [...t.scratch.prizes.filter((p) => p[0]).map(([m, w]) => `${m}x — шанс ${percent(w / 1000)}`), `Возврат ${percent(t.scratch.prizes.reduce((a, [m, w]) => a + m * w, 0) / 1000)}`]],
  crash: () => ["Множитель растёт с 1x. Заберите выигрыш до краша, иначе ставка сгорает.",
    ["Шанс дойти до множителя X примерно 97% / X", "Потолок 1000x", "В среднем возвращается около 97% ставок"]],
  dice: () => ["Выпадает число от 0 до 99,99. Выберите порог и сторону: больше или меньше.",
    ["Множитель равен 0,97 / шанс", "Чем меньше шанс, тем больше множитель", "В среднем возвращается 97%"]],
  mines: () => ["Открывайте клетки поля 5×5. Каждая безопасная повышает множитель, мина сжигает ставку.",
    ["Забрать можно после любой открытой клетки", "Множитель равен 0,97 / шанс пройти так далеко"]],
  slots: () => ["Три барабана. Платят два или три одинаковых символа.",
    ["Три одинаковых: вишня 5x, лимон 7x, колокол 11x, звезда 17x, алмаз 28x, семёрка 60x",
      "Два одинаковых: вишня, лимон, колокол 1x; звезда и алмаз 2x; семёрка 3x", "В среднем возвращается около 95%"]],
  roulette: () => ["Американская рулетка: 38 ячеек, есть 0 и 00.",
    ["Число 36x", "Дюжина или колонка 3x", "Цвет, чёт и нечет, половина 2x", "В среднем возвращается около 94,7%"]],
  blackjack: () => ["Наберите больше дилера, но не больше 21. Дилер берёт до 17 и на 17 стоит.",
    ["Обычная победа 2x", "Блэкджек с двух карт 2,5x", "Ничья возвращает ставку", "Удвоить можно на первых двух картах"]],
  hilo: () => ["Угадайте, будет следующая карта старше или младше открытой.",
    ["Множитель зависит от шанса и виден до выбора", "Карта того же достоинства считается проигрышем", "В среднем возвращается около 97%"]],
  cases: (t) => ["Выберите кейс и откройте его. Выпавший множитель умножает ставку.",
    Object.values(t.cases).map((c) => {
      const total = c.drops.reduce((a, d) => a + d[1], 0);
      return `${c.name}: ${c.drops.map(([m, w]) => `${m}x — ${percent(w / total)}`).join(", ")}. Возврат ${percent(weightedReturn(c.drops))}`;
    })],
  pickaxe: (t) => [`${t.pickaxe.strikes} ударов по случайным блокам. Множители всех блоков складываются.`,
    [...t.pickaxe.blocks.map((b) => `${b.name}: ${b.mult}x, шанс ${percent(b.weight / 1000)}`),
      `Возврат ${percent(t.pickaxe.strikes * weightedReturn(t.pickaxe.blocks.map((b) => [b.mult, b.weight])))}`]],
  plinko: (t) => [`Шарик проходит ${t.plinko.rows} рядов штырьков, на каждом уходя влево или вправо с равным шансом.`,
    [`Лунки слева направо: ${t.plinko.bins.join(", ")}`, "Середина выпадает часто, края очень редко"]],
  upgrade: (t) => ["Выберите цель. Если стрелка остановится в зелёной зоне, ставка умножится на цель.",
    [...t.upgrade.targets.map((m) => `${m}x — шанс ${percent(t.upgrade.rtp / m)}`), `Возврат ${percent(t.upgrade.rtp)}`]],
  wheel: (t) => [`Колесо из ${t.wheel.sectors.length} равных секторов.`,
    [...[...new Set(t.wheel.sectors)].sort((a, b) => a - b).map((m) =>
      `${m}x — ${t.wheel.sectors.filter((s) => s === m).length} из ${t.wheel.sectors.length}`),
      `Возврат ${percent(t.wheel.sectors.reduce((a, b) => a + b, 0) / t.wheel.sectors.length)}`]],
  suit: (t) => ["Угадайте цвет или масть следующей карты.",
    [`Цвет: шанс 50%, выплата ${t.suit.color}x`, `Масть: шанс 25%, выплата ${t.suit.suit}x`]],
  duel: (t) => ["Открываются две карты. Угадайте, какая старше, или поставьте на ничью.",
    [`Левая или правая ${t.duel.side}x`, `При ничьей ставка на сторону возвращает половину`, `Ничья ${t.duel.tie}x, шанс 1 из 13`]],
};

function openRules() {
  const meta = GAMES.find((g) => g.id === S.game);
  const config = S.data?.config;
  if (!meta || !config?.games) return;
  const [intro, lines] = GAME_RULES[meta.id](config.games);
  openSheet(`Как играть: ${meta.name}`, `
    <p class="rules-intro">${intro}</p>
    <ul class="rules-list">${lines.map((line) => `<li>${line}</li>`).join("")}</ul>
    <p class="sheet-note">Ставка от ${fmt(config.minBet)} до ${fmt(config.maxBet)} фишек, выплата за раунд не больше ${fmt(config.maxWin)}. Шансы в демо те же.</p>`, "rules");
}

// ---- Weekly statistics ----

const signed = (n) => (n > 0 ? "+" : n < 0 ? "−" : "") + fmt(Math.abs(n));

async function openStats() {
  openSheet("Статистика за 7 дней", '<div id="stats-body" class="sheet-note">Загружаю…</div>', "stats");
  let data;
  try {
    data = await api("/api/stats");
  } catch (error) {
    if (S.sheetKind === "stats") $("#stats-body").textContent = error.message || "Не удалось загрузить";
    return;
  }
  if (S.sheetKind !== "stats") return;
  const net = data.total.payout - data.total.bet;
  const body = $("#stats-body");
  body.className = "";
  if (!data.total.rounds) {
    body.innerHTML = `<p class="sheet-note">За эту неделю ставок ${data.demo ? "в демо " : ""}не было.</p>`;
    return;
  }
  body.innerHTML = `
    <div class="stats-net ${net < 0 ? "down" : "up"}"><span>${net < 0 ? "Проиграно за неделю" : "Выиграно за неделю"}</span><b>${signed(net)}</b></div>
    <dl class="stats-totals">
      <div><dt>Ставок</dt><dd>${fmt(data.total.rounds)}</dd></div>
      <div><dt>Поставлено</dt><dd>${fmt(data.total.bet)}</dd></div>
      <div><dt>Получено</dt><dd>${fmt(data.total.payout)}</dd></div>
    </dl>
    <ul class="stats-games">${data.games.map((g) => `
      <li><span>${gameName(g.game)}<small>ставок ${fmt(g.rounds)}, поставлено ${fmt(g.bet)}</small></span><b class="${g.payout < g.bet ? "down" : "up"}">${signed(g.payout - g.bet)}</b></li>`).join("")}
    </ul>
    <p class="sheet-note">${data.demo ? "Это демо-фишки. " : ""}Дуэли на Арене сюда не входят.</p>`;
}

$("#game-fav").addEventListener("click", toggleFavourite);
$("#resume-game")?.addEventListener("click", (event) => openGame(event.currentTarget.dataset.game));
$("#game-rules").addEventListener("click", openRules);
$("#open-stats").addEventListener("click", openStats);
renderQuickRow();
