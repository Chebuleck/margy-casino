// social.js — leaderboard, feed, player profiles, PvP arena.

async function openPlayerProfile(id) {
  try {
    const data = await api(`/api/players/${encodeURIComponent(id)}`);
    const p = data.profile;
    const badgesChips = (p.badges || [])
      .map((b) => {
        const img = b.image ? badgeImage(b.image) : "";
        const bg = /^[0-9a-fA-F]{6}$/.test(String(b.colour || "").replace(/^#/, "")) ? `#${String(b.colour).replace(/^#/, "")}` : "";
        const title = escapeHtml(b.title || b.id || "");
        return `<span class="profile-badge-chip" title="${escapeAttr(b.title || b.id || "")}"><span class="profile-badge-icon"${bg ? ` style="--badge-color:${bg}"` : ""}><i></i>${img ? `<img src="${escapeAttr(img)}" alt="" loading="lazy">` : ""}</span><span class="profile-badge-name">${title}</span></span>`;
      })
      .join("");
    const frameImg = p.frame && p.frame.image ? badgeImage(p.frame.image) : "";
    openSheet(p.nickname || p.handle || "Игрок", `
      <div class="player-head">
        <div class="avatar-wrap">
          <div class="avatar avatar-lg">${p.avatar && /^https?:\/\//.test(p.avatar) ? `<img src="${escapeAttr(p.avatar)}" alt="">` : `<svg><use href="#i-user"/></svg>`}</div>
          ${frameImg ? `<img class="avatar-frame-img" src="${escapeAttr(frameImg)}" alt="">` : ""}
        </div>
        <div>
          <div class="player-name${p.admin ? " grad-name" : ""}">${escapeHtml(p.nickname || p.handle || "Игрок")}</div>
          <div class="profile-handle">@${escapeHtml(p.handle || "")}</div>
          ${p.admin ? `<button class="creator-crown" data-creator="1" aria-label="Создатель лудика" title="Создатель лудика"><svg><use href="#i-crown"/></svg></button>` : ""}
        </div>
      </div>
      ${awardsHtml(p.awards)}
      ${badgesChips ? `<div class="profile-badges mt14">${badgesChips}</div>` : ""}
      <div class="stat-grid mt14">
        <div class="stat"><div class="k">Оборот всего</div><div class="v">${fmt(p.stats.wagered)} M</div></div>
        <div class="stat"><div class="k">Выиграно</div><div class="v">${fmt(p.stats.won)}</div></div>
        <div class="stat"><div class="k">Проиграно</div><div class="v">${fmt(p.stats.lost)}</div></div>
        <div class="stat"><div class="k">Раундов</div><div class="v">${fmt(p.stats.rounds)}</div></div>
        <div class="stat"><div class="k">Место сегодня</div><div class="v">${p.stats.rankToday || "—"}</div></div>
        <div class="stat"><div class="k">В игре с</div><div class="v">${p.joinedAt ? new Date(p.joinedAt * 1000).toLocaleDateString("ru-RU") : "—"}</div></div>
      </div>`);
  } catch (error) {
    toast(error.message);
  }
}

function renderFeed() {
  const box = $("#feed-list");
  if (!box || !S.data) return;
  const nowSec = Math.floor(Date.now() / 1000);
  const rows = (Array.isArray(S.data.recentRounds) ? S.data.recentRounds : []).filter(
    (r) => !r.demo && nowSec - r.createdAt <= 300
  );
  if (!rows.length) {
    box.innerHTML = `<div class="empty"><svg><use href="#i-slots"/></svg><p>Пока никто не сыграл. Будь первым!</p></div>`;
    return;
  }
  box.innerHTML = rows
    .map((r) => {
      const win = (r.payout || 0) > r.bet;
      const ava = /^https?:\/\//.test(r.avatar || "")
        ? `<img src="${escapeAttr(r.avatar)}" alt="" loading="lazy">`
        : `<svg><use href="#i-user"/></svg>`;
      return `<button type="button" class="li-item feed-row" data-player="${escapeAttr(r.userId || "")}"><span class="li-ava">${ava}</span><span class="li-main"><b class="${r.admin ? "grad-name" : ""}">${escapeHtml(r.nickname || r.handle || "Игрок")}</b><small>${escapeHtml(gameName(r.game))} · ставка ${fmt(r.bet)}${r.demo ? " · демо" : ""}</small></span><b class="lb-won ${win ? "" : "muted"}">${win ? "+" + fmt(r.payout) : fmt(r.payout || 0)}</b></button>`;
    })
    .join("");
  $$(".feed-row img", box).forEach((img) => img.addEventListener("error", () => img.remove()));
}

function renderLeaderboard() {
  const box = $("#leaderboard-card");
  if (!box || !S.data) return;
  const rows = Array.isArray(S.data.leaderboard) ? S.data.leaderboard : [];
  const mine = S.data.myRank ? `<div class="lb-mine">Твоё место сегодня: ${S.data.myRank}</div>` : "";
  if (!rows.length) {
    box.innerHTML = `<div class="lb-empty">Пока пусто — сделай первую ставку сегодня.</div>${mine}`;
    return;
  }
  box.innerHTML =
    rows
      .map((row, index) => {
        const name = escapeHtml(row.nickname || row.handle || "Игрок");
        const ava = /^https?:\/\//.test(row.avatar || "")
          ? `<img src="${escapeAttr(row.avatar)}" alt="" loading="lazy">`
          : `<svg><use href="#i-user"/></svg>`;
        return `<div class="lb-row${row.me ? " me" : ""}" data-player="${escapeAttr(row.id || "")}" role="button" tabindex="0"><span class="lb-rank">${index + 1}</span><span class="lb-ava">${ava}</span><span class="lb-name${row.admin ? " grad-name" : ""}">${name}${row.grandmaster ? '<em class="gm-badge">Грандмастер</em>' : ""}${row.illuminat ? '<em class="gm-badge il-badge">Иллюминат</em>' : ""}${row.newYear ? '<em class="gm-badge ny-badge">2027</em>' : ""}<small>${fmt(row.wagered)} M оборота</small></span>${row.admin ? `<button class="creator-crown creator-crown-sm" data-creator="1" aria-label="Создатель лудика" title="Создатель лудика"><svg><use href="#i-crown"/></svg></button>` : ""}<b class="lb-won">+${fmt(row.won)}</b></div>`;
      })
      .join("") + mine;
  $$(".lb-ava img", box).forEach((img) => img.addEventListener("error", () => img.remove()));
}

// ---------- PvP arena (1v1 duels) ----------
const PVP_GAME_NAMES = { durak: "Дурак", coinflip: "Монетка", dice: "Кубик", war: "Война", chess: "Шахматы" };

const pvpUi = { game: "durak", choice: "heads", matchId: null, timer: null, lastJson: "" };

function pvpRake(bet, rakeBps) { return Math.floor((bet * 2 * (rakeBps || 0)) / 10000); }

function pvpNetPot(view) { return view.pot - pvpRake(view.bet, view.rakeBps); }

function pvpMyId() { return S.data?.user?.id || ""; }

function pvpFeeNowText() {
  const bps = S.data?.config?.withdrawFeeBps;
  return bps != null ? `сейчас ${(bps / 100).toFixed(0)}%` : "2–10%";
}

async function refreshStateOnly() { try { apply(await api("/api/state")); } catch {} }

function duelEstimate(bet, bps) {
  const bank = bet * 2;
  const fee = pvpRake(bet, bps);
  return { bank, fee, prize: bank - fee };
}

function renderDuelEstimate() {
  const cfg = S.data?.config;
  if (!cfg) return;
  const field = $("#pvp-bet");
  const amount = Number(field.value);
  const valid = Number.isSafeInteger(amount) && amount >= cfg.minBet && amount <= cfg.maxBet;
  const note = $("#pvp-estimate");
  $("#pvp-fee-now").textContent = pvpFeeNowText();
  field.min = cfg.minBet;
  field.max = cfg.maxBet;
  field.setAttribute("aria-invalid", String(!valid));
  const blocked = !valid || S.data.demoMode || pvpUi.submitting || !!pvpUi.quickTimer;
  $("#pvp-create").disabled = !!blocked;
  $("#pvp-quick").disabled = !!blocked;
  if (S.data.demoMode || !valid) {
    note.textContent = S.data.demoMode ? "В демо-режиме дуэли недоступны" :
      "Целая ставка от " + cfg.minBet + " до " + cfg.maxBet + " фишек";
    return;
  }
  const estimate = duelEstimate(amount, cfg.withdrawFeeBps);
  note.innerHTML = [["Банк", estimate.bank], ["Комиссия",estimate.fee], ["Победителю",estimate.prize]]
    .map(([k,v])=>'<span>'+k+'<b>'+fmt(v)+'</b></span>').join("") +
    '<small>Расчёт в фишках по текущей комиссии</small>';
}

let arenaRequest = 0;
async function loadPvp() {
  const request = ++arenaRequest;
  renderDuelEstimate();
  const results = await Promise.allSettled([api("/api/pvp/open"), api("/api/pvp/mine")]);
  if (request !== arenaRequest) return;
  results.forEach((result, i) => {
    if (result.status === "fulfilled") {
      (i ? renderPvpMine : renderPvpOpen)(result.value.matches || []);
    } else {
      const box = $(i ? "#pvp-mine-list" : "#pvp-open-list");
      box.innerHTML = '<button class="text-action">Не удалось загрузить матчи. Повторить</button>';
      box.querySelector("button").addEventListener("click",loadPvp);
    }
  });
}

function pvpNick(p) { return p ? escapeHtml(p.nickname || p.handle || "Игрок") : "…"; }

function renderPvpOpen(matches) {
  const box = $("#pvp-open-list");
  if (!box) return;
  const rows = matches.filter((m) => !m.isCreator);
  box.innerHTML = rows.length
    ? `<div class="panel-title" style="margin-top:14px">Открытые вызовы</div>` + rows.map((m) => {
        const side = m.game === "coinflip" && m.state?.choice ? ` · сторона соперника: ${m.state.choice === "tails" ? "Решка" : "Орёл"} · твоя — наоборот` : "";
        return `
      <div class="pvp-row">
        <div class="pvp-row-main"><b>${pvpNick(m.creator)}</b><span>${PVP_GAME_NAMES[m.game] || m.game} · ставка ${fmt(m.bet)} · банк ${fmt(m.pot)}${side}</span></div>
        <md-filled-tonal-button class="btn btn-tonal btn-sm" data-pvp-join="${escapeAttr(m.id)}">Принять</md-filled-tonal-button>
      </div>`;
      }).join("")
    : `<div class="pvp-empty">Открытых вызовов нет — создай первый.</div>`;
}

function renderPvpMine(matches) {
  const box = $("#pvp-mine-list");
  if (!box) return;
  if (!matches.length) { box.innerHTML = ""; return; }
  const myId = pvpMyId();
  box.innerHTML = `<div class="panel-title" style="margin-top:14px">Мои дуэли</div>` + matches.map((m) => {
    const opp = m.isCreator ? m.joiner : m.creator;
    if (m.status === "open") {
      return `<div class="pvp-row"><div class="pvp-row-main"><b>${PVP_GAME_NAMES[m.game]}</b><span>Ждём соперника · ставка ${fmt(m.bet)}</span></div>
        <md-outlined-button class="btn btn-outline btn-sm" data-pvp-cancel="${escapeAttr(m.id)}">Отменить</md-outlined-button></div>`;
    }
    if (m.status === "active") {
      return `<div class="pvp-row"><div class="pvp-row-main"><b>${PVP_GAME_NAMES[m.game]} vs ${pvpNick(opp)}</b><span>Идёт партия · ставка ${fmt(m.bet)}</span></div>
        <md-filled-tonal-button class="btn btn-tonal btn-sm" data-pvp-open="${escapeAttr(m.id)}">Играть</md-filled-tonal-button></div>`;
    }
    if (m.status === "finished") {
      const res = m.winnerId === "draw" ? "Ничья" : String(m.winnerId) === String(myId) ? `Победа +${fmt(pvpNetPot(m) - m.bet)}` : `Поражение −${fmt(m.bet)}`;
      return `<div class="pvp-row"><div class="pvp-row-main"><b>${PVP_GAME_NAMES[m.game]} vs ${pvpNick(opp)}</b><span>${res} · ставка ${fmt(m.bet)}</span></div>
        <md-text-button class="btn btn-sm" data-pvp-open="${escapeAttr(m.id)}">Смотреть</md-text-button></div>`;
    }
    return "";
  }).join("");
}

async function pvpCreate() {
  const bet = Math.floor(Number($("#pvp-bet")?.value) || 0);
  if (pvpUi.submitting || $("#pvp-create").disabled) return;
  pvpUi.submitting = true;
  renderDuelEstimate();
  try {
    const view = await api("/api/pvp/create", { game: pvpUi.game, bet, choice: pvpUi.choice });
    await refreshStateOnly();
    openPvp(view.id);
  } catch (e) {
    toast(e.message);
  } finally {
    pvpUi.submitting = false;
    renderDuelEstimate();
  }
}

function stopQueuePoll() {
  clearInterval(pvpUi.quickTimer);
  pvpUi.quickTimer = null;
  renderDuelEstimate();
  const box = $("#pvp-queue-box");
  if (box) box.hidden = true;
}

async function pvpQuickPlay() {
  if (pvpUi.submitting || $("#pvp-quick").disabled) return;
  pvpUi.submitting = true;
  renderDuelEstimate();
  const bet = Math.floor(Number($("#pvp-bet")?.value) || 0);
  try {
    const res = await api("/api/pvp/queue", { game: pvpUi.game, bet, choice: pvpUi.choice });
    await refreshStateOnly();
    if (res.matched) { openPvp(res.match.id); return; }
    const box = $("#pvp-queue-box");
    if (box) box.hidden = false;
    const st = $("#pvp-queue-status");
    if (st) st.textContent = "Ищем соперника…";
    const started = Date.now();
    clearInterval(pvpUi.quickTimer);
    pvpUi.quickTimer = setInterval(async () => {
      try {
        const s = await api("/api/pvp/queue/poll", {});
        if (s.matched) { stopQueuePoll(); openPvp(s.match.id); return; }
        if (!s.queued) { stopQueuePoll(); toast("Соперник не нашёлся — попробуй ещё раз"); return; }
        if (st) st.textContent = `Ищем соперника… уже ${Math.floor((Date.now() - started) / 1000)}с`;
      } catch {}
    }, 2000);
  } catch (e) { toast(e.message); } finally {
    pvpUi.submitting = false;
    renderDuelEstimate();
  }
}

async function pvpQueueLeave() {
  stopQueuePoll();
  try { await api("/api/pvp/queue/leave", {}); } catch {}
}

async function pvpJoin(id) {
  try {
    await api(`/api/pvp/${encodeURIComponent(id)}/join`, {});
    await refreshStateOnly();
    openPvp(id);
  } catch (e) {
    toast(e.message);
    loadPvp();
  }
}

async function pvpCancel(id) {
  try {
    await api(`/api/pvp/${encodeURIComponent(id)}/cancel`, {});
    await refreshStateOnly();
    loadPvp();
    toast("Вызов отменён, ставка возвращена");
  } catch (e) { toast(e.message); }
}

function openPvp(id) {
  if (S.game) closeGame();
  if (!$("#chess").hidden) closeChess();
  if (!$("#cicada").hidden) cicadaClose();
  pvpUi.revision = (pvpUi.revision || 0) + 1;
  const gameEl = $("#game");
  if (gameEl) gameEl.hidden = true;
  const screen = $("#pvp-screen");
  if (screen) screen.hidden = false;
  pvpUi.matchId = id;
  pvpUi.lastJson = "";
  fetchPvpMatch();
  clearTimeout(pvpUi.timer);
  pvpUi.changedAt = Date.now();
  pvpSchedule();
}

// Poll fast while the game moves, slower while the other side thinks.
function pvpDelay(now = Date.now()) {
  const quiet = now - (pvpUi.changedAt || now);
  return quiet < 20000 ? 1500 : quiet < 60000 ? 3000 : 5000;
}

function pvpSchedule() {
  const timer = setTimeout(async () => {
    await fetchPvpMatch();
    // closed, finished or reopened meanwhile: that timer is not ours any more
    if (pvpUi.timer === timer) pvpSchedule();
  }, pvpDelay());
  pvpUi.timer = timer;
}

function closePvp() {
  pvpUi.revision = (pvpUi.revision || 0) + 1;
  stopQueuePoll();
  clearTimeout(pvpUi.timer);
  pvpUi.timer = null;
  pvpUi.matchId = null;
  const screen = $("#pvp-screen");
  if (screen) screen.hidden = true;
  loadPvp();
}

async function fetchPvpMatch() {
  if (!pvpUi.matchId || pvpUi.polling || pvpUi.moving || document.hidden) return;
  const revision = pvpUi.revision;
  pvpUi.polling = true;
  try {
    const view = await api(`/api/pvp/${encodeURIComponent(pvpUi.matchId)}`);
    if (revision !== pvpUi.revision) return;
    const json = JSON.stringify(view);
    if (json !== pvpUi.lastJson) {
      pvpUi.lastJson = json;
      renderPvp(view);
    }
    if (view.status === "finished" || view.status === "cancelled") {
      clearTimeout(pvpUi.timer);
      pvpUi.timer = null;
      refreshStateOnly();
    }
  } catch (e) {
    if (revision !== pvpUi.revision) return;
    // transient poll errors are silent; a 404/403 surfaces once via toast guard
    if (/не найден|недоступен|Матч/i.test(e.message || "")) { toast(e.message); closePvp(); }
  } finally { pvpUi.polling = false; }
}

async function pvpMove(action, card) {
  if (!pvpUi.matchId || pvpUi.moving) return;
  pvpUi.moving = true;
  const revision = ++pvpUi.revision;
  try {
    const view = await api(`/api/pvp/${encodeURIComponent(pvpUi.matchId)}/move`, { action, card });
    if (revision !== pvpUi.revision) return;
    pvpUi.lastJson = JSON.stringify(view);
    renderPvp(view);
    if (view.status === "finished") refreshStateOnly();
  } catch (e) { if (revision === pvpUi.revision) toast(e.message); }
  finally { pvpUi.moving = false; }
}

const SUIT_SYM = { s: "♠", h: "♥", d: "♦", c: "♣" };

function cardLabel(id) {
  const rank = parseInt(String(id), 10);
  const label = { 11: "J", 12: "Q", 13: "K", 14: "A" }[rank] || String(rank);
  return `${label}${SUIT_SYM[String(id).slice(-1)] || ""}`;
}

function dcardHtml(id, trumpSuit, extraCls = "") {
  const red = String(id).endsWith("h") || String(id).endsWith("d");
  const trump = trumpSuit && String(id).endsWith(trumpSuit) ? " trump" : "";
  return `<div class="dcard${red ? " red" : ""}${trump} ${extraCls}">${cardLabel(id)}</div>`;
}

function renderPvp(view) {
  pvpUi.changedAt = Date.now();
  const title = $("#pvp-title");
  const potEl = $("#pvp-pot");
  const body = $("#pvp-body");
  if (!body) return;
  const net = pvpNetPot(view);
  const rake = view.pot - net;
  if (title) title.textContent = PVP_GAME_NAMES[view.game] || view.game;
  if (potEl) potEl.textContent = fmt(net);
  const myId = pvpMyId();
  const opp = view.isCreator ? view.joiner : view.creator;
  const head = `
    <div class="pvp-head">
      <div class="pvp-players">${pvpNick(view.creator)} <span style="color:var(--muted)">vs</span> ${pvpNick(view.joiner)}</div>
      <div class="pvp-bank">банк ${fmt(view.pot)} · комиссия ${fmt(rake)} (${((view.rakeBps || 0) / 100).toFixed(0)}%)<br>победитель получит ${fmt(net)}</div>
    </div>`;
  let html = head;
  if (view.status === "open") {
    html += `<div class="dur-status">Ждём соперника… вызов живёт 10 минут.</div>
      <div class="dur-actions"><md-outlined-button class="btn btn-outline btn-sm" data-pvp-cancel="${escapeAttr(view.id)}">Отменить вызов</md-outlined-button></div>`;
  } else if (view.game === "durak") {
    html += renderDurak(view, opp);
  } else if (view.game === "chess" && view.state.fen) {
    html += renderChessDuel(view);
  } else if (view.status === "finished") {
    html += renderInstantResult(view);
  } else {
    html += `<div class="dur-status">Матч идёт…</div>`;
  }
  if (view.status === "finished") {
    const resCls = view.winnerId === "draw" ? "" : String(view.winnerId) === String(myId) ? "win" : "lose";
    const resText = view.winnerId === "draw" ? "Ничья — ставки возвращены" : String(view.winnerId) === String(myId) ? `Победа! +${fmt(net - view.bet)} фишек` : `Поражение −${fmt(view.bet)} фишек`;
    html += `<div class="pvp-result ${resCls}">${resText}</div>`;
    html += `<div class="dur-actions"><md-filled-tonal-button class="btn btn-tonal btn-sm" data-pvp-back2="1">К арене</md-filled-tonal-button></div>`;
    if (view.serverSeed) html += `<div class="pvp-seed" title="seed: ${escapeAttr(view.serverSeed)}">seed раскрыт: ${escapeAttr(view.serverSeed.slice(0, 20))}… · хеш ${escapeAttr((view.seedHash || "").slice(0, 16))}…</div>`;
  }
  body.innerHTML = html;
}

function renderInstantResult(view) {
  const st = view.state || {};
  if (view.game === "coinflip") {
    const sideName = (s) => (s === "tails" ? "Решка" : "Орёл");
    return `<div class="dur-status">Создатель выбрал: <b>${sideName(st.choice)}</b> · выпало: <b>${sideName(st.result)}</b></div>`;
  }
  if (view.game === "dice") {
    return `<div class="pvp-bigcards">
      <div style="text-align:center"><div class="dcard">${fmt(st.creatorRoll ?? 0)}</div><div class="dur-status">${pvpNick(view.creator)}</div></div>
      <div style="text-align:center"><div class="dcard">${fmt(st.joinerRoll ?? 0)}</div><div class="dur-status">${pvpNick(view.joiner)}</div></div>
    </div>${st.pairs > 1 ? `<div class="dur-status">Ничьи перебрасывались ×${st.pairs}</div>` : ""}`;
  }
  if (view.game === "war") {
    return `<div class="pvp-bigcards">
      <div style="text-align:center">${dcardHtml(st.creatorCard || "6s", "")}<div class="dur-status">${pvpNick(view.creator)}</div></div>
      <div style="text-align:center">${dcardHtml(st.joinerCard || "6h", "")}<div class="dur-status">${pvpNick(view.joiner)}</div></div>
    </div>${st.pairs > 1 ? `<div class="dur-status">Совпадений было: ${st.pairs - 1}</div>` : ""}`;
  }
  return "";
}

function renderDurak(view, opp) {
  const st = view.state || {};
  const finished = view.status === "finished";
  const legal = st.legal || { playable: [], canBita: false, canTake: false };
  const playable = new Set(legal.playable || []);
  const left = Math.max(0, (st.deadline || 0) - Math.floor(Date.now() / 1000));
  let status = st.lastAction || "";
  if (!finished) {
    status += st.turnIsMe ? (st.phase === "defend" ? " · отбивайся или возьми карты" : st.table?.length ? " · подкидывай или бито" : " · твой ход — атакуй") : ` · ходит ${pvpNick(opp)}`;
    if (st.turnIsMe) status += ` · ${left}с`;
  }
  const backs = Array.from({ length: Math.min(st.oppCardCount || 0, 12) }, () => `<span class="dcard back"></span>`).join("");
  const table = (st.table || []).map((p) => `
    <div class="dur-pair">${dcardHtml(p.atk, st.trumpSuit)}${p.def ? dcardHtml(p.def, st.trumpSuit) : `<span class="dcard slot"></span>`}</div>`).join("") || `<div class="dur-status">Стол пуст</div>`;
  const hand = (st.myCards || []).map((id) => {
    const red = id.endsWith("h") || id.endsWith("d");
    const trump = st.trumpSuit && id.endsWith(st.trumpSuit) ? " trump" : "";
    const dis = finished || !st.turnIsMe || !playable.has(id) ? "disabled" : "";
    return `<button type="button" class="dcard${red ? " red" : ""}${trump}" data-pvp-card="${escapeAttr(id)}" ${dis}>${cardLabel(id)}</button>`;
  }).join("");
  const oppHand = finished && st.oppCards ? `<div class="dur-meta"><span>Осталось у соперника: ${st.oppCards.map((id) => cardLabel(id)).join(" ")}</span></div>` : "";
  return `
    <div class="dur-opp"><span style="font-size:12px;color:var(--muted)">${pvpNick(opp)} · карт: ${st.oppCardCount || 0}</span>${backs}</div>
    <div class="dur-table">${table}</div>
    <div class="dur-meta"><span>Козырь: <b>${SUIT_SYM[st.trumpSuit] || ""} ${cardLabel(st.trumpCard || "")}</b></span><span>в колоде: ${st.deckCount || 0} · у тебя: ${(st.myCards || []).length}</span></div>
    <div class="dur-status">${escapeHtml(status)}</div>
    <div class="dur-hand">${hand || `<span class="dur-status">Рука пуста</span>`}</div>
    ${!finished && st.turnIsMe ? `<div class="dur-actions">
      ${legal.canBita ? `<md-filled-button class="btn btn-primary" data-pvp-act="bita">Бито</md-filled-button>` : ""}
      ${legal.canTake ? `<md-outlined-button class="btn btn-outline" data-pvp-act="take">Взять карты</md-outlined-button>` : ""}
    </div>` : ""}
    ${oppHand}`;
}
