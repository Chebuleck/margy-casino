import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createEnv, Client } from "../local/env.mjs";

const schemaPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "schema.sql");

async function setup() {
  const ctx = createEnv({ schemaPath, overrides: { ADMIN_UIDS: "mock:boss" } });
  const join = async (name) => {
    const client = new Client(undefined, ctx.env);
    await client.get("/api/mock/login?user=" + name);
    return client;
  };
  const list = async (client) => (await client.get("/api/chat")).data;
  return { ctx, join, list };
}

test("messages are shared, trimmed, limited in length and not repeated", async () => {
  const { ctx, join, list } = await setup();
  const ann = await join("ann"), bob = await join("bob");
  assert.equal((await ann.post("/api/chat", { text: "  привет \u202e всем " })).status, 200);
  assert.equal((await ann.post("/api/chat", { text: "привет всем" })).status, 400);
  assert.equal((await ann.post("/api/chat", { text: "  " })).status, 400);
  assert.equal((await ann.post("/api/chat", { text: "я".repeat(301) })).status, 400);
  const data = await list(bob);
  assert.deepEqual(data.messages.map((m) => [m.text, m.mine]), [["привет всем", false]]);
  assert.equal(data.admin, false);
  assert.equal(data.online >= 1, true);
  ctx.close();
});

test("reactions toggle", async () => {
  const { ctx, join, list } = await setup();
  const ann = await join("ann"), bob = await join("bob");
  await ann.post("/api/chat", { text: "раз" });
  const id = (await list(bob)).messages[0].id;
  assert.equal((await bob.post("/api/chat/react", { id, emoji: "x" })).status, 400);
  await bob.post("/api/chat/react", { id, emoji: "🔥" });
  assert.deepEqual((await list(bob)).messages[0].reactions, [{ emoji: "🔥", count: 1, mine: true }]);
  await bob.post("/api/chat/react", { id, emoji: "🔥" });
  assert.deepEqual((await list(bob)).messages[0].reactions, []);
  ctx.close();
});

test("only the author or an admin deletes; mute and pin are admin only", async () => {
  const { ctx, join, list } = await setup();
  const ann = await join("ann"), bob = await join("bob"), boss = await join("boss");
  await ann.post("/api/chat", { text: "раз" });
  const id = (await list(bob)).messages[0].id;
  assert.equal((await bob.post("/api/chat/delete", { id })).status, 403);
  assert.equal((await bob.post("/api/chat/moderate", { id, action: "mute" })).status, 403);
  await boss.post("/api/chat/moderate", { id, action: "pin" });
  assert.equal((await list(bob)).pin.text, "раз");
  await boss.post("/api/chat/moderate", { id, action: "mute" });
  assert.equal((await ann.post("/api/chat", { text: "два" })).status, 403);
  await boss.post("/api/chat/delete", { id });
  const after = await list(bob);
  assert.equal(after.messages.length, 0);
  assert.equal(after.pin, null);
  ctx.close();
});

test("a duel from chat takes the stake and can be accepted once", async () => {
  const { ctx, join, list } = await setup();
  const ann = await join("ann"), bob = await join("bob");
  for (const p of [ann, bob]) {
    await p.post("/api/demo/toggle", { demo: false });
    await p.get("/api/state");
  }
  await ctx.env.DB.prepare("UPDATE wallets SET chips = 500").run();
  const sent = await ann.post("/api/chat", { duel: { game: "dice", bet: 25 } });
  assert.equal(sent.status, 200);
  assert.equal((await ann.get("/api/state")).data.chips, 475);
  const card = (await list(bob)).messages[0].duel;
  assert.equal(card.canJoin, true);
  assert.equal(card.status, "open");
  assert.equal((await bob.post(`/api/pvp/${card.id}/join`, {})).status, 200);
  const done = (await list(bob)).messages[0].duel;
  assert.equal(done.status, "finished");
  assert.equal(done.canJoin, false);
  assert.notEqual(done.winner, "");
  ctx.close();
});
