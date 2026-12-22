// admin.js — admin panel rendering and actions.

let adminRequest = 0;
let adminSearchTimer = 0;

async function loadAdmin() {
  if (!S.data || !S.data.user || !S.data.user.isAdmin) return;
  const request = ++adminRequest;
  const q = ($("#admin-search")?.value || "").trim();
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  const rg = $("#admin-round-game")?.value || "";
  const rs = $("#admin-round-status")?.value || "";
  if (rg) params.set("game", rg);
  if (rs) params.set("status", rs);
  try {
    const data = await api("/api/admin/panel" + (params.toString() ? `?${params}` : ""));
    if (request !== adminRequest) return;
    renderAdmin(data.admin);
    if (typeof loadChessPrizes === "function") loadChessPrizes();
    const upd = $("#admin-updated");
    if (upd) upd.textContent = `Обновлено ${new Date().toLocaleTimeString("ru-RU")}`;
  } catch (error) {
    if (request === adminRequest) toast(error.message);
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
  const available = Number(o.available || 0);
  const expanded = $("#admin-overview details")?.open;
  const stats = [
    ["Бюджет банка", `${fmt(o.budget)} M`],
    ["Свободный резерв", `${fmt(o.reserve)} M`],
    [`Доступно для ставок · ${o.reservePct || 50}%`, `${fmt(reserveShare(available, o.reservePct || 50))} M`],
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
  ];
  const tiles = rows => rows.map(([k, v]) => {
      const clickable = ["Бюджет банка", "Свободный резерв"].includes(k) || k.startsWith("Доступно для ставок");
      return `<div class="stat${clickable ? " clickable" : ""}"${clickable ? ` data-available="${available}" data-admin-action="reserve-pct" data-pct="${Number(o.reservePct || 50)}" title="Нажми, чтобы изменить процент резерва" role="button" tabindex="0"` : ""}><div class="k">${escapeHtml(k)}</div><div class="v">${escapeHtml(String(v))}</div></div>`;
    })
    .join("");
  $("#admin-overview").innerHTML = tiles(stats.slice(0, 6)) +
    `<details ${expanded ? "open" : ""}><summary>Статистика и комиссии</summary><div class="stat-grid">${tiles(stats.slice(6))}</div></details>`;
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
    openReserveSheet(Number(dataset.pct), Number(dataset.available));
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

function reserveShare(available, pct) {
  return Math.max(0, Math.floor(available * pct / 100));
}

function openReserveSheet(current, available) {
  openSheet("Доля резерва", [
    '<p class="sheet-note">После учёта открытых раундов доступно ' + fmt(available) + ' M. Сумма меняется вместе с резервом.</p>',
    '<label for="reserve-input">Доля для ставок, от 1 до 100 %</label>',
    '<input id="reserve-input" type="number" inputmode="numeric" min="1" max="100" step="1" class="input" value="'+current+'">',
    '<p class="reserve-preview" role="status" id="reserve-preview"></p>',
    '<button id="reserve-save" class="btn btn-primary">Сохранить долю</button>'
  ].join(""),"reserve");
  const input = $("#reserve-input"), save = $("#reserve-save"), preview = $("#reserve-preview");
  function update() {
    const pct = Number(input.value);
    const valid = Number.isInteger(pct) && pct >= 1 && pct <= 100;
    save.disabled = !valid || current === pct;
    preview.textContent = valid ? current + "% → " + pct + "% · " + fmt(reserveShare(available,current)) +
      " M → " + fmt(reserveShare(available,pct)) + " M" : "Укажи целое число от 1 до 100";
  }
  update();
  input.addEventListener("input", update);
  save.addEventListener("click", async () => {
    if (save.disabled) return;
    save.disabled = input.disabled = true;
    try {
      await api("/api/admin/action", {action:"reserve-pct", pct:Number(input.value), expectedPct:current});
      if (save.isConnected && S.sheetKind === "reserve") closeSheet();
      toast("Доля резерва сохранена");
      await refreshStateOnly();
    } catch (e) {
      toast(e.message);
      input.disabled = false;
      update();
    } finally { loadAdmin(); }
  });
}
