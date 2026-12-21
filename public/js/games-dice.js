// games-dice.js — Dice.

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
