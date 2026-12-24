// duel-chess.js — доска для партии между игроками.

const duel = { view: null, selected: "", promo: "" };

function duelClock() {
  const left = Math.max(0, (duel.view?.state.deadline || 0) - Math.floor(Date.now() / 1000));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}

function renderChessDuel(view) {
  if (duel.view?.id !== view.id || duel.view.state.fen !== view.state.fen) duel.selected = duel.promo = "";
  duel.view = view;
  const st = view.state;
  const pieces = fenSquares(st.fen);
  const last = st.moves[st.moves.length - 1] || "";
  const targets = duel.selected ? st.legal.filter((m) => m.startsWith(duel.selected)).map((m) => m.slice(2, 4)) : [];
  const flipped = st.myColor === "b";
  const whiteToMove = st.fen.split(" ")[1] === "w";
  let squares = "";
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const file = flipped ? 7 - col : col;
      const rank = flipped ? row + 1 : 8 - row;
      const sq = "abcdefgh"[file] + rank;
      const piece = pieces[sq];
      const classes = [(file + rank) % 2 ? "dark" : "light", sq === duel.selected && "selected",
        (last.slice(0, 2) === sq || last.slice(2, 4) === sq) && "last", targets.includes(sq) && (piece ? "take" : "target"),
        st.check && piece === (whiteToMove ? "K" : "k") && "check"].filter(Boolean).join(" ");
      const label = sq + (piece ? ", " + (piece === piece.toUpperCase() ? "белые " : "чёрные ") + PIECE_NAMES[piece.toLowerCase()] : "");
      squares += `<button type="button" role="gridcell" class="${classes}" data-duel-sq="${sq}" aria-label="${label}">${piece ? pieceSvg(piece) : ""}</button>`;
    }
  }
  const finished = view.status === "finished";
  const status = finished ? escapeHtml(st.reason || "Партия окончена")
    : `${st.turnIsMe ? "Твой ход" : "Ходит соперник"}${st.check ? ", шах" : ""} · <span id="duel-clock">${duelClock()}</span>`;
  const actions = finished ? "" : duel.promo
    ? '<span>Во что превратить?</span>' + ["q", "r", "b", "n"].map((p) => `<button type="button" class="promo" data-duel-promo="${p}" aria-label="${PIECE_NAMES[p]}">${pieceSvg(st.myColor === "w" ? p.toUpperCase() : p)}</button>`).join("")
    : '<button type="button" data-duel-resign>Сдаться</button>';
  return `<div class="dur-status">Ты играешь ${st.myColor === "w" ? "белыми" : "чёрными"}. На ход 3 минуты.</div>
    <div class="chess-board" role="grid">${squares}</div>
    <div class="dur-status">${status}</div>
    <div class="duel-actions">${actions}</div>`;
}

async function duelSend(action, move) {
  if (!pvpUi.matchId || pvpUi.moving) return;
  pvpUi.moving = true;
  const revision = ++pvpUi.revision;
  try {
    const view = await api(`/api/pvp/${encodeURIComponent(pvpUi.matchId)}/move`, { action, move }, "POST");
    if (revision !== pvpUi.revision) return;
    pvpUi.lastJson = JSON.stringify(view);
    renderPvp(view);
    if (view.status === "finished") refreshStateOnly();
  } catch (error) {
    if (revision === pvpUi.revision) toast(error.message);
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
  const sq = el.dataset.duelSq;
  const st = duel.view.state;
  if (!sq || !st.turnIsMe) return;
  const moves = st.legal.filter((m) => m.startsWith(duel.selected + sq));
  if (duel.selected && moves.length) {
    if (moves.length === 1) return duelSend("move", moves[0]);
    duel.promo = duel.selected + sq;
  } else {
    duel.selected = st.legal.some((m) => m.startsWith(sq)) && duel.selected !== sq ? sq : "";
    duel.promo = "";
  }
  renderPvp(duel.view);
});

setInterval(() => {
  const clock = $("#duel-clock");
  if (clock) clock.textContent = duelClock();
}, 1000);
