// cicada.js — the hidden quest. Hold the laughing mascot to find the door.

const cicada = { data: null, hold: 0, busy: false };

async function cicadaLoad() {
  cicada.data = await api("/api/cicada");
  return cicada.data;
}

// Called after the challenge home is drawn: adds the faint mark and the secret.
function cicadaDecorate(box) {
  const mark = document.createElement("p");
  mark.className = "cicada-mark";
  mark.setAttribute("aria-hidden", "true");
  box.appendChild(mark);
  if (cicada.data) mark.textContent = cicada.data.whisper;
  else cicadaLoad().then((data) => { mark.textContent = data.whisper; }).catch(() => {});
  if (cicada.data?.winner?.me) $(".challenge-status", box).insertAdjacentHTML("beforeend", '<em class="gm-badge il-badge">Иллюминат</em>');

  const door = $(".challenge-hero .mascot", box);
  const stop = () => clearTimeout(cicada.hold);
  door.addEventListener("pointerdown", () => { stop(); cicada.hold = setTimeout(cicadaOpen, 3000); });
  ["pointerup", "pointercancel", "pointerleave"].forEach((type) => door.addEventListener(type, stop));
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
