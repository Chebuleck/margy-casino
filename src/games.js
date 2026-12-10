export const EDGE = 0.03;
export const CRASH_CAP = 1000;

export function round2(value) {
  return Math.round(value * 100) / 100;
}

export function crashPoint(f) {
  if (f >= 0.999999) return CRASH_CAP;
  const raw = (1 - EDGE) / (1 - f);
  const capped = Math.min(CRASH_CAP, Math.floor(raw * 100) / 100);
  return Math.max(1, capped);
}

export const CRASH_HALF_MS = 2200;

export function crashGrowth(multiplier) {
  return (CRASH_HALF_MS / 1000) * Math.log2(Math.max(1.01, multiplier));
}

export function crashDuration(point) {
  if (point <= 1) return 0;
  return Math.min(30, crashGrowth(point));
}

export function crashMultiplierAt(elapsedMs) {
  return round2(Math.pow(2, Math.max(0, elapsedMs) / CRASH_HALF_MS));
}

export function diceRoll(f) {
  return Math.floor(f * 10000) / 100;
}

export function diceChance(direction, target) {
  const t = Math.min(98, Math.max(2, Math.round(target)));
  if (direction === "over") return round2((99.99 - t) / 100);
  return round2(t / 100);
}

export function diceMultiplier(direction, target) {
  const chance = diceChance(direction, target);
  if (chance <= 0) return 0;
  return Math.max(1, Math.floor(((1 - EDGE) / chance) * 10000) / 10000);
}

export function diceWin(direction, target, roll) {
  return direction === "over" ? roll > target : roll < target;
}

export function minesDeck(floats, mines) {
  const cells = Array.from({ length: 25 }, (_, i) => i);
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(floats[i % floats.length] * (i + 1));
    const tmp = cells[i];
    cells[i] = cells[j];
    cells[j] = tmp;
  }
  const mineCells = new Set(cells.slice(0, mines));
  return Array.from({ length: 25 }, (_, i) => mineCells.has(i));
}

export function minesMultiplier(picks, mines) {
  if (picks <= 0) return 1;
  let probability = 1;
  for (let i = 0; i < picks; i++) {
    probability *= (25 - mines - i) / (25 - i);
  }
  return Math.max(1, round2((1 - EDGE) / probability));
}

export const SLOT_SYMBOLS = ["cherry", "lemon", "bell", "star", "diamond", "seven"];

const SLOT_WEIGHTS = [30, 24, 18, 12, 8, 4];
const SLOT_TOTAL = SLOT_WEIGHTS.reduce((a, b) => a + b, 0);

const PAY3 = { cherry: 5, lemon: 7, bell: 11, star: 17, diamond: 28, seven: 60 };
const PAY2 = { cherry: 1, lemon: 1, bell: 1, star: 2, diamond: 2, seven: 3 };

export function slotSymbol(float) {
  let pick = float * SLOT_TOTAL;
  for (let i = 0; i < SLOT_SYMBOLS.length; i++) {
    pick -= SLOT_WEIGHTS[i];
    if (pick < 0) return SLOT_SYMBOLS[i];
  }
  return SLOT_SYMBOLS[SLOT_SYMBOLS.length - 1];
}

export function slotsSpin(floats) {
  return [slotSymbol(floats[0]), slotSymbol(floats[1]), slotSymbol(floats[2])];
}

export function slotsPayout(symbols) {
  const [a, b, c] = symbols;
  if (a === b && b === c) return PAY3[a];
  if (a === b || a === c) return PAY2[a];
  if (b === c) return PAY2[b];
  return 0;
}

export const ROULETTE_RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

export function rouletteNumber(f) {
  return Math.min(36, Math.floor(f * 37));
}

export function rouletteReturn(bet, number) {
  const amount = Number(bet.amount) || 0;
  if (amount <= 0) return 0;
  switch (bet.type) {
    case "straight":
      return Number(bet.value) === number ? amount * 36 : 0;
    case "red":
      return ROULETTE_RED.has(number) ? amount * 2 : 0;
    case "black":
      return number !== 0 && !ROULETTE_RED.has(number) ? amount * 2 : 0;
    case "even":
      return number !== 0 && number % 2 === 0 ? amount * 2 : 0;
    case "odd":
      return number % 2 === 1 ? amount * 2 : 0;
    case "low":
      return number >= 1 && number <= 18 ? amount * 2 : 0;
    case "high":
      return number >= 19 && number <= 36 ? amount * 2 : 0;
    case "dozen":
      return number >= 1 && number <= 12 * Number(bet.value) && number > 12 * (Number(bet.value) - 1) ? amount * 3 : 0;
    case "column": {
      if (number === 0) return 0;
      const col = ((number - 1) % 3) + 1;
      return col === Number(bet.value) ? amount * 3 : 0;
    }
    default:
      return 0;
  }
}

export function rouletteTotalReturn(bets, number) {
  return bets.reduce((sum, bet) => sum + rouletteReturn(bet, number), 0);
}
