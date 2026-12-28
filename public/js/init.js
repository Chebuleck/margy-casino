// init.js — boot and all top-level event bindings (runs last).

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
    if (error.status === 401) showLogin();
    else showOffline(error.message);
  }
}

// Not signed out, just unreachable: offer a retry instead of the login screen.
function showOffline(message) {
  const box = document.createElement("div");
  box.className = "offline";
  box.setAttribute("role", "alert");
  box.innerHTML = `<p>${escapeHtml(message || "Не удалось загрузиться")}</p><button type="button" class="btn btn-primary btn-lg">Повторить</button>`;
  box.querySelector("button").addEventListener("click", () => location.reload());
  document.body.append(box);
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

$("#quick-theme").addEventListener("click", openThemeSheet);
$("#wallet-history").addEventListener("click", openHistorySheet);
$("#limit-link").addEventListener("click", () => {
  setTab("wallet");
  $("#limit-card").focus({preventScroll:true});
  $("#limit-card").scrollIntoView({block: "center"});
});

$("#pvp-back")?.addEventListener("click", closePvp);

$("#pvp-bet").addEventListener("input", renderDuelEstimate);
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
  renderDuelEstimate();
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
  const jump = event.target.closest("[data-jump]");
  if (jump) {
    const target = document.getElementById(jump.dataset.jump);
    if (!target) return;
    if (!target.matches("input,select")) target.tabIndex = -1;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:"start"});
    return;
  }
  const btn = event.target.closest("[data-admin-action]");
  if (btn) adminAction(btn.dataset.adminAction, btn.dataset, btn);
});

$("#admin-pause").addEventListener("click", async () => {
  if (!confirm(S.adminPaused ? "Возобновить приём ставок?" : "Приостановить приём ставок для всех игроков?")) return;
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

$("#limit-card").addEventListener("click", (event) => {
  if (event.target.closest("[data-limit-increase]")) openLimitIncrease();
});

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
  $("#app").inert = false;
  $(".navbtn.active")?.focus({ preventScroll: true });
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
    shareWin(shareBtn.dataset.title || "Clover", shareBtn.dataset.amount || "", shareBtn.dataset.sub || "");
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

function cloverBack() {
  if (!$("#sheet").hidden) closeSheet();
  else if (!$("#welcome").hidden || $("#app").hidden) return false;
  else if (!$("#pvp-screen").hidden) closePvp();
  else if (!$("#chess").hidden) closeChess();
  else if (!$("#cicada").hidden) cicadaClose();
  else if (S.game) closeGame();
  else if (S.tab === "fair") setTab("profile");
  else if (S.tab !== "games") setTab("games");
  else return false;
  return true;
}

document.addEventListener("keydown", event => {
  if (event.key === "Escape" && cloverBack()) event.preventDefault();
});

init();
