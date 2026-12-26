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
  let snow = $(".snow");
  if (!on) {
    $(".snowcap")?.remove();
    return snow?.remove();
  }
  if (snow) return;
  snow = document.createElement("div");
  snow.className = "snow";
  snow.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 28; i++) {
    const flake = document.createElement("i");
    const size = 3 + Math.random() * 5;
    flake.style.cssText = `left:${Math.random() * 100}%;width:${size}px;height:${size}px;opacity:${0.25 + Math.random() * 0.45};animation-duration:${9 + Math.random() * 12}s;animation-delay:${-Math.random() * 20}s`;
    snow.append(flake);
  }
  document.body.append(snow);
  addSnowcap();
}

// Snow settles on the bottom panel and slides off when the tab changes.
const SNOW_SETTLE_MS = 20000;
let snowSince = Date.now();
let snowTab = "games";

function addSnowcap() {
  const cap = document.createElement("div");
  cap.className = "snowcap";
  cap.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 26; i++) {
    const lump = document.createElement("i");
    // thinner towards the rounded ends of the panel
    const edge = Math.min(1, Math.min(i, 25 - i) / 4 + 0.35);
    lump.style.cssText = `left:${(i / 26) * 100}%;width:${14 + Math.random() * 10}px;height:${(7 + Math.random() * 9) * edge}px`;
    cap.append(lump);
  }
  $(".bottomnav .navpill").append(cap);
  snowSince = Date.now();
}

function shakeSnow() {
  const cap = $(".snowcap");
  const amount = Math.min(1, (Date.now() - snowSince) / SNOW_SETTLE_MS);
  // nothing to drop yet, or effects are off (the cap is hidden then)
  if (!cap || amount < 0.08 || !cap.offsetParent) return;
  for (const lump of cap.children) {
    const box = lump.getBoundingClientRect();
    if (!box.height) continue;
    const piece = document.createElement("i");
    piece.className = "snow-fall";
    piece.style.cssText = `left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px`;
    document.body.append(piece);
    const drift = (Math.random() - 0.5) * 70;
    piece.animate(
      [
        { transform: "translate(0,0) rotate(0)", opacity: 1 },
        { transform: `translate(${drift / 3}px,${-4 - Math.random() * 14}px) rotate(${drift}deg)`, opacity: 1, offset: 0.18 },
        { transform: `translate(${drift}px,${90 + Math.random() * 90}px) rotate(${drift * 3}deg)`, opacity: 0 },
      ],
      { duration: 600 + Math.random() * 500, delay: Math.random() * 120, easing: "cubic-bezier(.45,0,.8,.6)", fill: "both" }
    ).onfinish = () => piece.remove();
  }
  // start settling again from a bare panel
  snowSince = Date.now();
  cap.style.animation = "none";
  void cap.offsetWidth;
  cap.style.animation = "";
}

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
  if (snowTab !== null && tab !== snowTab) shakeSnow();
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

// first look once the player is signed in, then quietly every half minute
const extrasStart = setInterval(() => {
  if (!S.data) return;
  clearInterval(extrasStart);
  loadQuests();
  checkUnread();
}, 1000);
setInterval(checkUnread, 30000);
