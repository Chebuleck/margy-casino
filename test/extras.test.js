import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createEnv, Client } from "../local/env.mjs";
import { CHESS_MOVE_SECONDS } from "../src/pvp-chess.js";

const schemaPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "schema.sql");

async function setup() {
  const ctx = createEnv({ schemaPath, overrides: { ADMIN_UIDS: "mock:boss" } });
  const join = async (name) => {
    const client = new Client(undefined, ctx.env);
    await client.get("/api/mock/login?user=" + name);
    await client.post("/api/demo/toggle", { demo: false });
    await client.get("/api/state");
    await ctx.env.DB.prepare("UPDATE wallets SET chips = 500").run();
    return client;
  };
  const state = async (client) => (await client.get("/api/state")).data;
  return { ctx, join, state };
}

async function duel(join) {
  const ann = await join("ann"), bob = await join("bob");
  const id = (await ann.post("/api/pvp/create", { game: "chess", bet: 25 })).data.id;
  const view = (await bob.post(`/api/pvp/${id}/join`, {})).data;
  const annWhite = view.state.myColor === "b";
  const white = annWhite ? ann : bob, black = annWhite ? bob : ann;
  const move = (who, m, action = "move") => who.post(`/api/pvp/${id}/move`, { action, move: m });
  return { id, white, black, move };
}

test("chess duel: only the side to move plays legal moves; mate pays the winner once", async () => {
  const { ctx, join, state } = await setup();
  const { white, black, move } = await duel(join);
  assert.equal((await move(black, "e7e5")).status, 400);
  assert.equal((await move(white, "e2e5")).status, 400);
  const before = (await state(black)).chips;
  for (const [who, m] of [[white, "f2f3"], [black, "e7e5"], [white, "g2g4"]]) assert.equal((await move(who, m)).status, 200);
  const end = (await move(black, "d8h4")).data;
  assert.equal(end.status, "finished");
  assert.equal(end.state.reason, "Мат");
  assert.equal((await state(black)).chips > before + 25, true);
  assert.equal((await move(black, "h4h5")).status, 400);
  ctx.close();
});

test("chess duel: resigning and running out of time lose the stake", async () => {
  const { ctx, join, state } = await setup();
  const { id, white, black, move } = await duel(join);
  const row = await ctx.env.DB.prepare("SELECT state_json FROM pvp_matches WHERE id = ?").bind(id).first();
  const st = JSON.parse(row.state_json);
  assert.equal(st.deadline - Math.floor(Date.now() / 1000) <= CHESS_MOVE_SECONDS, true);
  st.deadline = 1;
  await ctx.env.DB.prepare("UPDATE pvp_matches SET state_json = ? WHERE id = ?").bind(JSON.stringify(st), id).run();
  const view = (await black.get(`/api/pvp/${id}`)).data;
  assert.equal(view.status, "finished");
  assert.equal(view.state.reason, "Вышло время на ход");
  assert.equal(view.winnerId, (await state(black)).user.id);
  assert.equal((await move(white, "e2e4")).status, 400);
  ctx.close();
});

test("a quest pays once and only when done; a duel win shows in awards", async () => {
  const { ctx, join, state } = await setup();
  const { white, black, move } = await duel(join);
  assert.equal((await white.post("/api/quests/claim", { id: "duel" })).status, 400);
  await move(white, "", "resign");
  const before = (await state(black)).bonusChips;
  assert.equal((await black.post("/api/quests/claim", { id: "duel" })).status, 200);
  assert.equal((await black.post("/api/quests/claim", { id: "duel" })).status, 409);
  assert.equal((await state(black)).bonusChips, before + 5);
  const id = (await state(black)).user.id;
  const awards = (await white.get(`/api/players/${id}`)).data.profile.awards;
  assert.deepEqual([awards.duelWins, awards.chessWins], [1, 1]);
  ctx.close();
});

test("rain: admin only, limited places, one share each, never more than the total", async () => {
  const { ctx, join, state } = await setup();
  const boss = await join("boss"), ann = await join("ann"), bob = await join("bob"), cat = await join("cat");
  assert.equal((await ann.post("/api/chat", { rain: { total: 100, slots: 2 } })).status, 403);
  assert.equal((await boss.post("/api/chat", { rain: { total: 5000, slots: 2 } })).status, 400);
  assert.equal((await boss.post("/api/chat", { rain: { total: 100, slots: 2 } })).status, 200);
  const card = (await ann.get("/api/chat")).data.messages[0].rain;
  assert.equal(card.share, 50);
  assert.equal((await ann.get("/api/chat/unread?after=0")).data.unread, true);
  assert.equal((await boss.post("/api/chat/claim", { id: card.id })).status, 403);
  const before = (await state(ann)).bonusChips;
  assert.equal((await ann.post("/api/chat/claim", { id: card.id })).status, 200);
  assert.equal((await ann.post("/api/chat/claim", { id: card.id })).status, 409);
  assert.equal((await state(ann)).bonusChips, before + 50);
  assert.equal((await bob.post("/api/chat/claim", { id: card.id })).status, 200);
  const late = (await state(cat)).bonusChips;
  assert.equal((await cat.post("/api/chat/claim", { id: card.id })).status, 409);
  assert.equal((await state(cat)).bonusChips, late);
  ctx.close();
});
