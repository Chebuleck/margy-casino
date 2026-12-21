// wallet.js — balances, deposit/withdraw, history, daily limits.

function animateValue(el, to) {
  if (!el) return;
  const from = el._val || 0;
  el._val = to;
  cancelAnimationFrame(el._raf);
  if (from === to || document.documentElement.dataset.motion === "off" || matchMedia("(prefers-reduced-motion: reduce)").matches) {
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
  $("#balance-mode").textContent = S.data.demoMode ? "Демо-фишки" : "Баланс";
  const day = S.data.day;
  const showLimit = !S.data.demoMode && day?.limit > 0 && Number.isFinite(day.wagered);
  $("#limit-link").hidden = !showLimit;
  if (showLimit) {
    const left = Math.max(0, day.limit - day.wagered);
    $("#remaining-limit").textContent = "Осталось " + fmt(left) + " из " + fmt(day.limit);
    $("#remaining-bar").max = day.limit;
    $("#remaining-bar").value = left;
  }
  const chips = fmt(S.data.chips);
  const coins = fmt(S.data.coins);
  $("#chips-value").textContent = chips;
  $("#coins-value").textContent = coins;
  animateValue($("#hero-chips"), Number(S.data.chips || 0));
  $("#hero-coins").textContent = coins;
  $("#game-chips").textContent = chips;
}

function withdrawalMessage(wd, position) {
  switch (wd?.status) {
    case "paid": return "Выведено " + fmt(wd.coins) + " M";
    case "queued": return "Заявка в очереди" + (position ? ", позиция #" + position : "");
    case "processing": return "Выплата обрабатывается";
    case "review": return "Заявка на проверке. Следи за статусом в истории.";
    case "cancelled": return "Заявка отменена";
    case "failed": return "Выплата не выполнена. Проверь историю.";
    default: return "Проверь статус заявки в истории";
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
  if (walletBonus) walletBonus.textContent = `Бонусные фишки: ${fmt(d.bonusChips || 0)}`;
  const queued = (d.withdrawals || []).filter((w) => ["queued","processing","review"].includes(w.status));
  const box = $("#queue-box");
  if (queued.length) {
    const first = queued.find(w=>w.status === "queued");
    box.hidden = false;
    box.innerHTML = '<div>Ожидают выплаты: <b>' + fmt(queued.reduce((s,w)=>s+w.coins,0)) + ' M</b></div>' +
      queued.map(w=>'<div class="sheet-note">' + fmt(w.coins) + ' M · ' +
        withdrawalMessage(w,w===first ? d.queuePosition : null) + '</div>').join("") +
      (first && !d.demoMode ? '<button class="btn btn-sm btn-outline mt8" data-cancel="' + escapeAttr(first.id) +
        '">Отменить заявку на ' + fmt(first.coins) + ' M</button>' : "");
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
  $("#fee-preview").hidden = !!d.demoMode;
  $("#fee-preview").textContent = feeDescription(d.config);
  $("#limit-card").innerHTML = `
    <div class="row"><span>Оборот за сегодня</span><b>${fmt(day.wagered)} / ${fmt(day.limit)}</b></div>
    <div class="bar"><i style="width:${pct}%"></i></div>
    <div class="row"><span>Выигрыш</span><b>${fmt(day.won)}</b></div>
    <div class="row"><span>Проигрыш</span><b>${fmt(day.lost)}</b></div>
    <div class="row" style="margin-top:6px"><span>Максимальный выигрыш за раунд</span><b>${fmt(d.config.maxWin)}</b></div>${limitIncreaseButton()}`;
  $("#mock-tools").hidden = !d.config.mock;
}

// Betting is stuck once the rest of the limit is below the minimum bet.
function limitReached(day) {
  const min = (S.data.config && S.data.config.minBet) || 1;
  return !!day.limit && day.limit - day.wagered < min;
}

function limitIncreaseButton() {
  if (!S.data || S.data.demoMode || !limitReached(S.data.day || {})) return "";
  const next = S.data.day.next;
  const hint = next
    ? next.cost ? `${fmt(next.cost)} фишек → +${fmt(next.add)}` : `бесплатно +${fmt(next.add)}`
    : "больше не повышаем сегодня";
  return `<div class="limit-inc-row"><button class="btn btn-sm btn-outline" type="button" data-limit-increase>Увеличение лимита</button><span class="limit-inc-hint">${hint}</span></div>`;
}

function openLimitIncrease() {
  const d = S.data;
  if (!d) return;
  if (d.demoMode) return toast("В демо-режиме лимит не повышается");
  const day = d.day || {};
  if (!day.next) {
    openSheet(
      "Дневной лимит",
      `<p class="limit-warn lead">Сегодня лучше остановиться.</p>
       <p class="limit-warn">Лимит больше не повышается — даже за фишки. Он обновится завтра, а игра никуда не денется.</p>
       <button class="btn btn-tonal" type="button" data-close>Понятно</button>`
    );
    return;
  }
  const cost = Number(day.next.cost || 0);
  const add = Number(day.next.add || 0);
  const nextLimit = Number(day.limit || 0) + add;
  const serious = Number(day.steps || 0) === 1;
  const body = serious
    ? `<p class="limit-warn lead">Это уже не остановка.</p>
       <p class="limit-warn">Ты второй раз за сегодня просишь поднять лимит — значит, игра перестала быть просто развлечением.</p>
       <p class="limit-warn">Продолжение может стоить дорого: ставь только то, что готов потерять. Повышение обойдётся в <b>${fmt(cost)} фишек</b>, добавит <b>+${fmt(add)}</b>, лимит станет ${fmt(nextLimit)}. Это последнее повышение на сегодня.</p>`
    : `<p class="limit-warn lead">Остановись вовремя.</p>
       <p class="limit-warn">Дневной лимит — это защита от импульсивных решений, а не препятствие. Приложение не отвечает за твои дальнейшие ставки и потери.</p>
       <p class="limit-warn">Если решишь продолжить, лимит на сегодня вырастет на <b>${fmt(add)}</b> (до ${fmt(nextLimit)}) — бесплатно, но только один раз.</p>`;
  openSheet(
    "Увеличение лимита",
    `${body}
     <div class="limit-actions">
       <button class="btn btn-tonal" type="button" data-close>Остановиться</button>
       <button class="btn btn-primary" type="button" id="limit-inc-go">${cost ? `Заплатить ${fmt(cost)} и увеличить` : "Увеличить лимит"}</button>
     </div>
     <p class="sheet-note">${serious ? "Это последний шаг: после него лимит останется прежним до конца дня." : "Следующее повышение будет платным и серьёзнее."}</p>`
  );
  const go = $("#limit-inc-go");
  go.addEventListener("click", async () => {
    go.disabled = true;
    try {
      const data = await api("/api/wallet/limit", {});
      apply(data);
      closeSheet();
      toast(`Лимит увеличен до ${fmt(data.day.limit)} фишек`);
    } catch (error) {
      toast(error.message);
      go.disabled = false;
      try { apply(await api("/api/state")); } catch {}
    }
  });
}

function openHistorySheet() {
  const bets = '<h3 class="panel-title">Последние ставки</h3><div id="hist-list" class="list"></div>';
  const payouts = `<h3 class="panel-title">Последние 15 заявок на вывод</h3>
    <select id="wd-status" class="input" aria-label="Статус вывода">
      <option value="">Все статусы</option>
      ${Object.entries(withdrawalStatuses).map(([key,label]) => `<option value="${key}">${label}</option>`).join("")}
    </select>
    <div id="wd-list" class="list"></div>`;
  openSheet(
    "История",
    S.tab === "wallet" ? payouts + bets : bets + payouts,
    "history"
  );
  $("#wd-status").addEventListener("change", renderWithdrawals);
  renderHistory();
}

function feeDescription(cfg) {
  const next = cfg.withdrawFeeRefreshAt ? " · обновление в " + timeText(cfg.withdrawFeeRefreshAt) : "";
  const rate = (cfg.withdrawFeeBps / 100).toLocaleString("ru-RU", {maximumFractionDigits: 4});
  return "Комиссия за вывод " + rate + "%" + next;
}

async function depositSheet() {
  if (S.data && S.data.demoMode) return toast("В демо-режиме пополнение недоступно");
  try { apply(await api("/api/state")); } catch {}
  if (S.data && S.data.demoMode) return toast("В демо-режиме пополнение недоступно");
  const cfg = S.data.config;
  openSheet(
    "Пополнить фишки",
    `
    <p class="fine" style="margin-top:0">1 коин Margy ID = 1 фишка. Коины списываются с твоего кошелька и попадают в банк казино.</p>
    <div class="quick" id="deposit-presets">
      ${[100, 500, 1000, 2000].map((v) => `<button class="chipbtn" data-amount="${v}">${v}</button>`).join("")}
    </div>
    <div class="textfield mt14"><input class="input" id="deposit-amount" type="number" inputmode="numeric" min="${Number(cfg.minDeposit)}" value="${Number(cfg.minDeposit)}" placeholder=" "><label for="deposit-amount">Сумма, M</label></div>
    <md-filled-button class="btn btn-primary" id="deposit-go">Пополнить</md-filled-button>
    <p class="sheet-note">Минимум ${cfg.minDeposit} M. ${feeDescription(cfg)}.</p>`
  );
  $$("#deposit-presets [data-amount]").forEach((b) =>
    b.addEventListener("click", () => ($("#deposit-amount").value = b.dataset.amount))
  );
  $("#deposit-go").addEventListener("click", async () => {
    const amount = Number($("#deposit-amount").value);
    if (!Number.isSafeInteger(amount)) return toast("Введи целое число коинов");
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
  let cfg = S.data.config;
  openSheet(
    "Вывести в коины",
    `
    <p class="fine" id="withdraw-rate" aria-live="polite"></p>
    <div class="textfield"><input class="input" id="withdraw-amount" type="number" inputmode="numeric" min="${Number(cfg.minWithdraw)}" value="${Math.max(cfg.minWithdraw, Math.min(S.data.chips, cfg.maxWithdraw ?? Infinity, 500))}" placeholder=" "><label for="withdraw-amount">Сколько фишек</label></div>
    <div class="amount-preview"><span>Комиссия сейчас</span><b id="withdraw-fee">0</b></div>
    <div class="amount-preview"><span>Получишь</span><b id="withdraw-net">0</b></div>
    <md-filled-button class="btn btn-primary" id="withdraw-go">Вывести</md-filled-button>
    <p class="sheet-note">Если в банке казино не хватает коинов, заявка встанет в очередь и выплатится автоматически. Фишки блокируются до выплаты.</p>`
  );
  const input = $("#withdraw-amount");
  const button = $("#withdraw-go");
  const active = () => !$("#sheet").hidden && $("#withdraw-go") === button;
  const update = () => {
    $("#withdraw-rate").textContent = feeDescription(cfg) + ". Ставка фиксируется при создании заявки.";
    const amount = Number(input.value);
    if (!Number.isSafeInteger(amount) || amount < cfg.minWithdraw || amount > S.data.chips || amount > cfg.maxWithdraw) {
      $("#withdraw-fee").textContent = $("#withdraw-net").textContent = "—";
      return;
    }
    const fee = Math.floor((amount * cfg.withdrawFeeBps) / 10000);
    $("#withdraw-fee").textContent = `${fmt(fee)} M`;
    $("#withdraw-net").textContent = `${fmt(amount - fee)} M`;
  };
  input.addEventListener("input", update);
  update();
  button.addEventListener("click", async () => {
    if (button.disabled) return;
    const amount = Number(input.value);
    if (!Number.isSafeInteger(amount)) return toast("Введи целое число фишек");
    if (amount < cfg.minWithdraw) return toast(`Минимум ${cfg.minWithdraw} фишек`);
    if (amount > S.data.chips) return toast("Недостаточно фишек");
    if (amount > cfg.maxWithdraw) return toast("Максимум " + fmt(cfg.maxWithdraw) + " фишек");
    input.disabled = true;
    button.disabled = true;
    try {
      const fresh = await api("/api/state");
      if (!active()) return;
      apply(fresh);
      const revised = fresh.config;
      if (revised.withdrawFeeBps !== cfg.withdrawFeeBps || revised.withdrawFeeRefreshAt !== cfg.withdrawFeeRefreshAt) {
        cfg = revised;
        return toast("Комиссия обновилась. Проверь сумму и подтверди ещё раз.");
      }
      cfg = revised;
      if (fresh.demoMode || amount > fresh.chips || amount < cfg.minWithdraw || amount > cfg.maxWithdraw)
        return toast("Проверь баланс и лимиты вывода");
      const idemKey = `withdraw:${amount}`;
      const data = await api("/api/wallet/withdraw", { amount, expectedFeeBps: cfg.withdrawFeeBps, idem: intentIdem(idemKey) });
      apply(data);
      clearIntentIdem(idemKey);
      if (active()) closeSheet();
      toast(withdrawalMessage(data.withdrawal, data.queuePosition));
    } catch (error) {
      try { apply(await api("/api/state")); } catch {}
      if (active() && S.data.config.withdrawFeeBps !== cfg.withdrawFeeBps) {
        cfg = S.data.config;
        toast("Комиссия обновилась. Проверь сумму и подтверди ещё раз.");
      } else {
        toast(error.message);
      }
    } finally {
      if (active()) {
        input.disabled = button.disabled = false;
        update();
      }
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
        const pending = r.status === "running";
        const net = Number(r.payout || 0) - Number(r.bet);
        const delta = pending ? "В игре" : net === 0 ? "Возврат" : (net > 0 ? "+" : "−") + fmt(Math.abs(net));
        const sub = [timeText(r.createdAt), r.multiplier ? `${Number(r.multiplier).toFixed(2)}x` : "", r.demo ? "демо" : "", pending ? "" : "выплата " + fmt(r.payout)]
          .filter(Boolean)
          .join(" · ");
        return `<div class="list-item">
          <span class="li-icon"><svg><use href="#${meta.icon}"/></svg></span>
          <div class="li-main"><div class="li-title">${meta.name} · ${fmt(r.bet)} фишек</div><div class="li-sub">${sub}</div></div>
          <div class="li-amount ${pending || !net ? "" : net > 0 ? "win" : "lose"}">${delta}</div>
        </div>`;
      })
      .join("");
  }
  renderWithdrawals();
}

const withdrawalStatuses = {
  queued: "В очереди", processing: "Обрабатывается", review: "На проверке",
  paid: "Выплачено", cancelled: "Отменено", failed: "Ошибка"
};

function renderWithdrawals() {
  const wlist = $("#wd-list");
  if (!wlist) return;
  const all = S.data.withdrawals || [];
  const filter = $("#wd-status")?.value;
  const withdrawals = filter ? all.filter(w => w.status === filter) : all;
  if (!withdrawals.length) {
    wlist.innerHTML = `<div class="empty"><p>${all.length ? "Заявок с таким статусом нет." : "Выводов ещё не было."}</p></div>`;
  } else {
    wlist.innerHTML = withdrawals
      .map((w) => {
        const key = Object.hasOwn(withdrawalStatuses, w.status) ? w.status : "unknown";
        const status = withdrawalStatuses[key] || "Статус неизвестен";
        return `<div class="list-item">
          <span class="li-icon"><svg><use href="#i-wallet"/></svg></span>
          <div class="li-main"><div class="li-title">${fmt(w.chips)} фишек → ${fmt(w.coins)} M</div>
            <div class="li-sub">${timeText(w.createdAt ?? w.created_at)} · комиссия ${fmt(w.fee)} M</div>
            <div class="li-sub">ID ${escapeHtml(w.id)}</div></div>
          <span class="pill ${key}">${status}</span>
        </div>`;
      })
      .join("");
  }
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
