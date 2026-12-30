// core.js — state, constants, prefs/theme, utils, sheets, welcome.

const $ = (sel, root = document) => root.querySelector(sel);

const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const fmt = (n) => Number(n || 0).toLocaleString("ru-RU");

const num = (v) => Math.max(0, Math.floor(Number(v) || 0));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const GAMES = [
  { id: "crash", name: "Crash", sub: "Успей забрать до краша", tag: "до 1000x", icon: "i-crash", wide: true },
  { id: "road", name: "Переход Clover", sub: "Шаг вперёд или забрать", tag: "новое", icon: "i-crash" },
  { id: "tower", name: "Башня", sub: "Этаж за этажом", tag: "новое", icon: "i-bomb" },
  { id: "scratch", name: "Скретч-билет", sub: "Сотри и найди три", tag: "до 50x", icon: "i-cards" },
  { id: "dice", name: "Dice", sub: "Порог и множитель", tag: "шанс до 98%", icon: "i-dice" },
  { id: "mines", name: "Mines", sub: "Открывай клетки", tag: "5×5", icon: "i-bomb" },
  { id: "slots", name: "Slots", sub: "Три барабана", tag: "RTP 94.8%", icon: "i-slots" },
  { id: "roulette", name: "Roulette", sub: "Американская, 0 и 00", tag: "цвет 47,4%", icon: "i-roulette" },
  { id: "blackjack", name: "Blackjack", sub: "Набери 21, дилер стоит на 17", tag: "блэкджек 3:2", icon: "i-cards" },
  { id: "hilo", name: "Hi-Lo", sub: "Следующая карта выше или ниже", tag: "по шансам", icon: "i-hilo" },
  { id: "cases", name: "Кейсы", sub: "Открой и забери", tag: "до 20x", icon: "i-slots" },
  { id: "pickaxe", name: "Кирка", sub: "Шесть ударов вглубь", tag: "до 18x", icon: "i-bomb" },
  { id: "plinko", name: "Плинко", sub: "Шарик сквозь штыри", tag: "до 15x", icon: "i-dice" },
  { id: "upgrade", name: "Апгрейд", sub: "Выбери цель и крути", tag: "до 20x", icon: "i-roulette" },
  { id: "wheel", name: "Колесо", sub: "Крути на удачу", tag: "до 5x", icon: "i-roulette" },
  { id: "suit", name: "Масть", sub: "Угадай цвет или масть", tag: "до 3.84x", icon: "i-cards" },
  { id: "duel", name: "Дуэль карт", sub: "Чья карта старше", tag: "ничья 12x", icon: "i-cards" },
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

const PALETTES = [
  { id: "table", name: "Игровой стол", bg: "#0b2a22", dots: ["#e8c77a", "#17473a", "#0b2a22"] },
  { id: "calm", name: "Спокойный", bg: "#101312", dots: ["#8fe0c2", "#222926", "#101312"] },
  { id: "toon", name: "Мультяшный", bg: "#12201d", dots: ["#7ff0b4", "#24403a", "#12201d"] },
];

const themePrefs = (() => {
  const base = { palette: "table", motion: true, compact: false };
  try {
    Object.assign(base, JSON.parse(localStorage.getItem("sloty67_theme") || "{}"));
  } catch {}
  // Styles removed in the redesign fall back to the default.
  if (!PALETTES.some((p) => p.id === base.palette)) base.palette = "table";
  return base;
})();

function saveThemePrefs() {
  try { localStorage.setItem("sloty67_theme", JSON.stringify(themePrefs)); } catch {}
}

function applyTheme() {
  const h = document.documentElement;
  h.dataset.theme = themePrefs.palette;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", PALETTES.find((p) => p.id === themePrefs.palette).bg);
  h.dataset.motion = themePrefs.motion ? "on" : "off";
  if (document.body) document.body.classList.toggle("compact", !!themePrefs.compact);
}

function openThemeSheet() {
  openSheet(
    "Оформление",
    `<p class="sheet-note" style="margin-top:0">Стиль всего приложения. Звуки и вибрация настраиваются в профиле.</p>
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
  x.fillText("CLOVER", 540, 170);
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
  const text = `${String(title || "Выигрыш")}: ${amount}\n${sub || ""}\nИграй в «Clover»: ${location.origin}/`;
  if (!blob) {
    if (await copyText(text)) toast("Текст победы скопирован");
    return;
  }
  const file = new File([blob], "sloty67-win.png", { type: "image/png" });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: "Clover", text });
      return;
    }
  } catch (e) {
    if (e && e.name === "AbortError") return;
  }
  try {
    if (navigator.share) {
      await navigator.share({ title: "Clover", text, url: location.origin + "/" });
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

function maybeShowWelcome() {
  try {
    if (localStorage.getItem("sloty67_welcomed_v1")) return;
  } catch { /* Still show the agreement without persistent storage. */ }
  const box = $("#welcome");
  if (!box) return;
  const agr = $("#welcome-agreement");
  if (agr && !agr.innerHTML) agr.innerHTML = AGREEMENT_HTML;
  box.hidden = false;
  $("#app").inert = true;
  const card = $(".welcome-card", box);
  card.scrollTop = 0;
  card.focus({ preventScroll: true });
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
    if (typeof juiceRound === "function") juiceRound(settledRound);
    const payout = Number(settledRound.payout || 0);
    const bet = Number(settledRound.bet || 0);
    if (payout > bet) { sfx(settledRound.game === "crash" || settledRound.game === "mines" ? "cashout" : "win"); buzz([40, 60, 40]); }
    else if (payout < bet) { sfx("lose"); buzz(60); }
    else sfx("push");
  }
  renderGameGrid();

  renderLeaderboard();
  renderFeed();
  if (S.game === "roulette") renderRouletteRecent();
  const pauseBanner = $("#pause-banner");
  if (pauseBanner && S.data.config) {
    pauseBanner.hidden = !S.data.config.paused;
    pauseBanner.textContent = S.data.config.pauseText || "Казино временно на паузе. Скоро продолжим.";
  }
  if (S.tab === "social") renderDuelEstimate();
  if (S.tab === "wallet") renderWallet();
  if (S.sheetKind === "history") renderHistory();
  if (S.tab === "profile") renderProfile();
  if (S.tab === "fair") renderFair();
}

function setTab(tab) {
  S.tab = tab;
  $("#app").dataset.page = tab;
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
  if (typeof chatActive === "function") chatActive(tab === "chat");
  if (typeof extrasTab === "function") extrasTab(tab);
}

function openSheet(title, html, kind = "") {
  if ($("#sheet").hidden) {
    openSheet.trigger = document.activeElement;
    openSheet.background = Array.from(document.body.children).filter(el => !el.inert && !el.matches("#sheet, #toast, script, style, svg"));
    openSheet.background.forEach(el => { el.inert = true; });
  }
  $("#sheet-title").textContent = title;
  $("#sheet-body").innerHTML = html;
  $("#sheet").hidden = false;
  document.body.style.overflow = "hidden";
  S.sheetKind = kind;
  const panel = $("#sheet .sheet-panel");
  panel.scrollTop = 0;
  panel.focus({ preventScroll: true });
  $$("[data-close]", $("#sheet-body")).forEach((b) => b.addEventListener("click", closeSheet));
}

function closeSheet() {
  if ($("#sheet").hidden) return;
  $("#sheet").hidden = true;
  openSheet.background?.forEach(el => { el.inert = false; });
  openSheet.trigger?.focus({ preventScroll: true });
  openSheet.background = openSheet.trigger = null;
  document.body.style.overflow = "";
  S.sheetKind = "";
}

function hideBoot() {
  const boot = $("#boot");
  if (boot) boot.hidden = true;
}

function gameName(id) {
  return escapeHtml((GAMES.find((g) => g.id === id) || { name: id }).name);
}

function timeText(sec) {
  if (!sec) return "";
  return new Date(sec * 1000).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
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
