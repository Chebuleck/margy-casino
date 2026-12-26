// chat.js — общий чат с вызовами на дуэль.

const chat = { data: null, timer: null, last: "", busy: false, on: false, seen: "", activeAt: 0, touchedAt: 0 };

// Every request counts against the free daily limit, so the chat asks often
// only while something is going on.
function chatDelay(now = Date.now()) {
  if (now - chat.touchedAt > 300000) return 60000;
  const quiet = now - chat.activeAt;
  return quiet < 60000 ? 4000 : quiet < 180000 ? 8000 : 15000;
}

function chatSchedule() {
  clearTimeout(chat.timer);
  chat.timer = null;
  if (!chat.on) return;
  const timer = setTimeout(async () => {
    if (!document.hidden) await loadChat();
    if (chat.timer === timer) chatSchedule();
  }, chatDelay());
  chat.timer = timer;
}

// the player touched the screen: look right away if the chat had slowed down
function chatWake() {
  const slow = chatDelay() > 4000;
  chat.touchedAt = chat.activeAt = Date.now();
  if (chat.on && slow) loadChat().then(chatSchedule);
}

function chatActive(on) {
  chat.on = on;
  if (on) {
    chat.last = "";
    chat.touchedAt = chat.activeAt = Date.now();
    loadChat(true);
  }
  chatSchedule();
}

for (const type of ["pointerdown", "keydown"]) document.addEventListener(type, () => chat.on && chatWake(), { passive: true });
document.addEventListener("visibilitychange", () => { if (!document.hidden && chat.on) chatWake(); });

async function loadChat(toBottom = false) {
  if (chat.busy) return;
  chat.busy = true;
  try {
    chat.data = await api("/api/chat");
    const seen = JSON.stringify(chat.data.messages);
    if (seen !== chat.seen) {
      chat.seen = seen;
      chat.activeAt = Date.now();
    }
    renderChat(toBottom);
  } catch (error) {
    if (!chat.data) $("#chat-list").innerHTML = `<p class="pvp-empty">${escapeHtml(error.message)}</p>`;
  } finally {
    chat.busy = false;
  }
}

function chatBadges(a) {
  return (a.admin ? '<em class="gm-badge admin-badge">Создатель</em>' : "") +
    (a.illuminat ? '<em class="gm-badge il-badge">Иллюминат</em>' : "") +
    (a.grandmaster ? '<em class="gm-badge">Грандмастер</em>' : "") +
    (a.newYear ? '<em class="gm-badge ny-badge">2027</em>' : "");
}

function chatDuel(m) {
  const d = m.duel;
  if (!d) return "";
  const side = d.side ? `, создатель взял ${d.side === "tails" ? "решку" : "орла"}` : "";
  const status = d.status === "open" ? "Ждёт соперника" : d.status === "active" ? "Идёт партия"
    : d.status === "finished" ? (d.winner === "draw" ? "Ничья" : `Победил ${d.winner}`) : "Вызов закрыт";
  const action = d.canJoin ? `<button type="button" data-join="${escapeAttr(d.id)}">Принять</button>`
    : d.playing && d.status !== "cancelled" ? `<button type="button" data-watch="${escapeAttr(d.id)}">Открыть</button>` : "";
  return `<div class="chat-duel ${d.status}"><div><b>Вызов: ${escapeHtml(PVP_GAME_NAMES[d.game] || d.game)}</b><small>Ставка ${fmt(d.bet)}${side}</small><small>${escapeHtml(status)}</small></div>${action}</div>`;
}

function chatRain(m) {
  const r = m.rain;
  if (!r) return "";
  const state = r.taken ? "Твоя доля получена" : r.open ? `Осталось мест: ${r.left} из ${r.slots}` : "Дождь закончился";
  return `<div class="chat-duel rain${r.open ? "" : " finished"}"><div><b>Дождь: по ${fmt(r.share)} бонусных</b><small>${state}</small></div>${r.canClaim ? `<button type="button" data-rain="${escapeAttr(r.id)}">Забрать</button>` : ""}</div>`;
}

function renderChat(toBottom) {
  const data = chat.data;
  $("#chat-online").textContent = `онлайн: ${data.online}`;
  const pin = $("#chat-pin");
  pin.hidden = !data.pin;
  pin.textContent = data.pin ? `Закреплено. ${data.pin.name}: ${data.pin.text}` : "";

  const snapshot = JSON.stringify(data.messages);
  if (snapshot === chat.last && !toBottom) return;
  chat.last = snapshot;
  const list = $("#chat-list");
  const stick = toBottom || list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  const top = list.scrollTop;
  const me = "@" + data.me.toLowerCase();
  if (data.messages.length) markChatSeen(data.messages[data.messages.length - 1].id);
  list.innerHTML = data.messages.length ? data.messages.map((m) => {
    if (m.kind === "news") {
      return `<div class="chat-news" data-msg="${m.id}"><b>${escapeHtml(m.author.name)}</b> ${escapeHtml(m.text)}</div>`;
    }
    const mentioned = !m.mine && m.text.toLowerCase().includes(me);
    return `<div class="chat-msg${m.mine ? " mine" : ""}${mentioned ? " mentioned" : ""}" data-msg="${m.id}">
      <button type="button" class="chat-ava" data-profile="${escapeAttr(m.author.id)}" aria-label="Профиль">${m.author.avatar ? `<img src="${escapeAttr(m.author.avatar)}" alt="" loading="lazy">` : escapeHtml(m.author.name.slice(0, 1).toUpperCase())}</button>
      <div class="chat-bubble">
        <div class="chat-meta"><b>${escapeHtml(m.author.name)}</b>${chatBadges(m.author)}<time>${timeText(m.at)}</time>
          <button type="button" class="chat-more" data-more="${m.id}" aria-label="Действия с сообщением">···</button></div>
        ${m.kind === "rain" ? chatRain(m) : m.kind === "duel" ? chatDuel(m) : `<div class="chat-text">${escapeHtml(m.text)}</div>`}
        ${m.reactions.length ? `<div class="chat-reacts">${m.reactions.map((r) => `<button type="button" class="${r.mine ? "on" : ""}" data-react="${m.id}" data-emoji="${escapeAttr(r.emoji)}">${r.emoji} ${r.count}</button>`).join("")}</div>` : ""}
      </div></div>`;
  }).join("") : '<p class="pvp-empty">Пока тихо. Напиши первым.</p>';
  list.scrollTop = stick ? list.scrollHeight : top;
}

async function chatPost(path, body) {
  try {
    const res = await api(path, body, "POST");
    chat.last = "";
    await loadChat();
    return res;
  } catch (error) {
    toast(error.message);
    return null;
  }
}

function chatMenu(id) {
  const m = chat.data.messages.find((x) => x.id === id);
  if (!m) return;
  const admin = chat.data.admin;
  openSheet(m.author.name, `
    <div class="chat-emoji">${chat.data.reactions.map((e) => `<button type="button" data-do="react" data-emoji="${e}">${e}</button>`).join("")}</div>
    <div class="chat-actions">
      ${m.mine ? "" : '<button type="button" data-do="reply">Ответить</button>'}
      ${m.mine || admin ? '<button type="button" data-do="delete">Удалить</button>' : ""}
      ${admin ? '<button type="button" data-do="pin">Закрепить</button>' : ""}
      ${admin && !m.mine ? '<button type="button" data-do="mute">Мут на час</button>' : ""}
    </div>`);
  $$("[data-do]", $("#sheet-body")).forEach((b) => b.addEventListener("click", () => {
    closeSheet();
    const action = b.dataset.do;
    if (action === "react") chatPost("/api/chat/react", { id, emoji: b.dataset.emoji });
    else if (action === "delete") chatPost("/api/chat/delete", { id });
    else if (action === "pin" || action === "mute") chatPost("/api/chat/moderate", { id, action });
    else {
      const input = $("#chat-input");
      input.value = `@${m.author.name} ${input.value}`;
      input.focus();
    }
  }));
}

function chatDuelSheet() {
  const cfg = S.data?.config;
  if (!cfg) return;
  if (S.data.demoMode) return toast("В демо-режиме дуэли недоступны");
  openSheet("Бросить вызов", `
    <form id="chat-duel-form" class="chat-duel-form">
      <label>Игра<select name="game">${Object.entries(PVP_GAME_NAMES).map(([id, name]) => `<option value="${id}">${escapeHtml(name)}</option>`).join("")}</select></label>
      <label id="chat-side" hidden>Сторона<select name="choice"><option value="heads">Орёл</option><option value="tails">Решка</option></select></label>
      <label>Ставка в фишках<input name="bet" type="number" inputmode="numeric" min="${cfg.minBet}" max="${cfg.maxBet}" value="${Math.min(cfg.maxBet, Math.max(cfg.minBet, 25))}" required></label>
      <p class="sheet-note">Ставка списывается сразу. Если за 10 минут никто не примет, она вернётся. С банка удерживается комиссия, как в «Арене».</p>
      <button type="submit">Отправить в чат</button>
    </form>
    ${chat.data?.admin ? `<form id="chat-rain-form" class="chat-duel-form"><h3>Дождь</h3>
      <label>Всего бонусных фишек<input name="total" type="number" min="1" max="1000" value="100" required></label>
      <label>Сколько человек успеет<input name="slots" type="number" min="1" max="50" value="5" required></label>
      <button type="submit">Пролить</button></form>` : ""}`);
  $("#chat-rain-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const rain = { total: Number(event.target.total.value), slots: Number(event.target.slots.value) };
    closeSheet();
    chatPost("/api/chat", { rain });
  });
  const form = $("#chat-duel-form");
  form.game.addEventListener("change", () => { $("#chat-side").hidden = form.game.value !== "coinflip"; });
  form.game.dispatchEvent(new Event("change"));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const duel = { game: form.game.value, bet: Number(form.bet.value), choice: form.choice.value };
    closeSheet();
    if (await chatPost("/api/chat", { duel })) refreshStateOnly();
  });
}

$("#chat-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = $("#chat-input");
  const text = input.value.trim();
  if (!text || chat.sending) return;
  chat.sending = true;
  if (await chatPost("/api/chat", { text })) {
    input.value = "";
    $("#chat-list").scrollTop = $("#chat-list").scrollHeight;
  }
  chat.sending = false;
});

$("#chat-duel").addEventListener("click", chatDuelSheet);
$("#chat-pin").addEventListener("click", () => {
  if (chat.data?.admin && confirm("Открепить сообщение?")) chatPost("/api/chat/moderate", { action: "unpin" });
});

$("#chat-list").addEventListener("click", async (event) => {
  const el = event.target.closest("button");
  if (!el) return;
  const d = el.dataset;
  if (d.more) chatMenu(Number(d.more));
  else if (d.profile) openPlayerProfile(d.profile);
  else if (d.react) chatPost("/api/chat/react", { id: Number(d.react), emoji: d.emoji });
  else if (d.watch) openPvp(d.watch);
  else if (d.rain) { if (await chatPost("/api/chat/claim", { id: d.rain })) refreshStateOnly(); }
  else if (d.join) {
    try {
      await api(`/api/pvp/${encodeURIComponent(d.join)}/join`, {}, "POST");
      await refreshStateOnly();
      openPvp(d.join);
    } catch (error) {
      toast(error.message);
      chat.last = "";
      loadChat();
    }
  }
});
