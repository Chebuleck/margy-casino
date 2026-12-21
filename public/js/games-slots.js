// games-slots.js — Slots.

function renderSlots() {
  const cfg = S.data.config;
  const body = $("#game-body");
  const last = S.slots.last;
  body.innerHTML = `
    <div class="slot-cabinet">
      <div class="slots-machine">
        <div class="reel" id="reel0">${SYMBOLS.cherry}</div>
        <div class="reel" id="reel1">${SYMBOLS.bell}</div>
        <div class="reel" id="reel2">${SYMBOLS.star}</div>
        <div class="slot-payline"><i></i><i></i><i></i></div>
      </div>
      <div class="slot-base"><span>7·7·7</span> CLOVER <span>3 reels</span></div>
    </div>
    <div id="slots-banner">${last ? slotsBanner(last) : ""}</div>
    <div class="panel mt14">
      <div class="field"><span>Ставка</span></div>
      ${betRow("slots-bet", S.slots.bet, cfg.minBet, cfg.maxBet)}
      <md-filled-button class="btn btn-primary btn-lg mt14" id="slots-spin">Крутить</md-filled-button>
    </div>
    <div class="panel">
      <div class="panel-title">Выплаты за линию</div>
      <div class="paytable">
        ${Object.entries(SYMBOLS).map(([k, v]) => `<span class="pay"><b>${v}</b><em>×3 · ${[5, 7, 11, 17, 28, 60][Object.keys(SYMBOLS).indexOf(k)]}x</em></span>`).join("")}
      </div>
      <div class="paytable-note">Два одинаковых символа платят меньше, RTP ≈ 94.8%</div>
    </div>`;
  wireBetRow(body, "slots-bet", (v) => (S.slots.bet = v));
  if (last) highlightReels(last.result.symbols);
  $("#slots-spin", body).addEventListener("click", spinSlots);
}

function slotsBanner(round) {
  if (round.result.win) {
    return `<div role="status" class="result-banner ${resultTone(round)}">${roundSummary(round)}<div class="rb-sub">${round.result.symbols.map((s) => SYMBOLS[s] || SYMBOLS.star).join(" · ")} · ${round.result.pay}x</div>${shareBtnHtml("Slots", round.payout - round.bet, `${round.result.pay}x на слотах`)}</div>`;
  }
  return `<div class="result-banner lose"><div class="rb-title">Пусто</div><div class="rb-sub">${round.result.symbols.map((s) => SYMBOLS[s] || SYMBOLS.star).join(" · ")}</div></div>`;
}

function highlightReels(symbols) {
  symbols.forEach((sym, i) => {
    const reel = $(`#reel${i}`);
    if (!reel) return;
    reel.innerHTML = SYMBOLS[Object.hasOwn(SYMBOLS, sym) ? sym : "star"];
    const counts = symbols.filter((s) => s === sym).length;
    reel.classList.toggle("hit", counts >= 2);
  });
}

async function spinSlots() {
  if (S.slots.busy) return;
  saveLast("slots", { bet: S.slots.bet });
  S.slots.busy = true;
  const button = $("#slots-spin");
  button.disabled = true;
  const reels = [$("#reel0"), $("#reel1"), $("#reel2")];
  const instant = reduceMotion();
  if (!instant) reels.forEach((r) => r.classList.add("spinning"));
  const keys = Object.keys(SYMBOLS);
  if (!instant) S.slots.timer = setInterval(() => {
    reels.forEach((r) => (r.innerHTML = SYMBOLS[keys[Math.floor(Math.random() * keys.length)]]));
  }, 90);
  try {
    const data = await api("/api/games/slots", { bet: S.slots.bet, idem: crypto.randomUUID() });
    const round = data.round;
    const symbols = round.result.symbols;
    if (!instant) await sleep(500);
    clearInterval(S.slots.timer);
    for (let i = 0; i < 3; i++) {
      reels[i].classList.remove("spinning");
      reels[i].innerHTML = SYMBOLS[Object.hasOwn(SYMBOLS, symbols[i]) ? symbols[i] : "star"];
      if (!instant && i < 2) await sleep(240);
    }
    clearInterval(S.slots.timer);
    S.slots.last = round;
    apply(data);
    if (S.game !== "slots" || !button.isConnected) return;
    $("#slots-banner").innerHTML = slotsBanner(round);
    highlightReels(symbols);
  } catch (error) {
    clearInterval(S.slots.timer);
    reels.forEach((r) => r.classList.remove("spinning"));
    toast(error.message);
  } finally {
    S.slots.busy = false;
    button.disabled = false;
  }
}
