// games-cards.js — Blackjack and Hi-Lo.

function bjCardHtml(card) {
  const red = card.suit === "♥" || card.suit === "♦";
  return `<span class="bj-card${red ? " red" : ""}"><b>${escapeHtml(card.rank)}</b><i>${escapeHtml(card.suit)}</i></span>`;
}

function bjBanner(round) {
  if (!round || round.status !== "settled") return "";
  const r = round.result || {};
  const titles = {
    blackjack: "Блэкджек!",
    win: "Выигрыш",
    push: "Ничья — ставка возвращена",
    bust: "Перебор",
    lose: "Проигрыш дилеру",
  };
  const win = (round.payout || 0) > round.bet;
  const title = titles[r.outcome] || "Итог";
  const sub = `ты ${r.playerValue} · дилер ${r.dealerValue}${r.blackjack ? " · блэкджек платит 3:2" : ""}`;
  return `<div role="status" class="result-banner ${resultTone(round)}">${roundSummary(round)}<div class="rb-sub">${escapeHtml(title)}</div><div class="rb-sub">${escapeHtml(sub)}</div>${win ? shareBtnHtml("Blackjack", round.payout - round.bet, sub) : ""}</div>`;
}

function renderBlackjack() {
  const cfg = S.data.config;
  const body = $("#game-body");
  const round = S.bj.round = restoreHand("blackjack", S.bj.round);
  const running = round && round.status === "running";
  const st = running ? round.state || {} : null;
  const res = round && round.status === "settled" ? round.result || {} : null;
  const dealerCards = running
    ? [st.dealerUp, ...Array(Math.max(0, (st.dealerCount || 1) - 1)).fill(null)]
    : res?.dealer || [];
  const dealerValue = running ? "?" : res ? res.dealerValue : "";
  const playerCards = running ? st.player || [] : res?.player || [];
  const playerValue = running ? st.playerValue : res ? res.playerValue : "";
  body.innerHTML = `
    <div class="bj-table">
      <div class="bj-row">
        <span class="bj-label">Дилер ${dealerValue !== "" ? `<b>${dealerValue}</b>` : ""}</span>
        <span class="bj-cards">${dealerCards.map((c) => (c ? bjCardHtml(c) : `<span class="bj-card back"></span>`)).join("") || `<span class="bj-empty">—</span>`}</span>
      </div>
      <div class="bj-row">
        <span class="bj-label">Ты ${playerValue !== "" ? `<b>${playerValue}</b>` : ""}</span>
        <span class="bj-cards">${playerCards.map(bjCardHtml).join("") || `<span class="bj-empty">—</span>`}</span>
      </div>
    </div>
    <div id="bj-banner">${round ? bjBanner(round) : ""}</div>
    <div class="panel mt14">
      <div class="field"><span>Ставка</span></div>
      ${running ? `
        <strong>${fmt(round.bet)} фишек</strong>
        <div class="bj-actions mt14">
          <md-filled-tonal-button class="btn btn-tonal btn-lg" id="bj-hit">Ещё</md-filled-tonal-button>
          <md-outlined-button class="btn btn-outline btn-lg" id="bj-stand">Хватит</md-outlined-button>
          ${playerCards.length === 2 ? `<md-filled-tonal-button class="btn btn-tonal btn-lg" id="bj-double"
            ${S.data.chips < round.bet ? "disabled" : ""}>Удвоить до ${fmt(round.bet * 2)}</md-filled-tonal-button>` : ""}
        </div>
        ${playerCards.length === 2 && S.data.chips < round.bet ? '<p class="sheet-note">Для удвоения не хватает фишек.</p>' : ""}
      ` : `
        ${betRow("bj-bet", S.bj.bet, cfg.minBet, cfg.maxBet)}
        <md-filled-button class="btn btn-primary btn-lg mt14" id="bj-start">Раздать</md-filled-button>
        ${rebetBtn("blackjack")}`}
      <p class="sheet-note">Блэкджек платит 3:2, дилер останавливается на 17. Лимит выплаты — ${fmt(st?.maxPayout ?? cfg.maxWin)} фишек.</p>
    </div>`;
  if (!running) {
    wireBetRow(body, "bj-bet", (v) => (S.bj.bet = v));
    $("#bj-start", body).addEventListener("click", bjStart);
  } else {
    for (const move of ["hit", "double", "stand"]) {
      $("#bj-" + move, body)?.addEventListener("click", () => bjMove(move));
    }
  }
}

async function bjStart() {
  if (S.bj.busy) return;
  S.bj.busy = true;
  saveLast("blackjack", { bet: S.bj.bet });
  try {
    const data = await api("/api/games/blackjack/start", { bet: S.bj.bet, idem: crypto.randomUUID() });
    apply(data);
    S.bj.round = data.round;
    if (S.game === "blackjack") renderBlackjack();
  } catch (error) {
    toast(error.message);
    await refreshStateOnly();
    if (S.game === "blackjack") renderBlackjack();
  } finally {
    S.bj.busy = false;
  }
}

async function bjMove(kind) {
  if (S.bj.busy || !S.bj.round || S.bj.round.status !== "running") return;
  S.bj.busy = true;
  try {
    const data = await api(`/api/games/blackjack/${kind}`, { id: S.bj.round.id });
    apply(data);
    S.bj.round = data.round;
    if (S.game === "blackjack") renderBlackjack();
  } catch (error) {
    toast(error.message);
  } finally {
    S.bj.busy = false;
  }
}


function hiloOption(round, dir) {
  const higher = dir === "higher";
  const label = higher ? "Выше" : "Ниже";
  const state = round.state;
  const count = higher ? state.higherCount : state.lowerCount;
  const mult = Number(higher ? state.multHigher : state.multLower);
  if (!mult) return `<button data-dir="${dir}" disabled>${label}<small>Нет карт</small></button>`;
  const odds = count == null ? "" : `<small>${count} из 51 · ${(100 * count / 51).toFixed(2).replace(".", ",")}%</small>`;
  const payout = Math.min(Math.floor(round.bet * mult), state.maxPayout ?? Infinity);
  return `<button data-dir="${dir}">${label} ×${mult.toFixed(2)}${odds}<small>Выплата ${fmt(payout)}</small></button>`;
}

function renderHilo() {
  const cfg = S.data.config;
  const body = $("#game-body");
  const round = S.hilo.round = restoreHand("hilo", S.hilo.round);
  const running = round && round.status === "running";
  const baseCard = running ? round.state?.baseCard : round?.status === "settled" ? round.result?.baseCard : null;
  const secondCard = round && round.status === "settled" ? round.result?.secondCard : null;
  body.innerHTML = `
    <div class="hilo-stage">
      <div class="hilo-side">
        <span class="bj-label">Карта</span>
        ${baseCard ? bjCardHtml(baseCard) : `<span class="bj-card back"></span>`}
      </div>
      <div class="hilo-vs">→</div>
      <div class="hilo-side">
        <span class="bj-label">Следующая</span>
        ${secondCard ? bjCardHtml(secondCard) : `<span class="bj-card back"></span>`}
      </div>
    </div>
    <div id="hilo-banner">${round && round.status === "settled" ? hiloBanner(round) : ""}</div>
    <div class="panel mt14">
      <div class="field"><span>Ставка</span></div>
      ${running ? `<strong>${fmt(round.bet)} фишек</strong>` : betRow("hilo-bet", S.hilo.bet, cfg.minBet, cfg.maxBet)}
      ${running ? `
      <div class="field mt14"><span>Следующая карта</span></div>
      <div class="seg" id="hilo-guess">
        ${hiloOption(round, "lower")}
        ${hiloOption(round, "higher")}
      </div>` : `<md-filled-button class="btn btn-primary btn-lg mt14" id="hilo-start">Раздать карту</md-filled-button> ${rebetBtn("hilo")}`}
      <p class="sheet-note">Туз — младшая карта, король — старшая. Три карты того же достоинства из 51 означают проигрыш.</p>
    </div>`;
  if (!running) wireBetRow(body, "hilo-bet", (v) => (S.hilo.bet = v));
  const startBtn = $("#hilo-start", body);
  if (startBtn) startBtn.addEventListener("click", hiloStart);
  $$("#hilo-guess button", body).forEach((b) => b.addEventListener("click", () => hiloGuess(b.dataset.dir)));
}

function hiloBanner(round) {
  const r = round.result || {};
  if (r.win) {
    return `<div role="status" class="result-banner ${resultTone(round)}">${roundSummary(round)}<div class="rb-sub">${escapeHtml(r.baseCard.rank)} → ${escapeHtml(r.secondCard.rank)} · ×${Number(r.multiplier).toFixed(2)}</div>${shareBtnHtml("Hi-Lo", round.payout - round.bet, `${r.baseCard.rank} → ${r.secondCard.rank} · ×${Number(r.multiplier).toFixed(2)}`)}</div>`;
  }
  return `<div role="status" class="result-banner lose">${roundSummary(round)}<div class="rb-sub">${escapeHtml(r.baseCard.rank)} → ${escapeHtml(r.secondCard.rank)} · ${r.tie ? "Равные карты" : "Мимо"}</div></div>`;
}

async function hiloStart() {
  if (S.hilo.busy) return;
  saveLast("hilo", { bet: S.hilo.bet });
  S.hilo.busy = true;
  try {
    const data = await api("/api/games/hilo/start", { bet: S.hilo.bet, idem: crypto.randomUUID() });
    apply(data);
    S.hilo.round = data.round;
    if (S.game === "hilo") renderHilo();
  } catch (error) {
    toast(error.message);
    await refreshStateOnly();
    if (S.game === "hilo") renderHilo();
  } finally {
    S.hilo.busy = false;
  }
}

async function hiloGuess(dir) {
  if (S.hilo.busy || !S.hilo.round || S.hilo.round.status !== "running") return;
  S.hilo.busy = true;
  try {
    const data = await api("/api/games/hilo/guess", { id: S.hilo.round.id, dir });
    apply(data);
    S.hilo.round = data.round;
    if (S.game === "hilo") renderHilo();
  } catch (error) {
    toast(error.message);
  } finally {
    S.hilo.busy = false;
  }
}
