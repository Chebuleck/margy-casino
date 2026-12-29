// One-shot games: one bet, one draw, settled at once. The tables are sent to
// the client in the state config, so odds and payouts have a single source.
export const INSTANT_TABLES = {
  // chance = rtp / multiplier
  upgrade: { rtp: 0.96, targets: [1.5, 2, 3, 5, 10, 20] },
  // [multiplier, weight out of 1000]
  cases: {
    wood: { name: "Деревянный", drops: [[0.2, 220], [0.5, 270], [1, 280], [1.5, 160], [2.5, 55], [6, 15]] },
    steel: { name: "Стальной", drops: [[0, 270], [0.3, 310], [1, 220], [2, 150], [5, 40], [12, 10]] },
    gold: { name: "Золотой", drops: [[0, 540], [0.5, 230], [2, 150], [4, 55], [10, 20], [20, 5]] },
  },
  // strikes independent blocks, payouts add up
  pickaxe: {
    strikes: 6,
    blocks: [
      { id: "dirt", name: "Земля", mult: 0, weight: 394 },
      { id: "stone", name: "Камень", mult: 0.05, weight: 300 },
      { id: "coal", name: "Уголь", mult: 0.2, weight: 170 },
      { id: "iron", name: "Железо", mult: 0.4, weight: 86 },
      { id: "gold", name: "Золото", mult: 1, weight: 38 },
      { id: "diamond", name: "Алмаз", mult: 3, weight: 12 },
    ],
  },
  plinko: { rows: 10, bins: [15, 4, 1.8, 1.2, 0.7, 0.5, 0.7, 1.2, 1.8, 4, 15] },
  wheel: { sectors: [5, 0, 1.1, 0, 1.5, 0, 1.1, 0, 2, 0, 1.1, 0, 1.5, 0, 1.1, 0, 2, 1.1, 1.5, 0] },
  suit: { color: 1.92, suit: 3.84 },
  duel: { side: 2, tieRefund: 0.5, tie: 12 },
  // ladder games: survive each step with chance safe[0] / safe[1], payout rtp / chance so far
  road: { rtp: 0.97, steps: 12, levels: { easy: { name: "Тихая улица", safe: [9, 10] }, mid: { name: "Проспект", safe: [4, 5] }, hard: { name: "Трасса", safe: [13, 20] } } },
  tower: { rtp: 0.97, steps: 8, levels: { easy: { name: "Легко", safe: [3, 4] }, mid: { name: "Средне", safe: [2, 3] }, hard: { name: "Сложно", safe: [1, 2] } } },
  // [multiplier, weight out of 1000, symbol]: match three of the symbol
  scratch: { prizes: [[0, 629, ""], [1, 200, "candy"], [2, 110, "bauble"], [5, 40, "gift"], [10, 18, "star"], [50, 3, "clover"]] },
};

export const LADDER_GAMES = ["road", "tower"];

export function ladderMultiplier(game, level, steps) {
  const { rtp, levels } = INSTANT_TABLES[game];
  const [safe, total] = levels[level].safe;
  return Math.floor((rtp * total ** steps * 100) / safe ** steps + 1e-7) / 100;
}

// One hidden outcome per step: road — is the car there; tower — which tile is the trap.
export function ladderTraps(game, level, floats) {
  const [safe, total] = INSTANT_TABLES[game].levels[level].safe;
  return floats.map((f) => (game === "road" ? f >= safe / total : Math.floor(f * total)));
}

function shuffled(items, floats) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(floats.shift() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Nine cells: three of the winning symbol, or no three alike.
function scratchCells(symbol, floats) {
  const others = INSTANT_TABLES.scratch.prizes.map((p) => p[2]).filter((s) => s && s !== symbol);
  const rest = shuffled(others.flatMap((s) => [s, s]), floats);
  const cells = symbol ? [symbol, symbol, symbol, ...rest.slice(0, 6)] : rest.slice(0, 9);
  return shuffled(cells, floats);
}

export const SUITS = ["♠", "♥", "♦", "♣"];
const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];

export function pickWeighted(float, weights) {
  let left = float * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) {
    left -= weights[i];
    if (left < 0) return i;
  }
  return weights.length - 1;
}

const card = (rankFloat, suitFloat) => {
  const value = Math.floor(rankFloat * 13);
  return { rank: RANKS[value], suit: SUITS[Math.floor(suitFloat * 4)], value };
};

// Each game: parse() validates the player's choice (null = invalid),
// draws = floats needed, play() returns the multiplier and the public result.
export const INSTANT_GAMES = {
  scratch: {
    draws: 18,
    parse: () => ({}),
    play([first, ...rest]) {
      const { prizes } = INSTANT_TABLES.scratch;
      const prize = pickWeighted(first, prizes.map((p) => p[1]));
      const [multiplier, , symbol] = prizes[prize];
      return { multiplier, result: { prize, symbol, cells: scratchCells(symbol, rest) } };
    },
  },
  upgrade: {
    draws: 1,
    parse: (body) => (INSTANT_TABLES.upgrade.targets.includes(body.target) ? { target: body.target } : null),
    play([f], { target }) {
      const chance = INSTANT_TABLES.upgrade.rtp / target;
      return { multiplier: f < chance ? target : 0, result: { target, chance, point: f } };
    },
  },
  cases: {
    draws: 1,
    parse: (body) => (Object.hasOwn(INSTANT_TABLES.cases, body.case) ? { case: body.case } : null),
    play([f], params) {
      const drops = INSTANT_TABLES.cases[params.case].drops;
      const index = pickWeighted(f, drops.map((d) => d[1]));
      return { multiplier: drops[index][0], result: { case: params.case, index } };
    },
  },
  pickaxe: {
    draws: INSTANT_TABLES.pickaxe.strikes,
    parse: () => ({}),
    play(floats) {
      const { blocks } = INSTANT_TABLES.pickaxe;
      const mined = floats.map((f) => pickWeighted(f, blocks.map((b) => b.weight)));
      // summed in hundredths to avoid float drift
      const total = mined.reduce((sum, i) => sum + Math.round(blocks[i].mult * 100), 0);
      return { multiplier: total / 100, result: { mined } };
    },
  },
  plinko: {
    draws: INSTANT_TABLES.plinko.rows,
    parse: () => ({}),
    play(floats) {
      const path = floats.map((f) => (f < 0.5 ? 0 : 1));
      const bin = path.reduce((a, b) => a + b, 0);
      return { multiplier: INSTANT_TABLES.plinko.bins[bin], result: { path, bin } };
    },
  },
  wheel: {
    draws: 1,
    parse: () => ({}),
    play([f]) {
      const { sectors } = INSTANT_TABLES.wheel;
      const index = Math.floor(f * sectors.length);
      return { multiplier: sectors[index], result: { index } };
    },
  },
  suit: {
    draws: 2,
    parse: (body) => (["red", "black", ...SUITS].includes(body.pick) ? { pick: body.pick } : null),
    play([r, s], { pick }) {
      const drawn = card(r, s);
      const red = drawn.suit === "♥" || drawn.suit === "♦";
      const isColor = pick === "red" || pick === "black";
      const hit = isColor ? red === (pick === "red") : drawn.suit === pick;
      return { multiplier: hit ? INSTANT_TABLES.suit[isColor ? "color" : "suit"] : 0, result: { pick, card: drawn } };
    },
  },
  duel: {
    draws: 4,
    parse: (body) => (["left", "right", "tie"].includes(body.pick) ? { pick: body.pick } : null),
    play([r1, s1, r2, s2], { pick }) {
      const left = card(r1, s1);
      const right = card(r2, s2);
      const winner = left.value === right.value ? "tie" : left.value > right.value ? "left" : "right";
      const t = INSTANT_TABLES.duel;
      let multiplier = 0;
      if (pick === winner) multiplier = pick === "tie" ? t.tie : t.side;
      else if (winner === "tie") multiplier = t.tieRefund;
      return { multiplier, result: { pick, winner, left, right } };
    },
  },
};
