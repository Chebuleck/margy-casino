import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createEnv, Client } from "../local/env.mjs";
import { INSTANT_TABLES, INSTANT_GAMES, ladderMultiplier, ladderTraps } from "../src/instant.js";
import { settleStuckRounds } from "../src/games-handlers.js";

const schemaPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "schema.sql");

async function setup() {
  const ctx = createEnv({ schemaPath });
  const alice = new Client(undefined, ctx.env);
  await alice.get("/api/mock/login?user=alice");
  await alice.post("/api/wallet/deposit", { amount: 1000, idem: "dep" });
  const chips = async () => (await alice.get("/api/state")).data.chips;
  const traps = (id) => JSON.parse(ctx.sqlite.prepare("SELECT state_json FROM rounds WHERE id = ?").get(id).state_json).traps;
  return { ...ctx, alice, chips, traps };
}

test("ladder steps never pay more than the stated return", () => {
  for (const game of ["road", "tower"]) {
    const { steps, levels, rtp } = INSTANT_TABLES[game];
    for (const [level, { safe }] of Object.entries(levels)) {
      for (let k = 1; k <= steps; k++) {
        const back = ladderMultiplier(game, level, k) * (safe[0] / safe[1]) ** k;
        assert.ok(back <= rtp + 1e-9 && back > rtp - 0.03, `${game} ${level} ${k}: ${back}`);
      }
    }
  }
  assert.deepEqual(ladderTraps("road", "mid", [0.79, 0.81]), [false, true]);
  assert.deepEqual(ladderTraps("tower", "mid", [0, 0.5, 0.99]), [0, 1, 2]);
});

test("scratch tickets show three alike exactly when they win", () => {
  const { prizes } = INSTANT_TABLES.scratch;
  assert.equal(prizes.reduce((sum, p) => sum + p[1], 0), 1000);
  for (let n = 0; n < 2000; n++) {
    const { multiplier, result } = INSTANT_GAMES.scratch.play(Array.from({ length: 18 }, Math.random));
    const count = {};
    for (const s of result.cells) count[s] = (count[s] || 0) + 1;
    const triples = Object.keys(count).filter((s) => count[s] >= 3);
    assert.equal(result.cells.length, 9);
    assert.ok(result.cells.every(Boolean));
    assert.deepEqual(triples, multiplier ? [result.symbol] : []);
  }
});

for (const game of ["road", "tower"]) {
  test(`${game}: traps stay hidden, a repeated step is refused, cash-out pays`, async () => {
    const { alice, chips, traps, sqlite, close } = await setup();
    let id;
    // retry until the first step is safe
    for (let i = 0; ; i++) {
      const res = await alice.post(`/api/games/${game}/start`, { bet: 10, level: "easy", idem: `${game}-${i}` });
      assert.equal(res.status, 200);
      assert.equal(res.data.round.state.traps, undefined);
      id = res.data.round.id;
      const trap = traps(id)[0];
      const tile = game === "tower" ? (trap + 1) % 4 : 0;
      const step = await alice.post(`/api/games/${game}/step`, { id, step: 0, tile });
      assert.equal(step.status, 200);
      if (step.data.round.status === "running") break;
      assert.equal(step.data.round.payout, 0);
    }
    assert.equal((await alice.post(`/api/games/${game}/step`, { id, step: 0, tile: 0 })).status, 409);
    const before = await chips();
    const out = await alice.post(`/api/games/${game}/cashout`, { id });
    assert.equal(out.status, 200);
    assert.equal(out.data.round.payout, Math.floor(10 * ladderMultiplier(game, "easy", 1)));
    assert.equal(await chips(), before + out.data.round.payout);
    assert.equal((await alice.post(`/api/games/${game}/cashout`, { id })).status, 409);
    close();
  });
}

test("stepping into the trap loses; an abandoned climb is cashed out", async () => {
  const { env, alice, chips, traps, sqlite, close } = await setup();
  const first = (await alice.post("/api/games/tower/start", { bet: 100, level: "hard", idem: "t1" })).data.round.id;
  const lost = await alice.post("/api/games/tower/step", { id: first, step: 0, tile: traps(first)[0] });
  assert.equal(lost.data.round.status, "settled");
  assert.equal(lost.data.round.payout, 0);

  const second = (await alice.post("/api/games/tower/start", { bet: 100, level: "hard", idem: "t2" })).data.round.id;
  await alice.post("/api/games/tower/step", { id: second, step: 0, tile: 1 - traps(second)[0] });
  const before = await chips();
  sqlite.prepare("UPDATE rounds SET created_at = created_at - 3600 WHERE id = ?").run(second);
  await settleStuckRounds(env);
  assert.equal(await chips(), before + Math.floor(100 * ladderMultiplier("tower", "hard", 1)));
  close();
});

test("a scratch ticket settles at once", async () => {
  const { alice, chips, close } = await setup();
  const before = await chips();
  const res = await alice.post("/api/games/scratch", { bet: 10, idem: "s1" });
  assert.equal(res.status, 200);
  assert.equal(await chips(), before - 10 + res.data.round.payout);
  close();
});
