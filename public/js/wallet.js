// wallet.js — balances, deposit/withdraw, history, daily limits.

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

function bump(el) {
  if (!el) return;
  el.classList.remove("bump");
  void el.offsetWidth;
  el.classList.add("bump");
  clearTimeout(el._bumpTimer);
  el._bumpTimer = setTimeout(() => el.classList.remove("bump"), 500);
}

function renderBalances() {
  if (!S.data) return;
  const chips = fmt(S.data.chips);
  const coins = fmt(S.data.coins);
  const chipsEl = $("#chips-value");
  const coinsEl = $("#coins-value");
  if (chipsEl && chipsEl.textContent !== chips) {
    chipsEl.textContent = chips;
    bump($("#chips-pill"));
  }
  if (coinsEl && coinsEl.textContent !== coins) {
    coinsEl.textContent = coins;
    bump($("#coins-pill"));
  }
  animateValue($("#hero-chips"), Number(S.data.chips || 0));
  $("#hero-coins").textContent = coins;
  $("#game-chips").textContent = chips;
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

function openHistorySheet() {
  openSheet(
    "История",
    `<h3 class="panel-title">Последние ставки</h3><div id="hist-list" class="list"></div><h3 class="panel-title mt14">Выводы</h3><div id="wd-list" class="list"></div>`,
    "history"
  );
  renderHistory();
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
