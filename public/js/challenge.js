// challenge.js — "Вызов" mode: the Clover mascot and chess against it.

const ENGINE_URL = "/engine/stockfish-19-lite-single.js";
// "random" is the share of careless moves; "go" is how long Stockfish thinks.
const ENGINE_LEVELS = {
  easy: { skill: 0, go: "depth 1", random: 0.35 },
  medium: { skill: 4, go: "depth 5", random: 0 },
  hard: { skill: 20, go: "movetime 3000", random: 0 },
};
const LEVEL_INFO = {
  easy: ["Лёгкий", "Тренировка без награды. Клевер часто зевает."],
  medium: ["Средний", "Победа даёт бейдж «Грандмастер» после проверки."],
  hard: ["Сложный", "Stockfish в полную силу. Победа даёт 100 бонусных фишек, один раз."],
};

const chessUi = { level: "medium", data: null, selected: "", busy: false, engine: null, promo: null };

// ---------- Mascot ----------

const MOODS = {
  calm: { brows: "", mouth: '<path d="M50 72q10 9 20 0" />' },
  smug: { brows: '<path d="M39 43l15 4M81 37l-15 7"/>', mouth: '<path d="M49 73q13 9 24-4" />' },
  worried: { brows: '<path d="M39 45l14-6M81 45l-14-6"/>', mouth: '<path d="M50 77q5-6 10 0t10 0" />' },
  happy: { brows: "", mouth: '<path d="M48 70q12 19 24 0z" fill="#0a3d2c"/><path d="M54 77q6-4 12 0-6 5-12 0z" fill="#ff8da6" stroke="none"/>' },
  sad: { brows: '<path d="M39 43l14-5M81 43l-14-5"/>', mouth: '<path d="M50 78q10-10 20 0" />' },
  think: { brows: '<path d="M40 39h13M68 36l13 4"/>', mouth: '<path d="M54 74q7-2 13 0" />' },
};

// One heart-shaped leaf with its tip in the middle of the flower.
const LEAF = "M0 0C-5-8-27-22-28-39-29-54-9-59 0-46 9-59 29-54 28-39 27-22 5-8 0 0Z";
let mascotCount = 0;

function mascot(mood = "calm") {
  const face = MOODS[mood] || MOODS.calm;
  // gradient ids must differ between copies: a hidden first copy would blank the rest
  const id = "clv" + ++mascotCount;
  const leaves = [-45, 45, 135, 225].map((angle) => `<g transform="translate(60 60) rotate(${angle}) scale(1.1)">
    <path d="${LEAF}" fill="url(#${id}l)" stroke="#11715a" stroke-width="2"/>
    <path d="M0-22V-38" stroke="#d9fff0" stroke-width="2" stroke-linecap="round" opacity=".55"/>
    <ellipse cx="-15" cy="-44" rx="6" ry="3.5" transform="rotate(-25 -15 -44)" fill="#fff" opacity=".45"/></g>`).join("");
  const eye = (x) => `<ellipse cx="${x}" cy="56" rx="9.5" ry="11.5" fill="#fff"/>`;
  const pupil = (x) => `<circle cx="${x}" cy="${mood === "think" ? 53 : 58}" r="6" fill="#0a3d2c"/><circle cx="${x + 2.4}" cy="${mood === "think" ? 50.5 : 55.5}" r="2.3" fill="#fff"/><circle cx="${x - 2}" cy="${mood === "think" ? 55.5 : 60.5}" r="1" fill="#fff"/>`;
  return `<svg class="mascot ${mood}" viewBox="0 0 120 124" aria-hidden="true">
    <defs><radialGradient id="${id}l" cx=".5" cy=".7" r=".9"><stop offset="0" stop-color="#1fa57c"/><stop offset=".55" stop-color="#4fd9a4"/><stop offset="1" stop-color="#a9ffd6"/></radialGradient>
    <radialGradient id="${id}f" cx=".4" cy=".3" r=".8"><stop offset="0" stop-color="#d8ffec"/><stop offset=".6" stop-color="#86f0c0"/><stop offset="1" stop-color="#46cf9b"/></radialGradient></defs>
    <path d="M60 78q-2 30 20 42" fill="none" stroke="#11715a" stroke-width="9" stroke-linecap="round"/>
    <path d="M60 78q-2 30 20 42" fill="none" stroke="#35c08f" stroke-width="5" stroke-linecap="round"/>
    ${leaves}
    <circle cx="60" cy="61" r="27" fill="url(#${id}f)" stroke="#11715a" stroke-width="2"/>
    <g fill="#ff8da6" opacity=".55"><ellipse cx="40" cy="70" rx="5" ry="3.2"/><ellipse cx="80" cy="70" rx="5" ry="3.2"/></g>
    ${eye(48)}${eye(72)}<g class="pupils">${pupil(49)}${pupil(71)}</g>
    <g fill="none" stroke="#0a3d2c" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round">${face.brows}${face.mouth}</g>
    <g class="ny-hat"><path d="M42 36Q52 2 76 6Q94 10 98 28Q86 18 78 22Q80 30 80 36Z" fill="#e2475a" stroke="#8f1f31" stroke-width="2"/><rect x="36" y="31" width="50" height="11" rx="5.5" fill="#fff"/><circle cx="97" cy="29" r="7" fill="#fff"/></g></svg>`;
}

function say(mood, text) {
  $("#chess-mascot").innerHTML = mascot(mood);
  $("#chess-say").textContent = text;
}

// ---------- Mode switch ----------

function setChallengeMode(on) {
  document.body.classList.toggle("challenge", on);
  $("#brand-switch").setAttribute("aria-pressed", String(on));
  $("#brand-mode").hidden = !on;
  $("#challenge").hidden = !on;
  if (on) {
    setTab("games");
    renderChallengeHome();
    loadChess();
  }
}

// Clover leaves fly across the screen and the mode changes behind them.
function switchChallenge() {
  const on = !document.body.classList.contains("challenge");
  if (switchChallenge.busy) return;
  buzz(30); sfx("click");
  if (reduceMotion()) return setChallengeMode(on);
  switchChallenge.busy = true;
  const wipe = document.createElement("div");
  wipe.className = "clover-wipe" + (on ? "" : " back");
  wipe.setAttribute("aria-hidden", "true");
  wipe.innerHTML = '<span class="wipe-disc"></span>' + Array.from({ length: 14 }, (_, i) =>
    `<i style="--a:${i * 26}deg;--d:${i % 5 * 30}ms"><svg viewBox="0 0 256 256"><use href="#i-leaf"/></svg></i>`).join("") +
    `<b>${mascot(on ? "smug" : "happy")}</b>`;
  document.body.appendChild(wipe);
  setTimeout(() => setChallengeMode(on), 520);
  setTimeout(() => { wipe.remove(); switchChallenge.busy = false; }, 1150);
}

const REWARD_ICONS = {
  badge: '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M15 4h7l4 14-7 2zM33 4h-7l-4 14 7 2z" fill="#ad7af7"/><circle cx="24" cy="31" r="13" fill="currentColor"/><path d="M24 23l2.4 5 5.4.7-4 3.7 1 5.4-4.8-2.7-4.8 2.7 1-5.4-4-3.7 5.4-.7z" fill="#1a1430"/></svg>',
  chips: '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="19" fill="currentColor"/><circle cx="24" cy="24" r="15" fill="none" stroke="#1a1430" stroke-width="5" stroke-dasharray="6 5.8"/><circle cx="24" cy="24" r="8" fill="#1a1430"/></svg>',
};

function rewardTile(icon, name, status, got) {
  const state = got ? "got" : status === "pending" ? "wait" : "";
  const label = got ? "Получено" : status === "pending" ? "Ждёт проверки" : status === "rejected" ? "Отклонено" : "Не получено";
  return `<div class="reward ${state}">${REWARD_ICONS[icon]}<b>${name}</b><small>${label}</small></div>`;
}

function renderChallengeHome() {
  const box = $("#challenge");
  if (!box) return;
  const data = chessUi.data;
  const game = data?.game?.status === "active" ? data.game : null;
  const actions = game
    ? `<button type="button" class="challenge-play" data-resume>Продолжить партию<small>${LEVEL_INFO[game.level][0]} уровень, ходов: ${Math.ceil(game.moves.length / 2)}</small></button>
       <button type="button" class="challenge-new" data-start>Новая партия</button>`
    : '<button type="button" class="challenge-play" data-start>Играть</button>';
  box.innerHTML = `
    <div class="challenge-hero"><div><h2>Обыграй меня</h2><p>Тут не везение, а голова. Ставок нет.</p></div>${mascot("smug")}</div>
    <div class="challenge-status"></div>
    <h3>Игры</h3>
    <section class="challenge-game">
      <div class="challenge-cover"><div><b>Шахматы</b><small>Против Клевера</small></div><img src="/art/chess.svg" alt="" width="200" height="146"></div>
      <div class="challenge-levels" role="group" aria-label="Уровень">${Object.entries(LEVEL_INFO).map(([id, [name]]) =>
        `<button type="button" data-level="${id}" aria-pressed="${id === chessUi.level}">${name}</button>`).join("")}</div>
      <p class="challenge-about">${LEVEL_INFO[chessUi.level][1]}</p>
      ${actions}
    </section>
    <h3>Награды</h3>
    <div class="rewards">
      ${rewardTile("badge", "Грандмастер", data?.badgeStatus, data?.badge)}
      ${rewardTile("chips", "100 фишек", data?.prizeStatus, data?.prizeStatus === "paid")}
    </div>
    <div class="challenge-soon"><b>Новая игра</b><small>Скоро</small></div>
    <p class="sheet-note">Нажми на «Clover» вверху, чтобы вернуться к обычным играм. Движок: <a href="/engine/README.txt" target="_blank" rel="noopener">Stockfish, GPL v3</a>.</p>`;
  $$("[data-level]", box).forEach((b) => b.addEventListener("click", () => {
    chessUi.level = b.dataset.level;
    // only the choice changes, so the rest of the page stays put
    $$("[data-level]", box).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    $(".challenge-about", box).textContent = LEVEL_INFO[chessUi.level][1];
    buzz(10);
  }));
  $("[data-start]", box).addEventListener("click", () => startChess(chessUi.level));
  $("[data-resume]", box)?.addEventListener("click", openChess);
  if (typeof cicadaDecorate === "function") cicadaDecorate(box);
}

async function loadChess() {
  try {
    chessUi.data = await api("/api/chess");
    renderChallengeHome();
  } catch (error) {
    toast(error.message);
  }
}

// ---------- On-phone engine ----------

function engineMove(fen, level) {
  const { skill, go } = ENGINE_LEVELS[level];
  return new Promise((resolve, reject) => {
    const engine = (chessUi.engine ||= new Worker(ENGINE_URL));
    const fail = () => { clearTimeout(timer); engine.terminate(); chessUi.engine = null; reject(new Error("Движок не запустился. Нажми «Ход Клевера».")); };
    // the first start downloads the engine, so allow for a slow network
    const timer = setTimeout(fail, 40000);
    engine.onerror = fail;
    engine.onmessage = (event) => {
      const match = /^bestmove (\S+)/.exec(String(event.data));
      if (!match) return;
      clearTimeout(timer);
      resolve(match[1]);
    };
    engine.postMessage("uci");
    engine.postMessage("setoption name Skill Level value " + skill);
    engine.postMessage("position fen " + fen);
    engine.postMessage("go " + go);
  });
}

// ---------- Board ----------

const PIECE_PATHS = {
  p: "M22.5 9a6 6 0 0 1 3.6 10.8c2.6 1.2 4 3 4 5.200h-3c0 5 2.400 8.500 5.400 10.500V39H12.500v-3.500c3-2 5.400-5.500 5.400-10.500h-3c0-2.200 1.400-4 4-5.200A6 6 0 0 1 22.500 9Z",
  r: "M11 9h5v4h4V9h5v4h4V9h5v9l-4 3v11l4 3v4H11v-4l4-3V21l-4-3Z",
  n: "M14 39c0-9 8-10 9-17l-6 4c-4 2-8-2-5-5l8-9 1-5 4 4c8 1 12 9 11 28Z",
  b: "M22.500 6a3 3 0 0 1 1.700 5.500c5 3.500 8 8 8 12.500 0 3-1.500 5-3.700 6.500l1.500 4 4 1V39H11v-3.500l4-1 1.500-4c-2.200-1.500-3.700-3.500-3.700-6.500 0-4.500 3-9 8-12.500A3 3 0 0 1 22.500 6Z",
  q: "M9 14l6.500 10L17 10l5.500 13L28 10l1.500 14L36 14l-4 19 2 6H11l2-6Z",
  k: "M20.500 4h4v4h4v4h-4v5c3-4 13-3 12 5-.5 5-5 8-6 11l2 6h-20l2-6c-1-3-5.500-6-6-11-1-8 9-9 12-5v-5h-4V8h4Z",
};

const pieceSvg = (piece) => {
  const white = piece === piece.toUpperCase();
  return `<svg viewBox="0 0 45 45" aria-hidden="true"><path d="${PIECE_PATHS[piece.toLowerCase()]}" fill="${white ? "#fff" : "#1d2433"}" stroke="${white ? "#1d2433" : "#e8edf7"}" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
};

const PIECE_NAMES = { p: "пешка", r: "ладья", n: "конь", b: "слон", q: "ферзь", k: "король" };

function fenSquares(fen) {
  const squares = {};
  fen.split(" ")[0].split("/").forEach((row, r) => {
    let file = 0;
    for (const c of row) {
      if (/\d/.test(c)) file += Number(c);
      else squares["abcdefgh"[file++] + (8 - r)] = c;
    }
  });
  return squares;
}

function drawBoard(game) {
  const pieces = fenSquares(game.fen);
  const last = game.moves[game.moves.length - 1] || "";
  const targets = chessUi.selected ? game.legal.filter((m) => m.startsWith(chessUi.selected)).map((m) => m.slice(2, 4)) : [];
  let html = "";
  for (let rank = 8; rank >= 1; rank--) {
    for (let file = 0; file < 8; file++) {
      const sq = "abcdefgh"[file] + rank;
      const piece = pieces[sq];
      const whiteToMove = game.fen.split(" ")[1] === "w";
      const checked = game.check && piece === (whiteToMove ? "K" : "k");
      const classes = [(file + rank) % 2 ? "dark" : "light", sq === chessUi.selected && "selected",
        (last.slice(0, 2) === sq || last.slice(2, 4) === sq) && "last", targets.includes(sq) && (piece ? "take" : "target"), checked && "check"]
        .filter(Boolean).join(" ");
      const label = sq + (piece ? ", " + (piece === piece.toUpperCase() ? "белые " : "чёрные ") + PIECE_NAMES[piece.toLowerCase()] : "");
      html += `<button type="button" role="gridcell" class="${classes}" data-sq="${sq}" aria-label="${label}">${piece ? pieceSvg(piece) : ""}</button>`;
    }
  }
  $("#chess-board").innerHTML = html;
}

const botToMove = (game) => game.status === "active" && game.fen.split(" ")[1] === "b";

function renderChess() {
  const data = chessUi.data;
  const game = data?.game;
  if (!game) return;
  $("#chess-title").textContent = "Шахматы · " + LEVEL_INFO[game.level][0].toLowerCase();
  drawBoard(game);
  const actions = $("#chess-actions");
  if (chessUi.promo) {
    actions.innerHTML = "<span>Во что превратить?</span>" + ["q", "r", "b", "n"].map((p) =>
      `<button type="button" class="promo" data-promo="${p}" aria-label="${PIECE_NAMES[p]}">${pieceSvg(p.toUpperCase())}</button>`).join("");
  } else if (game.status !== "active") {
    actions.innerHTML = `<button type="button" data-again>Новая партия</button>`;
  } else {
    actions.innerHTML = (botToMove(game) && !chessUi.busy ? "<button type=\"button\" data-bot>Ход Клевера</button>" : "") +
      `<button type="button" data-resign ${chessUi.busy ? "disabled" : ""}>Сдаться</button>`;
  }
}

function reactTo(data) {
  const game = data.game;
  if (game.status === "win") {
    if (game.level === "hard" && data.prizeStatus === "pending") return say("sad", "Ты меня обыграл… 100 бонусных фишек придут после проверки.");
    if (game.level === "medium" && data.badgeStatus === "pending") return say("sad", "Ладно, ты силён. Бейдж придёт после проверки.");
    return say("sad", game.level === "easy" ? "Победа твоя. Это была разминка." : "Победа твоя.");
  }
  if (game.status === "loss") return say("happy", "Мат. Ещё разок?");
  if (game.status === "draw") return say("think", "Ничья. Почти достал.");
  if (game.check && game.fen.split(" ")[1] === "w") return say("smug", "Шах!");
  if (game.check) return say("worried", "Эй, мой король!");
  // material from Clover's point of view
  const value = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const lead = game.fen.split(" ")[0].replace(/[^a-z]/gi, "").split("")
    .reduce((sum, c) => sum + (c === c.toLowerCase() ? 1 : -1) * value[c.toLowerCase()], 0);
  if (lead >= 3) return say("smug", "Кажется, у меня перевес.");
  if (lead <= -3) return say("worried", "Так, это мне не нравится.");
  return say("calm", "Твой ход.");
}

function showChess(data) {
  chessUi.data = data;
  chessUi.selected = "";
  chessUi.promo = null;
  renderChess();
  renderChallengeHome();
}

async function botTurn() {
  const game = chessUi.data?.game;
  if (!game || chessUi.busy || !botToMove(game)) return;
  chessUi.busy = true;
  renderChess();
  say("think", "Думаю…");
  try {
    const { random } = ENGINE_LEVELS[game.level];
    let move = await engineMove(game.fen, game.level);
    if (Math.random() < random) move = await randomMove(game.fen, move);
    await pause(350);
    const data = await api("/api/chess/bot", { id: game.id, move });
    chessUi.busy = false;
    showChess(data);
    reactTo(data);
    sfx("click");
  } catch (error) {
    chessUi.busy = false;
    renderChess();
    say("worried", error.message);
  }
}

// A careless move for the easy level: a shallow search limited to one other piece.
function randomMove(fen, fallback) {
  const own = Object.entries(fenSquares(fen)).filter(([, p]) => p === p.toLowerCase()).map(([sq]) => sq);
  const candidates = [];
  for (const from of own) for (let r = 1; r <= 8; r++) for (const f of "abcdefgh") candidates.push(from + f + r);
  const picked = candidates.sort(() => Math.random() - 0.5).slice(0, 200).join(" ");
  return new Promise((resolve) => {
    const engine = chessUi.engine;
    if (!engine) return resolve(fallback);
    engine.onmessage = (event) => {
      const match = /^bestmove (\S+)/.exec(String(event.data));
      if (match) resolve(match[1] === "(none)" ? fallback : match[1]);
    };
    engine.postMessage("position fen " + fen);
    // Stockfish ignores illegal entries in searchmoves
    engine.postMessage("go depth 1 searchmoves " + picked);
  });
}

async function playerMove(move) {
  const game = chessUi.data.game;
  chessUi.busy = true;
  chessUi.selected = "";
  chessUi.promo = null;
  // show the move at once; the server answer replaces the position
  drawBoard(game);
  const from = $(`#chess-board [data-sq="${move.slice(0, 2)}"]`);
  const to = $(`#chess-board [data-sq="${move.slice(2, 4)}"]`);
  to.innerHTML = from.innerHTML;
  from.innerHTML = "";
  say("think", "Хм…");
  try {
    const data = await api("/api/chess/move", { id: game.id, move });
    chessUi.busy = false;
    showChess(data);
    reactTo(data);
    sfx("click");
    botTurn();
  } catch (error) {
    chessUi.busy = false;
    renderChess();
    say("worried", error.message);
  }
}

function onSquare(sq) {
  const game = chessUi.data?.game;
  if (!game || chessUi.busy || game.status !== "active") return;
  const moves = game.legal.filter((m) => m.startsWith(chessUi.selected + sq));
  if (chessUi.selected && moves.length) {
    if (moves.length > 1) { chessUi.promo = chessUi.selected + sq; return renderChess(); }
    return playerMove(moves[0]);
  }
  chessUi.selected = game.legal.some((m) => m.startsWith(sq)) && chessUi.selected !== sq ? sq : "";
  chessUi.promo = null;
  renderChess();
}

function openChess() {
  openChess.trigger = document.activeElement;
  $("#chess").hidden = false;
  $("#app").inert = true;
  $("#chess-back").focus({ preventScroll: true });
  chessUi.selected = "";
  renderChess();
  reactTo(chessUi.data);
  botTurn();
}

function closeChess() {
  $("#chess").hidden = true;
  $("#app").inert = false;
  openChess.trigger?.focus({ preventScroll: true });
  renderChallengeHome();
  // the leaderboard may have gained a badge
  refreshStateOnly();
}

async function startChess(level) {
  const game = chessUi.data?.game;
  if (game?.status === "active" && game.moves.length && !confirm("Текущая партия будет потеряна. Начать новую?")) return;
  try {
    showChess(await api("/api/chess/new", { level }));
    openChess();
  } catch (error) {
    toast(error.message);
  }
}

// ---------- Admin: prize requests ----------

async function loadChessPrizes() {
  const box = $("#admin-chess");
  if (!box) return;
  try {
    const data = await api("/api/admin/chess");
    box.innerHTML = data.requests.length ? `<h3 class="section-title">Награды за шахматы</h3>` + data.requests.map((r) => `
      <div class="li-item chess-request"><div><b>${escapeHtml(r.name)}</b><small>${r.kind === "prize" ? `Победа на сложном, ${data.prize} бонусных фишек` : "Победа на среднем, бейдж «Грандмастер»"}</small></div>
        <details><summary>Партия</summary><code>${escapeHtml(r.pgn)}</code>
          <p class="sheet-note">Скопируй ходы в <a href="https://lichess.org/paste" target="_blank" rel="noopener">анализ lichess</a>. Если бот грубо зевает, это подделка.</p>
          <button type="button" data-copy="${escapeAttr(r.pgn)}">Скопировать ходы</button></details>
        <div class="row"><button type="button" data-prize="${escapeAttr(r.userId)}" data-kind="${r.kind}" data-ok="1">Выдать</button><button type="button" data-prize="${escapeAttr(r.userId)}" data-kind="${r.kind}">Отклонить</button></div></div>`).join("") : "";
    $$("[data-copy]", box).forEach((b) => b.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(b.dataset.copy); toast("Скопировано"); }
      catch { toast("Не вышло, выдели и скопируй вручную"); }
    }));
    $$("[data-prize]", box).forEach((b) => b.addEventListener("click", async () => {
      b.disabled = true;
      try { await api("/api/admin/chess", { userId: b.dataset.prize, kind: b.dataset.kind, approve: b.dataset.ok === "1" }); toast("Готово"); }
      catch (error) { toast(error.message); }
      loadChessPrizes();
    }));
  } catch {}
}

$("#brand-switch").addEventListener("click", switchChallenge);
$("#chess-back").addEventListener("click", closeChess);
$("#chess-board").addEventListener("click", (event) => {
  const square = event.target.closest("[data-sq]");
  if (square) onSquare(square.dataset.sq);
});
$("#chess-actions").addEventListener("click", async (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.dataset.promo) return playerMove(chessUi.promo + button.dataset.promo);
  if ("bot" in button.dataset) return botTurn();
  if ("again" in button.dataset) return startChess(chessUi.data.game.level);
  if ("resign" in button.dataset && confirm("Сдаться?")) {
    try { showChess(await api("/api/chess/resign", {})); reactTo(chessUi.data); }
    catch (error) { toast(error.message); }
  }
});
