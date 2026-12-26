// extras.js — задания дня, точка на вкладке «Чат», витрина наград.

function awardsHtml(a) {
  if (!a) return "";
  const tile = (name, value, got) => `<div class="award${got ? " got" : ""}"><b>${value}</b><small>${name}</small></div>`;
  return `<div class="awards">${tile("Грандмастер", a.grandmaster ? "♛" : "—", a.grandmaster)}${a.illuminat ? tile("Иллюминат", "◈", true) : ""}${a.newYear ? tile("Бейдж «2027»", "❄", true) : ""}${
    tile("Побед в дуэлях", fmt(a.duelWins), a.duelWins > 0)}${tile("Из них в шахматах", fmt(a.chessWins), a.chessWins > 0)}</div>`;
}

async function loadAwards() {
  const id = S.data?.user?.id;
  if (!id) return;
  try {
    const data = await api(`/api/players/${encodeURIComponent(id)}`);
    $("#profile-awards").innerHTML = awardsHtml(data.profile.awards);
  } catch {}
}

// New Year: snow, hats and a badge. The server says when it is on.
function setHoliday(holiday) {
  const on = !!holiday?.on;
  document.documentElement.toggleAttribute("data-holiday", on);
  $("#holiday").hidden = !on || holiday.badge;
  if (on) Snow.start();
  else Snow.stop();
}

let snowTab = "games";

async function loadQuests(data) {
  try {
    data ||= await api("/api/quests");
  } catch {
    return;
  }
  const box = $("#quests");
  setHoliday(data.holiday);
  const open = data.access.open;
  const ready = open ? data.quests.filter((x) => !x.claimed && x.have >= x.need).length : 0;
  box.hidden = false;
  $("summary", box).innerHTML = `Задания на день <b>${data.quests.filter((x) => x.claimed).length}/${data.quests.length}</b>${ready ? `<em>забери награду</em>` : ""}`;
  const locked = open ? "" : `<p class="quest-lock">Бонусы открываются аккаунтам старше 2 дней после ${data.access.need} раундов на настоящие фишки.${
    data.access.hoursLeft ? ` Осталось ждать: ${data.access.hoursLeft} ч.` : ""} Раунды: ${data.access.rounds}/${data.access.need}.</p>`;
  $("#quest-list").innerHTML = locked + data.quests.map((x) => `<div class="quest"><div><span>${escapeHtml(x.title)}</span><small>+${x.reward} бонусных фишек${x.need > 1 ? `, ${x.have}/${x.need}` : ""}</small></div>${
    x.claimed ? "<i>Получено</i>" : `<button type="button" data-quest="${escapeAttr(x.id)}" ${!open || x.have < x.need ? "disabled" : ""}>Забрать</button>`}</div>`).join("");
}

function setUnread(on) {
  $('.navbtn[data-tab="chat"]').classList.toggle("unread", on);
}

function markChatSeen(id) {
  try { localStorage.setItem("chatSeen", String(id)); } catch {}
  setUnread(false);
}

async function checkUnread() {
  if (document.visibilityState !== "visible" || S.tab === "chat" || !S.data) return;
  let seen = 0;
  try { seen = Number(localStorage.getItem("chatSeen")) || 0; } catch {}
  try {
    const data = await api(`/api/chat/unread?after=${seen}`);
    setUnread(data.unread);
  } catch {}
}

function extrasTab(tab) {
  if (snowTab !== null && tab !== snowTab) Snow.shake();
  snowTab = tab;
  if (tab === "games") loadQuests();
  if (tab === "profile") loadAwards();
}

$("#quest-list").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-quest]");
  if (!button) return;
  button.disabled = true;
  try {
    loadQuests(await api("/api/quests/claim", { id: button.dataset.quest }, "POST"));
    buzz(40);
    refreshStateOnly();
  } catch (error) {
    toast(error.message);
    loadQuests();
  }
});

$("#holiday-claim").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    setHoliday((await api("/api/holiday/claim", {}, "POST")).holiday);
    buzz(40);
    toast("Бейдж «2027» твой. С наступающим!");
  } catch (error) {
    toast(error.message);
  }
  button.disabled = false;
});

const TOUR = [
  ["Игры", "Начни с «Демо» вверху экрана: фишки там бесплатные."],
  ["Вызов", "Нажми на надпись «Clover» вверху: там шахматы против маскота."],
  ["Арена и чат", "Дуэли с игроками, в том числе шахматы. Бросить вызов можно прямо из чата."],
  ["Дождь", "Иногда в чате раздают бонусные фишки. Кто успел нажать «Забрать», тот получил."],
  ["Бонусы", "Задания дня и «дождь» открываются аккаунтам старше 2 дней после 10 раундов на настоящие фишки."],
];

function openTour() {
  openSheet("Что тут есть", `<dl class="tour">${TOUR.map(([name, text]) => `<dt>${name}</dt><dd>${text}</dd>`).join("")}</dl>
    <p class="sheet-note">Открыть это снова можно в «Профиле».</p>`);
}

$("#open-tour").addEventListener("click", openTour);
// runs after init.js has closed the welcome card
document.addEventListener("click", (event) => {
  if (event.target.closest?.("#welcome-accept")) openTour();
});

// first look once the player is signed in, then quietly every minute
const extrasStart = setInterval(() => {
  if (!S.data) return;
  clearInterval(extrasStart);
  loadQuests();
  checkUnread();
}, 1000);
setInterval(checkUnread, 60000);
