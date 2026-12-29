// profile.js — profile, provably-fair verification, agreement.

function syncPrefSwitches() {
  const soundBtn = $("#pref-sound");
  const vibeBtn = $("#pref-vibe");
  if (soundBtn) soundBtn.setAttribute("aria-checked", prefs.sound ? "true" : "false");
  if (vibeBtn) vibeBtn.setAttribute("aria-checked", prefs.vibe ? "true" : "false");
  const soundSwitch = $("#pref-sound-switch");
  const vibeSwitch = $("#pref-vibe-switch");
  if (soundSwitch) soundSwitch.selected = prefs.sound;
  if (vibeSwitch) vibeSwitch.selected = prefs.vibe;
}

const AGREEMENT_HTML = [
  ["1. Общие положения", "Сервис «Clover» — развлекательные игры на виртуальные фишки, обмениваемые на коины Margy ID по курсу 1:1 при пополнении и выводе. Сервис предоставляется как есть (as is). Администрация вправе изменять правила, игры и лимиты без предварительного уведомления."],
  ["2. Возраст", "Сервис предназначен только для лиц старше 18 лет. Нажимая «Продолжить», ты подтверждаешь, что тебе есть 18 лет. Если нет — немедленно покинь сервис."],
  ["3. Добровольность и риски", "Пополняя баланс, ты действуешь добровольно и понимаешь, что можешь проиграть все внесённые средства. Выигрыш не гарантируется: математика игр даёт казино преимущество (edge) от 2% до 5% в зависимости от игры, а комиссия на вывод случайно меняется каждый час в диапазоне 2–10% и фиксируется при создании заявки."],
  ["4. Возвраты", "Возвраты пополнений не производятся: внесённые коины обмениваются на фишки и участвуют в игре. Исключение — только технические ошибки сервиса, исправляемые по решению администрации после сверки журналов раундов. Промокоды и бонусы денежной ценности не имеют и возврату не подлежат."],
  ["5. Демо-режим", "В демо-режиме игра ведётся на бесплатные фишки, которые нельзя вывести, передать или обменять на коины. Выигрыши в демо-режиме не имеют ценности."],
  ["6. Бонусы и промокоды", "Бонусные фишки нельзя вывести напрямую: они тратятся на ставки в первую очередь, а выигрыш сначала восстанавливает бонусную часть ставки, остаток зачисляется обычными фишками. Промокоды активируются однократно в пределах лимита использований и срока действия."],
  ["7. Ответственность пользователя", "Ты несёшь полную ответственность за свои действия в сервисе, сохранность аккаунта Margy ID и соблюдение правил. Администрация не отвечает за убытки от игры, потерю доступа к аккаунту Margy ID, технические сбои внешних сервисов (Margy ID, хостинг, социальные сервисы) и действия третьих лиц."],
  ["8. Честная игра и споры", "Исходы определяются provably fair схемой: хеш серверного сида фиксируется до раскрытия результата, проверка каждого раунда доступна во вкладке «Честная игра». Спорные ситуации решаются сверкой журнала раундов; решение администрации по техническим ошибкам окончательно."],
  ["9. Запреты", "Запрещены мультиаккаунты и автоматизация для злоупотребления бонусами и промокодами, попытки обойти лимиты, очередь выплат или меры ответственной игры. При нарушении администрация вправе аннулировать бонусы и ограничить доступ."],
  ["10. Ответственная игра", "Играй ответственно: устанавливай личные лимиты, делай паузы, используй самоисключение в профиле. Если игра перестала быть развлечением — остановись и обратись за помощью к специалистам."],
  ["11. Данные", "Мы обрабатываем публичный профиль Margy ID (ник, аватар, значки), статистику игр и технические данные сессий. Публичная статистика отображается в рейтинге и ленте игр. Данные не продаются третьим лицам."],
  ["12. Согласие", "Нажимая «Продолжить» на приветственном экране, ты полностью принимаешь настоящее соглашение. Если ты не согласен с условиями — не используй сервис."],
].map(([t, b]) => `<h4>${t}</h4><p>${b}</p>`).join("");

// Easter egg at the very end of the agreement opened from the profile.
const PROMO_EASTER_EGG_HTML = `<h4>13. Бонус для внимательных</h4><p>Эту хуйню кто-то читает?(100активаций) Промокод: <b>MGAEP9BC</b> — вставь его в поле промокода в кошельке.</p>`;

function renderProfile() {
  if (!S.data) return;
  const user = S.data.user;
  $("#profile-name").textContent = user.nickname || "Игрок";
  $("#profile-handle").textContent = user.handle ? `@${user.handle}` : "";
  $("#profile-chips").textContent = fmt(S.data.chips);
  const profileBonus = $("#profile-bonus");
  if (profileBonus) profileBonus.textContent = `Бонусные фишки: ${fmt(S.data.bonusChips || 0)}`;
  $("#profile-coins").textContent = fmt(S.data.coins);
  const avatar = $("#profile-avatar");
  const avatarUrl = /^https?:\/\//.test(user.avatar || "") ? escapeAttr(user.avatar) : "";
  avatar.innerHTML = avatarUrl ? `<img src="${avatarUrl}" alt="">` : `<svg><use href="#i-user"/></svg>`;
  const avatarImg = $("img", avatar);
  if (avatarImg) avatarImg.addEventListener("error", () => { avatar.innerHTML = `<svg><use href="#i-user"/></svg>`; });
  const frameImg = $("#profile-frame");
  const frameUrl = user.frame && user.frame.image ? badgeImage(user.frame.image) : "";
  frameImg.hidden = !frameUrl;
  if (frameUrl && frameImg.getAttribute("src") !== frameUrl) frameImg.src = frameUrl;
  frameImg.onerror = () => { frameImg.hidden = true; };
  const nickEl = $("#profile-name");
  nickEl.style.fontFamily = "";
  nickEl.classList.toggle("grad-name", !!user.isAdmin);
  const oldFontStyle = document.getElementById("margy-font-style");
  if (oldFontStyle) oldFontStyle.remove();
  const userFont = user.font || null;
  if (userFont) {
    const fontUrl = String(userFont.url || "").trim();
    const fontFamily = String(userFont.family || "").trim();
    if (fontUrl && !/[\s\\'"<>;{}()]/.test(fontUrl) && /^https?:\/\//i.test(fontUrl) && /\.(woff2|woff|ttf|otf)(\?|$)/i.test(fontUrl)) {
      const styleEl = document.createElement("style");
      styleEl.id = "margy-font-style";
      const format = fontUrl.includes(".woff2") ? "woff2" : fontUrl.includes(".woff") ? "woff" : fontUrl.includes(".otf") ? "opentype" : "truetype";
      styleEl.textContent = `@font-face{font-family:'MargyNickFont';src:url('${fontUrl.replace(/'/g, "%27")}') format('${format}');font-display:swap}`;
      document.head.appendChild(styleEl);
      nickEl.style.fontFamily = "'MargyNickFont', system-ui, sans-serif";
    } else if (fontFamily) {
      nickEl.style.fontFamily = fontFamily
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) =>
          ["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui"].includes(part.toLowerCase())
            ? part
            : /^[\w -]+$/.test(part)
              ? `'${part}'`
              : part
        )
        .join(", ");
    }
  }
  const crownBtn = $("#creator-crown");
  if (crownBtn) crownBtn.hidden = !user.isAdmin;
  const nameBadges = $("#profile-name-badges");
  if (nameBadges) {
    const inline = Array.isArray(user.badges) ? user.badges : [];
    nameBadges.innerHTML = inline
      .slice(0, 4)
      .map((badge) => {
        const img = badge.image ? badgeImage(badge.image) : "";
        const bg = /^[0-9a-fA-F]{6}$/.test(String(badge.colour || "").replace(/^#/, ""))
          ? `#${String(badge.colour).replace(/^#/, "")}`
          : "";
        return `<span class="name-badge" title="${escapeAttr(badge.title || badge.id || "")}"${bg ? ` style="--badge-color:${bg}"` : ""}>${img ? `<img src="${escapeAttr(img)}" alt="" loading="lazy">` : "<i></i>"}</span>`;
      })
      .join("");
    $$(".name-badge img", nameBadges).forEach((img) => img.addEventListener("error", () => img.remove()));
  }
  syncPrefSwitches();
  const cosmetics = $("#profile-cosmetics");
  const cosmeticParts = [];
  if (user.frame && user.frame.title) cosmeticParts.push(`Рамка «${user.frame.title}»`);
  if (userFont && userFont.title) cosmeticParts.push(`Шрифт «${userFont.title}»`);
  cosmetics.hidden = cosmeticParts.length === 0;
  cosmetics.textContent = cosmeticParts.join(" · ");
  const badges = Array.isArray(user.badges) ? user.badges : [];
  $("#profile-badges-box").hidden = badges.length === 0;
  const badgeList = $("#profile-badges");
  badgeList.innerHTML = badges.map((badge) => {
    const title = escapeHtml(badge.title || badge.id || "");
    const attr = escapeAttr(badge.title || badge.id || "");
    const colour = /^[0-9a-fA-F]{6}$/.test(String(badge.colour || "").replace(/^#/, "")) ? `#${String(badge.colour).replace(/^#/, "")}` : "";
    const image = badge.image ? badgeImage(badge.image) : "";
    return `<span class="profile-badge-chip" title="${attr}"><span class="profile-badge-icon"${colour ? ` style="--badge-color:${colour}"` : ""}><i></i>${image ? `<img src="${escapeAttr(image)}" alt="" loading="lazy">` : ""}</span><span class="profile-badge-name">${title}</span></span>`;
  }).join("");
  $$(".profile-badge-icon img", badgeList).forEach((img) => img.addEventListener("error", () => img.remove()));
}

function badgeImage(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  return `https://margy.narez.xyz/icon/${encodeURIComponent(raw)}`;
}

function renderFair() {
  if (!S.data) return;
  const seedInput = $("#client-seed");
  if (seedInput && document.activeElement !== seedInput) seedInput.value = S.data.user.clientSeed || "";
  const last = (S.data.rounds || []).find((r) => r.status === "settled" && r.serverSeed);
  const box = $("#fair-last");
  if (!last) {
    box.innerHTML = `<div class="fair-title">Последний расчёт</div><p class="fine">Сыграй раунд, чтобы увидеть серверный seed и хеш.</p>`;
  } else {
    box.innerHTML = `
      <div class="fair-title">Последний расчёт · ${gameName(last.game)}</div>
      <div class="seed-line"><span>Хеш серверного seed</span><code>${shortHex(last.serverSeedHash)}</code></div>
      <div class="seed-line"><span>Серверный seed</span><code>${shortHex(last.serverSeed)}</code></div>
      <div class="seed-line"><span>Клиентский seed</span><code>${escapeHtml(last.clientSeed)}</code></div>
      <div class="seed-line"><span>Nonce</span><code>${last.nonce}</code></div>`;
  }
  $("#save-seed").onclick = async () => {
    const seed = $("#client-seed").value.trim();
    if (!seed) return toast("Введи seed");
    try {
      const data = await api("/api/seed", { seed });
      apply(data);
      toast("Клиентский seed сохранён");
    } catch (error) {
      toast(error.message);
    }
  };
  $("#verify-last").onclick = async () => {
    const target = (S.data.rounds || []).find((r) => r.status === "settled" && r.serverSeed);
    if (!target) return toast("Нет рассчитанных раундов");
    const out = $("#verify-out");
    out.textContent = "Считаю…";
    try {
      out.textContent = await verifyRound(target);
    } catch (error) {
      out.textContent = `Ошибка проверки: ${error.message}`;
    }
  };
}

function shortHex(value) {
  if (!value) return "—";
  const text = String(value);
  return escapeHtml(text.length > 24 ? `${text.slice(0, 10)}…${text.slice(-8)}` : text);
}

function hex(bytes) {
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return hex(digest);
}

async function hmac(key, message) {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(message));
  return hex(signature);
}

async function floats(serverSeed, clientSeed, nonce, count) {
  const out = [];
  let block = 0;
  while (out.length < count) {
    const digest = await hmac(serverSeed, `${clientSeed}:${nonce}:${block}`);
    for (let i = 0; i + 8 <= digest.length && out.length < count; i += 8) {
      out.push(parseInt(digest.slice(i, i + 8), 16) / 4294967296);
    }
    block++;
  }
  return out;
}

function clientCrashPoint(f) {
  if (f >= 0.999999) return 1000;
  const raw = 0.97 / (1 - f);
  const capped = Math.min(1000, Math.floor(raw * 100) / 100);
  return Math.max(1, capped);
}

function clientSlotSymbol(f) {
  let pick = f * 96;
  for (const [name, weight] of Object.entries(SLOT_WEIGHTS)) {
    pick -= weight;
    if (pick < 0) return name;
  }
  return "seven";
}

function clientMinesDeck(stream, mines) {
  const cells = Array.from({ length: 25 }, (_, i) => i);
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(stream[i % stream.length] * (i + 1));
    const tmp = cells[i];
    cells[i] = cells[j];
    cells[j] = tmp;
  }
  const mineCells = new Set(cells.slice(0, mines));
  return Array.from({ length: 25 }, (_, i) => mineCells.has(i));
}

async function verifyRound(round) {
  const lines = [];
  const hash = await sha256(round.serverSeed);
  lines.push(`hash: ${hash === round.serverSeedHash ? "совпал ✓" : "не совпал ✗"}`);
  const stream = await floats(round.serverSeed, round.clientSeed, round.nonce, 25);
  if (round.game === "dice") {
    const roll = Math.floor(stream[0] * 10000) / 100;
    lines.push(`бросок: ${roll.toFixed(2)} · в раунде ${Number(round.result.roll).toFixed(2)} ${Math.abs(roll - round.result.roll) < 0.0001 ? "✓" : "✗"}`);
  } else if (round.game === "crash") {
    const point = clientCrashPoint(stream[0]);
    lines.push(`краш: ${point.toFixed(2)}x · в раунде ${Number(round.result.crashPoint).toFixed(2)}x ${Math.abs(point - round.result.crashPoint) < 0.0001 ? "✓" : "✗"}`);
  } else if (round.game === "roulette") {
    const number = Math.min(37, Math.floor(stream[0] * 38));
    lines.push(`число: ${number} · в раунде ${round.result.number} ${number === round.result.number ? "✓" : "✗"}`);
  } else if (round.game === "slots") {
    const symbols = [clientSlotSymbol(stream[0]), clientSlotSymbol(stream[1]), clientSlotSymbol(stream[2])];
    const same = symbols.every((s, i) => s === round.result.symbols[i]);
    const slotNames = { cherry: "вишня", lemon: "лимон", bell: "колокол", star: "звезда", diamond: "алмаз", seven: "семёрка" };
    lines.push(`барабаны: ${symbols.map((s) => slotNames[s] || s).join(" + ")} ${same ? "✓" : "✗"}`);
  } else if (round.game === "mines") {
    const deck = clientMinesDeck(stream, round.result.mines);
    const serverDeck = round.result.deck || [];
    const same = deck.every((v, i) => v === serverDeck[i]);
    lines.push(`мины: ${deck.filter(Boolean).map((v, i) => v ? i : null).filter((v) => v !== null).join(", ")} ${same ? "✓" : "✗"}`);
  }
  if (LADDER_GAMES.includes(round.game)) {
    const [safe, total] = S.data.config.games[round.game].levels[round.result.level].safe;
    const same = (round.result.traps || []).every((v, i) => v === (round.game === "road" ? stream[i] >= safe / total : Math.floor(stream[i] * total)));
    lines.push(`ловушки: ${same ? "совпали ✓" : "не совпали ✗"}`);
  }
  if (MODERN_GAMES.includes(round.game)) lines.push(verifyModern(round, stream));
  return lines.join("\n");
}
