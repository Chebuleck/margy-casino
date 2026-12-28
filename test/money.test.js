import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createEnv, Client } from "../local/env.mjs";
import { settleStuckRounds } from "../src/games-handlers.js";
import { pvpTryMatch, pvpCronDurakSweep } from "../src/pvp-handlers.js";

const schemaPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "schema.sql");

async function setup() {
  const ctx = createEnv({ schemaPath, overrides: { WITHDRAW_FEE_BPS: "100", ADMIN_UIDS: "mock:boss" } });
  const [alice, bob] = [new Client(undefined, ctx.env), new Client(undefined, ctx.env)];
  for (const [client, name] of [[alice, "alice"], [bob, "bob"]]) {
    await client.get(`/api/mock/login?user=${name}`);
    await client.post("/api/wallet/deposit", { amount: 1000, idem: `dep-${name}` });
  }
  const chips = async (c) => (await c.get("/api/state")).data.chips;
  return { ...ctx, alice, bob, chips };
}

// Puts a round of the given game into a known state and makes it look abandoned.
function abandon(sqlite, id, state) {
  sqlite.prepare("UPDATE rounds SET state_json = ?, created_at = created_at - 3600 WHERE id = ?").run(JSON.stringify(state), id);
}
const roundRow = (sqlite, id) => sqlite.prepare("SELECT * FROM rounds WHERE id = ?").get(id);
const card = (rank) => ({ rank, suit: "♠" });

async function startBlackjack(alice, sqlite) {
  for (let i = 0; i < 20; i++) {
    const res = await alice.post("/api/games/blackjack/start", { bet: 100, idem: `bj-${i}` });
    assert.equal(res.status, 200);
    if (res.data.round.status === "running") return res.data.round.id;
  }
  throw new Error("no running hand");
}

test("abandoned blackjack is stood, not refunded", async () => {
  const { env, sqlite, alice, chips, close } = await setup();
  const id = await startBlackjack(alice, sqlite);
  const before = await chips(alice);
  abandon(sqlite, id, { player: [card("10"), card("6")], dealer: [card("10"), card("9")], deck: [card("5")] });
  await settleStuckRounds(env);
  assert.equal(roundRow(sqlite, id).status, "settled");
  assert.equal(roundRow(sqlite, id).payout, 0);
  assert.equal(await chips(alice), before);
  close();
});

test("abandoned winning blackjack still pays", async () => {
  const { env, sqlite, alice, chips, close } = await setup();
  const id = await startBlackjack(alice, sqlite);
  const before = await chips(alice);
  abandon(sqlite, id, { player: [card("10"), card("9")], dealer: [card("10"), card("7")], deck: [card("5")] });
  await settleStuckRounds(env);
  assert.equal(await chips(alice), before + 200);
  close();
});

test("abandoned hilo is forfeited", async () => {
  const { env, sqlite, alice, chips, close } = await setup();
  const res = await alice.post("/api/games/hilo/start", { bet: 100, idem: "hl-1" });
  assert.equal(res.status, 200);
  const before = await chips(alice);
  abandon(sqlite, res.data.round.id, JSON.parse(roundRow(sqlite, res.data.round.id).state_json));
  await settleStuckRounds(env);
  assert.equal(roundRow(sqlite, res.data.round.id).payout, 0);
  assert.equal(await chips(alice), before);
  close();
});

test("abandoned mines pays opened cells, refunds an untouched field", async () => {
  const { env, sqlite, alice, chips, close } = await setup();
  const start = async (idem) => (await alice.post("/api/games/mines/start", { bet: 100, mines: 5, idem })).data.round.id;

  const opened = await start("mn-1");
  const deck = JSON.parse(roundRow(sqlite, opened).state_json).deck;
  const safe = deck.findIndex((mine) => !mine);
  await alice.post("/api/games/mines/pick", { id: opened, cell: safe });
  const state = JSON.parse(roundRow(sqlite, opened).state_json);
  let before = await chips(alice);
  abandon(sqlite, opened, state);
  await settleStuckRounds(env);
  assert.equal(await chips(alice), before + Math.floor(100 * state.multiplier));

  const untouched = await start("mn-2");
  before = await chips(alice);
  abandon(sqlite, untouched, JSON.parse(roundRow(sqlite, untouched).state_json));
  await settleStuckRounds(env);
  assert.equal(await chips(alice), before + 100);
  close();
});

test("rejecting a paid or cancelled withdrawal credits nothing", async () => {
  const { env, sqlite, alice, chips, close } = await setup();
  const boss = new Client(undefined, env);
  await boss.get("/api/mock/login?user=boss");
  await alice.post("/api/wallet/withdraw", { amount: 100, idem: "wd-x" });
  const wd = sqlite.prepare("SELECT * FROM withdrawals WHERE idem = 'wd-x'").get();
  for (const status of ["paid", "cancelled"]) {
    sqlite.prepare("UPDATE withdrawals SET status = ?, grant_state = '' WHERE id = ?").run(status, wd.id);
    const before = await chips(alice);
    const res = await boss.post("/api/admin/action", { action: "withdraw-reject", withdrawalId: wd.id });
    assert.equal(res.status, 409);
    assert.equal(await chips(alice), before);
  }
  close();
});

test("a failed payout leaves the duel open for the cron, which pays once", async () => {
  const { env, sqlite, alice, bob, chips, close } = await setup();
  const made = await alice.post("/api/pvp/create", { game: "war", bet: 100 });
  const id = made.data.id;
  const batch = env.DB.batch;
  env.DB.batch = (statements) => {
    if (statements.some((s) => /pvp_matches SET status = '(finished|cancelled)'/.test(s.sql))) throw new Error("D1 is down");
    return batch.call(env.DB, statements);
  };
  await bob.post(`/api/pvp/${id}/join`, {});
  env.DB.batch = batch;
  const match = () => sqlite.prepare("SELECT * FROM pvp_matches WHERE id = ?").get(id);
  assert.equal(match().status, "active");
  sqlite.prepare("UPDATE pvp_matches SET updated_at = updated_at - 3600 WHERE id = ?").run(id);
  await pvpCronDurakSweep(env);
  await pvpCronDurakSweep(env);
  assert.equal(match().status, "finished");
  const paid = sqlite.prepare("SELECT COALESCE(SUM(delta), 0) AS n FROM ledger WHERE ref = ?").get(id).n;
  const rake = Math.floor((200 * match().rake_bps) / 10000);
  assert.equal(paid, match().winner_id === "draw" ? 0 : -rake);
  assert.equal((await chips(alice)) + (await chips(bob)), 2000 + paid);
  close();
});

test("two players searching at once get one match", async () => {
  const { env, sqlite, alice, bob, chips, close } = await setup();
  const id = (name) => sqlite.prepare("SELECT id FROM users WHERE nickname = ?").get(name).id;
  const now = Math.floor(Date.now() / 1000);
  for (const name of ["alice", "bob"]) {
    sqlite.prepare("INSERT INTO pvp_queue (user_id, game, bet, choice, created_at, heartbeat_at) VALUES (?, 'durak', 100, 'heads', ?, ?)").run(id(name), now, now);
  }
  await Promise.all(["alice", "bob"].map((name) => pvpTryMatch(env, { id: id(name) }, "durak", 100, "heads")));
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM pvp_matches").get().n, 1);
  assert.equal(await chips(alice), 900);
  assert.equal(await chips(bob), 900);
  close();
});

test("a late manual cash-out keeps a triggered auto cash-out", async () => {
  const { sqlite, alice, chips, close } = await setup();
  const res = await alice.post("/api/games/crash/start", { bet: 100, idem: "cr-1", autoCashout: 1.5 });
  const id = res.data.round.id;
  const before = await chips(alice);
  sqlite.prepare("UPDATE rounds SET status = 'running', result_json = ?, state_json = ? WHERE id = ?")
    .run(JSON.stringify({ crashPoint: 2 }), JSON.stringify({ startAt: Date.now() - 600000, autoTarget: 1.5 }), id);
  const late = await alice.post("/api/games/crash/cashout", { id });
  assert.equal(late.status, 200);
  assert.equal(late.data.round.payout, 150);
  assert.equal(await chips(alice), before + 150);
  close();
});
