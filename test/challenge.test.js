import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Chess } from "chess.js";
import { createEnv, Client } from "../local/env.mjs";
import { CHESS_PRIZE } from "../src/challenge.js";

const schemaPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "schema.sql");
// Fool's mate, mirrored so the player (white) wins: the "phone" walks into it.
const BOT = ["f7f6", "g7g5"];
const WIN = ["e2e4", "d2d4", "d1h5"];

async function setup() {
  const ctx = createEnv({ schemaPath, overrides: { ADMIN_UIDS: "mock:boss" } });
  const player = new Client(undefined, ctx.env);
  await player.get("/api/mock/login?user=chess");
  return { ctx, player };
}

async function win(player, level) {
  const id = (await player.post("/api/chess/new", { level })).data.game.id;
  let last;
  for (let i = 0; i < WIN.length; i++) {
    last = (await player.post("/api/chess/move", { id, move: WIN[i] })).data;
    if (BOT[i]) await player.post("/api/chess/bot", { id, move: BOT[i] });
  }
  return last;
}

async function admin(ctx) {
  const boss = new Client(undefined, ctx.env);
  await boss.get("/api/mock/login?user=boss");
  return boss;
}

test("the phone reports the bot's moves and the server checks every move", async () => {
  const { ctx, player } = await setup();
  for (const level of ["easy", "medium", "hard"]) {
    const id = (await player.post("/api/chess/new", { level })).data.game.id;
    assert.equal((await player.post("/api/chess/bot", { id, move: "e7e5" })).status, 400);
    assert.equal((await player.post("/api/chess/move", { id, move: "e2e5" })).status, 400);
    assert.deepEqual((await player.post("/api/chess/move", { id, move: "e2e4" })).data.game.legal, []);
    assert.equal((await player.post("/api/chess/move", { id, move: "d2d4" })).status, 400);
    assert.equal((await player.post("/api/chess/bot", { id, move: "e7e4" })).status, 400);
    assert.deepEqual((await player.post("/api/chess/bot", { id, move: "e7e5" })).data.game.moves, ["e2e4", "e7e5"]);
  }
  ctx.close();
});

test("an easy win gives nothing", async () => {
  const { ctx, player } = await setup();
  const won = await win(player, "easy");
  assert.equal(won.game.status, "win");
  assert.equal(won.badgeStatus, "");
  assert.equal(won.prizeStatus, "");
  ctx.close();
});

test("a medium win waits for approval before the badge appears", async () => {
  const { ctx, player } = await setup();
  const won = await win(player, "medium");
  assert.equal(won.badge, false);
  assert.equal(won.badgeStatus, "pending");
  assert.equal(won.prizeStatus, "");
  assert.equal((await player.get("/api/admin/chess")).status, 403);
  const boss = await admin(ctx);
  const [request] = (await boss.get("/api/admin/chess")).data.requests;
  assert.equal(request.kind, "badge");
  assert.equal(request.pgn, "1. e4 f6 2. d4 g5 3. Qh5#");
  const decision = { userId: request.userId, kind: "badge", approve: true };
  assert.equal((await boss.post("/api/admin/chess", decision)).status, 200);
  assert.equal((await boss.post("/api/admin/chess", decision)).status, 409);
  assert.equal((await player.get("/api/chess")).data.badge, true);
  ctx.close();
});

test("a rejected badge is not granted or requested again", async () => {
  const { ctx, player } = await setup();
  await win(player, "medium");
  const boss = await admin(ctx);
  const [request] = (await boss.get("/api/admin/chess")).data.requests;
  await boss.post("/api/admin/chess", { userId: request.userId, kind: "badge", approve: false });
  const again = await win(player, "medium");
  assert.equal(again.badge, false);
  assert.equal(again.badgeStatus, "rejected");
  ctx.close();
});

test("a hard win pays bonus chips and the badge exactly once, after approval", async () => {
  const { ctx, player } = await setup();
  const before = (await player.get("/api/state")).data.bonusChips;
  const won = await win(player, "hard");
  assert.equal(won.prizeStatus, "pending");
  assert.equal(won.badge, false);
  assert.equal((await player.get("/api/state")).data.bonusChips, before);

  const boss = await admin(ctx);
  const [request] = (await boss.get("/api/admin/chess")).data.requests;
  const decision = { userId: request.userId, kind: "prize", approve: true };
  assert.equal((await boss.post("/api/admin/chess", decision)).status, 200);
  assert.equal((await boss.post("/api/admin/chess", decision)).status, 409);
  assert.equal((await player.get("/api/state")).data.bonusChips, before + CHESS_PRIZE);
  assert.equal((await player.get("/api/chess")).data.badge, true);

  const again = await win(player, "hard");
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
