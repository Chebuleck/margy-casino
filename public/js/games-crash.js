// games-crash.js — Crash.

function crashHistoryPills() {
  const rounds = (S.data.rounds || []).filter((r) => r.game === "crash" && r.status === "settled").slice(0, 12);
  return rounds.map((r) => `<span class="crash-pill ${r.result.crashPoint >= 5 ? "hot" : ""}">${Number(r.result.crashPoint).toFixed(2)}x</span>`).join("");
}

function renderCrash() {
  const cfg = S.data.config;
  const body = $("#game-body");
  body.innerHTML = `
    <div class="crash-history" id="crash-history">${crashHistoryPills()}</div>
    <div class="crash-stage" id="crash-stage">
      <canvas class="crash-canvas" id="crash-canvas"></canvas>
      <div class="crash-mult"><div class="m" id="crash-mult">1.00x</div><div class="s" id="crash-status">готов к запуску</div></div>
    </div>
    <div class="panel">
      <div class="field"><span>Ставка</span></div>
      ${betRow("crash-bet", S.crash.bet || 20, cfg.minBet, cfg.maxBet)}
      <md-outlined-text-field class="mt14" id="crash-auto" type="number" step="0.1" min="1.01" max="1000" label="Авто-кэшаут × (пусто — выкл)" style="width:100%"></md-outlined-text-field>
      <md-filled-button class="btn btn-primary btn-lg mt14" id="crash-action">Запустить</md-filled-button>
      ${rebetBtn("crash")}
    </div>
    <div id="crash-banner"></div>`;
  S.crash.bet = S.crash.bet || 20;
  const input = $("#crash-bet", body);
  const clamp = wireBetRow(body, "crash-bet", (v) => (S.crash.bet = v));
  clamp();

  const action = $("#crash-action", body);
  if (!S.crash.alive) {
    const live = activeRound("crash");
    if (live) {
      S.crash.id = live.id;
      S.crash.startAt = live.state.startAt;
      S.crash.alive = true;
    }
  }
  if (S.crash.id && S.crash.alive) startCrashUi();

  action.addEventListener("click", () => {
    if (S.crash.alive) return cashoutCrash();
    return startCrash();
  });
}

function crashMultiplier(elapsed) {
  return Math.round(Math.pow(2, Math.max(0, elapsed) / 2200) * 100) / 100;
}

function drawCrashCurve(elapsed) {
  const canvas = $("#crash-canvas");
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  const w = rect.width;
  const h = rect.height;
  const span = Math.max(4000, elapsed);
  const top = Math.max(2, crashMultiplier(elapsed));
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(143,227,164,.08)";
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 7]);
  for (let i = 1; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(0, (h / 4) * i);
    ctx.lineTo(w, (h / 4) * i);
    ctx.stroke();
  }
  for (let i = 1; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo((w / 6) * i, 0);
    ctx.lineTo((w / 6) * i, h);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  const points = [];
  for (let t = 0; t <= elapsed; t += 32) {
    points.push({ x: (t / span) * w, y: h - (crashMultiplier(t) / top) * h * 0.82 - h * 0.06 });
  }
  const endX = (elapsed / span) * w;
  const endY = h - (crashMultiplier(elapsed) / top) * h * 0.82 - h * 0.06;
  points.push({ x: endX, y: endY });
  const area = ctx.createLinearGradient(0, 0, 0, h);
  area.addColorStop(0, "rgba(143,227,164,.38)");
  area.addColorStop(0.65, "rgba(143,227,164,.10)");
  area.addColorStop(1, "rgba(143,227,164,0)");
  ctx.beginPath();
  ctx.moveTo(0, h);
  points.forEach((p) => ctx.lineTo(p.x, p.y));
  ctx.lineTo(endX, h);
  ctx.closePath();
  ctx.fillStyle = area;
  ctx.fill();
  const stroke = ctx.createLinearGradient(0, 0, endX + 1, 0);
  stroke.addColorStop(0, "rgba(143,227,164,.55)");
  stroke.addColorStop(0.7, "#8fe3a4");
  stroke.addColorStop(1, "#edc76a");
  ctx.beginPath();
  points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2.6;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.shadowColor = "rgba(143,227,164,.55)";
  ctx.shadowBlur = 12;
  ctx.stroke();
  ctx.shadowBlur = 0;
  const prev = points[points.length - 2] || points[0];
  const angle = Math.atan2(endY - prev.y, endX - prev.x || 0.001);
  ctx.save();
  ctx.translate(endX, endY);
  ctx.rotate(angle);
  ctx.fillStyle = "rgba(237,199,106,.85)";
  ctx.beginPath();
  ctx.moveTo(-14, 0);
  ctx.lineTo(-4, 4.5);
  ctx.lineTo(-4, -4.5);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#e9fff0";
  ctx.shadowColor = "#8fe3a4";
  ctx.shadowBlur = 14;
  ctx.beginPath();
  ctx.moveTo(8, 0);
  ctx.lineTo(-5, 4.6);
  ctx.lineTo(-2.5, 0);
  ctx.lineTo(-5, -4.6);
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#0b120e";
  ctx.beginPath();
  ctx.arc(0.6, 0, 1.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function startCrashUi() {
  stopCrash();
  S.crash.alive = true;
  const stage = $("#crash-stage");
  if (!stage) return;
  stage.classList.remove("crashed", "cashed");
  $("#crash-status").textContent = S.crash.autoTarget ? `растёт · авто ×${Number(S.crash.autoTarget).toFixed(2)}` : "растёт";
  const action = $("#crash-action");
  action.textContent = "Забрать";
  action.classList.remove("btn-outline");
  action.classList.add("btn-primary");
  const tick = () => {
    if (!S.crash.alive) return;
    const elapsed = Date.now() - S.crash.startAt;
    const mult = crashMultiplier(elapsed);
    const label = $("#crash-mult");
    if (label) label.textContent = `${mult.toFixed(2)}x`;
    if (action) action.textContent = `Забрать ${fmt(Math.floor(S.crash.bet * mult))}`;
    drawCrashCurve(elapsed);
    S.crash.raf = requestAnimationFrame(tick);
  };
  S.crash.raf = requestAnimationFrame(tick);
  const poll = async () => {
    if (!S.crash.alive || !S.crash.id) return;
    const watchedId = S.crash.id;
    try {
      const status = await api(`/api/games/crash/status?id=${encodeURIComponent(S.crash.id)}`);
      S.crash.pollErrors = 0;
      if (S.crash.id !== watchedId || !S.crash.alive) return;
      if (!status.alive) return crashFinished(status.round);
    } catch (error) {
      if (error.status === 404) { stopCrash(); S.crash.id = null; return; }
      S.crash.pollErrors = (S.crash.pollErrors || 0) + 1;
      if (!S.crash.alive || S.crash.id !== watchedId) return;
      S.crash.poll = setTimeout(poll, 350 * Math.min(6, S.crash.pollErrors));
      return;
    }
    S.crash.poll = setTimeout(poll, 350);
  };
  S.crash.poll = setTimeout(poll, 350);
}

function stopCrash() {
  S.crash.alive = false;
  cancelAnimationFrame(S.crash.raf);
  clearTimeout(S.crash.poll);
  clearTimeout(S.crash.timer);
}

function crashEnded(point) {
  if (!S.crash.alive) return;
  stopCrash();
  const stage = $("#crash-stage");
  if (!stage) return;
  stage.classList.add("crashed");
  $("#crash-mult").textContent = `${Number(point).toFixed(2)}x`;
  $("#crash-status").textContent = "краш";
  const action = $("#crash-action");
  action.textContent = "Запустить";
  action.disabled = false;
  $("#crash-banner").innerHTML = `<div class="result-banner lose"><div class="rb-title">Краш на ${Number(point).toFixed(2)}x</div><div class="rb-sub">Ставка ${fmt(S.crash.bet)} фишек сгорела</div></div>`;
  S.crash.id = null;
  api("/api/state")
    .then((data) => {
      apply(data);
      const hist = $("#crash-history");
      if (hist) hist.innerHTML = crashHistoryPills();
    })
    .catch(() => {});
}

async function startCrash() {
  const bet = Number($("#crash-bet").value);
  if (!bet) return;
  const action = $("#crash-action");
  action.disabled = true;
  try {
    const autoRaw = $("#crash-auto")?.value || "";
    const autoVal = autoRaw ? Number(autoRaw) : 0;
    saveLast("crash", { bet });
    const data = await api("/api/games/crash/start", { bet, idem: crypto.randomUUID(), ...(autoVal ? { autoCashout: autoVal } : {}) });
    S.crash.autoTarget = data.round?.state?.autoTarget || 0;
    apply(data);
    const round = data.round;
    if (round.status === "settled") {
      S.crash.id = null;
      const stage = $("#crash-stage");
      stage.classList.add("crashed");
      $("#crash-mult").textContent = `${Number(round.result.crashPoint).toFixed(2)}x`;
      $("#crash-status").textContent = "мгновенный краш";
      $("#crash-banner").innerHTML = `<div class="result-banner lose"><div class="rb-title">Мгновенный краш</div><div class="rb-sub">В этот раз не повезло</div></div>`;
      action.textContent = "Запустить";
      action.disabled = false;
      const hist = $("#crash-history");
      if (hist) hist.innerHTML = crashHistoryPills();
      return;
    }
    S.crash.id = round.id;
    S.crash.startAt = round.state.startAt;
    S.crash.bet = bet;
    $("#crash-banner").innerHTML = "";
    startCrashUi();
    action.disabled = false;
  } catch (error) {
    toast(error.message);
    action.disabled = false;
    // the reply may have been lost after the round started
    await refreshStateOnly();
    if (S.game === "crash") renderCrash();
  }
}

// A round that ended on the server: the auto cash-out may have won it.
function crashFinished(round) {
  if (!round?.result?.win) return crashEnded(round?.result?.crashPoint || 0);
  if (!S.crash.alive) return;
  crashCashed(round);
  refreshStateOnly();
}

function crashCashed(round) {
  stopCrash();
  const at = Number(round.result.cashout || round.result.cashoutAt);
  const stage = $("#crash-stage");
  if (stage) {
    stage.classList.add("cashed");
    $("#crash-mult").textContent = `${at.toFixed(2)}x`;
    $("#crash-status").textContent = "забрал";
  }
  const banner = $("#crash-banner");
  if (banner) banner.innerHTML = `<div role="status" class="result-banner ${resultTone(round)}">${roundSummary(round)}<div class="rb-sub">Забрал на ${at.toFixed(2)}x, краш был на ${Number(round.result.crashPoint).toFixed(2)}x</div></div>`;
  const action = $("#crash-action");
  if (action) {
    action.textContent = "Запустить";
    action.disabled = false;
  }
  const hist = $("#crash-history");
  if (hist) hist.innerHTML = crashHistoryPills();
  S.crash.id = null;
}

async function cashoutCrash() {
  if (!S.crash.id || S.crash.busy) return;
  S.crash.busy = true;
  try {
    const data = await api("/api/games/crash/cashout", { id: S.crash.id });
    apply(data);
    if (data.busted) return crashEnded(data.round.result.crashPoint);
    crashCashed(data.round);
  } catch (error) {
    // the round is still on the server: leave it on screen, the poll settles it
    toast(error.status ? error.message : "Нет связи — жми «Забрать» ещё раз");
  } finally {
    S.crash.busy = false;
  }
}
