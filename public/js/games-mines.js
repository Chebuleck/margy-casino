// games-mines.js — Mines.

function renderMines() {
  if (S.game !== "mines") return;
  const cfg = S.data.config;
  const body = $("#game-body");
  const live = activeRound("mines");
  if (live) S.mines.round = live;
  else if (S.mines.round?.demo !== !!S.data.demoMode ||
    (S.data.activeRounds && S.mines.round?.status === "running")) S.mines.round = null;
  const round = S.mines.round;
  const running = round && round.status === "running";
  body.innerHTML = `
    <div class="panel">
      ${running ? `<strong>Ставка ${fmt(round.bet)} · Мин на поле ${Number(round.state.mines)}</strong>` : `
      <div class="field"><span>Ставка</span></div>
      ${betRow("mines-bet", S.mines.bet, cfg.minBet, cfg.maxBet)}
      <div class="field mt14"><span>Мины</span></div>
      <div class="seg" id="mines-count">
        ${[3, 5, 10, 20].map((m) => `<button data-mines="${m}" class="${S.mines.mines === m ? "active" : ""}" ${S.mines.round && S.mines.round.status === "running" ? "disabled" : ""}>${m}</button>`).join("")}
      </div>
      <md-filled-button class="btn btn-primary btn-lg mt14" id="mines-start">Начать</md-filled-button>
      ${rebetBtn("mines")}`}
    </div>
    <div id="mines-area"></div>`;

  if (!running) wireBetRow(body, "mines-bet", (v) => (S.mines.bet = v));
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
        saveLast("mines", { bet: S.mines.bet, mines: S.mines.mines });
        const data = await api("/api/games/mines/start", { bet: S.mines.bet, mines: S.mines.mines, idem: crypto.randomUUID() });
        S.mines.round = data.round;
        apply(data);
        renderMines();
      } catch (error) {
        toast(error.message);
        startBtn.disabled = false;
        await refreshStateOnly();
        renderMines();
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
  const state = (running ? round.state : round.result) || {};
  const picks = state.picks || [];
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
      content = `<span class="gem">${GEM_SVG}</span>`;
    }
    if (ended) {
      if (i === hit) {
        cls = "bomb";
        content = `<span class="bomb">${BOMB_SVG}</span>`;
      } else if (deck[i]) {
        cls = "bomb dim";
        content = `<span class="bomb">${BOMB_SVG}</span>`;
      } else if (!isPick) {
        cls = "dim";
        content = `<span class="dot-mark"></span>`;
      }
    }
    const label = isPick ? "открыта" : running ? "закрыта" : i === hit ? "подрыв" : deck[i] ? "мина" : "безопасна";
    cells.push(`<button class="mine-cell ${cls}" data-cell="${i}" aria-label="Клетка ${i+1}, ${label}" ${running && !isPick ? "" : "disabled"}>${content}</button>`);
  }
  area.innerHTML = `
    <div class="stat-grid">
      <div class="stat"><div class="k">Множитель</div><div class="v">${Number(mult).toFixed(2)}x</div></div>
      <div class="stat"><div class="k">Следующий</div><div class="v">${running ? Number(nextMult).toFixed(2) + "x" : "—"}</div></div>
      <div class="stat"><div class="k">Открыто</div><div class="v">${picks.length} / ${25 - (state.mines || S.mines.mines)}</div></div>
    </div>
    <div class="mines-grid">${cells.join("")}</div>
    ${running
      ? `<md-filled-button class="btn btn-primary btn-lg" id="mines-cashout" ${picks.length ? "" : "disabled"}>Забрать ${fmt(Math.min(state.maxPayout ?? Infinity, Math.floor(round.bet * mult)))}</md-filled-button>`
      : `<md-outlined-button class="btn btn-outline btn-lg" id="mines-new">Новая игра</md-outlined-button>`}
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
      banner.innerHTML = `<div role="status" class="result-banner ${resultTone(round)}">${roundSummary(round)}<div class="rb-sub">Забрал на ${Number(result.multiplier).toFixed(2)}x · открыто ${result.picks.length}</div></div>`;
    } else {
      banner.innerHTML = `<div role="status" class="result-banner lose">${roundSummary(round)}<div class="rb-sub">Мина · открыто ${picks.length}</div></div>`;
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
