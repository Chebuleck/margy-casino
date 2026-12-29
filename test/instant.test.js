import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createEnv, Client } from "../local/env.mjs";
import { INSTANT_GAMES, INSTANT_TABLES as T } from "../src/instant.js";

const schemaPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "schema.sql");
const weighted = (rows) => rows.reduce((a, [m, w]) => a + m * w, 0) / rows.reduce((a, [, w]) => a + w, 0);
const inRange = (rtp, label) => assert.ok(rtp > 0.92 && rtp < 0.97, `${label}: ${rtp}`);

test("one-shot games keep a house edge of 3-8%", () => {
  for (const m of T.upgrade.targets) inRange((T.upgrade.rtp / m) * m, "upgrade");
  for (const [id, c] of Object.entries(T.cases)) inRange(weighted(c.drops), id);
  inRange(T.pickaxe.strikes * weighted(T.pickaxe.blocks.map((b) => [b.mult, b.weight])), "pickaxe");
  const ways = [1, 10, 45, 120, 210, 252, 210, 120, 45, 10, 1];
  inRange(weighted(T.plinko.bins.map((m, i) => [m, ways[i]])), "plinko");
  inRange(weighted(T.wheel.sectors.map((m) => [m, 1])), "wheel");
  inRange(T.suit.color / 2, "color");
  inRange(T.suit.suit / 4, "suit");
  inRange((6 * T.duel.side + T.duel.tieRefund) / 13, "duel side");
  inRange(T.duel.tie / 13, "duel tie");
});

test("edge draws stay inside the tables", () => {
  for (const f of [0, 0.999999999]) {
    for (const [name, game] of Object.entries(INSTANT_GAMES)) {
      const params = game.parse({ target: 2, case: "gold", pick: name === "suit" ? "red" : "tie" });
      const { multiplier } = game.play(Array(game.draws).fill(f), params);
      assert.ok(Number.isFinite(multiplier) && multiplier >= 0 && multiplier <= (name === "scratch" ? 50 : 20), `${name}: ${multiplier}`);
    }
  }
});

test("one-shot games settle through the API and reject bad choices", async () => {
  const ctx = createEnv({ schemaPath });
  const player = new Client(undefined, ctx.env);
  await player.get("/api/mock/login?user=modern");
  let chips = (await player.post("/api/wallet/deposit", { amount: 1000, idem: "m-dep" })).data.chips;
  const bodies = { upgrade: { target: 2 }, cases: { case: "steel" }, pickaxe: {}, plinko: {}, wheel: {}, suit: { pick: "♥" }, duel: { pick: "left" } };
  for (const [game, body] of Object.entries(bodies)) {
    const request = { bet: 10, idem: "m-" + game, ...body };
    const res = await player.post("/api/games/" + game, request);
    assert.equal(res.status, 200, game + JSON.stringify(res.data));
    assert.equal(res.data.round.status, "settled");
    assert.equal(res.data.round.payout, Math.floor(10 * res.data.round.result.multiplier));
    assert.equal(res.data.chips, chips - 10 + res.data.round.payout);
    chips = res.data.chips;
    const replay = await player.post("/api/games/" + game, request);
    assert.equal(replay.data.chips, chips, game + " replay");
  }
  for (const [game, body] of [["upgrade", { target: 1000 }], ["cases", { case: "__proto__" }], ["suit", { pick: "x" }], ["duel", {}]]) {
    const res = await player.post("/api/games/" + game, { bet: 10, idem: "bad-" + game, ...body });
    assert.equal(res.status, 400, game);
  }
  assert.equal((await player.get("/api/state")).data.chips, chips);
  ctx.close();
});
