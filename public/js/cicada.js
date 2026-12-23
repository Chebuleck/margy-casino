// cicada.js

const cicada = { data: null, hold: 0, busy: false };

async function cicadaLoad() {
  cicada.data = await api("/api/cicada");
  return cicada.data;
}

// Called after the challenge home is drawn.
function cicadaDecorate(box) {
  const mark = document.createElement("p");
  mark.className = "cicada-mark";
  mark.setAttribute("aria-hidden", "true");
  box.appendChild(mark);
  if (cicada.data) mark.textContent = cicada.data.whisper;
  else cicadaLoad().then((data) => { mark.textContent = data.whisper; }).catch(() => {});
  if (cicada.data?.winner?.me) $(".challenge-status", box).insertAdjacentHTML("beforeend", '<em class="gm-badge il-badge">Иллюминат</em>');

  const door = document.createElement("span");
  door.className = "cicada-door";
  const art = $(".challenge-hero .mascot", box);
  art.replaceWith(door);
  door.appendChild(art);
  const stop = () => { clearTimeout(cicada.hold); door.classList.remove("holding"); };
  const start = (event) => {
    // stops the browser's own long-press menu, selection and scrolling
    event.preventDefault();
    stop();
    door.classList.add("holding");
    cicada.hold = setTimeout(() => { stop(); cicadaOpen(); }, 2500);
  };
  door.addEventListener("touchstart", start, { passive: false });
  door.addEventListener("mousedown", start);
  ["touchend", "touchcancel", "mouseup", "mouseleave"].forEach((type) => door.addEventListener(type, stop));
  door.addEventListener("contextmenu", (event) => event.preventDefault());
}

async function cicadaOpen() {
  try {
    await cicadaLoad();
  } catch (error) {
    return toast(error.message);
  }
  buzz(60);
  cicadaOpen.trigger = document.activeElement;
  $("#cicada").hidden = false;
  $("#app").inert = true;
  cicadaRender();
}

function cicadaClose() {
  $("#cicada").hidden = true;
  $("#app").inert = false;
  cicadaOpen.trigger?.focus({ preventScroll: true });
  renderChallengeHome();
}

function cicadaAsset(asset) {
  if (!asset) return "";
  const url = escapeAttr(asset.data);
  const file = `<a class="cicada-file" href="${url}" download="${escapeAttr(asset.name)}">${escapeHtml(asset.name)}</a>`;
  if (asset.type === "image") return `<img class="cicada-img" src="${url}" alt="">${file}`;
  if (asset.type === "audio") return `<audio controls src="${url}"></audio>${file}`;
  return "";
}

function cicadaRender(message = "") {
  const data = cicada.data;
  const box = $("#cicada-body");
  $("#cicada-title").textContent = data.done ? "∴" : `${data.number} / ${data.total}`;
  if (data.done) {
    box.innerHTML = `<div class="cicada-end">${mascot(data.winner?.me ? "sad" : "smug")}<p>${data.winner?.me
      ? `Ты первый. ${data.prize} бонусных фишек твои, и имя «Иллюминат» тоже.`
      : data.winner ? `Все двери открыты. Но первым был ${escapeHtml(data.winner.name)}.` : "Все двери открыты."}</p></div>`;
    return;
  }
  const { title, body, asset } = data.stage;
  box.innerHTML = `
    <h2 class="cicada-title">${escapeHtml(title)}</h2>
    <p class="cicada-text">${escapeHtml(body)}</p>
    ${cicadaAsset(asset)}
    <form class="cicada-form" autocomplete="off">
      <input name="answer" maxlength="64" autocapitalize="characters" spellcheck="false" aria-label="Ответ" required>
      <button type="submit">→</button>
    </form>
    <p class="cicada-say" role="status">${escapeHtml(message)}</p>
    ${data.winner ? `<p class="sheet-note">Первый уже нашёлся: ${escapeHtml(data.winner.name)}. Призов больше нет, двери открыты.</p>` : ""}`;
  $("form", box).addEventListener("submit", cicadaAnswer);
}

async function cicadaAnswer(event) {
  event.preventDefault();
  if (cicada.busy) return;
  cicada.busy = true;
  try {
    const data = await api("/api/cicada/answer", { answer: event.target.answer.value });
    cicada.data = data;
    buzz(data.correct ? 80 : 20);
    cicadaRender(data.correct ? "" : "Дверь не шелохнулась.");
    if (data.done && data.winner?.me) refreshStateOnly();
  } catch (error) {
    $(".cicada-say").textContent = error.message;
  } finally {
    cicada.busy = false;
  }
}

$("#cicada-back").addEventListener("click", cicadaClose);
