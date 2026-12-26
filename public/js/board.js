// board.js — the chess board shared by the mascot game and player duels.
// The pieces live in their own layer and keep their elements between moves,
// so a move is a real slide instead of a redraw.

const PIECE_NAMES = { p: "пешка", r: "ладья", n: "конь", b: "слон", q: "ферзь", k: "король" };

// Clover's own set, 45×45: a shared plinth and one silhouette per piece.
const PLINTH = '<path d="M10.5 39.5q0-3.6 3.6-4.2h16.8q3.6.6 3.6 4.2 0 1.5-1.5 1.5H12q-1.500 0-1.500-1.500Z"/>';
const PIECE_SHAPES = {
  p: '<path d="M18.2 22.500q.4 7.5-4.2 12.800h17q-4.600-5.300-4.2-12.800Z"/><rect x="15.500" y="20" width="14" height="3.600" rx="1.800"/><circle cx="22.500" cy="14.500" r="6.200"/>',
  r: '<path d="M15 17.500h15l1.500 17.8h-18Z"/><path d="M11.500 7.500h5v4h3.500v-4h5v4h3.500v-4h5v8.500q0 2-2 2h-18q-2 0-2-2Z"/><rect x="13.500" y="31.500" width="18" height="3.800" rx="1.600"/>',
  n: '<path d="M14 35.300c0-6.300 3.500-9.300 7.200-12.300 1.200-1 1.700-2.300 1.300-3.600-2 1.700-4.300 2.900-7 3.400-1.500 2.200-4.700 2.400-6 .2-1-1.800-.1-3.400 1.200-5 1.800-2.100 3.300-4 4.100-6.600.5-1.400.6-2.900.4-4.600 2 .6 3.700 1.800 4.700 3.400q1.400-2.200 4.100-3.400.3 2.500-.3 4.400c7.300 1.800 11 8.300 10.800 15.600-.1 3.600-1.200 5.800-1.200 8.500Z"/><path class="detail" d="M26.500 13.500q5.200 3.800 4.800 11.500"/><circle class="eye" cx="17.800" cy="14.600" r="1.500"/>',
  b: '<path d="M18.500 29h8l3.500 6.300h-15Z"/><path d="M22.500 8.5c5.500 4 9 8.800 9 13.500q0 5.500-4.500 8h-9q-4.500-2.5-4.500-8c0-4.700 3.500-9.5 9-13.500Z"/><circle cx="22.500" cy="6.200" r="2.600"/><path class="detail" d="M25.800 13.500l-5.300 7.500"/><rect x="15" y="28.800" width="15" height="3.400" rx="1.700"/>',
  q: '<path d="M15 29h15l2 6.3H13Z"/><path d="M14 30 8.800 13.5l8 7.2L17.2 9.800l5.300 10.4 5.300-10.4.4 10.9 8-7.2L31 30Z"/><circle cx="8.5" cy="11.5" r="2.4"/><circle cx="16.8" cy="8" r="2.4"/><circle cx="28.2" cy="8" r="2.4"/><circle cx="36.500" cy="11.5" r="2.4"/><rect x="12.500" y="28.200" width="20" height="3.800" rx="1.900"/>',
  k: '<path d="M14.500 30c-4-3.500-6.5-7-6.3-11 .3-5.8 8.3-7.4 14.3-1.6 6-5.8 14-4.200 14.3 1.600.2 4-2.300 7.5-6.3 11l1.5 5.300h-19Z"/><path d="M20.500 4h4v3.800h4v4h-4v6h-4v-6h-4v-4h4Z"/><rect x="13" y="28.2" width="19" height="3.8" rx="1.9"/><path class="detail" d="M22.500 19.500V28"/>',
};

const pieceSvg = (piece) => {
  const side = piece === piece.toUpperCase() ? "w" : "b";
  return `<svg class="pc pc-${side}" viewBox="0 0 45 45" aria-hidden="true">${PIECE_SHAPES[piece.toLowerCase()]}${PLINTH}</svg>`;
};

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

// The position right after a move, to show it before the server answers.
function applyUci(pieces, move) {
  const next = { ...pieces };
  const from = move.slice(0, 2), to = move.slice(2, 4), piece = next[from];
  if (!piece) return next;
  const kind = piece.toLowerCase();
  if (kind === "p" && from[0] !== to[0] && !next[to]) delete next[to[0] + from[1]]; // en passant
  if (kind === "k" && Math.abs(from.charCodeAt(0) - to.charCodeAt(0)) === 2) {
    const short = to[0] === "g";
    const rook = (short ? "h" : "a") + from[1];
    next[(short ? "f" : "d") + from[1]] = next[rook];
    delete next[rook];
  }
  delete next[from];
  const promo = move[4];
  next[to] = promo ? (piece === "P" ? promo.toUpperCase() : promo) : piece;
  return next;
}

// Which old piece becomes which new one: {keep:[[old,new]], gone:[old], born:[new]}
function matchPieces(old, pieces, last) {
  const free = new Map(Object.entries(pieces));
  const keep = [];
  let rest = old.filter((p) => {
    if (free.get(p.sq) !== p.type) return true;
    keep.push([p, { sq: p.sq, type: p.type }]);
    free.delete(p.sq);
    return false;
  });
  const take = (piece, sq) => {
    keep.push([piece, { sq, type: free.get(sq) }]);
    free.delete(sq);
    rest = rest.filter((p) => p !== piece);
  };
  // the piece that just moved, including a capture or a promotion
  const mover = last && rest.find((p) => p.sq === last.slice(0, 2));
  if (mover && free.has(last.slice(2, 4))) take(mover, last.slice(2, 4));
  const gap = (a, b) => Math.abs(a.charCodeAt(0) - b.charCodeAt(0)) + Math.abs(a[1] - b[1]);
  for (const [sq, type] of [...free]) {
    const near = rest.filter((p) => p.type === type).sort((a, b) => gap(a.sq, sq) - gap(b.sq, sq))[0];
    if (near) take(near, sq);
  }
  return { keep, gone: rest, born: [...free].map(([sq, type]) => ({ sq, type })) };
}

function makeBoard(root, onPick) {
  let state = null, list = [], squares = {}, layer = null, drag = null;
  const still = () => document.documentElement.dataset.motion === "off" || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const spot = (sq) => {
    const file = sq.charCodeAt(0) - 97, rank = Number(sq[1]) - 1;
    return state.flipped ? [7 - file, rank] : [file, 7 - rank];
  };
  const place = (piece) => {
    const [col, row] = spot(piece.sq);
    piece.el.style.transform = `translate(${col * 100}%,${row * 100}%)`;
  };

  function build() {
    root.textContent = "";
    squares = {};
    list = [];
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const file = state.flipped ? 7 - col : col;
        const rank = state.flipped ? row + 1 : 8 - row;
        const cell = document.createElement("button");
        cell.type = "button";
        cell.dataset.sq = "abcdefgh"[file] + rank;
        cell.dataset.tone = (file + rank) % 2 ? "dark" : "light";
        if (col === 0) cell.dataset.rank = rank;
        if (row === 7) cell.dataset.file = "abcdefgh"[file];
        squares[cell.dataset.sq] = cell;
        root.append(cell);
      }
    }
    layer = document.createElement("div");
    layer.className = "chess-layer";
    layer.setAttribute("aria-hidden", "true");
    root.append(layer);
  }

  function add(piece, delay) {
    const el = document.createElement("div");
    el.className = "chess-piece";
    el.innerHTML = `<span>${pieceSvg(piece.type)}</span>`;
    if (delay >= 0) {
      el.classList.add("arrive");
      el.style.setProperty("--delay", delay + "ms");
    }
    const item = { ...piece, el };
    place(item);
    layer.append(el);
    list.push(item);
  }

  // shards where a piece was taken
  function burst(sq, type) {
    if (still()) return;
    const [col, row] = spot(sq);
    for (let i = 0; i < 12; i++) {
      const bit = document.createElement("i");
      bit.className = "chess-bit " + (type === type.toUpperCase() ? "w" : "b");
      bit.style.left = `${(col + 0.5) * 12.5}%`;
      bit.style.top = `${(row + 0.5) * 12.5}%`;
      layer.append(bit);
      const a = (i / 12) * Math.PI * 2 + Math.random() * 0.5, far = 20 + Math.random() * 30;
      bit.animate(
        [{ transform: "translate(-50%,-50%) scale(1)", opacity: 1 }, { transform: `translate(${Math.cos(a) * far}px,${Math.sin(a) * far + 10}px) scale(.2) rotate(200deg)`, opacity: 0 }],
        { duration: 420 + Math.random() * 180, delay: 130, easing: "cubic-bezier(.2,.7,.4,1)", fill: "both" }
      ).onfinish = () => bit.remove();
    }
  }

  function update(next) {
    const fresh = !state || state.key !== next.key || state.flipped !== next.flipped || !layer?.isConnected;
    const moved = !fresh && state.last !== next.last;
    state = next;
    if (fresh) {
      build();
      for (const [sq, type] of Object.entries(next.pieces)) {
        // a new game sets itself up rank by rank
        add({ sq, type }, next.intro ? (spot(sq)[1] > 3 ? 7 - spot(sq)[1] : spot(sq)[1]) * 70 + spot(sq)[0] * 25 : -1);
      }
    } else {
      const { keep, gone, born } = matchPieces(list, next.pieces, next.last);
      for (const [item, to] of keep) {
        const slides = item.sq !== to.sq;
        if (item.type !== to.type) item.el.firstChild.innerHTML = pieceSvg(to.type);
        item.sq = to.sq;
        item.type = to.type;
        place(item);
        if (slides && !still()) {
          item.el.classList.remove("arrive");
          item.el.style.zIndex = 3;
          const lift = item.el.firstChild.animate(
            [{ transform: "scale(1)" }, { transform: "scale(1.22) translateY(-6%)" }, { transform: "scale(1)" }],
            { duration: 280, easing: "ease-in-out" }
          );
          lift.onfinish = () => (item.el.style.zIndex = "");
        }
      }
      for (const item of gone) {
        burst(item.sq, item.type);
        item.el.classList.add("taken");
        setTimeout(() => item.el.remove(), 360);
      }
      list = keep.map(([item]) => item);
      born.forEach((piece) => add(piece, 0));
    }
    const lastFrom = next.last?.slice(0, 2), lastTo = next.last?.slice(2, 4);
    for (const [sq, cell] of Object.entries(squares)) {
      const piece = next.pieces[sq];
      cell.classList.toggle("selected", sq === next.selected);
      cell.classList.toggle("last", sq === lastFrom || sq === lastTo);
      cell.classList.toggle("target", !piece && next.targets.includes(sq));
      cell.classList.toggle("take", !!piece && next.targets.includes(sq));
      cell.classList.toggle("check", sq === next.check);
      cell.classList.toggle("mine", next.movable.has(sq));
      cell.setAttribute("aria-label", sq + (piece ? ", " + (piece === piece.toUpperCase() ? "белые " : "чёрные ") + PIECE_NAMES[piece.toLowerCase()] : ""));
    }
    for (const item of list) {
      item.el.classList.toggle("selected", item.sq === next.selected);
      item.el.classList.toggle("toppled", item.sq === next.mated);
    }
    if (moved && lastTo) {
      squares[lastTo].classList.remove("landed");
      void squares[lastTo].offsetWidth;
      squares[lastTo].classList.add("landed");
    }
  }

  // Press selects at once; the piece can then be dragged or a square tapped.
  const cellAt = (x, y) => document.elementFromPoint(x, y)?.closest("[data-sq]");
  root.addEventListener("pointerdown", (event) => {
    const cell = event.target.closest("[data-sq]");
    if (!cell || !state || event.button > 0) return;
    const sq = cell.dataset.sq;
    const mine = state.movable.has(sq);
    drag = { sq, x: event.clientX, y: event.clientY, id: event.pointerId, mine, was: state.selected === sq, moved: false, item: list.find((p) => p.sq === sq) };
    if (mine) {
      root.setPointerCapture(event.pointerId);
      if (!drag.was) onPick(sq);
    }
  });
  root.addEventListener("pointermove", (event) => {
    if (!drag?.mine || event.pointerId !== drag.id || !drag.item) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 8) return;
    drag.moved = true;
    const box = layer.getBoundingClientRect(), size = box.width / 8;
    drag.item.el.classList.add("dragging");
    // a little above the finger, so the piece stays visible
    drag.item.el.style.transform = `translate(${event.clientX - box.left - size / 2}px,${event.clientY - box.top - size * 0.85}px)`;
    const over = cellAt(event.clientX, event.clientY);
    for (const cell of Object.values(squares)) cell.classList.toggle("over", cell === over);
  });
  const finish = (event, cancelled) => {
    if (!drag || event.pointerId !== drag.id) return;
    const { sq, mine, was, moved, item } = drag;
    drag = null;
    for (const cell of Object.values(squares)) cell.classList.remove("over");
    const to = cancelled ? null : cellAt(event.clientX, event.clientY)?.dataset.sq;
    if (moved && item) {
      item.el.classList.remove("dragging");
      place(item);
      if (to && to !== sq) onPick(to);
    } else if (to === sq && (!mine || was)) onPick(sq);
  };
  root.addEventListener("pointerup", (event) => finish(event, false));
  root.addEventListener("pointercancel", (event) => finish(event, true));
  // keyboard activation only; pointers are handled above
  root.addEventListener("click", (event) => {
    const cell = event.target.closest("[data-sq]");
    if (cell && event.detail === 0) onPick(cell.dataset.sq);
  });

  return { update };
}
