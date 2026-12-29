// games-modern.js — one-shot games: Upgrade, Cases, Pickaxe, Plinko, Wheel,
// Suit and Card duel. Odds come from S.data.config.games (src/instant.js).

const MODERN_GAMES = ["upgrade", "cases", "pickaxe", "plinko", "wheel", "suit", "duel", "scratch"];
const modern = {
  bet: 20, busy: false, last: {},
  pick: { upgrade: 2, cases: "wood", suit: "red", duel: "left" },
};
const mult = (m) => "×" + Number(m);

function tierColor(m) {
  return m >= 10 ? "#ffc053" : m >= 4 ? "#ff6fb1" : m >= 1.5 ? "#b16bff" : m >= 1 ? "#5fb2ff" : "#7b8794";
}

function optionButtons(game, options) {
  return `<div class="mg-options">${options.map(([value, label, hint]) =>
    `<button type="button" data-pick="${escapeAttr(String(value))}" aria-pressed="${String(modern.pick[game]) === String(value)}">${game === "cases" ? chestArt(value) : ""}${escapeHtml(label)}${hint ? `<small>${escapeHtml(hint)}</small>` : ""}</button>`
  ).join("")}</div>`;
}

// ---- Artwork (all inline SVG, so it scales and needs no downloads) ----

const SCRATCH_PRIZES = {
  candy: `<path d="M17 42V18a10 10 0 0 1 20 0v3" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round"/><path d="M17 42V18a10 10 0 0 1 20 0v3" fill="none" stroke="#e2475a" stroke-width="9" stroke-dasharray="6 7"/>`,
  bauble: `<rect x="19" y="6" width="10" height="8" rx="2" fill="#ffc053"/><circle cx="24" cy="28" r="15" fill="#4a90ff"/><path d="M10 26q14 8 28 0" fill="none" stroke="#cfe4ff" stroke-width="3"/><circle cx="18" cy="22" r="4" fill="#fff" opacity=".6"/>`,
  gift: `<rect x="9" y="20" width="30" height="21" rx="3" fill="#2fbf86"/><rect x="7" y="14" width="34" height="9" rx="3" fill="#43d79c"/><path d="M21 14h6v27h-6z" fill="#ffd465"/><path d="M24 14c-12-12-16 2 0 0 16 2 12-12 0 0z" fill="#ffc053"/>`,
  star: `<path d="M24 4l6 13 14 2-10 10 3 14-13-7-13 7 3-14L4 19l14-2z" fill="#ffd465" stroke="#b9791c" stroke-width="2" stroke-linejoin="round"/>`,
  clover: `<g fill="#43d79c" stroke="#11715a" stroke-width="2">${[0, 90, 180, 270].map((a) => `<path transform="rotate(${a} 24 24)" d="M24 23C14 18 12 5 19 5c3 0 5 3 5 5 0-2 2-5 5-5 7 0 5 13-5 18z"/>`).join("")}</g><circle cx="24" cy="24" r="4" fill="#ffd465"/>`,
};
const prizeArt = (symbol) => `<svg viewBox="0 0 48 48" aria-hidden="true">${SCRATCH_PRIZES[symbol]}</svg>`;

function ticket(table, result) {
  const cells = result?.cells || Array(9).fill("");
  return `<div class="ticket"><div class="ticket-head">С новым 2027 годом</div>
    <div class="ticket-field">${cells.map((s) => `<span class="${result && s === result.symbol ? "win" : ""}">${s ? prizeArt(s) : "?"}</span>`).join("")}</div></div>`;
}

// Silver layer over the prizes; resolves once enough is scratched off.
function scratchOff(stage) {
  return new Promise((resolve) => {
    const field = $(".ticket-field", stage);
    const canvas = document.createElement("canvas");
    canvas.className = "ticket-cover";
    canvas.setAttribute("aria-label", "Защитный слой, сотри пальцем");
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = field.clientWidth, h = field.clientHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    field.append(canvas);
    const g = canvas.getContext("2d", { willReadFrequently: true });
    g.scale(dpr, dpr);
    const silver = g.createLinearGradient(0, 0, w, h);
    [["#b9c4cf", 0], ["#eef3f7", 0.35], ["#aab6c2", 0.55], ["#dfe6ec", 0.8], ["#9aa7b4", 1]].forEach(([c, at]) => silver.addColorStop(at, c));
    g.fillStyle = silver;
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#6b7884";
    g.font = "700 16px system-ui";
    g.textAlign = "center";
    g.fillText("Сотри пальцем", w / 2, h / 2 + 5);
    g.globalCompositeOperation = "destination-out";
    g.lineWidth = 34;
    g.lineCap = g.lineJoin = "round";
    const all = document.createElement("button");
    all.type = "button";
    all.className = "ticket-all";
    all.textContent = "Открыть всё";
    stage.append(all);
    let last = null, strokes = 0, finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearInterval(watch);
      all.remove();
      canvas.classList.add("gone");
      setTimeout(() => { canvas.remove(); resolve(); }, 350);
    };
    // leaving the game must not leave the round hanging
    const watch = setInterval(() => { if (!canvas.isConnected || S.game !== "scratch") finish(); }, 300);
    const cleared = () => {
      const data = g.getImageData(0, 0, canvas.width, canvas.height).data;
      let open = 0, total = 0;
      for (let i = 3; i < data.length; i += 64) { total++; if (data[i] < 40) open++; }
      return open / total;
    };
    const rub = (event) => {
      const box = canvas.getBoundingClientRect();
      const x = event.clientX - box.left, y = event.clientY - box.top;
      g.beginPath();
      g.moveTo(last ? last[0] : x, last ? last[1] : y);
      g.lineTo(x + 0.1, y);
      g.stroke();
      last = [x, y];
      if (++strokes % 8 === 0) { buzz(8); if (cleared() > 0.55) finish(); }
    };
    canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); last = null; rub(e); });
    canvas.addEventListener("pointermove", (e) => { if (e.buttons || e.pointerType === "touch") rub(e); });
    canvas.addEventListener("pointerup", () => { if (cleared() > 0.55) finish(); });
    all.addEventListener("click", finish);
  });
}

const CASE_STEP = 100; // item width + gap, keep in sync with .case-item / .case-strip
const CASE_WIN = 30; // position of the real drop in the strip
const caseCenter = (i) => `translateX(${-(i * CASE_STEP + CASE_STEP / 2 - 4)}px)`;

function lootArt(m) {
  const c = tierColor(m);
  const shape = m >= 10
    ? `<path d="M8 40L4 14l13 11 7-17 7 17 13-11-4 26z" fill="${c}"/><rect x="8" y="41" width="32" height="4" rx="2" fill="${c}"/>`
    : m >= 4
      ? `<path d="M24 3l6 14 15 1-12 10 4 15-13-8-13 8 4-15L3 18l15-1z" fill="${c}"/>`
      : m >= 1.5
        ? `<path d="M13 8h22l9 12-20 24L4 20z" fill="${c}"/><path d="M4 20h40L24 44zM13 8l5 12 6-12 6 12 5-12" fill="none" stroke="#fff" stroke-opacity=".45"/>`
        : m >= 1
          ? `<g fill="${c}"><circle cx="17" cy="17" r="10"/><circle cx="31" cy="17" r="10"/><circle cx="17" cy="31" r="10"/><circle cx="31" cy="31" r="10"/></g>`
          : `<circle cx="24" cy="24" r="17" fill="${c}"/><circle cx="24" cy="24" r="11" fill="none" stroke="#fff" stroke-opacity=".4" stroke-width="3"/>`;
  return `<svg viewBox="0 0 48 48" aria-hidden="true">${shape}<ellipse cx="17" cy="14" rx="6" ry="3" fill="#fff" opacity=".35" transform="rotate(-30 17 14)"/></svg>`;
}

function caseItem(m) {
  return `<div class="case-item" style="--tier:${tierColor(m)}">${lootArt(m)}<b>${mult(m)}</b></div>`;
}

// Strip around the winning drop. Fillers only decorate, they never decide anything.
function caseStrip(drops, winner, random) {
  const total = drops.reduce((a, d) => a + d[1], 0);
  return Array.from({ length: CASE_WIN + 6 }, (_, i) => {
    if (i === CASE_WIN && winner != null) return caseItem(drops[winner][0]);
    if (!random) return caseItem(drops[(i * 5 + 2) % drops.length][0]);
    let left = Math.random() * total;
    return caseItem(drops.find((d) => (left -= d[1]) < 0)?.[0] ?? drops[0][0]);
  }).join("");
}

function chestArt(id) {
  const [wood, band] = { wood: ["#a8693a", "#5b3a22"], steel: ["#9fb0bd", "#4d5d6b"], gold: ["#f4bd3d", "#9a6410"] }[id] || ["#888", "#444"];
  return `<svg class="chest" viewBox="0 0 48 40" aria-hidden="true"><path d="M5 17C5 8 12 4 24 4s19 4 19 13z" fill="${wood}"/><rect x="5" y="18" width="38" height="18" rx="3" fill="${wood}"/><path d="M5 17h38v4H5zM11 6h4v30h-4zM33 6h4v30h-4z" fill="${band}"/><rect x="20" y="15" width="8" height="10" rx="2" fill="#ffe08a"/></svg>`;
}

const BLOCK_COLORS = {
  dirt: ["#8a5a38", "#73482c", "#9d6a44"], stone: ["#7d858d", "#6a7178", "#939ba3"],
  coal: ["#6f767d", "#5d6369", "#23262a"], iron: ["#7d858d", "#6a7178", "#e0ad8a"],
  gold: ["#7d858d", "#6a7178", "#ffd23f"], diamond: ["#6d7880", "#59636b", "#4df3e6"],
  unknown: ["#4a5660", "#3d474f", "#58656f"],
};

// 8×8 pixel texture with a fixed pattern per block type.
function blockArt(id) {
  const [base, dark, accent] = BLOCK_COLORS[id];
  const ores = [9, 10, 18, 29, 30, 38, 41, 49, 50, 53, 45, 13];
  const ore = id !== "dirt" && id !== "stone" && id !== "unknown";
  let pixels = `<rect width="8" height="8" fill="${base}"/>`;
  for (let i = 0; i < 64; i++) {
    const n = (i * 37 + id.length * 11) % 17;
    const color = ore && ores.includes(i) ? accent : n < 4 ? dark : n > 14 ? (ore ? base : accent) : null;
    if (color) pixels += `<rect x="${i % 8}" y="${Math.floor(i / 8)}" width="1" height="1" fill="${color}"/>`;
  }
  return `<svg viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true">${pixels}</svg>`;
}

function mineCell(block) {
  if (!block) return `<div class="mine-block">${blockArt("unknown")}<b>?</b></div>`;
  return `<div class="mine-block open ${block.id}${block.mult >= 1 ? " rare" : ""}">${blockArt(block.id)}<b>${block.mult ? mult(block.mult) : "—"}</b><small>${block.name}</small></div>`;
}

const PICKAXE_ART = `<svg class="pickaxe-tool" viewBox="0 0 64 64" aria-hidden="true"><path d="M29 24l7 1-4 37h-7z" fill="#9b6a3c"/><path d="M4 30C10 12 24 5 34 6s22 8 26 24c-9-9-18-12-27-12S13 21 4 30z" fill="#57e3da" stroke="#0d5f62" stroke-width="2"/></svg>`;

const pegX = (row, i) => 110 - row * 9.5 + i * 19;
const binX = (bin, rows) => pegX(rows, bin);

function plinkoSvg(rows, bin) {
  let pegs = "";
  for (let row = 0; row < rows; row++) {
    for (let i = 0; i <= row; i++) {
      pegs += `<circle class="peg" data-peg="${row}-${i}" cx="${pegX(row, i)}" cy="${24 + row * 18}" r="3.2"/>`;
    }
  }
  const [x, y] = bin == null ? [110, 8] : [binX(bin, rows), 204];
  return `<svg class="plinko-board" viewBox="0 0 220 216" aria-hidden="true">
    <defs><radialGradient id="ball" cx=".35" cy=".3"><stop offset="0" stop-color="#fff6cf"/><stop offset=".5" stop-color="#ffc53d"/><stop offset="1" stop-color="#e2661f"/></radialGradient></defs>
    ${pegs}<circle class="plinko-ball" cx="${x}" cy="${y}" r="7" fill="url(#ball)"/></svg>`;
}

const heat = (m) => (m >= 10 ? "#ff3d6e" : m >= 4 ? "#ff6b3d" : m >= 1.5 ? "#ff9f2e" : m >= 1 ? "#ffc53d" : "#8f7cff");

const wheelAngle = (index, sectors) => 1800 - (index + 0.5) * (360 / sectors);

function wheelSvg(sectors, index) {
  const step = 360 / sectors.length;
  const point = (angle, r) => {
    const a = (angle - 90) * Math.PI / 180;
    return `${(110 + r * Math.cos(a)).toFixed(2)} ${(110 + r * Math.sin(a)).toFixed(2)}`;
  };
  const rotate = index == null ? 0 : wheelAngle(index, sectors.length);
  const sector = (m, i) =>
    `<path class="sector${i === index ? " hit" : ""}" d="M110 110L${point(i * step, 94)}A94 94 0 0 1 ${point((i + 1) * step, 94)}Z" fill="${m ? tierColor(m) : i % 2 ? "#232a4a" : "#2c3459"}" stroke="#fff" stroke-opacity=".18"/>` +
    `<text transform="rotate(${(i + 0.5) * step} 110 110)" x="110" y="30" text-anchor="middle" font-size="11" font-weight="800" fill="#fff">${m}</text>`;
  const lamps = Array.from({ length: 24 }, (_, i) => {
    const [x, y] = point(i * 15, 101.5).split(" ");
    return `<circle class="lamp${i % 2 ? " odd" : ""}" cx="${x}" cy="${y}" r="2.6"/>`;
  }).join("");
  return `<svg viewBox="0 0 220 220" aria-hidden="true">
    <defs><linearGradient id="rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe59a"/><stop offset=".5" stop-color="#c98a1c"/><stop offset="1" stop-color="#ffd465"/></linearGradient>
    <radialGradient id="shade"><stop offset=".3" stop-color="#000" stop-opacity=".35"/><stop offset=".65" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".25"/></radialGradient></defs>
    <circle cx="110" cy="110" r="108" fill="url(#rim)"/><circle cx="110" cy="110" r="96" fill="#14182e"/>
    <g class="wheel-turn" style="transform-origin:110px 110px;transform:rotate(${rotate}deg)">${sectors.map(sector).join("")}</g>
    <circle cx="110" cy="110" r="94" fill="url(#shade)" pointer-events="none"/>${lamps}
    <circle cx="110" cy="110" r="27" fill="url(#rim)"/><circle cx="110" cy="110" r="21" fill="#14182e"/>
    <g fill="#72e9b5"><circle cx="104" cy="104" r="6"/><circle cx="116" cy="104" r="6"/><circle cx="104" cy="116" r="6"/><circle cx="116" cy="116" r="6"/></g></svg>`;
}

function mgCard(card, extra = "") {
  const red = card && (card.suit === "♥" || card.suit === "♦");
  const face = card
    ? `<span class="mg-face${red ? " red" : ""}"><em>${escapeHtml(card.rank)}<br>${card.suit}</em><i>${card.suit}</i><em>${escapeHtml(card.rank)}<br>${card.suit}</em></span>`
    : '<span class="mg-face"></span>';
  return `<div class="mg-flip${card ? " open" : ""} ${extra}"><div>${'<span class="mg-back">♣</span>'}${face}</div></div>`;
}

const RING = 2 * Math.PI * 92;

// Stage markup: idle when result is null, finished state otherwise.
const modernStage = {
  scratch: (t, result) => ticket(t, result),
  upgrade(t, result) {
    const target = result?.target ?? modern.pick.upgrade;
    const chance = t.rtp / target;
    const ticks = Array.from({ length: 60 }, (_, i) => `<line x1="110" y1="2" x2="110" y2="${i % 5 ? 6 : 9}" transform="rotate(${i * 6} 110 110)"/>`).join("");
    return `<div class="ring-box"><svg viewBox="0 0 220 220" aria-hidden="true">
        <defs><linearGradient id="zone" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b6ff6e"/><stop offset="1" stop-color="#12d6a0"/></linearGradient></defs>
        <g class="ring-ticks">${ticks}</g><circle class="ring-track" cx="110" cy="110" r="92"/>
        <circle class="ring-zone" cx="110" cy="110" r="92" stroke-dasharray="${(chance * RING).toFixed(1)} ${RING.toFixed(1)}" transform="rotate(-90 110 110)"/></svg>
      <div class="ring-hole"><b>${(chance * 100).toFixed(1)}%</b><small>${fmt(modern.bet)} → <strong>${fmt(Math.floor(modern.bet * target))}</strong></small></div>
      <div class="ring-arm" style="transform:rotate(${result ? result.point * 360 : 0}deg)"></div></div>`;
  },
  cases(t, result) {
    const drops = t[result?.case ?? modern.pick.cases].drops;
    return `<div class="case-window${result ? " done" : ""}"><div class="case-strip" style="transform:${caseCenter(result ? CASE_WIN : 3)}">${caseStrip(drops, result?.index ?? null, false)}</div></div>`;
  },
  pickaxe(t, result) {
    const mined = result ? result.mined.map((i) => t.blocks[i]) : Array(t.strikes).fill(null);
    const total = result ? mined.reduce((sum, b) => sum + Math.round(b.mult * 100), 0) / 100 : 0;
    return `<div class="mine-total">Добыча <b>${mult(total)}</b></div><div class="mine-shaft">${mined.map(mineCell).join("")}${PICKAXE_ART}</div>`;
  },
  plinko(t, result) {
    return `${plinkoSvg(t.rows, result?.bin)}<div class="plinko-bins">${t.bins.map((m, i) => `<span style="--heat:${heat(m)}" class="${result?.bin === i ? "on" : ""}">${m}</span>`).join("")}</div>`;
  },
  wheel(t, result) {
    return `<div class="wheel-box">${wheelSvg(t.sectors, result?.index)}<div class="wheel-pin"></div></div>`;
  },
  suit(t, result) {
    return `<div class="suit-orbit" aria-hidden="true"><span>♠</span><span>♥</span><span>♣</span><span>♦</span></div><div class="mg-cards">${mgCard(result?.card, "big")}</div>`;
  },
  duel(t, result) {
    const side = (key, label) => {
      const state = !result ? "" : result.winner === key ? "winner" : result.winner === "tie" ? "" : "loser";
      return `<figure class="${key} ${state}">${mgCard(result?.[key])}<figcaption>${label}</figcaption></figure>`;
    };
    return `<div class="mg-cards">${side("left", "Левая")}<span class="vs">${result?.winner === "tie" ? "=" : "VS"}</span>${side("right", "Правая")}</div>`;
  },
};

// Win/lose colouring of the stage, plus a burst of confetti for a profit.
function decorateStage(stage, multiplier) {
  if (!stage) return;
  stage.dataset.state = multiplier > 1 ? "win" : multiplier === 1 ? "even" : "lose";
  if (multiplier <= 1 || reduceMotion()) return;
  const colors = ["#ffd465", "#72e9b5", "#ff6fb1", "#5fb2ff", "#b16bff"];
  const count = multiplier >= 4 ? 46 : 22;
  stage.insertAdjacentHTML("beforeend", `<div class="confetti" aria-hidden="true">${Array.from({ length: count }, (_, i) => {
    const angle = Math.random() * Math.PI * 2;
    const reach = 60 + Math.random() * 130;
    return `<i style="--dx:${(Math.cos(angle) * reach).toFixed(0)}px;--dy:${(Math.sin(angle) * reach).toFixed(0)}px;--c:${colors[i % colors.length]};--d:${(Math.random() * 120).toFixed(0)}ms"></i>`;
  }).join("")}</div>`);
}

const modernControls = {
  scratch: (t) => `<div class="mg-odds">${t.prizes.filter((p) => p[0]).map(([m, , s]) => `<span class="with-art">${prizeArt(s)}три = ${mult(m)}</span>`).join("")}</div>`,
  upgrade: (t) => optionButtons("upgrade", t.targets.map((m) => [m, mult(m), (t.rtp / m * 100).toFixed(1) + "%"])),
  cases: (t) => optionButtons("cases", Object.entries(t).map(([id, c]) => [id, c.name, "до " + mult(Math.max(...c.drops.map((d) => d[0])))])) +
    `<div class="mg-odds">${t[modern.pick.cases].drops.map(([m, w]) => `<span style="border-color:${tierColor(m)}">${mult(m)} · ${w / 10}%</span>`).join("")}</div>`,
  pickaxe: (t) => `<div class="mg-odds">${t.blocks.map((b) => `<span class="with-art">${blockArt(b.id)}${b.name} ${mult(b.mult)} · ${b.weight / 10}%</span>`).join("")}</div>`,
  plinko: () => "",
  wheel: () => "",
  suit: (t) => optionButtons("suit", [["red", "Красная", mult(t.color)], ["black", "Чёрная", mult(t.color)],
    ...["♠", "♥", "♦", "♣"].map((s) => [s, s, mult(t.suit)])]),
  duel: (t) => optionButtons("duel", [["left", "Левая", mult(t.side)], ["tie", "Ничья", mult(t.tie)], ["right", "Правая", mult(t.side)]]) +
    `<p class="sheet-note">При ничьей ставка на сторону возвращается наполовину. Туз старший.</p>`,
};

function modernBanner(round) {
  const net = round.payout - round.bet;
  return `<div role="status" class="result-banner ${resultTone(round)}">${roundSummary(round)}<div class="rb-sub">${mult(round.result.multiplier)}</div>${shareBtnHtml(GAMES.find((g) => g.id === round.game).name, net, mult(round.result.multiplier))}</div>`;
}

function renderModern() {
  const game = S.game;
  const cfg = S.data.config;
  const table = cfg.games[game];
  const body = $("#game-body");
  const last = modern.last[game];
  const action = { cases: "Открыть кейс", pickaxe: "Копать", plinko: "Бросить шарик", scratch: "Купить билет", suit: "Открыть карту", duel: "Раздать" }[game] || "Крутить";
  body.innerHTML = `
    <div class="mg-stage" data-game="${game}">${modernStage[game](table, last?.result ?? null)}</div>
    <div id="mg-banner">${last ? modernBanner(last) : ""}</div>
    <div class="panel mt14 mg-panel" data-game="${game}">
      ${modernControls[game](table)}
      <p class="sheet-note">Лимит выплаты — ${fmt(cfg.maxWin)} фишек.</p>
    </div>
    <div class="game-dock mg-dock" data-game="${game}">
      ${betRow("mg-bet", modern.bet, cfg.minBet, cfg.maxBet)}
      <md-filled-button class="btn btn-primary btn-lg dock-go" id="mg-play">${action}</md-filled-button>
    </div>`;
  wireBetRow(body, "mg-bet", (v) => {
    modern.bet = v;
    if (game === "upgrade" && !modern.busy) { delete modern.last[game]; delete $(".mg-stage", body).dataset.state; $(".mg-stage", body).innerHTML = modernStage.upgrade(table, null); $("#mg-banner", body).innerHTML = ""; }
  });
  $$("[data-pick]", body).forEach((b) => b.addEventListener("click", () => {
    if (modern.busy) return;
    modern.pick[game] = game === "upgrade" ? Number(b.dataset.pick) : b.dataset.pick;
    delete modern.last[game];
    renderModern();
  }));
  $("#mg-play", body).addEventListener("click", playModern);
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function spinTo(element, keyframes, ms) {
  if (!element?.animate) return;
  element.animate(keyframes, { duration: ms, easing: "cubic-bezier(.12,.7,.18,1)", fill: "forwards" });
  await pause(ms);
}

// A ball hop between two pegs: falls under "gravity" with a small bounce up.
function hop(ball, from, to, ms) {
  return new Promise((resolve) => {
    const start = performance.now();
    const frame = (now) => {
      const p = Math.min(1, (now - start) / ms);
      ball.setAttribute("cx", from[0] + (to[0] - from[0]) * p);
      ball.setAttribute("cy", from[1] + (to[1] - from[1]) * p * p - Math.sin(p * Math.PI) * 7);
      if (p < 1 && ball.isConnected) requestAnimationFrame(frame);
      else resolve();
    };
    requestAnimationFrame(frame);
  });
}

async function flipCard(flip, card) {
  if (!flip) return;
  flip.outerHTML = mgCard(card, "pending " + [...flip.classList].filter((c) => c === "big").join(""));
}

const modernAnimate = {
  async scratch(stage, t, result) {
    stage.innerHTML = ticket(t, result);
    $$(".ticket-field span", stage).forEach((s) => s.classList.remove("win"));
    await scratchOff(stage);
    stage.innerHTML = ticket(t, result);
  },
  async upgrade(stage, t, result) {
    stage.innerHTML = modernStage.upgrade(t, { ...result, point: 0 });
    stage.classList.add("live");
    await spinTo($(".ring-arm", stage), [{ transform: "rotate(0deg)" }, { transform: `rotate(${1440 + result.point * 360}deg)` }], 3400);
    $(".ring-arm", stage).style.transform = `rotate(${result.point * 360}deg)`;
    $(".ring-arm", stage).getAnimations?.().forEach((a) => a.cancel());
  },
  async cases(stage, t, result) {
    stage.innerHTML = `<div class="case-window"><div class="case-strip">${caseStrip(t[result.case].drops, result.index, true)}</div></div>`;
    const strip = $(".case-strip", stage);
    // stop slightly off-centre, then settle on the item
    const jitter = Math.round(Math.random() * 60) - 30;
    await spinTo(strip, [{ transform: caseCenter(2) }, { transform: `${caseCenter(CASE_WIN)} translateX(${jitter}px)` }], 4200);
    await spinTo(strip, [{ transform: `${caseCenter(CASE_WIN)} translateX(${jitter}px)` }, { transform: caseCenter(CASE_WIN) }], 300);
    $(".case-window", stage).classList.add("done");
  },
  async pickaxe(stage, t, result) {
    stage.innerHTML = modernStage.pickaxe(t, null);
    const shaft = $(".mine-shaft", stage);
    const tool = $(".pickaxe-tool", stage);
    let total = 0;
    for (const [i, index] of result.mined.entries()) {
      const cell = $$(".mine-block", stage)[i];
      tool.style.opacity = 1;
      tool.style.left = `${cell.offsetLeft + cell.offsetWidth - 34}px`;
      tool.style.top = `${cell.offsetTop - 18}px`;
      tool.animate?.([{ transform: "rotate(35deg)" }, { transform: "rotate(-55deg)" }], { duration: 260, easing: "ease-in" });
      await pause(260);
      const block = t.blocks[index];
      cell.outerHTML = mineCell(block);
      $$(".mine-block", shaft)[i].classList.add("hit");
      total += Math.round(block.mult * 100);
      $(".mine-total b", stage).textContent = mult(total / 100);
      sfx("click"); buzz(block.mult >= 1 ? 60 : 20);
      await pause(220);
    }
    tool.style.opacity = 0;
    await pause(250);
  },
  async plinko(stage, t, result) {
    stage.innerHTML = modernStage.plinko(t, null);
    const ball = $(".plinko-ball", stage);
    let index = 0;
    let at = [110, 8];
    for (const [row, step] of result.path.entries()) {
      const next = [pegX(row, index), 24 + row * 18 - 9];
      await hop(ball, at, next, 190);
      $(`[data-peg="${row}-${index}"]`, stage)?.classList.add("lit");
      sfx("click");
      at = next;
      index += step;
    }
    await hop(ball, at, [binX(result.bin, t.rows), 204], 260);
    $$(".plinko-bins span", stage)[result.bin]?.classList.add("on");
    await pause(250);
  },
  async wheel(stage, t, result) {
    stage.innerHTML = modernStage.wheel(t, null);
    stage.classList.add("live");
    const angle = wheelAngle(result.index, t.sectors.length);
    await spinTo($(".wheel-turn", stage), [{ transform: "rotate(0deg)" }, { transform: `rotate(${angle}deg)` }], 4000);
    $$(".sector", stage)[result.index]?.classList.add("hit");
    stage.classList.remove("live");
  },
  async suit(stage, t, result) {
    stage.innerHTML = modernStage.suit(t, null);
    await pause(200);
    await flipCard($(".mg-flip", stage), result.card);
    await pause(750);
  },
  async duel(stage, t, result) {
    stage.innerHTML = modernStage.duel(t, null);
    await pause(150);
    await flipCard($(".left .mg-flip", stage), result.left);
    await pause(700);
    await flipCard($(".right .mg-flip", stage), result.right);
    await pause(750);
    stage.innerHTML = modernStage.duel(t, result);
  },
};

async function playModern() {
  if (modern.busy) return;
  const game = S.game;
  const pick = modern.pick[game];
  const extra = game === "upgrade" ? { target: pick } : game === "cases" ? { case: pick } : { pick };
  modern.busy = true;
  $("#mg-play").disabled = true;
  $("#mg-banner").innerHTML = "";
  const before = $(".mg-stage");
  if (before) { delete before.dataset.state; $(".confetti", before)?.remove(); }
  try {
    const data = await api(`/api/games/${game}`, { bet: modern.bet, idem: crypto.randomUUID(), ...extra });
    const table = data.config.games[game];
    const stage = S.game === game ? $(".mg-stage") : null;
    // The balance is applied after the animation so it does not give the result away.
    if (stage && (game === "scratch" || !reduceMotion())) await modernAnimate[game](stage, table, data.round.result);
    modern.last[game] = data.round;
    apply(data);
    if (S.game === game) {
      const final = $(".mg-stage");
      // Keep the animated picture; only still views need a redraw.
      if ((reduceMotion() && game !== "scratch") || final !== stage) final.innerHTML = modernStage[game](table, data.round.result);
      decorateStage(final, data.round.result.multiplier);
      $("#mg-banner").innerHTML = modernBanner(data.round);
    }
  } catch (error) {
    toast(error.message);
  } finally {
    modern.busy = false;
    const button = $("#mg-play");
    if (button) button.disabled = false;
  }
}

// Recomputes a finished round from its seeds for the fairness page.
function verifyModern(round, stream) {
  const t = S.data.config.games[round.game];
  const r = round.result;
  const weighted = (f, weights) => {
    let left = f * weights.reduce((a, b) => a + b, 0);
    const i = weights.findIndex((w) => (left -= w) < 0);
    return i < 0 ? weights.length - 1 : i;
  };
  const suits = ["♠", "♥", "♦", "♣"];
  const ranks = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
  const card = (a, b) => ranks[Math.floor(a * 13)] + suits[Math.floor(b * 4)];
  const shown = (c) => c.rank + c.suit;
  let ok = false;
  if (round.game === "upgrade") ok = stream[0] === r.point;
  if (round.game === "cases") ok = weighted(stream[0], t[r.case].drops.map((d) => d[1])) === r.index;
  if (round.game === "pickaxe") ok = r.mined.every((v, i) => weighted(stream[i], t.blocks.map((b) => b.weight)) === v);
  if (round.game === "plinko") ok = r.path.every((v, i) => (stream[i] < 0.5 ? 0 : 1) === v);
  if (round.game === "wheel") ok = Math.floor(stream[0] * t.sectors.length) === r.index;
  if (round.game === "suit") ok = card(stream[0], stream[1]) === shown(r.card);
  if (round.game === "scratch") ok = weighted(stream[0], t.prizes.map((p) => p[1])) === r.prize;
  if (round.game === "duel") ok = card(stream[0], stream[1]) === shown(r.left) && card(stream[2], stream[3]) === shown(r.right);
  return `исход: ${ok ? "совпал ✓" : "не совпал ✗"}`;
}
