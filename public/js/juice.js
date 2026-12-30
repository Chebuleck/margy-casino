// juice.js — win moment, card-to-game transition and Clover's reactions.

const juice = { pending: null, from: null, card: null, losses: 0, timer: 0 };

const CLOVER_SAYS = {
  big: ["Вот это да!", "Ничего себе!", "Крупный куш!"],
  win: ["Есть!", "Красиво!", "Так держать!"],
  lose: ["Эх, мимо", "Бывает", "Не повезло"],
};

const pickOne = (list) => list[Math.floor(Math.random() * list.length)];

// The server answer and the on-screen reveal happen at different times, so the
// round waits here until its result banner shows up.
function juiceRound(round) {
  juice.pending = { payout: Number(round.payout || 0), bet: Number(round.bet || 0) };
  queueMicrotask(juiceReveal);
}

function juiceReveal() {
  const banner = [...document.querySelectorAll("#game-body .result-banner")].find((b) => !b.dataset.seen);
  if (!banner) return;
  banner.dataset.seen = "1";
  const round = juice.pending;
  juice.pending = null;
  if (!round || round.payout === round.bet) return;
  if (round.payout < round.bet) {
    // Not after every loss: a mascot that keeps commenting gets old fast.
    if (++juice.losses % 3 === 1) cloverSay("sad", pickOne(CLOVER_SAYS.lose));
    return;
  }
  const big = round.payout >= round.bet * 5;
  cloverSay(big ? "smug" : "happy", pickOne(CLOVER_SAYS[big ? "big" : "win"]));
  flyChips(banner, big ? 24 : 10);
}

function flyChips(from, count) {
  const target = document.querySelector("#game .game-balance");
  if (!target || !target.animate || reduceMotion()) return;
  const a = from.getBoundingClientRect(), b = target.getBoundingClientRect();
  const x = a.left + a.width / 2, y = Math.min(a.top + 30, innerHeight - 40);
  const dx = b.left + b.width / 2 - x, dy = b.top + b.height / 2 - y;
  for (let i = 0; i < count; i++) {
    const chip = document.createElement("i");
    chip.className = "fly-chip";
    chip.setAttribute("aria-hidden", "true");
    chip.style.left = `${x - 11}px`;
    chip.style.top = `${y - 11}px`;
    document.body.append(chip);
    const sx = (Math.random() - 0.5) * 180, sy = (Math.random() - 0.3) * 90;
    chip.animate([
      { transform: "translate(0,0) scale(.4)", opacity: 0 },
      { transform: `translate(${sx}px,${sy}px) scale(1.15)`, opacity: 1, offset: 0.3 },
      { transform: `translate(${dx}px,${dy}px) scale(.6)`, opacity: 0.9 },
    ], { duration: 800 + Math.random() * 250, delay: i * 28, easing: "cubic-bezier(.45,0,.3,1)", fill: "both" })
      .onfinish = () => {
        chip.remove();
        target.animate([{ transform: "scale(1)" }, { transform: "scale(1.14)" }, { transform: "scale(1)" }], { duration: 180 });
      };
  }
}

function cloverSay(mood, text) {
  const game = document.querySelector("#game");
  if (!game || game.hidden) return;
  cloverHush();
  const box = document.createElement("div");
  box.className = "clover-say";
  box.setAttribute("aria-hidden", "true");
  box.innerHTML = `<span>${text}</span>${mascot(mood)}`;
  const dock = game.querySelector(".game-dock");
  if (dock) box.style.bottom = `${innerHeight - dock.getBoundingClientRect().top - 6}px`;
  game.append(box);
  // Without its styles the mascot would fill the screen, so better show nothing.
  if (getComputedStyle(box).position !== "absolute") return box.remove();
  juice.timer = setTimeout(cloverHush, 2400);
}

function cloverHush() {
  clearTimeout(juice.timer);
  document.querySelector(".clover-say")?.remove();
}

// The clip that shrinks the game screen down to the card it came from.
function cardClip(card, screen) {
  const c = card.getBoundingClientRect(), s = screen.getBoundingClientRect();
  if (!c.width || c.bottom < 0 || c.top > innerHeight) return null;
  return `inset(${c.top - s.top}px ${s.right - c.right}px ${s.bottom - c.bottom}px ${c.left - s.left}px round 20px)`;
}

function juiceOpen() {
  juice.pending = null;
  cloverHush();
  const screen = document.querySelector("#game");
  const card = juice.from;
  juice.from = null;
  juice.card = card;
  screen.classList.remove("from-card");
  if (!card || !screen.animate || reduceMotion()) return;
  const clip = cardClip(card, screen);
  if (!clip) return;
  screen.classList.add("from-card");
  screen.animate([{ clipPath: clip, opacity: 0.6 }, { clipPath: "inset(0px 0px 0px 0px round 0px)", opacity: 1 }],
    { duration: 300, easing: "cubic-bezier(.2,.8,.2,1)" });
}

// Called while the screen is still visible. A blank copy shrinks back to the
// card, so the game itself closes at once.
function juiceClose() {
  juice.pending = null;
  cloverHush();
  const screen = document.querySelector("#game");
  const card = juice.card;
  juice.card = null;
  if (!card?.isConnected || !screen.animate || reduceMotion()) return;
  const ghost = document.createElement("div");
  ghost.className = "game-ghost";
  ghost.setAttribute("aria-hidden", "true");
  document.body.append(ghost);
  requestAnimationFrame(() => {
    const clip = cardClip(card, ghost);
    if (!clip) return ghost.remove();
    ghost.animate([{ clipPath: "inset(0px 0px 0px 0px round 0px)", opacity: 1 }, { clipPath: clip, opacity: 0 }],
      { duration: 260, easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" }).onfinish = () => ghost.remove();
  });
}

document.addEventListener("click", (event) => {
  juice.from = event.target.closest?.(".game-card, .quick-item, #resume-game") || null;
}, true);

new MutationObserver(juiceReveal).observe(document.querySelector("#game-body"), { childList: true, subtree: true });
