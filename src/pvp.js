const SUITS = ["s", "h", "d", "c"];
const RANKS = [6, 7, 8, 9, 10, 11, 12, 13, 14];

export function parseCard(id) {
  const m = /^(\d+)([shdc])$/.exec(String(id));
  if (!m) throw new Error("Неверная карта");
  return { rank: Number(m[1]), suit: m[2] };
}

export function beats(defId, atkId, trumpSuit) {
  const d = parseCard(defId), a = parseCard(atkId);
  if (d.suit === a.suit) return d.rank > a.rank;
  return d.suit === trumpSuit;
}

export function buildDeck(rng) {
  const rand = typeof rng === "function" ? rng : Math.random;
  const deck = [];
  for (const rank of RANKS) for (const suit of SUITS) deck.push(`${rank}${suit}`);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.max(0, Math.min(i, Math.floor(rand() * (i + 1)) || 0));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function sameId(a, b) { return String(a) === String(b); }

function playersOf(state) {
  if (state.creatorId !== undefined && state.joinerId !== undefined) return [state.creatorId, state.joinerId];
  return Object.keys(state.hands || {});
}

function otherOf(state, userId) {
  return playersOf(state).find((id) => !sameId(id, userId));
}

function handOf(state, userId) {
  return (state.hands && (state.hands[userId] || state.hands[String(userId)])) || [];
}

function allBeaten(state) {
  return state.table.length > 0 && state.table.every((p) => p.def !== null);
}

function tableRanks(state) {
  const ranks = new Set();
  for (const pair of state.table) {
    ranks.add(parseCard(pair.atk).rank);
    if (pair.def !== null && pair.def !== undefined) ranks.add(parseCard(pair.def).rank);
  }
  return ranks;
}

function refill(state, userId) {
  const hand = handOf(state, userId);
  while (hand.length < 6 && state.deck.length > 0) hand.push(state.deck.pop());
}

function lowestCard(cards, trumpSuit) {
  return [...cards].sort((a, b) => {
    const pa = parseCard(a), pb = parseCard(b);
    const ta = pa.suit === trumpSuit ? 1 : 0, tb = pb.suit === trumpSuit ? 1 : 0;
    return ta - tb || pa.rank - pb.rank;
  })[0];
}

export function createDurakGame({ creatorId, joinerId, rng } = {}) {
  const deck = buildDeck(rng);
  const trumpCard = deck[0];
  const trumpSuit = parseCard(trumpCard).suit;
  const hands = { [creatorId]: [], [joinerId]: [] };
  for (let i = 0; i < 6; i++) {
    hands[creatorId].push(deck.pop());
    hands[joinerId].push(deck.pop());
  }
  let attacker = creatorId, best = Infinity;
  for (const id of [creatorId, joinerId]) {
    for (const card of hands[id]) {
      const p = parseCard(card);
      if (p.suit === trumpSuit && p.rank < best) { best = p.rank; attacker = id; }
    }
  }
  const state = {
    type: "durak",
    creatorId,
    joinerId,
    deck,
    trumpSuit,
    trumpCard,
    hands,
    table: [],
    attacker,
    turn: attacker,
    phase: "attack",
    deadline: 0,
    finished: false,
    winnerId: "",
    lastAction: "",
  };
  return state;
}

export function durakLegalMoves(state, userId) {
  const empty = { playable: [], canBita: false, canTake: false };
  if (!state || state.finished || !sameId(state.turn, userId)) return empty;
  const hand = handOf(state, userId);
  if (state.phase === "attack") {
    if (!sameId(userId, state.attacker)) return empty;
    let playable;
    if (state.table.length === 0) {
      playable = [...hand];
    } else if (!allBeaten(state)) {
      return empty;
    } else {
      const defender = otherOf(state, state.attacker);
      const fits = state.table.length + 1 <= 6 && state.table.length + 1 <= handOf(state, defender).length;
      const ranks = tableRanks(state);
      playable = fits ? hand.filter((c) => ranks.has(parseCard(c).rank)) : [];
    }
    return { playable, canBita: state.table.length > 0 && allBeaten(state), canTake: false };
  }
  if (state.phase === "defend") {
    const defender = otherOf(state, state.attacker);
    if (!sameId(userId, defender)) return empty;
    const unbeaten = state.table.filter((p) => p.def === null).map((p) => p.atk);
    return {
      playable: hand.filter((c) => unbeaten.some((atk) => beats(c, atk, state.trumpSuit))),
      canBita: false,
      canTake: true,
    };
  }
  return empty;
}

export function durakPlay(state, userId, cardId) {
  if (!state || state.finished) throw new Error("Игра уже окончена");
  if (!sameId(state.turn, userId)) throw new Error("Не ваш ход");
  const hand = handOf(state, userId);
  const idx = hand.indexOf(cardId);
  if (idx < 0) throw new Error("Карты нет на руке");
  if (state.phase === "attack") {
    if (!sameId(userId, state.attacker)) throw new Error("Не ваш ход");
    const defender = otherOf(state, state.attacker);
    if (state.table.length > 0) {
      if (!allBeaten(state)) throw new Error("Карты ещё не отбиты");
      if (state.table.length + 1 > 6 || state.table.length + 1 > handOf(state, defender).length) {
        throw new Error("Нельзя подкидывать больше карт");
      }
      if (!tableRanks(state).has(parseCard(cardId).rank)) throw new Error("Ранг карты не совпадает");
    }
    hand.splice(idx, 1);
    state.table.push({ atk: cardId, def: null });
    state.phase = "defend";
    state.turn = defender;
  } else if (state.phase === "defend") {
    const defender = otherOf(state, state.attacker);
    if (!sameId(userId, defender)) throw new Error("Не ваш ход");
    const pair = state.table.find((p) => p.def === null && beats(cardId, p.atk, state.trumpSuit));
    if (!pair) throw new Error("Картой нельзя отбиться");
    hand.splice(idx, 1);
    pair.def = cardId;
    state.phase = "attack";
    state.turn = state.attacker;
  } else {
    throw new Error("Неверная фаза игры");
  }
  state.lastAction = `Ход: ${cardId}`;
  if (!(state.deck && state.deck.length)) {
    const ids = playersOf(state);
    if (ids.length > 0 && ids.every((id) => handOf(state, id).length === 0)) checkEnd(state);
  }
  return state;
}

export function durakBita(state, userId) {
  if (!state || state.finished) throw new Error("Игра уже окончена");
  if (state.phase !== "attack") throw new Error("Сейчас нельзя бить");
  if (!sameId(state.turn, userId) || !sameId(userId, state.attacker)) throw new Error("Не ваш ход");
  if (state.table.length === 0) throw new Error("Стол пуст");
  if (!allBeaten(state)) throw new Error("Карты ещё не отбиты");
  const defender = otherOf(state, state.attacker);
  state.table = [];
  refill(state, state.attacker);
  refill(state, defender);
  state.attacker = defender;
  state.turn = defender;
  state.phase = "attack";
  state.lastAction = "Бита";
  checkEnd(state);
  return state;
}

export function durakTake(state, userId) {
  if (!state || state.finished) throw new Error("Игра уже окончена");
  if (state.phase !== "defend") throw new Error("Сейчас нельзя брать карты");
  const defender = otherOf(state, state.attacker);
  if (!sameId(state.turn, userId) || !sameId(userId, defender)) throw new Error("Не ваш ход");
  const hand = handOf(state, defender);
  for (const pair of state.table) {
    hand.push(pair.atk);
    if (pair.def !== null && pair.def !== undefined) hand.push(pair.def);
  }
  state.table = [];
  refill(state, state.attacker);
  state.phase = "attack";
  state.turn = state.attacker;
  state.lastAction = "Взял карты";
  checkEnd(state);
  return state;
}

export function checkEnd(state) {
  if (!state || state.finished) return;
  if (!state.deck || state.deck.length > 0) return;
  const empty = playersOf(state).filter((id) => handOf(state, id).length === 0);
  if (empty.length === 0) return;
  state.finished = true;
  state.winnerId = empty.length > 1 ? "draw" : empty[0];
}

export function durakTimeout(state) {
  if (!state || state.finished) return "Игра окончена";
  const userId = state.turn;
  if (state.phase === "defend") {
    durakTake(state, userId);
    return state.lastAction;
  }
  if (state.phase === "attack") {
    if (state.table.length === 0) {
      let hand = handOf(state, userId);
      if (hand.length === 0) {
        checkEnd(state);
        if (state.finished) return "Игра окончена";
        refill(state, userId);
        hand = handOf(state, userId);
        if (hand.length === 0) return "Нет карт";
      }
      durakPlay(state, userId, lowestCard(hand, state.trumpSuit));
      return state.lastAction;
    }
    if (allBeaten(state)) {
      durakBita(state, userId);
      return state.lastAction;
    }
    const defender = otherOf(state, state.attacker);
    const ranks = tableRanks(state);
    const fits = state.table.length + 1 <= 6 && state.table.length + 1 <= handOf(state, defender).length;
    const candidates = fits ? handOf(state, userId).filter((c) => ranks.has(parseCard(c).rank)) : [];
    if (candidates.length > 0) {
      try {
        durakPlay(state, userId, lowestCard(candidates, state.trumpSuit));
        return state.lastAction;
      } catch {
        return "Пропущен ход";
      }
    }
    state.lastAction = "Пропущен ход";
    return state.lastAction;
  }
  return "";
}

export function playDiceDuel(creatorId, joinerId, nextFloat) {
  const next = typeof nextFloat === "function" ? nextFloat : Math.random;
  const roll = () => Math.round(next() * 10000) / 100;
  const pairs = [];
  for (let i = 0; i < 20; i++) {
    const creator = roll(), joiner = roll();
    pairs.push({ creator, joiner });
    if (creator > joiner) return { pairs, winnerId: creatorId };
    if (joiner > creator) return { pairs, winnerId: joinerId };
  }
  return { pairs, winnerId: "draw" };
}

export function playWar(creatorId, joinerId, rngA, rngB) {
  const deckA = buildDeck(rngA), deckB = buildDeck(rngB);
  let creatorCard = "", joinerCard = "", pairs = 0;
  while (deckA.length > 0 && deckB.length > 0) {
    creatorCard = deckA.pop();
    joinerCard = deckB.pop();
    pairs++;
    const ra = parseCard(creatorCard).rank, rb = parseCard(joinerCard).rank;
    if (ra > rb) return { winnerId: creatorId, creatorCard, joinerCard, pairs };
    if (rb > ra) return { winnerId: joinerId, creatorCard, joinerCard, pairs };
  }
  return { winnerId: "draw", creatorCard, joinerCard, pairs };
}

export function resolveCoinflip(float) {
  return float < 0.5 ? "heads" : "tails";
}
