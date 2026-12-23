import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createEnv, Client } from "../local/env.mjs";
import { sha256Hex } from "../src/fair.js";
import { CICADA_PRIZE, CICADA_TRIES } from "../src/cicada.js";

const schemaPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "schema.sql");

async function setup() {
  const ctx = createEnv({ schemaPath, overrides: { ADMIN_UIDS: "mock:boss" } });
  const stage = async (title, answer) => ({ title, body: "тело " + title, hash: await sha256Hex("s" + answer) });
  ctx.env.CICADA_DATA = { whisper: "···", salt: "s", stages: [await stage("I", "ЕЛКА"), await stage("II", "КОРЕНЬ")] };
  const join = async (name) => {
    const client = new Client(undefined, ctx.env);
    await client.get("/api/mock/login?user=" + name);
    return client;
  };
  const answer = (client, text) => client.post("/api/cicada/answer", { answer: text });
  return { ctx, join, answer };
}

test("stages open one at a time and answers ignore case, spaces and ё", async () => {
  const { ctx, join, answer } = await setup();
  const player = await join("solver");
  const start = (await player.get("/api/cicada")).data;
  assert.equal(start.number, 1);
  assert.equal(JSON.stringify(start).includes("тело II"), false);
  assert.equal("hash" in start.stage, false);
  assert.equal((await answer(player, "корень")).data.correct, false);
  assert.equal((await answer(player, " ёл ка ")).data.number, 2);
  ctx.close();
});

test("only the first solver gets the bonus chips and the title; the admin never does", async () => {
  const { ctx, join, answer } = await setup();
  const solve = async (client) => { await answer(client, "ЕЛКА"); return (await answer(client, "КОРЕНЬ")).data; };
  const boss = await join("boss");
  assert.equal((await solve(boss)).winner, null);

  const first = await join("first");
  const before = (await first.get("/api/state")).data.bonusChips;
  const won = await solve(first);
  assert.equal(won.done, true);
  assert.equal(won.winner.me, true);
  assert.equal((await first.get("/api/state")).data.bonusChips, before + CICADA_PRIZE);
  assert.equal((await answer(first, "КОРЕНЬ")).status, 409);

  const second = await join("second");
  const secondBefore = (await second.get("/api/state")).data.bonusChips;
  const late = await solve(second);
  assert.equal(late.done, true);
  assert.equal(late.winner.me, false);
  assert.equal((await second.get("/api/state")).data.bonusChips, secondBefore);
  assert.equal((await first.get("/api/state")).data.bonusChips, before + CICADA_PRIZE);
  ctx.close();
});

test("answers are limited per hour", async () => {
  const { ctx, join, answer } = await setup();
  const player = await join("guesser");
  for (let i = 0; i < CICADA_TRIES; i++) assert.equal((await answer(player, "нет")).status, 200);
  assert.equal((await answer(player, "ЕЛКА")).status, 429);
  ctx.close();
});
