// extras.js — задания дня, точка на вкладке «Чат», витрина наград.

function awardsHtml(a) {
  if (!a) return "";
  const tile = (name, value, got) => `<div class="award${got ? " got" : ""}"><b>${value}</b><small>${name}</small></div>`;
  return `<div class="awards">${tile("Грандмастер", a.grandmaster ? "♛" : "—", a.grandmaster)}${a.illuminat ? tile("Иллюминат", "◈", true) : ""}${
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

async function loadQuests(data) {
  try {
    data ||= await api("/api/quests");
  } catch {
    return;
  }
  const box = $("#quests");
  const ready = data.quests.filter((x) => !x.claimed && x.have >= x.need).length;
  box.hidden = false;
  $("summary", box).innerHTML = `Задания на день <b>${data.quests.filter((x) => x.claimed).length}/${data.quests.length}</b>${ready ? `<em>забери награду</em>` : ""}`;
  $("#quest-list").innerHTML = data.quests.map((x) => `<div class="quest"><div><span>${escapeHtml(x.title)}</span><small>+${x.reward} бонусных фишек${x.need > 1 ? `, ${x.have}/${x.need}` : ""}</small></div>${
    x.claimed ? "<i>Получено</i>" : `<button type="button" data-quest="${escapeAttr(x.id)}" ${x.have < x.need ? "disabled" : ""}>Забрать</button>`}</div>`).join("");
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

// first look once the player is signed in, then quietly every half minute
const extrasStart = setInterval(() => {
  if (!S.data) return;
  clearInterval(extrasStart);
  loadQuests();
  checkUnread();
}, 1000);
setInterval(checkUnread, 30000);
