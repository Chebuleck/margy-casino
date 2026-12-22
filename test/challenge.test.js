import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Chess } from "chess.js";
import { createEnv, Client } from "../local/env.mjs";
import { CHESS_PRIZE, serverMove } from "../src/challenge.js";

const schemaPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "schema.sql");
// Fool's mate, mirrored so the player (white) wins: the fake engine walks into it.
const BOT = ["f7f6", "g7g5"];
const WIN = ["e2e4", "d2d4", "d1h5"];
const engine = () => {
  let i = 0;
  return async () => ({ json: async () => ({ move: BOT[i++] }) });
};

async function setup(extra = {}) {
  const ctx = createEnv({ schemaPath, overrides: { ADMIN_UIDS: "mock:boss" } });
  Object.assign(ctx.env, extra);
  const player = new Client(undefined, ctx.env);
  await player.get("/api/mock/login?user=chess");
  return { ctx, player };
}

async function winHard(ctx, player) {
  ctx.env.CHESS_FETCH = engine();
  const { data } = await player.post("/api/chess/new", { level: "hard" });
  let last;
  for (const move of WIN) last = await player.post("/api/chess/move", { id: data.game.id, move });
  return last.data;
}

test("the phone plays the bot on easy only", async () => {
  const { ctx, player } = await setup();
  const id = (await player.post("/api/chess/new", { level: "easy" })).data.game.id;
  assert.equal((await player.post("/api/chess/bot", { id, move: "e7e5" })).status, 400);
  const mine = (await player.post("/api/chess/move", { id, move: "e2e4" })).data;
  assert.deepEqual(mine.game.legal, []);
  assert.equal((await player.post("/api/chess/move", { id, move: "d2d4" })).status, 400);
  const bot = (await player.post("/api/chess/bot", { id, move: "e7e5" })).data;
  assert.deepEqual(bot.game.moves, ["e2e4", "e7e5"]);
  for (const level of ["medium", "hard"]) {
    const other = (await player.post("/api/chess/new", { level })).data.game.id;
    assert.equal((await player.post("/api/chess/bot", { id: other, move: "e7e5" })).status, 400, level);
  }
  ctx.close();
});

test("medium asks the engine for a shallow move and sometimes plays a careless one", async () => {
  const asked = [];
  const env = { CHESS_FETCH: async (url, init) => { asked.push(JSON.parse(init.body).depth); return { json: async () => ({ move: "e2e4" }) }; } };
  assert.equal(await serverMove(env, "medium", new Chess(), () => 0.9), "e2e4");
  assert.deepEqual(asked, [2]);
  assert.notEqual(await serverMove(env, "medium", new Chess(), () => 0), "e2e4");
  assert.equal(asked.length, 1);
});

test("a medium win gives the badge and no prize", async () => {
  const { ctx, player } = await setup({ CHESS_FETCH: engine() });
  // keep the careless moves out, so the scripted engine decides every reply
  const random = Math.random;
  Math.random = () => 0.9;
  try {
    const id = (await player.post("/api/chess/new", { level: "medium" })).data.game.id;
    let last;
    for (const move of WIN) last = (await player.post("/api/chess/move", { id, move })).data;
    assert.equal(last.game.status, "win");
    assert.equal(last.badge, true);
    assert.equal(last.prizeStatus, "");
  } finally {
    Math.random = random;
    ctx.close();
  }
});

test("server rejects illegal moves and keeps the game on engine failure", async () => {
  const { ctx, player } = await setup({ CHESS_FETCH: async () => { throw new Error("down"); } });
  const { data } = await player.post("/api/chess/new", { level: "hard" });
  assert.equal((await player.post("/api/chess/move", { id: data.game.id, move: "e2e5" })).status, 400);
  assert.equal((await player.post("/api/chess/move", { id: data.game.id, move: "e2e4" })).status, 503);
  assert.deepEqual((await player.get("/api/chess")).data.game.moves, []);
  ctx.close();
});

test("hard win files one prize; admin approval pays bonus chips exactly once", async () => {
  const { ctx, player } = await setup();
  const won = await winHard(ctx, player);
  assert.equal(won.game.status, "win");
  assert.equal(won.badge, true);
  assert.equal(won.prizeStatus, "pending");
  const before = (await player.get("/api/state")).data.bonusChips;

  assert.equal((await player.get("/api/admin/chess")).status, 403);
  const boss = new Client(undefined, ctx.env);
  await boss.get("/api/mock/login?user=boss");
  const [request] = (await boss.get("/api/admin/chess")).data.requests;
  assert.equal(request.status, "pending");
  assert.equal((await boss.post("/api/admin/chess", { userId: request.userId, approve: true })).status, 200);
  assert.equal((await boss.post("/api/admin/chess", { userId: request.userId, approve: true })).status, 409);
  assert.equal((await player.get("/api/state")).data.bonusChips, before + CHESS_PRIZE);

  const again = await winHard(ctx, player);
  assert.equal(again.prizeStatus, "paid");
  assert.equal((await player.get("/api/state")).data.bonusChips, before + CHESS_PRIZE);
  ctx.close();
});

test("resigning counts as a loss", async () => {
  const { ctx, player } = await setup();
  await player.post("/api/chess/new", { level: "easy" });
  const resigned = (await player.post("/api/chess/resign", {})).data;
  assert.equal(resigned.game.status, "loss");
  assert.equal(resigned.prizeStatus, "");
  ctx.close();
});
