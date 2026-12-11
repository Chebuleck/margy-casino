const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const fmt = (n) => Number(n || 0).toLocaleString("ru-RU");
const num = (v) => Math.max(0, Math.floor(Number(v) || 0));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const GAMES = [
  { id: "crash", name: "Crash", sub: "Успей забрать до краша", tag: "до 1000x", icon: "i-crash", wide: true },
  { id: "dice", name: "Dice", sub: "Порог и множитель", tag: "шанс до 98%", icon: "i-dice" },
  { id: "mines", name: "Mines", sub: "Открывай клетки", tag: "5×5", icon: "i-bomb" },
  { id: "slots", name: "Slots", sub: "Три барабана", tag: "RTP 94.8%", icon: "i-slots" },
  { id: "roulette", name: "Roulette", sub: "Американская, 0 и 00", tag: "шанс 47.4%", icon: "i-roulette" },
  { id: "blackjack", name: "Blackjack", sub: "Набери 21, дилер стоит на 17", tag: "блэкджек 3:2", icon: "i-cards", wide: true },
  { id: "coinflip", name: "CoinFlip", sub: "Орёл или решка", tag: "×1.96", icon: "i-coin" },
  { id: "hilo", name: "Hi-Lo", sub: "Следующая карта выше или ниже", tag: "по шансам", icon: "i-hilo" },
];

const SYMBOLS = {
  cherry: `<svg viewBox="0 0 48 48" class="slot-symbol" aria-hidden="true"><path d="M24 11c-2 8-7 10-12 14M24 11c2 8 7 10 12 14" fill="none" stroke="#5aa86a" stroke-width="2.6" stroke-linecap="round"/><path d="M24 11c4-6 10-7 14-4-3 5-9 6-14 4z" fill="#6fcf83"/><circle cx="13" cy="31" r="8.5" fill="#d9454a"/><circle cx="35" cy="31" r="8.5" fill="#b52f36"/><circle cx="10.4" cy="28" r="2.5" fill="#ff9a9a" opacity=".7"/><circle cx="32.4" cy="28" r="2.5" fill="#ff9a9a" opacity=".55"/></svg>`,
  lemon: `<svg viewBox="0 0 48 48" class="slot-symbol" aria-hidden="true"><ellipse cx="24" cy="26" rx="14" ry="11" fill="#f2cf4a"/><path d="M24 15c4-4 9-4 11-1-3 3-7 3-11 1z" fill="#7ccf6b"/><path d="M10 26c-4 0-6 2-6 4 3 1 6 0 8-2M38 26c4 0 6 2 6 4-3 1-6 0-8-2" fill="#e0b53a"/><ellipse cx="19" cy="22" rx="4" ry="2.4" fill="#fff3a8" opacity=".6"/><path d="M14 30c4 4 16 4 20 0" fill="none" stroke="#d8ac2e" stroke-width="1.2" opacity=".6"/></svg>`,
  bell: `<svg viewBox="0 0 48 48" class="slot-symbol" aria-hidden="true"><path d="M24 8c-7 0-11 5-11 13v7l-4 6h30l-4-6v-7c0-8-4-13-11-13z" fill="#edc05a"/><path d="M24 8c-4 0-7 2-9 5 3-1 6-1 9-1s6 0 9 1c-2-3-5-5-9-5z" fill="#fff0b8" opacity=".65"/><rect x="11" y="34" width="26" height="4" rx="2" fill="#b98b28"/><circle cx="24" cy="41" r="3.2" fill="#d9a93c"/><path d="M20 3h8" stroke="#b98b28" stroke-width="3" stroke-linecap="round"/></svg>`,
  star: `<svg viewBox="0 0 48 48" class="slot-symbol" aria-hidden="true"><path d="M24 5l5.6 11.4 12.4 1.8-9 8.8 2.1 12.4L24 33.6 12.9 39.4 15 27 6 18.2l12.4-1.8L24 5z" fill="#f2c94c" stroke="#a97a1e" stroke-width="1.4"/><path d="M24 11l3 6.2 6.6 1-4.8 4.7 1.1 6.6L24 26.4l-5.9 3.1 1.1-6.6-4.8-4.7 6.6-1L24 11z" fill="#fff0ad" opacity=".55"/></svg>`,
  diamond: `<svg viewBox="0 0 48 48" class="slot-symbol" aria-hidden="true"><path d="M14 8h20l7 11-17 23L7 19l7-11z" fill="#59d6e8"/><path d="M14 8l10 11 10-11M7 19h34M24 42L17 19M24 42l7-23" fill="none" stroke="#1d7f92" stroke-width="1.3" opacity=".8"/><path d="M14 8L7 19h17L14 8z" fill="#a8f0f8" opacity=".55"/></svg>`,
  seven: `<svg viewBox="0 0 48 48" class="slot-symbol" aria-hidden="true"><text x="24" y="37" text-anchor="middle" font-family="Roboto,system-ui,sans-serif" font-size="34" font-weight="900" fill="#f2c94c" stroke="#8a6418" stroke-width="1.6">7</text><path d="M37 9l1.2 2.8L41 13l-2.8 1.2L37 17l-1.2-2.8L33 13l2.8-1.2L37 9z" fill="#fff0ad"/></svg>`,
};
const SLOT_WEIGHTS = { cherry: 30, lemon: 24, bell: 18, star: 12, diamond: 8, seven: 4 };
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const GEM_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10l4 6-9 12L3 9l4-6z" fill="currentColor" opacity=".95"/><path d="M7 3l5 6 5-6M3 9h18M12 21L8.5 9M12 21l3.5-12" fill="none" stroke="rgba(0,0,0,.35)" stroke-width="1"/></svg>`;
const BOMB_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="13" r="7" fill="currentColor"/><path d="M16 8l3-3M18 4l2 2M19 7l2-1M17 5l1-3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="9" cy="11" r="2" fill="rgba(255,255,255,.35)"/></svg>`;

const S = {
  data: null,
  tab: "games",
  game: null,
  feeTimer: 0,
  adminTimer: 0,
  dice: { bet: 20, target: 50, direction: "over", busy: false },
  crash: { id: null, startAt: 0, alive: false, timer: 0, poll: 0, raf: 0, point: 0, busy: false },
  mines: { bet: 20, mines: 3, round: null, busy: false },
  slots: { bet: 20, busy: false },
  roulette: { chip: 10, bets: [], busy: false, wheelAngle: 0, ballAngle: 0, ballRadius: 116, animSeq: 0 },
  bj: { bet: 20, round: null, busy: false },
  coin: { bet: 20, choice: "heads", busy: false, last: null },
  hilo: { bet: 20, round: null, busy: false, last: null },
};

class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function api(path, body, method = "GET") {
  let response;
  const headers = body === undefined ? {} : { "Content-Type": "application/json" };
  // Auth is the HttpOnly mc_session cookie (credentials: "same-origin"
  // below). No Bearer token is kept in localStorage any more.
  try {
    const requestSignal =
      typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined;
    response = await fetch(path, {
      method: body === undefined ? method : "POST",
      credentials: "same-origin",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: requestSignal,
    });
  } catch {
    throw new ApiError("Нет соединения с сервером", 0);
  }
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (response.status === 401) {
    showLogin();
    throw new ApiError("Нужен вход", 401);
  }
  if (!response.ok) throw new ApiError((data && data.error) || "Ошибка запроса", response.status);
  return data;
}


const prefs = (() => {
  try {
    return Object.assign({ sound: true, vibe: true }, JSON.parse(localStorage.getItem("sloty67_prefs") || "{}"));
  } catch {
    return { sound: true, vibe: true };
  }
})();
const themePrefs = (() => {
  try {
    return Object.assign({ palette: "teal", motion: true, compact: false }, JSON.parse(localStorage.getItem("sloty67_theme") || "{}"));
  } catch {
    return { palette: "teal", motion: true, compact: false };
  }
})();
function saveThemePrefs() {
  try { localStorage.setItem("sloty67_theme", JSON.stringify(themePrefs)); } catch {}
}
function applyTheme() {
  const h = document.documentElement;
  if (themePrefs.palette && themePrefs.palette !== "teal") h.dataset.theme = themePrefs.palette;
  else delete h.dataset.theme;
  h.dataset.motion = themePrefs.motion ? "on" : "off";
  if (document.body) document.body.classList.toggle("compact", !!themePrefs.compact);
}
const PALETTES = [
  { id: "teal", name: "Бирюза (LFColors)", dots: ["#9ad6c9", "#1e5c50", "#d7eae7"] },
  { id: "forest", name: "Неоновый лес", dots: ["#9fe8b1", "#1e5b33", "#bdf5cb"] },
  { id: "violet", name: "Фиолет", dots: ["#d0bcff", "#4f378b", "#eaddff"] },
  { id: "sunset", name: "Закат", dots: ["#ffb59a", "#8c2e12", "#ffdbcd"] },
  { id: "mono", name: "Монохром", dots: ["#d7dee8", "#3e4c5e", "#e2e9f2"] },
];
function openThemeSheet() {
  openSheet(
    "Оформление",
    `<p class="sheet-note" style="margin-top:0">Цвета интерфейса. Шрифт и звуки отдельно в профиле.</p>
    <div class="theme-list">${PALETTES.map(
      (pal) =>
        `<button type="button" class="theme-opt${themePrefs.palette === pal.id ? " on" : ""}" data-palette="${pal.id}"><span class="theme-dots">${pal.dots.map((c) => `<i style="background:${c}"></i>`).join("")}</span><span class="theme-name">${pal.name}</span>${themePrefs.palette === pal.id ? '<span class="theme-check">✓</span>' : ""}</button>`
    ).join("")}</div>
    <div class="menu-item" id="theme-motion" role="switch" tabindex="0" aria-checked="${themePrefs.motion}">
      <span class="menu-main"><b>Плавные анимации</b><small>Отключи, если эффекты отвлекают</small></span><md-switch ${themePrefs.motion ? "selected" : ""} aria-label="Плавные анимации"></md-switch>
    </div>
    <div class="menu-item" id="theme-compact" role="switch" tabindex="0" aria-checked="${themePrefs.compact}">
      <span class="menu-main"><b>Компактный интерфейс</b><small>Меньше отступы — больше умещается</small></span><md-switch ${themePrefs.compact ? "selected" : ""} aria-label="Компактный интерфейс"></md-switch>
    </div>`
  );
  $$("#sheet-body [data-palette]").forEach((b) =>
    b.addEventListener("click", () => {
      themePrefs.palette = b.dataset.palette;
      saveThemePrefs();
      applyTheme();
      openThemeSheet();
    })
  );
  const motionBtn = $("#theme-motion");
  if (motionBtn)
    motionBtn.addEventListener("click", (event) => {
      const fromSwitch = event.target.closest("md-switch");
      themePrefs.motion = fromSwitch ? fromSwitch.selected : !themePrefs.motion;
      saveThemePrefs();
      applyTheme();
      motionBtn.setAttribute("aria-checked", themePrefs.motion ? "true" : "false");
      const sw = motionBtn.querySelector("md-switch");
      if (sw) sw.selected = themePrefs.motion;
    });
  const compactBtn = $("#theme-compact");
  if (compactBtn)
    compactBtn.addEventListener("click", (event) => {
      const fromSwitch = event.target.closest("md-switch");
      themePrefs.compact = fromSwitch ? fromSwitch.selected : !themePrefs.compact;
      saveThemePrefs();
      applyTheme();
      compactBtn.setAttribute("aria-checked", themePrefs.compact ? "true" : "false");
      const sw = compactBtn.querySelector("md-switch");
      if (sw) sw.selected = themePrefs.compact;
    });
}
function savePrefs() {
  try { localStorage.setItem("sloty67_prefs", JSON.stringify(prefs)); } catch {}
}
let audioCtx = null;
function tone(freq, dur = 0.12, delay = 0, type = "sine", vol = 0.08) {
  if (!prefs.sound) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t0 = audioCtx.currentTime + delay;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  } catch {}
}
function sfx(kind) {
  if (kind === "win") { tone(660, 0.12, 0); tone(880, 0.16, 0.09); }
  else if (kind === "cashout") { tone(880, 0.1, 0); tone(1175, 0.1, 0.08); tone(1568, 0.18, 0.16); }
  else if (kind === "lose") { tone(220, 0.18, 0, "sawtooth", 0.05); }
  else tone(440, 0.08, 0);
}
function buzz(pattern) {
  if (prefs.vibe && navigator.vibrate) navigator.vibrate(pattern);
}
function saveLast(game, obj) {
  try { localStorage.setItem("sloty67_last_" + game, JSON.stringify(obj)); } catch {}
}
function loadLast(game) {
  try { return JSON.parse(localStorage.getItem("sloty67_last_" + game) || "null"); } catch { return null; }
}
function rebetBtn(game) {
  return loadLast(game) ? `<md-outlined-button class="btn btn-outline btn-sm" data-rebet="${game}" type="button">Повторить ставку</md-outlined-button>` : "";
}
function shareBtnHtml(title, amount, sub) {
  return `<md-filled-tonal-button class="btn btn-tonal btn-sm share-btn" data-share="1" data-title="${escapeAttr(title)}" data-amount="${escapeAttr(amount)}" data-sub="${escapeAttr(sub)}" type="button">Поделиться</md-filled-tonal-button>`;
}
async function shareWin(title, amount, sub) {
  const c = document.createElement("canvas");
  c.width = 1080;
  c.height = 1080;
  const x = c.getContext("2d");
  const grad = x.createLinearGradient(0, 0, 1080, 1080);
  grad.addColorStop(0, "#1e5c50");
  grad.addColorStop(1, "#0a1512");
  x.fillStyle = grad;
  x.fillRect(0, 0, 1080, 1080);
  x.textAlign = "center";
  x.fillStyle = "#9ad6c9";
  x.font = "800 54px system-ui, sans-serif";
  x.fillText("СЛОТЫ 67", 540, 170);
  x.fillStyle = "#e6f2ee";
  x.font = "900 64px system-ui, sans-serif";
  x.fillText(String(title || "").toUpperCase().slice(0, 24), 540, 300);
  x.fillStyle = "#ffd84d";
  x.font = "900 185px system-ui, sans-serif";
  x.fillText(String(amount || ""), 540, 575);
  x.fillStyle = "#b9cfc9";
  x.font = "600 52px system-ui, sans-serif";
  const words = String(sub || "").split(" ");
  const lines = [];
  let line = "";
  for (const w of words) {
    const test = line ? line + " " + w : w;
    if (x.measureText(test).width > 900 && line) { lines.push(line); line = w; }
    else line = test;
  }
  if (line) lines.push(line);
  lines.slice(0, 3).forEach((l, i) => x.fillText(l, 540, 700 + i * 68));
  x.fillStyle = "#8fb3a8";
  x.font = "600 40px system-ui, sans-serif";
  x.fillText("casino.sloty67.workers.dev", 540, 1010);
  const blob = await new Promise((r) => c.toBlob(r, "image/png"));
  const text = `${String(title || "Выигрыш")}: ${amount}\n${sub || ""}\nИграй в «Слоты 67»: ${location.origin}/`;
  if (!blob) {
    if (await copyText(text)) toast("Текст победы скопирован");
    return;
  }
  const file = new File([blob], "sloty67-win.png", { type: "image/png" });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: "Слоты 67", text });
      return;
    }
  } catch (e) {
    if (e && e.name === "AbortError") return;
  }
  try {
    if (navigator.share) {
      await navigator.share({ title: "Слоты 67", text, url: location.origin + "/" });
      return;
    }
  } catch (e) {
    if (e && e.name === "AbortError") return;
  }
  if (isAndroidWebView()) {
    // Android WebView: no share API and blob downloads go nowhere — show the
    // generated card in a sheet with a copy button instead.
    const url = URL.createObjectURL(blob);
    openSheet(
      "Поделиться победой",
      `<img class="share-preview" src="${url}" alt="Картинка победы"><p class="share-text">${escapeHtml(text)}</p><md-filled-tonal-button class="btn btn-tonal btn-sm" id="share-copy-btn">Копировать текст</md-filled-tonal-button>`
    );
    setTimeout(() => URL.revokeObjectURL(url), 120000);
    $("#share-copy-btn")?.addEventListener("click", async () => {
      toast((await copyText(text)) ? "Текст победы скопирован" : "Зажми текст выше и скопируй вручную");
    });
    return;
  }
  let downloaded = false;
  try {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "sloty67-win.png";
    document.body.appendChild(a);
    a.click();
    a.remove();
    downloaded = true;
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch {}
  const copied = await copyText(text);
  toast(downloaded && copied ? "Картинка скачана, текст скопирован" : downloaded ? "Картинка победы скачана" : copied ? "Текст победы скопирован" : "Не удалось поделиться");
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {}
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}
function isAndroidWebView() {
  return /; wv\)/.test(navigator.userAgent || "");
}
function applyRebet(game) {
  const last = loadLast(game);
  if (!last) return;
  if (game === "dice") Object.assign(S.dice, { bet: last.bet, target: last.target, direction: last.direction });
  else if (game === "slots") S.slots.bet = last.bet;
  else if (game === "coinflip") Object.assign(S.coin, { bet: last.bet, choice: last.choice });
  else if (game === "hilo") S.hilo.bet = last.bet;
  else if (game === "blackjack") S.bj.bet = last.bet;
  else if (game === "mines") Object.assign(S.mines, { bet: last.bet, mines: last.mines });
  else if (game === "roulette") S.roulette.bets = JSON.parse(JSON.stringify(last.bets || []));
  else if (game === "crash") S.crash.bet = last.bet;
  renderGame();
  toast("Ставка повторена — жми кнопку игры");
}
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
function syncPrefSwitches() {
  const soundBtn = $("#pref-sound");
  const vibeBtn = $("#pref-vibe");
  if (soundBtn) soundBtn.setAttribute("aria-checked", prefs.sound ? "true" : "false");
  if (vibeBtn) vibeBtn.setAttribute("aria-checked", prefs.vibe ? "true" : "false");
  const soundSwitch = $("#pref-sound-switch");
  const vibeSwitch = $("#pref-vibe-switch");
  if (soundSwitch) soundSwitch.selected = prefs.sound;
  if (vibeSwitch) vibeSwitch.selected = prefs.vibe;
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
function renderRouletteRecent() {
  const box = $("#ro-recent");
  if (!box || !S.data) return;
  const nowSec = Math.floor(Date.now() / 1000);
  const rows = (Array.isArray(S.data.recentRounds) ? S.data.recentRounds : []).filter(
    (r) => r.game === "roulette" && !r.demo && nowSec - r.createdAt <= 300
  ).slice(0, 6);
  box.innerHTML = rows.length
    ? `<div class="ro-recent-title">Недавние ставки игроков</div>` + rows.map((r) => `<span class="ro-recent-chip">${escapeHtml(r.nickname || r.handle || "?")} · ${fmt(r.bet)} → <b>${fmt(r.payout)}</b>${r.demo ? " · демо" : ""}</span>`).join("")
    : "";
}
const AGREEMENT_HTML = [
  ["1. Общие положения", "Сервис «Слоты 67» — развлекательные игры на виртуальные фишки, обмениваемые на коины Margy ID по курсу 1:1 при пополнении и выводе. Сервис предоставляется как есть (as is). Администрация вправе изменять правила, игры и лимиты без предварительного уведомления."],
  ["2. Возраст", "Сервис предназначен только для лиц старше 18 лет. Нажимая «Продолжить», ты подтверждаешь, что тебе есть 18 лет. Если нет — немедленно покинь сервис."],
  ["3. Добровольность и риски", "Пополняя баланс, ты действуешь добровольно и понимаешь, что можешь проиграть все внесённые средства. Выигрыш не гарантируется: математика игр даёт казино преимущество (edge) от 2% до 5% в зависимости от игры, а комиссия на вывод случайно меняется каждый час в диапазоне 2–10% и фиксируется при создании заявки."],
  ["4. Возвраты", "Возвраты пополнений не производятся: внесённые коины обмениваются на фишки и участвуют в игре. Исключение — только технические ошибки сервиса, исправляемые по решению администрации после сверки журналов раундов. Промокоды и бонусы денежной ценности не имеют и возврату не подлежат."],
  ["5. Демо-режим", "В демо-режиме игра ведётся на бесплатные фишки, которые нельзя вывести, передать или обменять на коины. Выигрыши в демо-режиме не имеют ценности."],
  ["6. Бонусы и промокоды", "Бонусные фишки нельзя вывести напрямую: они тратятся на ставки в первую очередь, а выигрыш сначала восстанавливает бонусную часть ставки, остаток зачисляется обычными фишками. Промокоды активируются однократно в пределах лимита использований и срока действия."],
  ["7. Ответственность пользователя", "Ты несёшь полную ответственность за свои действия в сервисе, сохранность аккаунта Margy ID и соблюдение правил. Администрация не отвечает за убытки от игры, потерю доступа к аккаунту Margy ID, технические сбои внешних сервисов (Margy ID, хостинг, социальные сервисы) и действия третьих лиц."],
  ["8. Честная игра и споры", "Исходы определяются provably fair схемой: хеш серверного сида фиксируется до раскрытия результата, проверка каждого раунда доступна во вкладке «Честная игра». Спорные ситуации решаются сверкой журнала раундов; решение администрации по техническим ошибкам окончательно."],
  ["9. Запреты", "Запрещены мультиаккаунты и автоматизация для злоупотребления бонусами и промокодами, попытки обойти лимиты, очередь выплат или меры ответственной игры. При нарушении администрация вправе аннулировать бонусы и ограничить доступ."],
  ["10. Ответственная игра", "Играй ответственно: устанавливай личные лимиты, делай паузы, используй самоисключение в профиле. Если игра перестала быть развлечением — остановись и обратись за помощью к специалистам."],
  ["11. Данные", "Мы обрабатываем публичный профиль Margy ID (ник, аватар, значки), статистику игр и технические данные сессий. Публичная статистика отображается в рейтинге и ленте игр. Данные не продаются третьим лицам."],
  ["12. Согласие", "Нажимая «Продолжить» на приветственном экране, ты полностью принимаешь настоящее соглашение. Если ты не согласен с условиями — не используй сервис."],
].map(([t, b]) => `<h4>${t}</h4><p>${b}</p>`).join("");
// Easter egg at the very end of the agreement opened from the profile.
const PROMO_EASTER_EGG_HTML = `<h4>13. Бонус для внимательных</h4><p>Эту хуйню кто-то читает?(100активаций) Промокод: <b>MGAEP9BC</b> — вставь его в поле промокода в кошельке.</p>`;
function maybeShowWelcome() {
  try {
    if (localStorage.getItem("sloty67_welcomed_v1")) return;
  } catch { return; }
  const box = $("#welcome");
  if (!box) return;
  const agr = $("#welcome-agreement");
  if (agr && !agr.innerHTML) agr.innerHTML = AGREEMENT_HTML;
  box.hidden = false;
  const btn = $("#welcome-accept");
  if (btn) btn.focus({ preventScroll: true });
}

function toast(text) {
  const box = $("#toast");
  box.textContent = text;
  box.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => box.classList.remove("show"), 4000);
}

function showLogin() {
  hideBoot();
  $("#login").hidden = false;
  $("#app").hidden = true;
  $("#game").hidden = true;
}

function showApp() {
  hideBoot();
  $("#login").hidden = true;
  $("#app").hidden = false;
  maybeShowWelcome();
}

function scheduleFeeRefresh() {
  clearTimeout(S.feeTimer);
  const at = S.data && S.data.config ? S.data.config.withdrawFeeRefreshAt : 0;
  if (!at) return;
  if (at * 1000 <= Date.now()) {
    S.feeStale = (S.feeStale || 0) + 1;
    if (S.feeStale > 3) return;
  } else {
    S.feeStale = 0;
  }
  const ms = Math.max(1500, at * 1000 - Date.now() + 1500);
  S.feeTimer = setTimeout(async () => {
    try {
      if (!S.data) return;
      apply(await api("/api/state"));
    } catch {}
  }, ms);
}

function apply(data) {
  if (!data || !data.ok) return;
  S.data = data;
  const adminBtn = $('.navbtn[data-tab="admin"]');
  if (adminBtn) adminBtn.hidden = !(data.user && data.user.isAdmin);
  scheduleFeeRefresh();
  renderBalances();
  const demoBtn = $("#demo-toggle");
  if (demoBtn && S.data) {
    demoBtn.setAttribute("aria-pressed", S.data.demoMode ? "true" : "false");
    demoBtn.setAttribute("aria-label", S.data.demoMode ? "Демо-режим включён" : "Демо-режим выключен");
    document.body.classList.toggle("demo", !!S.data.demoMode);
  }
  const heroDep = $("#hero-deposit");
  if (heroDep) heroDep.disabled = !!(S.data && S.data.demoMode);
  const gameDemoBadge = $("#game-demo-badge");
  if (gameDemoBadge) gameDemoBadge.hidden = !(S.data && S.data.demoMode);
  const settledRound = data.round;
  if (settledRound && settledRound.settledAt && settledRound.id !== S.lastSettledId) {
    S.lastSettledId = settledRound.id;
    const payout = Number(settledRound.payout || 0);
    const bet = Number(settledRound.bet || 0);
    if (payout > bet) { sfx(settledRound.game === "crash" || settledRound.game === "mines" ? "cashout" : "win"); buzz([40, 60, 40]); }
    else if (payout < bet) { sfx("lose"); buzz(60); }
    else sfx("push");
  }
  renderGameGrid();
  renderDaily();
  renderLeaderboard();
  renderFeed();
  if (S.game === "roulette") renderRouletteRecent();
  const pauseBanner = $("#pause-banner");
  if (pauseBanner && S.data.config) {
    pauseBanner.hidden = !S.data.config.paused;
    pauseBanner.textContent = S.data.config.pauseText || "Казино временно на паузе. Скоро продолжим.";
  }
  if (S.tab === "wallet") renderWallet();
  if (S.sheetKind === "history") renderHistory();
  if (S.tab === "profile") renderProfile();
  if (S.tab === "fair") renderFair();
}

function animateValue(el, to) {
  if (!el) return;
  const from = el._val || 0;
  el._val = to;
  cancelAnimationFrame(el._raf);
  if (from === to) {
    el.textContent = fmt(to);
    return;
  }
  const t0 = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - t0) / 450);
    const e = 1 - Math.pow(1 - p, 3);
    el.textContent = fmt(Math.round(from + (to - from) * e));
    if (p < 1) el._raf = requestAnimationFrame(step);
  };
  el._raf = requestAnimationFrame(step);
}

function renderBalances() {
  if (!S.data) return;
  const chips = fmt(S.data.chips);
  const coins = fmt(S.data.coins);
  $("#chips-value").textContent = chips;
  $("#coins-value").textContent = coins;
  animateValue($("#hero-chips"), Number(S.data.chips || 0));
  $("#hero-coins").textContent = coins;
  $("#game-chips").textContent = chips;
}

function renderGameGrid() {
  const grid = $("#game-grid");
  if (!grid) return;
  grid.innerHTML = GAMES.map(
    (g) => `
    <button class="game-card ${g.wide ? "wide" : ""}" data-game="${g.id}">
      <span class="gcard-art" aria-hidden="true"><svg><use href="#${g.icon}"/></svg></span>
      <span class="gicon"><svg><use href="#${g.icon}"/></svg></span>
      <span class="gname">${g.name}</span>
      <span class="gsub">${g.sub}</span>
      <span class="gtag">${g.tag}</span>
    </button>`
  ).join("");
  $$("[data-game]", grid).forEach((b) => b.addEventListener("click", () => openGame(b.dataset.game)));
  if (!grid.classList.contains("entered")) {
    setTimeout(() => grid.classList.add("entered"), 1000);
  }
}

function renderDaily() {
  if (!S.data) return;
  const day = S.data.day || { wagered: 0, limit: (S.data.config && S.data.config.dailyWager) || 0 };
  const pct = day.limit ? Math.min(100, (day.wagered / day.limit) * 100) : 0;
  $("#daily-card").innerHTML = `
    <div style="display:flex;justify-content:space-between"><span>Дневной лимит ставок</span><b>${fmt(day.wagered)} / ${fmt(day.limit)}</b></div>
    <div class="bar"><i style="width:${pct}%"></i></div>
    <div>Осталось ${fmt(Math.max(0, day.limit - day.wagered))} фишек на сегодня</div>`;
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
        return `<div class="lb-row${row.me ? " me" : ""}" data-player="${escapeAttr(row.id || "")}" role="button" tabindex="0"><span class="lb-rank">${index + 1}</span><span class="lb-ava">${ava}</span><span class="lb-name${row.admin ? " grad-name" : ""}">${name}<small>${fmt(row.wagered)} M оборота</small></span>${row.admin ? `<button class="creator-crown creator-crown-sm" data-creator="1" aria-label="Создатель лудика" title="Создатель лудика"><svg><use href="#i-crown"/></svg></button>` : ""}<b class="lb-won">+${fmt(row.won)}</b></div>`;
      })
      .join("") + mine;
  $$(".lb-ava img", box).forEach((img) => img.addEventListener("error", () => img.remove()));
}

let adminSearchTimer = 0;

async function loadAdmin() {
  if (!S.data || !S.data.user || !S.data.user.isAdmin) return;
  const q = ($("#admin-search")?.value || "").trim();
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  const rg = $("#admin-round-game")?.value || "";
  const rs = $("#admin-round-status")?.value || "";
  if (rg) params.set("game", rg);
  if (rs) params.set("status", rs);
  try {
    const data = await api("/api/admin/panel" + (params.toString() ? `?${params}` : ""));
    renderAdmin(data.admin);
    const upd = $("#admin-updated");
    if (upd) upd.textContent = `Обновлено ${new Date().toLocaleTimeString("ru-RU")}`;
  } catch (error) {
    toast(error.message);
  }
}

function adminAva(url) {
  return /^https?:\/\//.test(url || "")
    ? `<img src="${escapeAttr(url)}" alt="" loading="lazy">`
    : `<svg><use href="#i-user"/></svg>`;
}

function renderAdmin(admin) {
  if (!admin) return;
  const o = admin.overview || {};
  o.today = o.today || {};
  o.allTime = o.allTime || {};
  o.series = Array.isArray(o.series) ? o.series : [];
  o.topPlayers = Array.isArray(o.topPlayers) ? o.topPlayers : [];
  admin.users = Array.isArray(admin.users) ? admin.users : [];
  admin.withdrawals = Array.isArray(admin.withdrawals) ? admin.withdrawals : [];
  admin.rounds = Array.isArray(admin.rounds) ? admin.rounds : [];
  admin.actions = Array.isArray(admin.actions) ? admin.actions : [];
  admin.deposits = Array.isArray(admin.deposits) ? admin.deposits : [];
  S.adminPaused = !!o.paused;
  const pauseBtn = $("#admin-pause");
  if (pauseBtn) {
    pauseBtn.textContent = o.paused ? "Снять паузу" : "Пауза казино";
    pauseBtn.className = o.paused ? "btn btn-primary btn-sm" : "btn btn-danger btn-sm";
  }
  $("#admin-overview").innerHTML = [
    ["Бюджет банка", `${fmt(o.budget)} M`],
    ["Свободный резерв", `${fmt(o.reserve)} M`],
    [`Доступно для ставок · ${o.reservePct || 50}%`, `${fmt(o.available)} M`],
    ["Фишки игроков", fmt(o.chips)],
    ["В очереди", `${fmt(o.pending)} M · ${o.queue}`],
    ["Игроков", fmt(o.users)],
    ["Раундов сегодня", fmt(o.today.rounds || 0)],
    ["Демо-раундов сегодня", fmt(o.today.demoRounds || 0)],
    ["Открыто раундов", fmt(o.openRounds || 0)],
    ["Оборот сегодня", `${fmt(o.today.wagered)} M`],
    ["Выиграно сегодня", `${fmt(o.today.won)} M`],
    ["Проиграно сегодня", `${fmt(o.today.lost)} M`],
    ["Доход сегодня", `${fmt(o.today.profit || 0)} M`],
    ["Комиссии сегодня", `${fmt(o.today.fees || 0)} M`],
    ["Депозитов сегодня", `${fmt(o.today.deposits || 0)} · ${fmt(o.today.depositsTotal || 0)} M`],
    ["Оборот всего", `${fmt(o.allTime ? o.allTime.wagered : 0)} M`],
    ["Комиссии собрано", `${fmt(o.allTime ? o.allTime.feesCollected : 0)} M`],
    ["Комиссия сейчас", `${((o.feeBps || 0) / 100).toFixed(0)}%`],
    ["Пауза", o.paused ? "ВКЛ" : "выкл"],
  ]
    .map(([k, v]) => {
      const clickable = k.startsWith("Доступно для ставок");
      return `<div class="stat${clickable ? " clickable" : ""}"${clickable ? ` data-admin-action="reserve-pct" data-pct="${Number(o.reservePct || 50)}" title="Нажми, чтобы изменить процент резерва" role="button" tabindex="0"` : ""}><div class="k">${escapeHtml(k)}</div><div class="v">${escapeHtml(String(v))}</div></div>`;
    })
    .join("");
  const series = Array.isArray(o.series) ? o.series : [];
  const maxW = Math.max(1, ...series.map((d) => d.wagered || 0));
  $("#admin-chart").innerHTML = series.length
    ? series
        .map(
          (d) =>
            `<div class="bar-col" title="${escapeAttr(d.day)}: оборот ${fmt(d.wagered)} M, раундов ${fmt(d.rounds)}, доход ${fmt(d.lost - d.won)} M"><span class="bar-val">${fmt(d.wagered)}</span><div class="bar" style="height:${Math.max(4, Math.round(((d.wagered || 0) / maxW) * 72))}px"></div><span class="bar-lab">${escapeHtml(String(d.day).slice(5))}</span></div>`
        )
        .join("")
    : `<div class="empty" style="width:100%">Данных по дням пока нет.</div>`;
  $("#admin-top").innerHTML = Array.isArray(o.topPlayers) && o.topPlayers.length
    ? o.topPlayers
        .map(
          (u, i) =>
            `<div class="li-item"><span class="li-ava">${adminAva(u.avatar)}</span><span class="li-main"><b class="${u.admin ? "grad-name" : ""}">${i + 1}. ${escapeHtml(u.nickname || u.handle || "Игрок")}</b><small>оборот ${fmt(u.wagered)} M · выиграл ${fmt(u.won)} · проиграл ${fmt(u.lost)}</small></span>${u.admin ? `<button class="creator-crown creator-crown-sm" data-creator="1" aria-label="Создатель лудика" title="Создатель лудика"><svg><use href="#i-crown"/></svg></button>` : ""}</div>`
        )
        .join("")
    : `<div class="empty">Топ игроков пустой.</div>`;
  $("#admin-users").innerHTML = admin.users.length
    ? admin.users
        .map((u) => {
          const paused = u.self_exclude_until && u.self_exclude_until > Date.now() / 1000;
          const sub = `${u.handle ? `@${escapeHtml(u.handle)} · ` : ""}фишки ${fmt(u.chips)} · коины ${fmt(u.coins)}${paused ? " · пауза" : ""}`;
          return `<div class="li-item"><span class="li-ava">${adminAva(u.avatar)}</span><span class="li-main"><b class="${u.admin ? "grad-name" : ""}">${escapeHtml(u.nickname || u.handle || "Игрок")}</b>${u.admin ? `<button class="creator-crown creator-crown-sm" data-creator="1" aria-label="Создатель лудика" title="Создатель лудика"><svg><use href="#i-crown"/></svg></button>` : ""}<small>${sub}</small></span><span class="admin-btns"><input class="input admin-delta" type="number" inputmode="numeric" value="100" min="0" aria-label="Сумма фишек" data-for="${escapeAttr(u.id)}"><md-filled-tonal-button class="btn btn-tonal btn-sm" data-admin-action="chips" data-user-id="${escapeAttr(u.id)}" data-sign="1">＋</md-filled-tonal-button><md-filled-tonal-button class="btn btn-tonal btn-sm" data-admin-action="chips" data-user-id="${escapeAttr(u.id)}" data-sign="-1">－</md-filled-tonal-button><md-outlined-button class="btn btn-outline btn-sm" data-admin-action="exclude" data-user-id="${escapeAttr(u.id)}" data-days="1">Пауза 24ч</md-outlined-button><md-outlined-button class="btn btn-outline btn-sm" data-admin-action="exclude" data-user-id="${escapeAttr(u.id)}" data-days="0">Снять</md-outlined-button></span></div>`;
        })
        .join("")
    : `<div class="empty">Пользователи не найдены.</div>`;
  const promoBox = $("#admin-promos");
  if (promoBox) {
    promoBox.innerHTML = (admin.promos || []).length
      ? admin.promos
          .map(
            (pr) =>
              `<div class="li-item"><span class="li-main"><b>${pr.type === "bonus" ? "Бонус" : "Фишки"} · ${fmt(pr.amount)} M</b><small>использовано ${fmt(pr.used_count)}/${fmt(pr.max_uses)} · до ${new Date(pr.expires_at * 1000).toLocaleDateString("ru-RU")}${pr.active ? "" : " · выключен"}</small></span>${pr.active ? `<span class="admin-btns"><md-outlined-button class="btn btn-outline btn-sm" data-admin-action="promo-disable" data-promo="${escapeAttr(pr.id)}">Выключить</md-outlined-button></span>` : ""}</div>`
          )
          .join("")
      : `<div class="empty">Промокодов пока нет.</div>`;
  }
  const depBox = $("#admin-deposits");
  if (depBox) {
    depBox.innerHTML = admin.deposits.length
      ? admin.deposits
          .map((d) => {
            const review = d.status === "review" || d.status === "pending";
            return `<div class="li-item"><span class="li-ava">${adminAva(d.avatar)}</span><span class="li-main"><b>${escapeHtml(d.nickname || d.handle || "Игрок")}</b><small>${fmt(d.coins)} M · ${escapeHtml(d.status)} · ${timeText(d.created_at)}</small></span>${review ? `<span class="admin-btns"><md-filled-button class="btn btn-primary btn-sm" data-admin-action="deposit-paid" data-dep="${escapeAttr(d.id)}">Зачислить</md-filled-button><md-outlined-button class="btn btn-outline btn-sm" data-admin-action="deposit-failed" data-dep="${escapeAttr(d.id)}">Отклонить</md-outlined-button></span>` : ""}</div>`;
          })
          .join("")
      : `<div class="empty">Депозитов пока нет.</div>`;
  }
  $("#admin-withdrawals").innerHTML = admin.withdrawals.length
    ? admin.withdrawals
        .map((w) => {
          const buttons = [
            w.status === "queued" || w.status === "review"
              ? `<md-filled-button class="btn btn-primary btn-sm" data-admin-action="withdraw-pay" data-wid="${escapeAttr(w.id)}">Выплатить</md-filled-button>`
              : "",
            w.status === "queued" || w.status === "review"
              ? `<md-outlined-button class="btn btn-outline btn-sm" data-admin-action="withdraw-reject" data-wid="${escapeAttr(w.id)}">Отклонить</md-outlined-button>`
              : "",
            w.status === "review"
              ? `<md-filled-tonal-button class="btn btn-tonal btn-sm" data-admin-action="withdraw-requeue" data-wid="${escapeAttr(w.id)}">В очередь</md-filled-tonal-button>`
              : "",
          ].join("");
          return `<div class="li-item"><span class="li-main"><b>${escapeHtml(w.nickname || w.handle || "Игрок")}</b><small>${fmt(w.chips)} фишек → ${fmt(w.coins)} M · комиссия ${fmt(w.fee)} · ${escapeHtml(w.status)}${w.error ? ` · ${escapeHtml(w.error)}` : ""}</small></span><span class="admin-btns">${buttons}</span></div>`;
        })
        .join("")
    : `<div class="empty">Активных заявок нет.</div>`;
  $("#admin-rounds").innerHTML = admin.rounds.length
    ? admin.rounds
        .map(
          (r) =>
            `<div class="li-item"><span class="li-main"><b>${escapeHtml(r.game)}</b><small>${escapeHtml(r.nickname || r.handle || "")} · ставка ${fmt(r.bet)} → выплата ${fmt(r.payout)} · ${escapeHtml(r.status)} · ${timeText(r.created_at)}</small></span></div>`
        )
        .join("")
    : `<div class="empty">Раундов ещё не было.</div>`;
  $("#admin-actions").innerHTML = admin.actions.length
    ? admin.actions
        .map(
          (a) =>
            `<div class="li-item"><span class="li-main"><b>${escapeHtml(a.action)}</b><small>${escapeHtml(a.target)} · ${timeText(a.created_at)} · от ${escapeHtml(a.actor_uid)}</small></span></div>`
        )
        .join("")
    : `<div class="empty">Действий пока нет.</div>`;
  $$("#admin-users img, #admin-withdrawals img").forEach((img) => img.addEventListener("error", () => img.remove()));
}

async function adminAction(action, dataset, btnEl) {
  if (action === "reserve-pct") {
    const raw = prompt("Какой процент свободного резерва доступен для ставок? (1–100)", String(dataset.pct || 50));
    if (raw === null) return;
    if (!raw.trim() || !Number.isFinite(Number(raw))) {
      toast("Введи число от 1 до 100");
      return;
    }
    const pct = Math.max(1, Math.min(100, Math.floor(Number(raw))));
    try {
      await api("/api/admin/action", { action: "reserve-pct", pct });
      toast(`Доступно ${pct}% резерва`);
    } catch (error) {
      toast(error.message);
    }
    try { apply(await api("/api/state")); } catch {}
    loadAdmin();
    return;
  }
  const body = { action };
  if (dataset.userId) body.userId = dataset.userId;
  if (action === "chips" && btnEl) {
    const input = btnEl.closest(".li-item")?.querySelector(".admin-delta");
    const amount = Math.abs(Math.floor(Number(input?.value) || 0));
    body.delta = (Number(dataset.sign) < 0 ? -1 : 1) * amount;
  }
  if (dataset.delta !== undefined) body.delta = Number(dataset.delta);
  if (dataset.days !== undefined) body.days = Number(dataset.days);
  if (dataset.wid) body.withdrawalId = dataset.wid;
  if (dataset.dep) body.depositId = dataset.dep;
  if (dataset.promo) body.promoId = dataset.promo;
  if (btnEl) btnEl.disabled = true;
  try {
    await api("/api/admin/action", body);
    toast("Готово");
  } catch (error) {
    toast(error.message);
  } finally {
    if (btnEl && btnEl.isConnected) btnEl.disabled = false;
  }
  await loadAdmin();
}

// ---------- PvP arena (1v1 duels) ----------
const PVP_GAME_NAMES = { durak: "Дурак", coinflip: "Монетка", dice: "Кубик", war: "Война" };
const pvpUi = { game: "durak", choice: "heads", matchId: null, timer: null, lastJson: "" };
function pvpRake(bet, rakeBps) { return Math.floor((bet * 2 * (rakeBps || 0)) / 10000); }
function pvpNetPot(view) { return view.pot - pvpRake(view.bet, view.rakeBps); }
function pvpMyId() { return S.data?.user?.id || ""; }
function pvpFeeNowText() {
  const bps = S.data?.config?.withdrawFeeBps;
  return bps != null ? `сейчас ${(bps / 100).toFixed(0)}%` : "2–10%";
}
async function refreshStateOnly() { try { apply(await api("/api/state")); } catch {} }
async function loadPvp() {
  const feeEl = $("#pvp-fee-now");
  if (feeEl) feeEl.textContent = pvpFeeNowText();
  let open = [], mine = [];
  try { open = (await api("/api/pvp/open")).matches || []; } catch {}
  try { mine = (await api("/api/pvp/mine")).matches || []; } catch {}
  renderPvpOpen(open);
  renderPvpMine(mine);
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
  const btn = $("#pvp-create");
  if (btn) btn.disabled = true;
  try {
    const view = await api("/api/pvp/create", { game: pvpUi.game, bet, choice: pvpUi.choice });
    await refreshStateOnly();
    openPvp(view.id);
  } catch (e) {
    toast(e.message);
  } finally {
    if (btn) btn.disabled = false;
  }
}
function stopQueuePoll() {
  clearInterval(pvpUi.quickTimer);
  pvpUi.quickTimer = null;
  const box = $("#pvp-queue-box");
  if (box) box.hidden = true;
}
async function pvpQuickPlay() {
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
  } catch (e) { toast(e.message); }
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
  const gameEl = $("#game");
  if (gameEl) gameEl.hidden = true;
  const screen = $("#pvp-screen");
  if (screen) screen.hidden = false;
  pvpUi.matchId = id;
  pvpUi.lastJson = "";
  fetchPvpMatch();
  clearInterval(pvpUi.timer);
  pvpUi.timer = setInterval(fetchPvpMatch, 1500);
}
function closePvp() {
  stopQueuePoll();
  clearInterval(pvpUi.timer);
  pvpUi.timer = null;
  pvpUi.matchId = null;
  const screen = $("#pvp-screen");
  if (screen) screen.hidden = true;
  loadPvp();
}
async function fetchPvpMatch() {
  if (!pvpUi.matchId) return;
  try {
    const view = await api(`/api/pvp/${encodeURIComponent(pvpUi.matchId)}`);
    const json = JSON.stringify(view);
    if (json !== pvpUi.lastJson) {
      pvpUi.lastJson = json;
      renderPvp(view);
    }
    if (view.status === "finished" || view.status === "cancelled") {
      clearInterval(pvpUi.timer);
      pvpUi.timer = null;
      refreshStateOnly();
    }
  } catch (e) {
    // transient poll errors are silent; a 404/403 surfaces once via toast guard
    if (/не найден|недоступен|Матч/i.test(e.message || "")) { toast(e.message); closePvp(); }
  }
}
async function pvpMove(action, card) {
  if (!pvpUi.matchId) return;
  try {
    const view = await api(`/api/pvp/${encodeURIComponent(pvpUi.matchId)}/move`, { action, card });
    pvpUi.lastJson = JSON.stringify(view);
    renderPvp(view);
    if (view.status === "finished") refreshStateOnly();
  } catch (e) { toast(e.message); fetchPvpMatch(); }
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

function setTab(tab) {
  S.tab = tab;
  const active = tab === "fair" ? "profile" : tab;
  $$(".navbtn").forEach((b) => {
    const on = b.dataset.tab === active;
    b.classList.toggle("active", on);
    b.toggleAttribute("active", on);
    if (on) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  $$(".tab").forEach((s) => (s.hidden = s.id !== `tab-${tab}`));
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
  clearInterval(S.adminTimer);
  if (tab === "admin") {
    loadAdmin();
    S.adminTimer = setInterval(() => {
      if (S.tab === "admin" && document.visibilityState === "visible") loadAdmin();
    }, 15000);
  }
  if (tab === "wallet") renderWallet();
  if (tab === "social") { renderLeaderboard(); renderFeed(); loadPvp(); }
  if (tab === "profile") renderProfile();
  if (tab === "fair") renderFair();
}

function openGame(id) {
  const meta = GAMES.find((g) => g.id === id);
  if (!meta) return;
  S.game = id;
  $("#game-title").textContent = meta.name;
  $("#game").hidden = false;
  $("#game-body").scrollTop = 0;
  renderGame();
}

function closeGame() {
  cancelRouletteAnimation();
  stopCrash();
  clearInterval(S.dice.timer);
  clearInterval(S.slots.timer);
  $("#game").hidden = true;
  S.game = null;
}

function renderGame() {
  if (S.game === "dice") renderDice();
  else if (S.game === "crash") renderCrash();
  else if (S.game === "mines") renderMines();
  else if (S.game === "slots") renderSlots();
  else if (S.game === "roulette") renderRoulette();
  else if (S.game === "blackjack") renderBlackjack();
  else if (S.game === "coinflip") renderCoinFlip();
  else if (S.game === "hilo") renderHilo();
}

function betRow(id, value, min, max, step = 10) {
  return `
    <div class="bet-row">
      <md-icon-button class="stepper" data-step="-1"><svg><use href="#i-minus"/></svg></md-icon-button>
      <input class="bet-input" id="${id}" type="number" inputmode="numeric" value="${value}" min="${min}" max="${max}">
      <md-icon-button class="stepper" data-step="1"><svg><use href="#i-plus"/></svg></md-icon-button>
    </div>
    <div class="quick">
      ${[10, 25, 50, 100].map((v) => `<button class="chipbtn" data-bet="${v}">${v}</button>`).join("")}
      <button class="chipbtn" data-bet="max">макс</button>
    </div>`;
}

function wireBetRow(scope, inputId, onChange) {
  const input = $(`#${inputId}`, scope);
  const min = Number(input.min) || 1;
  const max = Number(input.max) || 100;
  const clamp = () => {
    const v = Math.min(max, Math.max(min, Math.floor(Number(input.value) || min)));
    input.value = v;
    onChange(v);
  };
  $$(".stepper", scope).forEach((b) =>
    b.addEventListener("click", () => {
      input.value = Math.min(max, Math.max(min, Number(input.value) + Number(b.dataset.step) * 10));
      clamp();
    })
  );
  $$("[data-bet]", scope).forEach((b) =>
    b.addEventListener("click", () => {
      input.value = b.dataset.bet === "max" ? max : b.dataset.bet;
      clamp();
    })
  );
  input.addEventListener("change", clamp);
  return clamp;
}

function renderDice() {
  const cfg = S.data.config;
  const d = S.dice;
  const body = $("#game-body");
  body.innerHTML = `
    <div class="panel dice-panel">
      <div class="dice-stage">
        <div class="dice-glow"></div>
        <div class="dice-face" id="dice-face"><span class="dice-value">—</span><span class="dice-label">результат 0–100</span></div>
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
        <span>Порог: <b id="dice-target-label">${d.target}</b></span>
        <input class="slider" id="dice-target" type="range" min="2" max="98" value="${d.target}">
      </div>
      <div class="seg" id="dice-dir">
        <button data-dir="over" class="${d.direction === "over" ? "active" : ""}">Больше порога</button>
        <button data-dir="under" class="${d.direction === "under" ? "active" : ""}">Меньше порога</button>
      </div>
      <div class="stat-grid">
        <div class="stat"><div class="k">Шанс</div><div class="v" id="dice-chance"></div></div>
        <div class="stat"><div class="k">Множитель</div><div class="v" id="dice-mult"></div></div>
        <div class="stat"><div class="k">Выплата</div><div class="v" id="dice-payout"></div></div>
      </div>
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
    const chance = d.direction === "over" ? Math.round((99.99 - d.target)) / 100 : Math.round(d.target) / 100;
    const mult = Math.max(1, Math.floor((0.97 / chance) * 10000) / 10000);
    $("#dice-chance", body).textContent = `${Math.round(chance * 100)}%`;
    $("#dice-mult", body).textContent = `${mult.toFixed(2)}x`;
    $("#dice-payout", body).textContent = fmt(Math.floor(d.bet * mult));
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
    S.dice.timer = setInterval(() => (value.textContent = (Math.random() * 100).toFixed(2)), 60);
    try {
      const [data] = await Promise.all([
        api("/api/games/dice", { bet: d.bet, target: d.target, direction: d.direction, idem: crypto.randomUUID() }),
        sleep(650),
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
      const banner = $("#dice-banner", body);
      if (round.result.win) {
        banner.innerHTML = `<div class="result-banner win"><div class="rb-title">+${fmt(round.payout)}</div><div class="rb-sub">${Number(round.result.roll).toFixed(2)} ${d.direction === "over" ? ">" : "<"} ${Number(d.target)} · ${Number(round.result.multiplier).toFixed(2)}x</div>${shareBtnHtml("Dice", "+" + fmt(round.payout), `×${Number(round.result.multiplier).toFixed(2)} в dice`)}</div>`;
      } else {
        banner.innerHTML = `<div class="result-banner lose"><div class="rb-title">Мимо</div><div class="rb-sub">${Number(round.result.roll).toFixed(2)} ${d.direction === "over" ? ">" : "<"} ${Number(d.target)}</div></div>`;
      }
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
    const live = (S.data.rounds || []).find((r) => r.game === "crash" && r.status === "running");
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
      if (!status.alive) return crashEnded(status.round?.result?.crashPoint || 0);
    } catch {
      S.crash.pollErrors = (S.crash.pollErrors || 0) + 1;
      if (S.crash.pollErrors > 10 || !S.crash.alive || S.crash.id !== watchedId) return;
      S.crash.poll = setTimeout(poll, 350 * Math.min(5, S.crash.pollErrors));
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
  }
}

async function cashoutCrash() {
  if (!S.crash.id || S.crash.busy) return;
  S.crash.busy = true;
  try {
    const data = await api("/api/games/crash/cashout", { id: S.crash.id });
    const round = data.round;
    stopCrash();
    apply(data);
    if (data.busted) {
      S.crash.id = null;
      return crashEnded(round.result.crashPoint);
    }
    const stage = $("#crash-stage");
    if (stage) {
      stage.classList.add("cashed");
      $("#crash-mult").textContent = `${Number(round.result.cashout).toFixed(2)}x`;
      $("#crash-status").textContent = "забрал";
    }
    $("#crash-banner").innerHTML = `<div class="result-banner win"><div class="rb-title">+${fmt(round.payout)}</div><div class="rb-sub">Забрал на ${Number(round.result.cashout).toFixed(2)}x, краш был на ${Number(round.result.crashPoint).toFixed(2)}x</div></div>`;
    const action = $("#crash-action");
    if (action) {
      action.textContent = "Запустить";
      action.disabled = false;
    }
    const hist = $("#crash-history");
    if (hist) hist.innerHTML = crashHistoryPills();
    S.crash.id = null;
  } catch (error) {
    toast(error.message);
    stopCrash();
    const action = $("#crash-action");
    if (action) {
      action.textContent = "Запустить";
      action.disabled = false;
    }
  } finally {
    S.crash.busy = false;
  }
}

function renderMines() {
  if (S.game !== "mines") return;
  const cfg = S.data.config;
  const body = $("#game-body");
  if (!S.mines.round) {
    const live = (S.data.rounds || []).find((r) => r.game === "mines" && r.status === "running");
    if (live) S.mines.round = live;
  }
  const round = S.mines.round;
  const running = round && round.status === "running";
  const state = running ? round.state : null;
  body.innerHTML = `
    <div class="panel">
      <div class="field"><span>Ставка</span></div>
      ${betRow("mines-bet", S.mines.bet, cfg.minBet, cfg.maxBet)}
      <div class="field mt14"><span>Мины</span></div>
      <div class="seg" id="mines-count">
        ${[3, 5, 10, 20].map((m) => `<button data-mines="${m}" class="${S.mines.mines === m ? "active" : ""}" ${S.mines.round && S.mines.round.status === "running" ? "disabled" : ""}>${m}</button>`).join("")}
      </div>
      ${running ? "" : `<md-filled-button class="btn btn-primary btn-lg mt14" id="mines-start">Начать</md-filled-button>`}
      ${rebetBtn("mines")}
    </div>
    <div id="mines-area"></div>`;

  wireBetRow(body, "mines-bet", (v) => (S.mines.bet = v));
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
  const state = round.state || {};
  const picks = (state.picks || []).concat(running ? [] : []);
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
    cells.push(`<button class="mine-cell ${cls}" data-cell="${i}" ${running ? "" : "disabled"}>${content}</button>`);
  }
  area.innerHTML = `
    <div class="stat-grid">
      <div class="stat"><div class="k">Множитель</div><div class="v">${Number(mult).toFixed(2)}x</div></div>
      <div class="stat"><div class="k">Следующий</div><div class="v">${running ? Number(nextMult).toFixed(2) + "x" : "—"}</div></div>
      <div class="stat"><div class="k">Открыто</div><div class="v">${picks.length} / ${25 - (state.mines || S.mines.mines)}</div></div>
    </div>
    <div class="mines-grid">${cells.join("")}</div>
    ${running
      ? `<md-filled-button class="btn btn-primary btn-lg" id="mines-cashout" ${picks.length ? "" : "disabled"}>Забрать ${fmt(Math.floor(round.bet * mult))}</md-filled-button>`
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
      banner.innerHTML = `<div class="result-banner win"><div class="rb-title">+${fmt(round.payout)}</div><div class="rb-sub">Забрал на ${Number(result.multiplier).toFixed(2)}x · открыто ${result.picks.length}</div></div>`;
    } else {
      banner.innerHTML = `<div class="result-banner lose"><div class="rb-title">Мина</div><div class="rb-sub">Ставка ${fmt(round.bet)} фишек сгорела</div></div>`;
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
      <div class="slot-base"><span>7·7·7</span> СЛОТЫ 67 <span>3 reels</span></div>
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
  const title = win ? `+${fmt(round.payout)}` : titles[r.outcome] || "Пусто";
  const sub = `ты ${r.playerValue} · дилер ${r.dealerValue}${r.blackjack ? " · блэкджек платит 3:2" : ""}`;
  return `<div class="result-banner ${win ? "win" : round.payout > 0 ? "" : "lose"}"><div class="rb-title">${escapeHtml(title)}</div><div class="rb-sub">${escapeHtml(sub)}</div>${win ? shareBtnHtml("Blackjack", "+" + fmt(round.payout), sub) : ""}</div>`;
}

function renderBlackjack() {
  const cfg = S.data.config;
  const body = $("#game-body");
  const round = S.bj.round;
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
      ${betRow("bj-bet", S.bj.bet, cfg.minBet, cfg.maxBet)}
      <div class="row mt14" style="gap:8px">
        <md-filled-button class="btn btn-primary btn-lg" id="bj-start" ${running ? "disabled" : ""}>Раздать</md-filled-button>
        <md-filled-tonal-button class="btn btn-tonal btn-lg" id="bj-hit" ${running ? "" : "disabled"}>Ещё</md-filled-tonal-button>
        <md-filled-tonal-button class="btn btn-tonal btn-lg" id="bj-double" ${running && playerCards.length === 2 ? "" : "disabled"}>Двойная</md-filled-tonal-button>
        <md-outlined-button class="btn btn-outline btn-lg" id="bj-stand" ${running ? "" : "disabled"}>Хватит</md-outlined-button>
        ${rebetBtn("blackjack")}
      </div>
      <p class="sheet-note">Блэкджек платит 3:2, дилер стоит на всех 17. Макс. выплата за раунд сейчас — ${fmt(cfg.maxWin)} M.</p>
    </div>`;
  wireBetRow(body, "bj-bet", (v) => (S.bj.bet = v));
  $("#bj-start", body).addEventListener("click", bjStart);
  $("#bj-hit", body).addEventListener("click", () => bjMove("hit"));
  $("#bj-double", body).addEventListener("click", () => bjMove("double"));
  $("#bj-stand", body).addEventListener("click", () => bjMove("stand"));
}

async function bjStart() {
  if (S.bj.busy) return;
  S.bj.busy = true;
  saveLast("blackjack", { bet: S.bj.bet });
  try {
    const data = await api("/api/games/blackjack/start", { bet: S.bj.bet, idem: crypto.randomUUID() });
    apply(data);
    S.bj.round = data.round;
    renderBlackjack();
  } catch (error) {
    toast(error.message);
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
    renderBlackjack();
  } catch (error) {
    toast(error.message);
  } finally {
    S.bj.busy = false;
  }
}

function renderCoinFlip() {
  const cfg = S.data.config;
  const body = $("#game-body");
  const last = S.coin.last;
  const face = last ? (last.result.side === "heads" ? "ОРЁЛ" : "РЕШКА") : "67";
  body.innerHTML = `
    <div class="coin-stage">
      <div class="coin" id="coin-face">${face}</div>
      <div class="coin-label" id="coin-label">${last ? `выпало: ${last.result.side === "heads" ? "орёл" : "решка"}` : "выбери сторону и подбрось"}</div>
    </div>
    <div id="coin-banner">${last ? coinBanner(last) : ""}</div>
    <div class="panel mt14">
      <div class="field"><span>Ставка</span></div>
      ${betRow("coin-bet", S.coin.bet, cfg.minBet, cfg.maxBet)}
      <div class="field mt14"><span>Сторона</span></div>
      <div class="seg" id="coin-choice">
        <button data-choice="heads" class="${S.coin.choice === "heads" ? "on" : ""}">Орёл</button>
        <button data-choice="tails" class="${S.coin.choice === "tails" ? "on" : ""}">Решка</button>
      </div>
      <md-filled-button class="btn btn-primary btn-lg mt14" id="coin-flip">Подбросить · ×1.96</md-filled-button>
      ${rebetBtn("coinflip")}
    </div>`;
  wireBetRow(body, "coin-bet", (v) => (S.coin.bet = v));
  $$("#coin-choice button", body).forEach((b) =>
    b.addEventListener("click", () => {
      S.coin.choice = b.dataset.choice;
      renderCoinFlip();
    })
  );
  $("#coin-flip", body).addEventListener("click", flipCoin);
}

function coinBanner(round) {
  if (round.result.win) {
    return `<div class="result-banner win"><div class="rb-title">+${fmt(round.payout)}</div><div class="rb-sub">монетка угадана · ×${Number(round.result.multiplier).toFixed(2)}</div>${shareBtnHtml("CoinFlip", "+" + fmt(round.payout), "монетка угадана · ×" + Number(round.result.multiplier).toFixed(2))}</div>`;
  }
  return `<div class="result-banner lose"><div class="rb-title">Мимо</div><div class="rb-sub">выпало: ${round.result.side === "heads" ? "орёл" : "решка"}</div></div>`;
}

async function flipCoin() {
  if (S.coin.busy) return;
  saveLast("coinflip", { bet: S.coin.bet, choice: S.coin.choice });
  S.coin.busy = true;
  const face = $("#coin-face");
  if (face) face.classList.add("flipping");
  try {
    const data = await api("/api/games/coinflip", { bet: S.coin.bet, choice: S.coin.choice, idem: crypto.randomUUID() });
    apply(data);
    S.coin.last = data.round;
    renderCoinFlip();
  } catch (error) {
    toast(error.message);
    if (face) face.classList.remove("flipping");
  } finally {
    S.coin.busy = false;
  }
}

function renderHilo() {
  const cfg = S.data.config;
  const body = $("#game-body");
  const round = S.hilo.round;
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
      ${betRow("hilo-bet", S.hilo.bet, cfg.minBet, cfg.maxBet)}
      ${running ? `
      <div class="field mt14"><span>Следующая карта</span></div>
      <div class="seg" id="hilo-guess">
        <button data-dir="lower">Ниже · ×${Number(round.state.multLower || 0).toFixed(2)}</button>
        <button data-dir="higher">Выше · ×${Number(round.state.multHigher || 0).toFixed(2)}</button>
      </div>` : `<md-filled-button class="btn btn-primary btn-lg mt14" id="hilo-start">Раздать карту</md-filled-button> ${rebetBtn("hilo")}`}
      <p class="sheet-note">Равная карта — проигрыш. Выплата считается по точным шансам ×0.97.</p>
    </div>`;
  wireBetRow(body, "hilo-bet", (v) => (S.hilo.bet = v));
  const startBtn = $("#hilo-start", body);
  if (startBtn) startBtn.addEventListener("click", hiloStart);
  $$("#hilo-guess button", body).forEach((b) => b.addEventListener("click", () => hiloGuess(b.dataset.dir)));
}

function hiloBanner(round) {
  const r = round.result || {};
  if (r.win) {
    return `<div class="result-banner win"><div class="rb-title">+${fmt(round.payout)}</div><div class="rb-sub">${escapeHtml(r.baseCard.rank)} → ${escapeHtml(r.secondCard.rank)} · ×${Number(r.multiplier).toFixed(2)}</div>${shareBtnHtml("Hi-Lo", "+" + fmt(round.payout), `${r.baseCard.rank} → ${r.secondCard.rank} · ×${Number(r.multiplier).toFixed(2)}`)}</div>`;
  }
  return `<div class="result-banner lose"><div class="rb-title">${r.tie ? "Равная карта — мимо" : "Мимо"}</div><div class="rb-sub">${escapeHtml(r.baseCard.rank)} → ${escapeHtml(r.secondCard.rank)}</div></div>`;
}

async function hiloStart() {
  if (S.hilo.busy) return;
  saveLast("hilo", { bet: S.hilo.bet });
  S.hilo.busy = true;
  try {
    const data = await api("/api/games/hilo/start", { bet: S.hilo.bet, idem: crypto.randomUUID() });
    apply(data);
    S.hilo.round = data.round;
    renderHilo();
  } catch (error) {
    toast(error.message);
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
    renderHilo();
  } catch (error) {
    toast(error.message);
  } finally {
    S.hilo.busy = false;
  }
}

function slotsBanner(round) {
  if (round.result.win) {
    return `<div class="result-banner win"><div class="rb-title">+${fmt(round.payout)}</div><div class="rb-sub">${round.result.symbols.map((s) => SYMBOLS[s] || SYMBOLS.star).join(" · ")} · ${round.result.pay}x</div>${shareBtnHtml("Slots", "+" + fmt(round.payout), `${round.result.pay}x на слотах`)}</div>`;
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
  reels.forEach((r) => r.classList.add("spinning"));
  const keys = Object.keys(SYMBOLS);
  S.slots.timer = setInterval(() => {
    reels.forEach((r) => (r.innerHTML = SYMBOLS[keys[Math.floor(Math.random() * keys.length)]]));
  }, 90);
  try {
    const data = await api("/api/games/slots", { bet: S.slots.bet, idem: crypto.randomUUID() });
    const round = data.round;
    const symbols = round.result.symbols;
    await sleep(500);
    for (let i = 0; i < 3; i++) {
      reels[i].classList.remove("spinning");
      reels[i].innerHTML = SYMBOLS[Object.hasOwn(SYMBOLS, symbols[i]) ? symbols[i] : "star"];
      await sleep(240);
    }
    clearInterval(S.slots.timer);
    S.slots.last = round;
    apply(data);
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
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const duration = reduced ? 900 : 5200;
  const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (cb) => setTimeout(() => cb(performance.now()), 16);
  const start = performance.now();
  if (wrap) wrap.classList.add("spinning");
  return new Promise((resolve) => {
    const frame = (now) => {
      if (seq !== S.roulette.animSeq) return resolve();
      const t = Math.min(1, (now - start) / duration);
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
      if (round.result.win) {
        banner.innerHTML = `<div class="result-banner win"><div class="rb-title">${numberLabel} · ${color}</div><div class="rb-sub">Выплата ${fmt(round.payout)} фишек</div>${shareBtnHtml("Roulette", "+" + fmt(round.payout), `выпало ${numberLabel} · ${color}`)}</div>`;
      } else {
        banner.innerHTML = `<div class="result-banner lose"><div class="rb-title">${numberLabel} · ${color}</div><div class="rb-sub">Ставка ${fmt(round.bet)} фишек</div></div>`;
      }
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

function renderWallet() {
  if (!S.data) return;
  const d = S.data;
  const demoNote = $("#demo-note");
  if (demoNote) demoNote.hidden = !d.demoMode;
  const promoForm = $("#promo-form");
  if (promoForm) promoForm.hidden = !!d.demoMode;
  const depBtn = $("#open-deposit");
  const wdBtn = $("#open-withdraw");
  if (depBtn) depBtn.disabled = !!d.demoMode;
  if (wdBtn) wdBtn.disabled = !!d.demoMode;
  $("#wallet-coins").textContent = fmt(d.coins);
  $("#wallet-chips").textContent = fmt(d.chips);
  const walletBonus = $("#wallet-bonus");
  if (walletBonus) walletBonus.textContent = `67-фишки: ${fmt(d.bonusChips || 0)}`;
  const queued = (d.withdrawals || []).filter((w) => w.status === "queued" || w.status === "processing");
  const box = $("#queue-box");
  if (queued.length) {
    const first = queued[0];
    box.hidden = false;
    box.innerHTML = `<div>В очереди на вывод: <b>${fmt(queued.reduce((s, w) => s + w.coins, 0))} M</b></div>
      <div style="margin-top:4px">Позиция: <b>#${Number(d.queuePosition || 1)}</b> · выплата автоматически, когда пополнится банк казино.</div>
      <button class="btn btn-sm btn-outline mt8" data-cancel="${escapeAttr(first.id)}" ${d.demoMode ? "disabled" : ""}>Отменить последнюю заявку</button>`;
    $$("[data-cancel]", box).forEach((b) =>
      b.addEventListener("click", async () => {
        try {
          const data = await api("/api/wallet/cancel", { id: b.dataset.cancel });
          apply(data);
          toast("Заявка отменена, фишки вернулись");
        } catch (error) {
          toast(error.message);
        }
      })
    );
  } else {
    box.hidden = true;
  }
  const day = d.day;
  const pct = day.limit ? Math.min(100, (day.wagered / day.limit) * 100) : 0;
  const feePct = ((d.config.withdrawFeeBps || 0) / 100).toFixed(0);
  const next = d.config.withdrawFeeRefreshAt ? timeText(d.config.withdrawFeeRefreshAt) : "";
  $("#limit-card").innerHTML = `
    <div class="row"><span>Оборот за сегодня</span><b>${fmt(day.wagered)} / ${fmt(day.limit)}</b></div>
    <div class="bar"><i style="width:${pct}%"></i></div>
    <div class="row"><span>Выигрыш</span><b>${fmt(day.won)}</b></div>
    <div class="row"><span>Проигрыш</span><b>${fmt(day.lost)}</b></div>
    <div class="row" style="margin-top:6px"><span>Комиссия на вывод</span><b>${feePct}%</b></div>
    <div class="row"><span>Следующее обновление комиссии</span><b>${next || "каждый час"}</b></div>
    <div class="row" style="margin-top:6px"><span>Максимальный выигрыш за раунд</span><b>${fmt(d.config.maxWin)}</b></div>`;
  $("#mock-tools").hidden = !d.config.mock;
}

function openSheet(title, html, kind = "") {
  $("#sheet-title").textContent = title;
  $("#sheet-body").innerHTML = html;
  $("#sheet").hidden = false;
  document.body.style.overflow = "hidden";
  S.sheetKind = kind;
  $$("[data-close]", $("#sheet-body")).forEach((b) => b.addEventListener("click", closeSheet));
}

function closeSheet() {
  $("#sheet").hidden = true;
  document.body.style.overflow = "";
  S.sheetKind = "";
}

function openHistorySheet() {
  openSheet(
    "История",
    `<h3 class="panel-title">Последние ставки</h3><div id="hist-list" class="list"></div><h3 class="panel-title mt14">Выводы</h3><div id="wd-list" class="list"></div>`,
    "history"
  );
  renderHistory();
}

function hideBoot() {
  const boot = $("#boot");
  if (boot) boot.hidden = true;
}

async function depositSheet() {
  if (S.data && S.data.demoMode) return toast("В демо-режиме пополнение недоступно");
  try { apply(await api("/api/state")); } catch {}
  if (S.data && S.data.demoMode) return toast("В демо-режиме пополнение недоступно");
  const cfg = S.data.config;
  const next = cfg.withdrawFeeRefreshAt ? timeText(cfg.withdrawFeeRefreshAt) : "через час";
  openSheet(
    "Пополнить фишки",
    `
    <p class="fine" style="margin-top:0">1 коин Margy ID = 1 фишка. Коины списываются с твоего кошелька и попадают в банк казино.</p>
    <div class="quick" id="deposit-presets">
      ${[100, 500, 1000, 2000].map((v) => `<button class="chipbtn" data-amount="${v}">${v}</button>`).join("")}
    </div>
    <div class="textfield mt14"><input class="input" id="deposit-amount" type="number" inputmode="numeric" min="${Number(cfg.minDeposit)}" value="${Number(cfg.minDeposit)}" placeholder=" "><label for="deposit-amount">Сумма, M</label></div>
    <md-filled-button class="btn btn-primary" id="deposit-go">Пополнить</md-filled-button>
    <p class="sheet-note">Минимум ${cfg.minDeposit} M. Комиссия на вывод сейчас ${((cfg.withdrawFeeBps || 0) / 100).toFixed(0)}% и меняется каждый час. Следующее обновление: ${next}.</p>`
  );
  $$("#deposit-presets [data-amount]").forEach((b) =>
    b.addEventListener("click", () => ($("#deposit-amount").value = b.dataset.amount))
  );
  $("#deposit-go").addEventListener("click", async () => {
    const amount = num($("#deposit-amount").value);
    if (amount < cfg.minDeposit) return toast(`Минимум ${cfg.minDeposit} M`);
    const button = $("#deposit-go");
    button.disabled = true;
    const idemKey = `deposit:${amount}`;
    try {
      const data = await api("/api/wallet/deposit", { amount, idem: intentIdem(idemKey) });
      apply(data);
      clearIntentIdem(idemKey);
      closeSheet();
      toast(`Зачислено ${fmt(amount)} фишек`);
    } catch (error) {
      toast(error.message);
      button.disabled = false;
    }
  });
}

async function withdrawSheet() {
  if (S.data && S.data.demoMode) return toast("В демо-режиме вывод недоступен");
  try { apply(await api("/api/state")); } catch {}
  if (S.data && S.data.demoMode) return toast("В демо-режиме вывод недоступен");
  const cfg = S.data.config;
  const next = cfg.withdrawFeeRefreshAt ? timeText(cfg.withdrawFeeRefreshAt) : "через час";
  openSheet(
    "Вывести в коины",
    `
    <p class="fine" style="margin-top:0">Фишки сгорают, коины зачисляются в кошелёк Margy ID. Комиссия сейчас <b>${((cfg.withdrawFeeBps || 0) / 100).toFixed(0)}%</b> и меняется каждый час (случайно 2–10%). Следующее обновление: <b>${next}</b>. Ставка фиксируется в момент создания заявки.</p>
    <div class="textfield"><input class="input" id="withdraw-amount" type="number" inputmode="numeric" min="${Number(cfg.minWithdraw)}" value="${Math.max(cfg.minWithdraw, Math.min(S.data.chips, 500))}" placeholder=" "><label for="withdraw-amount">Сколько фишек</label></div>
    <div class="amount-preview"><span>Комиссия сейчас</span><b id="withdraw-fee">0</b></div>
    <div class="amount-preview"><span>Получишь</span><b id="withdraw-net">0</b></div>
    <md-filled-button class="btn btn-primary" id="withdraw-go">Вывести</md-filled-button>
    <p class="sheet-note">Если в банке казино не хватает коинов, заявка встанет в очередь и выплатится автоматически. Фишки блокируются до выплаты.</p>`
  );
  const input = $("#withdraw-amount");
  const update = () => {
    const amount = num(input.value);
    const fee = Math.floor((amount * cfg.withdrawFeeBps) / 10000);
    $("#withdraw-fee").textContent = `${fmt(fee)} M`;
    $("#withdraw-net").textContent = `${fmt(amount - fee)} M`;
  };
  input.addEventListener("input", update);
  update();
  $("#withdraw-go").addEventListener("click", async () => {
    const amount = num(input.value);
    if (amount < cfg.minWithdraw) return toast(`Минимум ${cfg.minWithdraw} фишек`);
    if (amount > S.data.chips) return toast("Недостаточно фишек");
    const button = $("#withdraw-go");
    button.disabled = true;
    try {
      const fresh = await api("/api/state");
      const freshCfg = fresh.config || {};
      if (freshCfg.withdrawFeeBps !== cfg.withdrawFeeBps || freshCfg.withdrawFeeRefreshAt !== cfg.withdrawFeeRefreshAt) {
        apply(fresh);
        await withdrawSheet();
        toast(`Комиссия обновилась: ${((freshCfg.withdrawFeeBps || 0) / 100).toFixed(0)}%. Проверь сумму.`);
        return;
      }
      apply(fresh);
      const idemKey = `withdraw:${amount}`;
      const data = await api("/api/wallet/withdraw", { amount, idem: intentIdem(idemKey) });
      apply(data);
      clearIntentIdem(idemKey);
      closeSheet();
      const wd = (data.withdrawals || [])[0];
      toast(wd && wd.status === "queued" ? `Заявка в очереди, позиция #${data.queuePosition || 1}` : `Выведено ${fmt(wd ? wd.coins : amount)} M`);
    } catch (error) {
      try { apply(await api("/api/state")); } catch {}
      toast(error.message);
      button.disabled = false;
    }
  });
}

function renderHistory() {
  if (!S.data) return;
  const rounds = S.data.rounds || [];
  const list = $("#hist-list");
  if (!list) return;
  if (!rounds.length) {
    list.innerHTML = `<div class="empty"><svg><use href="#i-history"/></svg><p>Пока нет ставок. Начни с любого стола.</p></div>`;
  } else {
    list.innerHTML = rounds
      .map((r) => {
        const meta = GAMES.find((g) => g.id === r.game) || { name: r.game, icon: "i-dice" };
        const win = r.payout > 0;
        const sub = [timeText(r.createdAt), r.multiplier ? `${Number(r.multiplier).toFixed(2)}x` : "", r.demo ? "демо" : "", r.status === "running" ? "в игре" : ""]
          .filter(Boolean)
          .join(" · ");
        return `<div class="list-item">
          <span class="li-icon"><svg><use href="#${meta.icon}"/></svg></span>
          <div class="li-main"><div class="li-title">${meta.name} · ${fmt(r.bet)} фишек</div><div class="li-sub">${sub}</div></div>
          <div class="li-amount ${win ? "win" : "lose"}">${win ? "+" + fmt(r.payout) : "−" + fmt(r.bet)}</div>
        </div>`;
      })
      .join("");
  }
  const withdrawals = S.data.withdrawals || [];
  const wlist = $("#wd-list");
  if (!wlist) return;
  if (!withdrawals.length) {
    wlist.innerHTML = `<div class="empty"><svg><use href="#i-wallet"/></svg><p>Выводов ещё не было.</p></div>`;
  } else {
    wlist.innerHTML = withdrawals
      .map((w) => {
        const status = { paid: "выплачено", queued: "в очереди", processing: "обрабатывается", cancelled: "отменено", failed: "ошибка" }[w.status] || w.status;
        return `<div class="list-item">
          <span class="li-icon"><svg><use href="#i-wallet"/></svg></span>
          <div class="li-main"><div class="li-title">${fmt(w.chips)} фишек → ${fmt(w.coins)} M</div><div class="li-sub">${timeText(w.createdAt)} · комиссия ${fmt(w.fee)}</div></div>
          <span class="pill ${w.status}">${status}</span>
        </div>`;
      })
      .join("");
  }
}

function renderProfile() {
  if (!S.data) return;
  const user = S.data.user;
  $("#profile-name").textContent = user.nickname || "Игрок";
  $("#profile-handle").textContent = user.handle ? `@${user.handle}` : "";
  $("#profile-chips").textContent = fmt(S.data.chips);
  const profileBonus = $("#profile-bonus");
  if (profileBonus) profileBonus.textContent = `67-фишки: ${fmt(S.data.bonusChips || 0)}`;
  $("#profile-coins").textContent = fmt(S.data.coins);
  const avatar = $("#profile-avatar");
  const avatarUrl = /^https?:\/\//.test(user.avatar || "") ? escapeAttr(user.avatar) : "";
  avatar.innerHTML = avatarUrl ? `<img src="${avatarUrl}" alt="">` : `<svg><use href="#i-user"/></svg>`;
  const avatarImg = $("img", avatar);
  if (avatarImg) avatarImg.addEventListener("error", () => { avatar.innerHTML = `<svg><use href="#i-user"/></svg>`; });
  const frameImg = $("#profile-frame");
  const frameUrl = user.frame && user.frame.image ? badgeImage(user.frame.image) : "";
  frameImg.hidden = !frameUrl;
  if (frameUrl && frameImg.getAttribute("src") !== frameUrl) frameImg.src = frameUrl;
  frameImg.onerror = () => { frameImg.hidden = true; };
  const nickEl = $("#profile-name");
  nickEl.style.fontFamily = "";
  nickEl.classList.toggle("grad-name", !!user.isAdmin);
  const oldFontStyle = document.getElementById("margy-font-style");
  if (oldFontStyle) oldFontStyle.remove();
  const userFont = user.font || null;
  if (userFont) {
    const fontUrl = String(userFont.url || "").trim();
    const fontFamily = String(userFont.family || "").trim();
    if (fontUrl && !/[\s\\'"<>;{}()]/.test(fontUrl) && /^https?:\/\//i.test(fontUrl) && /\.(woff2|woff|ttf|otf)(\?|$)/i.test(fontUrl)) {
      const styleEl = document.createElement("style");
      styleEl.id = "margy-font-style";
      const format = fontUrl.includes(".woff2") ? "woff2" : fontUrl.includes(".woff") ? "woff" : fontUrl.includes(".otf") ? "opentype" : "truetype";
      styleEl.textContent = `@font-face{font-family:'MargyNickFont';src:url('${fontUrl.replace(/'/g, "%27")}') format('${format}');font-display:swap}`;
      document.head.appendChild(styleEl);
      nickEl.style.fontFamily = "'MargyNickFont', system-ui, sans-serif";
    } else if (fontFamily) {
      nickEl.style.fontFamily = fontFamily
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) =>
          ["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui"].includes(part.toLowerCase())
            ? part
            : /^[\w -]+$/.test(part)
              ? `'${part}'`
              : part
        )
        .join(", ");
    }
  }
  const crownBtn = $("#creator-crown");
  if (crownBtn) crownBtn.hidden = !user.isAdmin;
  const nameBadges = $("#profile-name-badges");
  if (nameBadges) {
    const inline = Array.isArray(user.badges) ? user.badges : [];
    nameBadges.innerHTML = inline
      .slice(0, 4)
      .map((badge) => {
        const img = badge.image ? badgeImage(badge.image) : "";
        const bg = /^[0-9a-fA-F]{6}$/.test(String(badge.colour || "").replace(/^#/, ""))
          ? `#${String(badge.colour).replace(/^#/, "")}`
          : "";
        return `<span class="name-badge" title="${escapeAttr(badge.title || badge.id || "")}"${bg ? ` style="--badge-color:${bg}"` : ""}>${img ? `<img src="${escapeAttr(img)}" alt="" loading="lazy">` : "<i></i>"}</span>`;
      })
      .join("");
    $$(".name-badge img", nameBadges).forEach((img) => img.addEventListener("error", () => img.remove()));
  }
  syncPrefSwitches();
  const cosmetics = $("#profile-cosmetics");
  const cosmeticParts = [];
  if (user.frame && user.frame.title) cosmeticParts.push(`Рамка «${user.frame.title}»`);
  if (userFont && userFont.title) cosmeticParts.push(`Шрифт «${userFont.title}»`);
  cosmetics.hidden = cosmeticParts.length === 0;
  cosmetics.textContent = cosmeticParts.join(" · ");
  const badges = Array.isArray(user.badges) ? user.badges : [];
  $("#profile-badges-box").hidden = badges.length === 0;
  const badgeList = $("#profile-badges");
  badgeList.innerHTML = badges.map((badge) => {
    const title = escapeHtml(badge.title || badge.id || "");
    const attr = escapeAttr(badge.title || badge.id || "");
    const colour = /^[0-9a-fA-F]{6}$/.test(String(badge.colour || "").replace(/^#/, "")) ? `#${String(badge.colour).replace(/^#/, "")}` : "";
    const image = badge.image ? badgeImage(badge.image) : "";
    return `<span class="profile-badge-chip" title="${attr}"><span class="profile-badge-icon"${colour ? ` style="--badge-color:${colour}"` : ""}><i></i>${image ? `<img src="${escapeAttr(image)}" alt="" loading="lazy">` : ""}</span><span class="profile-badge-name">${title}</span></span>`;
  }).join("");
  $$(".profile-badge-icon img", badgeList).forEach((img) => img.addEventListener("error", () => img.remove()));
}

function badgeImage(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  return `https://margy.narez.xyz/icon/${encodeURIComponent(raw)}`;
}

function renderFair() {
  if (!S.data) return;
  const seedInput = $("#client-seed");
  if (seedInput && document.activeElement !== seedInput) seedInput.value = S.data.user.clientSeed || "";
  const last = (S.data.rounds || []).find((r) => r.status === "settled" && r.serverSeed);
  const box = $("#fair-last");
  if (!last) {
    box.innerHTML = `<div class="fair-title">Последний расчёт</div><p class="fine">Сыграй раунд, чтобы увидеть серверный seed и хеш.</p>`;
  } else {
    box.innerHTML = `
      <div class="fair-title">Последний расчёт · ${gameName(last.game)}</div>
      <div class="seed-line"><span>Хеш серверного seed</span><code>${shortHex(last.serverSeedHash)}</code></div>
      <div class="seed-line"><span>Серверный seed</span><code>${shortHex(last.serverSeed)}</code></div>
      <div class="seed-line"><span>Клиентский seed</span><code>${escapeHtml(last.clientSeed)}</code></div>
      <div class="seed-line"><span>Nonce</span><code>${last.nonce}</code></div>`;
  }
  $("#save-seed").onclick = async () => {
    const seed = $("#client-seed").value.trim();
    if (!seed) return toast("Введи seed");
    try {
      const data = await api("/api/seed", { seed });
      apply(data);
      toast("Клиентский seed сохранён");
    } catch (error) {
      toast(error.message);
    }
  };
  $("#verify-last").onclick = async () => {
    const target = (S.data.rounds || []).find((r) => r.status === "settled" && r.serverSeed);
    if (!target) return toast("Нет рассчитанных раундов");
    const out = $("#verify-out");
    out.textContent = "Считаю…";
    try {
      out.textContent = await verifyRound(target);
    } catch (error) {
      out.textContent = `Ошибка проверки: ${error.message}`;
    }
  };
}

function gameName(id) {
  return escapeHtml((GAMES.find((g) => g.id === id) || { name: id }).name);
}

function timeText(sec) {
  if (!sec) return "";
  return new Date(sec * 1000).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
}

function shortHex(value) {
  if (!value) return "—";
  const text = String(value);
  return escapeHtml(text.length > 24 ? `${text.slice(0, 10)}…${text.slice(-8)}` : text);
}

function escapeAttr(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function intentIdem(key) {
  const storageKey = `sloty67_idem_${key}`;
  try {
    const existing = sessionStorage.getItem(storageKey);
    if (existing) return existing;
    const id = crypto.randomUUID();
    sessionStorage.setItem(storageKey, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

function clearIntentIdem(key) {
  try {
    sessionStorage.removeItem(`sloty67_idem_${key}`);
  } catch {}
}

function hex(bytes) {
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return hex(digest);
}

async function hmac(key, message) {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(message));
  return hex(signature);
}

async function floats(serverSeed, clientSeed, nonce, count) {
  const out = [];
  let block = 0;
  while (out.length < count) {
    const digest = await hmac(serverSeed, `${clientSeed}:${nonce}:${block}`);
    for (let i = 0; i + 8 <= digest.length && out.length < count; i += 8) {
      out.push(parseInt(digest.slice(i, i + 8), 16) / 4294967296);
    }
    block++;
  }
  return out;
}

function clientCrashPoint(f) {
  if (f >= 0.999999) return 1000;
  const raw = 0.97 / (1 - f);
  const capped = Math.min(1000, Math.floor(raw * 100) / 100);
  return Math.max(1, capped);
}

function clientSlotSymbol(f) {
  let pick = f * 96;
  for (const [name, weight] of Object.entries(SLOT_WEIGHTS)) {
    pick -= weight;
    if (pick < 0) return name;
  }
  return "seven";
}

function clientMinesDeck(stream, mines) {
  const cells = Array.from({ length: 25 }, (_, i) => i);
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(stream[i % stream.length] * (i + 1));
    const tmp = cells[i];
    cells[i] = cells[j];
    cells[j] = tmp;
  }
  const mineCells = new Set(cells.slice(0, mines));
  return Array.from({ length: 25 }, (_, i) => mineCells.has(i));
}

async function verifyRound(round) {
  const lines = [];
  const hash = await sha256(round.serverSeed);
  lines.push(`hash: ${hash === round.serverSeedHash ? "совпал ✓" : "не совпал ✗"}`);
  const stream = await floats(round.serverSeed, round.clientSeed, round.nonce, 25);
  if (round.game === "dice") {
    const roll = Math.floor(stream[0] * 10000) / 100;
    lines.push(`бросок: ${roll.toFixed(2)} · в раунде ${Number(round.result.roll).toFixed(2)} ${Math.abs(roll - round.result.roll) < 0.0001 ? "✓" : "✗"}`);
  } else if (round.game === "crash") {
    const point = clientCrashPoint(stream[0]);
    lines.push(`краш: ${point.toFixed(2)}x · в раунде ${Number(round.result.crashPoint).toFixed(2)}x ${Math.abs(point - round.result.crashPoint) < 0.0001 ? "✓" : "✗"}`);
  } else if (round.game === "roulette") {
    const number = Math.min(37, Math.floor(stream[0] * 38));
    lines.push(`число: ${number} · в раунде ${round.result.number} ${number === round.result.number ? "✓" : "✗"}`);
  } else if (round.game === "slots") {
    const symbols = [clientSlotSymbol(stream[0]), clientSlotSymbol(stream[1]), clientSlotSymbol(stream[2])];
    const same = symbols.every((s, i) => s === round.result.symbols[i]);
    const slotNames = { cherry: "вишня", lemon: "лимон", bell: "колокол", star: "звезда", diamond: "алмаз", seven: "семёрка" };
    lines.push(`барабаны: ${symbols.map((s) => slotNames[s] || s).join(" + ")} ${same ? "✓" : "✗"}`);
  } else if (round.game === "mines") {
    const deck = clientMinesDeck(stream, round.result.mines);
    const serverDeck = round.result.deck || [];
    const same = deck.every((v, i) => v === serverDeck[i]);
    lines.push(`мины: ${deck.filter(Boolean).map((v, i) => v ? i : null).filter((v) => v !== null).join(", ")} ${same ? "✓" : "✗"}`);
  }
  return lines.join("\n");
}

async function init() {
  applyTheme();
  setTimeout(() => {
    if (!$("#boot").hidden && $("#login").hidden && $("#app").hidden) showLogin();
  }, 6000);
  // Legacy cleanup: older builds stored the session token in
  // localStorage and received it via the #auth= fragment. Drop both;
  // the HttpOnly cookie (set at login) is the only credential now.
  try { localStorage.removeItem("sloty67_token"); } catch {}
  if (location.hash.includes("auth=")) {
    history.replaceState(null, "", location.pathname + location.search);
  }
  const errorParam = new URLSearchParams(location.search).get("error");
  if (errorParam) {
    const errEl = $("#login-error");
    if (errEl) {
      errEl.textContent = errorParam;
      errEl.hidden = false;
    }
    history.replaceState(null, "", location.pathname);
  }
  try {
    const healthSignal =
      typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined;
    const health = await fetch("/api/health", { signal: healthSignal }).then((r) => r.json());
    $("#mock-box").hidden = !health.mock;
  } catch {}
  try {
    const data = await api("/api/state");
    apply(data);
    showApp();
    setTab("games");
  } catch (error) {
    if (error.status !== 401) toast(error.message || "Не удалось загрузиться");
    showLogin();
  }
}

$("#margy-login")?.addEventListener("click", (event) => {
  // md-filled-button without upgrade (CDN unreachable) does not navigate by itself.
  const btn = event.currentTarget;
  if (!btn.shadowRoot) {
    event.preventDefault();
    location.href = btn.getAttribute("href") || "/auth/start";
  }
});
$("#mock-login").addEventListener("click", async () => {
  const name = ($("#mock-name").value || "tester").trim().slice(0, 24);
  location.href = `/api/mock/login?user=${encodeURIComponent(name)}`;
});

$$(".navbtn").forEach((b) => b.addEventListener("click", () => setTab(b.dataset.tab)));
$("#nav-fab")?.addEventListener("click", () => depositSheet());
$("#pvp-back")?.addEventListener("click", closePvp);
$("#pvp-create")?.addEventListener("click", pvpCreate);
$("#pvp-quick")?.addEventListener("click", pvpQuickPlay);
$("#pvp-queue-cancel")?.addEventListener("click", pvpQueueLeave);
$$("[data-pvp-game]").forEach((b) => b.addEventListener("click", () => {
  pvpUi.game = b.dataset.pvpGame;
  $$("[data-pvp-game]").forEach((x) => x.classList.toggle("active", x === b));
  const row = $("#pvp-choice-row");
  if (row) row.hidden = pvpUi.game !== "coinflip";
}));
$$("[data-pvp-choice]").forEach((b) => b.addEventListener("click", () => {
  pvpUi.choice = b.dataset.pvpChoice;
  $$("[data-pvp-choice]").forEach((x) => x.classList.toggle("active", x === b));
}));
$$("[data-pvp-quick]").forEach((b) => b.addEventListener("click", () => {
  const inp = $("#pvp-bet");
  if (!inp) return;
  inp.value = b.dataset.pvpQuick === "max" ? Math.min(S.data?.config?.maxBet || 100, Math.max(5, S.data?.chips || 0)) : b.dataset.pvpQuick;
}));
document.addEventListener("click", (event) => {
  const join = event.target.closest?.("[data-pvp-join]");
  if (join) { pvpJoin(join.dataset.pvpJoin); return; }
  const open = event.target.closest?.("[data-pvp-open]");
  if (open) { openPvp(open.dataset.pvpOpen); return; }
  const cancel = event.target.closest?.("[data-pvp-cancel]");
  if (cancel) { pvpCancel(cancel.dataset.pvpCancel); return; }
  if (event.target.closest?.("[data-pvp-back2]")) { closePvp(); return; }
  const card = event.target.closest?.("[data-pvp-card]");
  if (card && !card.disabled) { pvpMove("play", card.dataset.pvpCard); return; }
  const act = event.target.closest?.("[data-pvp-act]");
  if (act) pvpMove(act.dataset.pvpAct);
});
$$("#sheet [data-close]").forEach((b) => b.addEventListener("click", closeSheet));
$("#tab-admin").addEventListener("keydown", (event) => {
  if ((event.key === "Enter" || event.key === " ") && event.target.classList?.contains("clickable")) {
    event.preventDefault();
    event.target.click();
  }
});
$("#tab-admin").addEventListener("click", (event) => {
  const btn = event.target.closest("[data-admin-action]");
  if (btn) adminAction(btn.dataset.adminAction, btn.dataset, btn);
});
$("#admin-pause").addEventListener("click", async () => {
  try {
    await api("/api/admin/action", {
      action: "pause",
      paused: !S.adminPaused,
      text: ($("#admin-pause-text")?.value || "").trim(),
    });
    toast(S.adminPaused ? "Пауза снята" : "Казино на паузе");
  } catch (error) {
    toast(error.message);
  }
  try { apply(await api("/api/state")); } catch {}
  loadAdmin();
});
$("#admin-round-game").addEventListener("change", loadAdmin);
$("#admin-round-status").addEventListener("change", loadAdmin);
$("#admin-search").addEventListener("input", () => {
  clearTimeout(adminSearchTimer);
  adminSearchTimer = setTimeout(loadAdmin, 300);
});
$("#admin-sync").addEventListener("click", () => adminAction("sync-budget", {}));
$("#admin-queue").addEventListener("click", () => adminAction("process-queue", {}));
$("#open-fair").addEventListener("click", () => setTab("fair"));
$("#fair-back").addEventListener("click", () => setTab("profile"));
$("#self-exclude").addEventListener("click", async () => {
  if (!confirm("Заблокировать игру на 24 часа?")) return;
  try {
    const data = await api("/api/self-exclude", { days: 1 });
    apply(data);
    toast("Самоисключение включено на 24 часа");
  } catch (error) {
    toast(error.message);
  }
});
$("#logout").addEventListener("click", async () => {
  try {
    await api("/api/logout", {});
  } catch {}
  localStorage.removeItem("sloty67_token");
  location.reload();
});
$("#game-back").addEventListener("click", closeGame);
$("#hero-deposit").addEventListener("click", () => {
  setTab("wallet");
  depositSheet();
});
$("#open-deposit").addEventListener("click", depositSheet);
$("#open-withdraw").addEventListener("click", withdrawSheet);
$("#chips-pill").addEventListener("click", () => setTab("wallet"));
$("#coins-pill").addEventListener("click", () => setTab("wallet"));
$("#open-history").addEventListener("click", openHistorySheet);
$("#open-theme").addEventListener("click", openThemeSheet);
$("#welcome-accept").addEventListener("click", () => {
  try { localStorage.setItem("sloty67_welcomed_v1", "1"); } catch {}
  $("#welcome").hidden = true;
});
$("#open-agreement").addEventListener("click", () => openSheet("Пользовательское соглашение", AGREEMENT_HTML + PROMO_EASTER_EGG_HTML));
$("#pref-sound").addEventListener("click", (event) => {
  const fromSwitch = event.target.closest("md-switch");
  prefs.sound = fromSwitch ? fromSwitch.selected : !prefs.sound;
  savePrefs();
  syncPrefSwitches();
  if (prefs.sound) sfx("win");
});
$("#pref-vibe").addEventListener("click", (event) => {
  const fromSwitch = event.target.closest("md-switch");
  prefs.vibe = fromSwitch ? fromSwitch.selected : !prefs.vibe;
  savePrefs();
  syncPrefSwitches();
  if (prefs.vibe) buzz(40);
});
$("#promo-use").addEventListener("click", async () => {
  const code = ($("#promo-code")?.value || "").trim();
  if (!code) return toast("Введи промокод");
  try {
    const data = await api("/api/wallet/promo", { code });
    apply(data);
    $("#promo-code").value = "";
    const p = data.promo || {};
    toast(p.amount ? `Промокод активирован: +${fmt(p.amount)} ${p.type === "bonus" ? "бонусных 67-фишек" : "фишек"}` : "Промокод активирован");
  } catch (error) {
    toast(error.message);
  }
});
$("#admin-promo-create").addEventListener("click", async () => {
  try {
    const data = await api("/api/admin/action", {
      action: "promo-create",
      type: $("#admin-promo-type").value,
      amount: Number($("#admin-promo-amount").value),
      maxUses: Number($("#admin-promo-uses").value),
      expiresDays: Number($("#admin-promo-days").value),
    });
    const box = $("#admin-promo-result");
    box.hidden = false;
    box.textContent = `Код: ${data.code}`;
    loadAdmin();
  } catch (error) {
    toast(error.message);
  }
});
setInterval(() => {
  if (document.visibilityState !== "visible") return;
  if (S.tab === "games" || S.tab === "social") renderFeed();
  if (S.game === "roulette") renderRouletteRecent();
}, 30000);
$("#demo-toggle").addEventListener("click", async (event) => {
  const btn = event.currentTarget;
  btn.disabled = true;
  try {
    const data = await api("/api/demo/toggle", { demo: !(S.data && S.data.demoMode) });
    apply(data);
    if (S.game) renderGame();
    toast(S.data.demoMode ? "Демо-режим: играем на бесплатные фишки" : "Настоящий режим: игра на коины");
  } catch (error) {
    toast(error.message);
  } finally {
    btn.disabled = false;
  }
});
$("#creator-crown").addEventListener("click", () => toast("Создатель лудика"));
document.addEventListener("click", (event) => {
  if (event.target.closest("[data-creator]")) {
    toast("Создатель лудика");
    return;
  }
  const shareBtn = event.target.closest("[data-share]");
  if (shareBtn) {
    shareWin(shareBtn.dataset.title || "Слоты 67", shareBtn.dataset.amount || "", shareBtn.dataset.sub || "");
    return;
  }
  const rebetBtnEl = event.target.closest("[data-rebet]");
  if (rebetBtnEl) {
    applyRebet(rebetBtnEl.dataset.rebet);
    return;
  }
  const playerEl = event.target.closest("[data-player]");
  if (playerEl && playerEl.dataset.player && event.target.closest("#leaderboard-card, #feed-list, #admin-top, #admin-users")) {
    openPlayerProfile(playerEl.dataset.player);
  }
});
$("#demo-faucet").addEventListener("click", async () => {
  try {
    const data = await api("/api/wallet/faucet", {});
    apply(data);
    toast("Начислено 5000 демо-фишек");
  } catch (error) {
    toast(error.message);
  }
});
$("#faucet").addEventListener("click", async () => {
  try {
    const data = await api("/api/wallet/faucet", {});
    apply(data);
    toast("Начислено 5000 демо-коинов");
  } catch (error) {
    toast(error.message);
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (!$("#sheet").hidden) closeSheet();
    else if (S.game) closeGame();
  }
});

init();
