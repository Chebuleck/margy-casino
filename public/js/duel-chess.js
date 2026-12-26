// duel-chess.js — доска для партии между игроками.

const duel = { view: null, selected: "", promo: "" };

function duelClock() {
  const left = Math.max(0, (duel.view?.state.deadline || 0) - Math.floor(Date.now() / 1000));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}

let duelBoard = null;
let duelRoot = null;

function duelActions() {
  const st = duel.view.state;
  if (duel.view.status === "finished") return "";
  return duel.promo
    ? '<span>Во что превратить?</span>' + ["q", "r", "b", "n"].map((p) => `<button type="button" class="promo" data-duel-promo="${p}" aria-label="${PIECE_NAMES[p]}">${pieceSvg(st.myColor === "w" ? p.toUpperCase() : p)}</button>`).join("")
    : '<button type="button" data-duel-resign>Сдаться</button>';
}

function drawDuelBoard(shown) {
  const st = duel.view.state;
  const position = shown || { pieces: fenSquares(st.fen), last: st.moves[st.moves.length - 1] || "" };
  const turn = st.fen.split(" ")[1];
  const king = !shown && st.check ? Object.keys(position.pieces).find((sq) => position.pieces[sq] === (turn === "w" ? "K" : "k")) : "";
  duelBoard.update({
    ...position,
    key: duel.view.id,
    intro: !position.last,
    flipped: st.myColor === "b",
    selected: duel.selected,
    targets: duel.selected ? st.legal.filter((m) => m.startsWith(duel.selected)).map((m) => m.slice(2, 4)) : [],
    check: king,
    mated: st.reason === "Мат" ? king : "",
    movable: new Set(!shown && st.turnIsMe ? st.legal.map((m) => m.slice(0, 2)) : []),
  });
}

// The board element outlives the screen being redrawn, so pieces can slide.
function mountDuelBoard() {
  const slot = $("#duel-board-slot");
  if (!slot || !duel.view) return;
  if (!duelRoot) {
    duelRoot = document.createElement("div");
    duelRoot.className = "chess-board";
    duelRoot.setAttribute("role", "grid");
    duelRoot.setAttribute("aria-label", "Шахматная доска");
    duelBoard = makeBoard(duelRoot, onDuelSquare);
  }
  slot.replaceWith(duelRoot);
  void duelRoot.offsetWidth; // let the pieces settle before they move
  drawDuelBoard();
}

function onDuelSquare(sq) {
  const st = duel.view?.state;
  if (duel.view?.id !== pvpUi.matchId || !st.turnIsMe || pvpUi.moving) return;
  const moves = st.legal.filter((m) => m.startsWith(duel.selected + sq));
  if (duel.selected && moves.length) {
    if (moves.length === 1) return duelSend("move", moves[0]);
    duel.promo = duel.selected + sq;
  } else {
    duel.selected = st.legal.some((m) => m.startsWith(sq)) && duel.selected !== sq ? sq : "";
    duel.promo = "";
  }
  drawDuelBoard();
  $(".duel-actions").innerHTML = duelActions();
}

function renderChessDuel(view) {
  if (duel.view?.id !== view.id || duel.view.state.fen !== view.state.fen) duel.selected = duel.promo = "";
  duel.view = view;
  const st = view.state;
  const status = view.status === "finished" ? escapeHtml(st.reason || "Партия окончена")
    : `${st.turnIsMe ? "Твой ход" : "Ходит соперник"}${st.check ? ", шах" : ""} · <span id="duel-clock">${duelClock()}</span>`;
  queueMicrotask(mountDuelBoard);
  return `<div class="dur-status">Ты играешь ${st.myColor === "w" ? "белыми" : "чёрными"}. На ход 3 минуты.</div>
    <div id="duel-board-slot"></div>
    <div class="dur-status duel-turn${st.turnIsMe ? " mine" : ""}">${status}</div>
    <div class="duel-actions">${duelActions()}</div>`;
}

async function duelSend(action, move) {
  if (!pvpUi.matchId || pvpUi.moving) return;
  pvpUi.moving = true;
  const revision = ++pvpUi.revision;
  if (action === "move") {
    const pieces = fenSquares(duel.view.state.fen);
    buzz(pieces[move.slice(2, 4)] ? 30 : 12);
    duel.selected = duel.promo = "";
    drawDuelBoard({ pieces: applyUci(pieces, move), last: move });
    sfx("click");
  }
  try {
    const view = await api(`/api/pvp/${encodeURIComponent(pvpUi.matchId)}/move`, { action, move }, "POST");
    if (revision !== pvpUi.revision) return;
    pvpUi.lastJson = JSON.stringify(view);
    renderPvp(view);
    if (view.status === "finished") refreshStateOnly();
  } catch (error) {
    if (revision === pvpUi.revision) {
      toast(error.message);
      drawDuelBoard();
    }
  } finally {
    pvpUi.moving = false;
  }
}

$("#pvp-body").addEventListener("click", (event) => {
  const el = event.target.closest("button");
  if (!el || duel.view?.id !== pvpUi.matchId) return;
  if (el.hasAttribute("data-duel-resign")) {
    if (confirm("Сдаться? Ставка достанется сопернику.")) duelSend("resign", "");
    return;
  }
  if (el.dataset.duelPromo) return duelSend("move", duel.promo + el.dataset.duelPromo);
});

setInterval(() => {
  const clock = $("#duel-clock");
  if (clock) clock.textContent = duelClock();
}, 1000);
