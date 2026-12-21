// games-modern.js — one-shot games: Upgrade, Cases, Pickaxe, Plinko, Wheel,
// Suit and Card duel. Odds come from S.data.config.games (src/instant.js).

const MODERN_GAMES = ["upgrade", "cases", "pickaxe", "plinko", "wheel", "suit", "duel"];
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
    `<button type="button" data-pick="${escapeAttr(String(value))}" aria-pressed="${String(modern.pick[game]) === String(value)}">${escapeHtml(label)}${hint ? `<small>${escapeHtml(hint)}</small>` : ""}</button>`
  ).join("")}</div>`;
}

function caseItem(m) {
  return `<div class="case-item" style="--tier:${tierColor(m)}">${mult(m)}</div>`;
}

function wheelSvg(sectors) {
  const step = 360 / sectors.length;
  const point = (angle, r) => {
    const a = (angle - 90) * Math.PI / 180;
    return `${(100 + r * Math.cos(a)).toFixed(2)} ${(100 + r * Math.sin(a)).toFixed(2)}`;
  };
  return `<svg viewBox="0 0 200 200" aria-hidden="true"><g class="wheel-turn" style="transform-origin:100px 100px">${sectors.map((m, i) =>
    `<path d="M100 100L${point(i * step, 98)}A98 98 0 0 1 ${point((i + 1) * step, 98)}Z" fill="${m ? tierColor(m) : "#26323a"}" stroke="#0e1b18"/>` +
    `<text transform="rotate(${(i + 0.5) * step} 100 100)" x="100" y="17" text-anchor="middle" font-size="9" font-weight="700" fill="#fff">${m}</text>`
  ).join("")}<circle cx="100" cy="100" r="26" fill="#0e1b18"/></g></svg>`;
}

function plinkoSvg(rows) {
  let pegs = "";
  for (let row = 0; row < rows; row++) {
    for (let i = 0; i <= row; i++) pegs += `<circle cx="${110 - row * 10 + i * 20}" cy="${20 + row * 18}" r="2.5" fill="#8fa3ad"/>`;
  }
  return `<svg class="plinko-board" viewBox="0 0 220 210" aria-hidden="true">${pegs}<circle class="plinko-ball" cx="110" cy="6" r="6" fill="#ffc053"/></svg>`;
}

// Stage markup: idle when result is null, finished state otherwise.
const modernStage = {
  upgrade(t, result) {
    const target = result?.target ?? modern.pick.upgrade;
    const chance = t.rtp / target;
    const deg = chance * 360;
    return `<div class="ring-box"><div class="ring-face" style="background:conic-gradient(#2ecc71 ${deg}deg,#26323a ${deg}deg)"></div>
      <div class="ring-hole"><b>${(chance * 100).toFixed(1)}%</b><small>${fmt(modern.bet)} → ${fmt(Math.floor(modern.bet * target))}</small></div>
      <div class="ring-arm" style="transform:rotate(${result ? result.point * 360 : 0}deg)"></div></div>`;
  },
  cases(t, result) {
    const drops = t[result?.case ?? modern.pick.cases].drops;
    const shown = result ? [drops[result.index][0]] : drops.map((d) => d[0]);
    return `<div class="case-window"><div class="case-strip" style="justify-content:center;width:100%">${shown.slice(0, 4).map(caseItem).join("")}</div></div>`;
  },
  pickaxe(t, result) {
    return `<div class="mine-shaft">${Array.from({ length: t.strikes }, (_, i) => {
      const block = result ? t.blocks[result.mined[i]] : null;
      return block
        ? `<div class="mine-block ${block.id}"><span>${block.name}</span><span>${block.mult ? mult(block.mult) : "—"}</span></div>`
        : `<div class="mine-block"><span>Блок ${i + 1}</span><span>?</span></div>`;
    }).join("")}</div>`;
  },
  plinko(t, result) {
    return `${plinkoSvg(t.rows)}<div class="plinko-bins">${t.bins.map((m, i) => `<span class="${result?.bin === i ? "on" : ""}">${m}</span>`).join("")}</div>`;
  },
  wheel(t) {
    return `<div class="wheel-box">${wheelSvg(t.sectors)}<div class="wheel-pin"></div></div>`;
  },
  suit(t, result) {
    return `<div class="mg-cards">${result ? bjCardHtml(result.card) : '<span class="bj-card back"></span>'}</div>`;
  },
  duel(t, result) {
    const side = (key, label) => `<figure>${result ? bjCardHtml(result[key]) : '<span class="bj-card back"></span>'}<figcaption>${label}</figcaption></figure>`;
    return `<div class="mg-cards">${side("left", "Левая")}${side("right", "Правая")}</div>`;
  },
};

const modernControls = {
  upgrade: (t) => optionButtons("upgrade", t.targets.map((m) => [m, mult(m), (t.rtp / m * 100).toFixed(1) + "%"])),
  cases: (t) => optionButtons("cases", Object.entries(t).map(([id, c]) => [id, c.name, "до " + mult(Math.max(...c.drops.map((d) => d[0])))])) +
    `<div class="mg-odds">${t[modern.pick.cases].drops.map(([m, w]) => `<span style="border-color:${tierColor(m)}">${mult(m)} · ${w / 10}%</span>`).join("")}</div>`,
  pickaxe: (t) => `<div class="mg-odds">${t.blocks.map((b) => `<span>${b.name} ${mult(b.mult)} · ${b.weight / 10}%</span>`).join("")}</div>`,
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
  const action = { cases: "Открыть кейс", pickaxe: "Копать", plinko: "Бросить шарик", suit: "Открыть карту", duel: "Раздать" }[game] || "Крутить";
  body.innerHTML = `
    <div class="mg-stage">${modernStage[game](table, last?.result ?? null)}</div>
    <div id="mg-banner">${last ? modernBanner(last) : ""}</div>
    <div class="panel mt14">
      ${modernControls[game](table)}
      <div class="field mt14"><span>Ставка</span></div>
      ${betRow("mg-bet", modern.bet, cfg.minBet, cfg.maxBet)}
      <md-filled-button class="btn btn-primary btn-lg mt14" id="mg-play">${action}</md-filled-button>
      <p class="sheet-note">Лимит выплаты — ${fmt(cfg.maxWin)} фишек.</p>
    </div>`;
  wireBetRow(body, "mg-bet", (v) => {
    modern.bet = v;
    if (game === "upgrade" && !modern.busy) { delete modern.last[game]; $(".mg-stage", body).innerHTML = modernStage.upgrade(table, null); $("#mg-banner", body).innerHTML = ""; }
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

const modernAnimate = {
  async upgrade(stage, t, result) {
    stage.innerHTML = modernStage.upgrade(t, { ...result, point: 0 });
    await spinTo($(".ring-arm", stage), [{ transform: "rotate(0deg)" }, { transform: `rotate(${1440 + result.point * 360}deg)` }], 3200);
  },
  async cases(stage, t, result) {
    const drops = t[result.case].drops;
    const weights = drops.map((d) => d[1]);
    const total = weights.reduce((a, b) => a + b, 0);
    // Filler items follow the real drop odds; only the look, not the result.
    const filler = () => {
      let left = Math.random() * total;
      return drops.find((d) => (left -= d[1]) < 0)?.[0] ?? drops[0][0];
    };
    const items = Array.from({ length: 36 }, (_, i) => (i === 30 ? drops[result.index][0] : filler()));
    stage.innerHTML = `<div class="case-window"><div class="case-strip">${items.map(caseItem).join("")}</div></div>`;
    const offset = 30 * 92 + 42 - $(".case-window", stage).clientWidth / 2;
    await spinTo($(".case-strip", stage), [{ transform: "translateX(0)" }, { transform: `translateX(${-offset}px)` }], 4000);
  },
  async pickaxe(stage, t, result) {
    stage.innerHTML = modernStage.pickaxe(t, null);
    const cells = $$(".mine-block", stage);
    for (const [i, index] of result.mined.entries()) {
      await pause(420);
      const block = t.blocks[index];
      cells[i].className = `mine-block hit ${block.id}`;
      cells[i].innerHTML = `<span>${block.name}</span><span>${block.mult ? mult(block.mult) : "—"}</span>`;
      sfx("click"); buzz(20);
    }
    await pause(300);
  },
  async plinko(stage, t, result) {
    stage.innerHTML = modernStage.plinko(t, null);
    const ball = $(".plinko-ball", stage);
    let x = 110;
    for (const [row, step] of result.path.entries()) {
      ball.setAttribute("cx", x);
      ball.setAttribute("cy", 12 + row * 18);
      await pause(180);
      x += step ? 10 : -10;
    }
    ball.setAttribute("cx", x);
    ball.setAttribute("cy", 196);
    await pause(250);
  },
  async wheel(stage, t, result) {
    stage.innerHTML = modernStage.wheel(t);
    const angle = 1800 - (result.index + 0.5) * (360 / t.sectors.length);
    await spinTo($(".wheel-turn", stage), [{ transform: "rotate(0deg)" }, { transform: `rotate(${angle}deg)` }], 3600);
  },
  async suit() { await pause(450); },
  async duel() { await pause(450); },
};

async function playModern() {
  if (modern.busy) return;
  const game = S.game;
  const pick = modern.pick[game];
  const extra = game === "upgrade" ? { target: pick } : game === "cases" ? { case: pick } : { pick };
  modern.busy = true;
  $("#mg-play").disabled = true;
  $("#mg-banner").innerHTML = "";
  try {
    const data = await api(`/api/games/${game}`, { bet: modern.bet, idem: crypto.randomUUID(), ...extra });
    const table = data.config.games[game];
    const stage = S.game === game ? $(".mg-stage") : null;
    // The balance is applied after the animation so it does not give the result away.
    if (stage && !reduceMotion()) await modernAnimate[game](stage, table, data.round.result);
    modern.last[game] = data.round;
    apply(data);
    if (S.game === game) {
      const final = $(".mg-stage");
      // Keep the animated picture; only still views need a redraw.
      if (reduceMotion() || game === "suit" || game === "duel") final.innerHTML = modernStage[game](table, data.round.result);
      if (game === "wheel" && reduceMotion()) $(".wheel-turn", final).style.transform = `rotate(${-(data.round.result.index + 0.5) * (360 / table.sectors.length)}deg)`;
      if (game === "plinko") $$(".plinko-bins span", final)[data.round.result.bin]?.classList.add("on");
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
  if (round.game === "duel") ok = card(stream[0], stream[1]) === shown(r.left) && card(stream[2], stream[3]) === shown(r.right);
  return `исход: ${ok ? "совпал ✓" : "не совпал ✗"}`;
}
