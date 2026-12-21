// games-roulette.js — Roulette.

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
