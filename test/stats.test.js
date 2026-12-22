import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createEnv, Client } from "../local/env.mjs";

const schemaPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "schema.sql");

test("weekly stats add up own settled rounds and keep demo apart", async () => {
  const ctx = createEnv({ schemaPath });
  const player = new Client(undefined, ctx.env);
  const other = new Client(undefined, ctx.env);
  await player.get("/api/mock/login?user=stats");
  await other.get("/api/mock/login?user=stats2");
  await player.post("/api/wallet/deposit", { amount: 100, idem: "st-dep" });
  await other.post("/api/wallet/deposit", { amount: 100, idem: "st-dep2" });
  let payout = 0;
  for (const [i, game] of ["wheel", "wheel", "plinko"].entries()) {
    payout += (await player.post("/api/games/" + game, { bet: 10, idem: "st-" + i })).data.round.payout;
  }
  await other.post("/api/games/wheel", { bet: 10, idem: "st-other" });

  const { data } = await player.get("/api/stats");
  assert.deepEqual(data.total, { rounds: 3, bet: 30, payout });
  assert.equal(data.games.find((g) => g.game === "wheel").rounds, 2);
  assert.equal(data.demo, false);

  await player.post("/api/demo/toggle", { demo: true });
  const demo = (await player.get("/api/stats")).data;
  assert.equal(demo.demo, true);
  assert.equal(demo.total.rounds, 0);
  ctx.close();
});
