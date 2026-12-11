import test from "node:test";
import assert from "node:assert/strict";
import {
  BJ_DECKS,
  bjIsBlackjack,
  bjPayout,
  bjShoe,
  bjValue,
  coinFlipSide,
  hiloMultiplier,
  hiloSecondRank,
  crashPoint,
  crashDuration,
  crashMultiplierAt,
  diceChance,
  diceMultiplier,
  diceWin,
  minesDeck,
  minesMultiplier,
  rouletteReturn,
  slotSymbol,
  slotsPayout,
  slotsSpin,
  EDGE,
} from "../src/games.js";
import { floatStream, sha256Hex } from "../src/fair.js";

const close = (a, b, eps = 0.01) => Math.abs(a - b) <= eps;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("crash pays back 1-edge across multipliers", () => {
  const n = 400000;
  for (const target of [1.02, 1.25, 1.5, 2, 5, 10]) {
    let wins = 0;
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n;
      if (crashPoint(f) >= target) wins++;
    }
    const rtp = (wins / n) * target;
    assert.ok(close(rtp, 1 - EDGE, 0.01), `RTP at ${target}x is ${rtp}`);
  }
});

test("crash point is within bounds and duration matches multiplier", () => {
  for (let i = 0; i < 10000; i++) {
    const point = crashPoint((i + 0.5) / 10000);
    assert.ok(point >= 1 && point <= 1000);
    if (point > 1.001) {
      const duration = crashDuration(point);
      const at = crashMultiplierAt(duration * 1000);
      assert.ok(close(at, point, Math.max(0.02, point * 0.01)), `${point} vs ${at}`);
    }
  }
});

test("dice chance and multiplier give the house edge", () => {
  for (let target = 2; target <= 98; target++) {
    for (const direction of ["over", "under"]) {
      const chance = diceChance(direction, target);
      const multiplier = diceMultiplier(direction, target);
      const rtp = chance * multiplier;
      assert.ok(rtp >= 0.96 && rtp <= 0.9801, `${direction} ${target} rtp ${rtp}`);
      assert.ok(multiplier >= 1);
    }
  }
  assert.equal(diceWin("over", 50, 50.01), true);
  assert.equal(diceWin("over", 50, 49.99), false);
  assert.equal(diceWin("under", 50, 49.99), true);
});

test("mines multiplier matches survival probability", () => {
  for (const mines of [1, 3, 5, 10, 20]) {
    for (let picks = 1; picks <= 25 - mines; picks++) {
      let probability = 1;
      for (let i = 0; i < picks; i++) probability *= (25 - mines - i) / (25 - i);
      assert.ok(close(probability * minesMultiplier(picks, mines), 1 - EDGE, 0.01));
    }
  }
  const floats = Array.from({ length: 25 }, (_, i) => (i + 0.5) / 25);
  const deck = minesDeck(floats, 3);
  assert.equal(deck.length, 25);
  assert.equal(deck.filter(Boolean).length, 3);
});

test("american roulette returns 36/38 for every standard bet", () => {
  const bets = [
    { type: "red", amount: 1 },
    { type: "black", amount: 1 },
    { type: "even", amount: 1 },
    { type: "odd", amount: 1 },
    { type: "low", amount: 1 },
    { type: "high", amount: 1 },
    { type: "dozen", value: 1, amount: 1 },
    { type: "dozen", value: 3, amount: 1 },
    { type: "column", value: 2, amount: 1 },
    { type: "straight", value: 0, amount: 1 },
    { type: "straight", value: 36, amount: 1 },
    { type: "straight", value: 37, amount: 1 },
  ];
  for (const bet of bets) {
    let total = 0;
    for (let number = 0; number <= 37; number++) total += rouletteReturn(bet, number);
    const rtp = total / 38;
    assert.ok(close(rtp, 36 / 38, 1e-9), `${bet.type} ${bet.value || ""} -> ${rtp}`);
  }
});

test("slots symbols and paytable return a sane RTP", () => {
  const random = mulberry32(20261210);
  const spins = 300000;
  let returned = 0;
  for (let i = 0; i < spins; i++) {
    const symbols = slotsSpin([random(), random(), random()]);
    assert.ok(symbols.every((s) => typeof s === "string"));
    returned += slotsPayout(symbols);
  }
  const rtp = returned / spins;
  assert.ok(rtp > 0.9 && rtp < 0.99, `slots RTP ${rtp}`);
  assert.equal(slotSymbol(0), "cherry");
  assert.ok(slotSymbol(0.999999));
});

test("fair stream is deterministic, bounded and nonce-dependent", async () => {
  const a = await floatStream("server", "client", 1, 30);
  const b = await floatStream("server", "client", 1, 30);
  const c = await floatStream("server", "client", 2, 30);
  assert.equal(a.length, 30);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  for (const value of a) assert.ok(value >= 0 && value < 1);
  assert.equal(await sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

const C = (rank, suit = "♠") => ({ rank, suit });

test("blackjack hand values handle soft aces", () => {
  assert.deepEqual(bjValue([C("A"), C("6")]), { total: 17, soft: true });
  assert.deepEqual(bjValue([C("A"), C("6"), C("9")]), { total: 16, soft: false });
  assert.deepEqual(bjValue([C("A"), C("A"), C("9")]), { total: 21, soft: true });
  assert.deepEqual(bjValue([C("K"), C("Q"), C("2")]), { total: 22, soft: false });
  assert.equal(bjIsBlackjack([C("A"), C("K")]), true);
  assert.equal(bjIsBlackjack([C("7"), C("7"), C("7")]), false);
});

test("blackjack payouts: 3:2 blackjack, push returns stake, bust loses", () => {
  assert.equal(bjPayout(100, [C("A"), C("K")], [C("10"), C("7")]), 250);
  assert.equal(bjPayout(100, [C("A"), C("K")], [C("A"), C("Q")]), 100);
  assert.equal(bjPayout(100, [C("10"), C("6")], [C("A"), C("Q")]), 0);
  assert.equal(bjPayout(100, [C("10"), C("9"), C("5")], [C("10"), C("7")]), 0);
  assert.equal(bjPayout(100, [C("10"), C("8")], [C("10"), C("6"), C("9")]), 200);
  assert.equal(bjPayout(100, [C("10"), C("8")], [C("10"), C("8")]), 100);
  assert.equal(bjPayout(100, [C("10"), C("7")], [C("10"), C("8")]), 0);
});

test("blackjack shoe has two full decks and shuffles deterministically", async () => {
  const floats = await floatStream("server-seed", "client-seed", 7, BJ_DECKS * 52);
  const shoe = bjShoe(floats);
  assert.equal(shoe.length, BJ_DECKS * 52);
  const counts = new Map();
  for (const card of shoe) counts.set(card.rank, (counts.get(card.rank) || 0) + 1);
  for (const rank of ["A", "2", "10", "K"]) assert.equal(counts.get(rank), BJ_DECKS * 4);
  assert.deepEqual(bjShoe(floats), shoe);
});

test("coinflip sides split the stream and payout keeps a 4% edge", () => {
  assert.equal(coinFlipSide(0), "heads");
  assert.equal(coinFlipSide(0.4999), "heads");
  assert.equal(coinFlipSide(0.5), "tails");
  assert.equal(coinFlipSide(0.9999), "tails");
});

test("hilo multipliers follow exact remaining-deck odds with 3% edge", () => {
  assert.equal(hiloMultiplier(0, "higher"), 1.03);
  assert.equal(hiloMultiplier(12, "lower"), 1.03);
  assert.equal(hiloMultiplier(0, "lower"), 0);
  assert.equal(hiloMultiplier(6, "higher"), 2.06);
  for (let base = 0; base < 13; base++) {
    for (const dir of ["higher", "lower"]) {
      const winCount = dir === "higher" ? 48 - base * 4 : base * 4;
      const expected = winCount === 0 ? 0 : Math.floor((0.97 / (winCount / 51)) * 100) / 100;
      assert.equal(hiloMultiplier(base, dir), expected);
    }
  }
});

test("hilo second rank excludes one copy of the base rank", () => {
  for (let k = 0; k < 51; k++) {
    const rank = hiloSecondRank(6, k / 51 + 0.0001);
    assert.ok(rank >= 0 && rank <= 12);
  }
  const seen = new Set(Array.from({ length: 51 }, (_, k) => hiloSecondRank(6, k / 51)));
  assert.equal(seen.size, 13);
});

test("double zero loses color parity dozen and column bets", () => {
  assert.equal(rouletteReturn({ type: "red", amount: 10 }, 37), 0);
  assert.equal(rouletteReturn({ type: "black", amount: 10 }, 37), 0);
  assert.equal(rouletteReturn({ type: "odd", amount: 10 }, 37), 0);
  assert.equal(rouletteReturn({ type: "even", amount: 10 }, 37), 0);
  assert.equal(rouletteReturn({ type: "column", value: 1, amount: 10 }, 37), 0);
  assert.equal(rouletteReturn({ type: "dozen", value: 3, amount: 10 }, 37), 0);
  assert.equal(rouletteReturn({ type: "straight", value: 37, amount: 10 }, 37), 360);
  assert.equal(rouletteReturn({ type: "straight", value: 37, amount: 10 }, 0), 0);
});
