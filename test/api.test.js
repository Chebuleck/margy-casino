import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createEnv, Client } from "../local/env.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.join(here, "..", "schema.sql");

async function setup(overrides = {}) {
  const ctx = createEnv({ schemaPath, overrides: { WITHDRAW_FEE_BPS: "100", ...overrides } });
  const alice = new Client(undefined, ctx.env);
  const bob = new Client(undefined, ctx.env);
  const login = await alice.get("/api/mock/login?user=alice");
  assert.equal(login.status, 302);
  await bob.get("/api/mock/login?user=bob");
  return { ...ctx, alice, bob };
}

const chipsOf = async (client) => (await client.get("/api/state")).data.chips;
const coinsOf = async (client) => (await client.get("/api/state")).data.coins;

test("mock login creates a session and an empty wallet", async () => {
  const { alice, close } = await setup();
  const state = await alice.get("/api/state");
  assert.equal(state.status, 200);
  assert.equal(state.data.ok, true);
  assert.equal(state.data.chips, 0);
  assert.equal(state.data.coins, 10000);
  assert.equal(state.data.user.nickname, "alice");
  assert.equal(state.data.budget.reserve, state.data.budget.budget);
  assert.equal(state.data.config.mock, true);
  close();
});

test("deposit, replay protection and wallet state", async () => {
  const { alice, close } = await setup();
  const first = await alice.post("/api/wallet/deposit", { amount: 1000, idem: "dep-1" });
  assert.equal(first.status, 200);
  assert.equal(first.data.chips, 1000);
  assert.equal(first.data.coins, 9000);
  assert.equal(first.data.deposit.status, "paid");
  const replay = await alice.post("/api/wallet/deposit", { amount: 1000, idem: "dep-1" });
  assert.equal(replay.data.chips, 1000);
  assert.equal(replay.data.deposit.id, first.data.deposit.id);
  const tooSmall = await alice.post("/api/wallet/deposit", { amount: 10, idem: "dep-2" });
  assert.equal(tooSmall.status, 400);
  close();
});

test("dice settles, enforces limits and is idempotent", async () => {
  const { alice, close } = await setup();
  await alice.post("/api/wallet/deposit", { amount: 1000, idem: "d1" });
  const before = await alice.get("/api/state");
  const spin = await alice.post("/api/games/dice", {
    bet: 100,
    target: 50,
    direction: "over",
    idem: "dice-1",
  });
  assert.equal(spin.status, 200);
  const round = spin.data.round;
  assert.equal(round.status, "settled");
  assert.equal(typeof round.result.roll, "number");
  assert.equal(round.result.win, round.result.roll > 50);
  assert.equal(spin.data.chips, before.data.chips - 100 + round.payout);
  const replay = await alice.post("/api/games/dice", {
    bet: 100,
    target: 50,
    direction: "over",
    idem: "dice-1",
  });
  assert.equal(replay.data.round.id, round.id);
  assert.equal(replay.data.chips, spin.data.chips);
  const bad = await alice.post("/api/games/dice", { bet: 1, target: 50, direction: "over" });
  assert.equal(bad.status, 400);
  close();
});

test("slots, roulette, mines and crash all settle", async () => {
  const { alice, close } = await setup();
  await alice.post("/api/wallet/deposit", { amount: 1000, idem: "mix-dep" });

  const slots = await alice.post("/api/games/slots", { bet: 20, idem: "slots-1" });
  assert.equal(slots.status, 200);
  assert.equal(slots.data.round.result.symbols.length, 3);
  assert.equal(slots.data.round.status, "settled");

  const roulette = await alice.post("/api/games/roulette", {
    bets: [
      { type: "red", amount: 20 },
      { type: "straight", value: 17, amount: 10 },
    ],
    idem: "roul-1",
  });
  assert.equal(roulette.status, 200);
  assert.ok(roulette.data.round.result.number >= 0 && roulette.data.round.result.number <= 37);

  const minesStart = await alice.post("/api/games/mines/start", { bet: 20, mines: 3, idem: "mines-1" });
  assert.equal(minesStart.status, 200);
  const id = minesStart.data.round.id;
  let mines = minesStart.data.round;
  for (const cell of [0, 1, 2, 3]) {
    if (mines.status !== "running") break;
    const pick = await alice.post("/api/games/mines/pick", { id, cell });
    if (pick.status !== 200) break;
    mines = pick.data.round;
  }
  if (mines.status === "running") {
    const cash = await alice.post("/api/games/mines/cashout", { id });
    assert.equal(cash.status, 200);
    assert.equal(cash.data.round.status, "settled");
  }
  assert.equal(mines.status === "settled" || mines.status === "running", true);

  const crashStart = await alice.post("/api/games/crash/start", { bet: 20, idem: "crash-1" });
  assert.equal(crashStart.status, 200);
  const crashId = crashStart.data.round.id;
  let crash = crashStart.data.round;
  if (crash.status === "running") {
    await new Promise((r) => setTimeout(r, 120));
    const cash = await alice.post("/api/games/crash/cashout", { id: crashId });
    if (cash.status === 200) crash = cash.data.round;
    else crash = (await alice.get("/api/state")).data.rounds.find((r) => r.id === crashId);
  }
  assert.equal(crash.status, "settled");
  assert.ok(crash.result.crashPoint >= 1);

  const state = await alice.get("/api/state");
  assert.equal(state.data.budget.reserve, state.data.budget.budget - state.data.budget.obligations);
  close();
});

test("withdrawal pays the fee and credits coins", async () => {
  const { alice, close } = await setup();
  await alice.post("/api/wallet/deposit", { amount: 1000, idem: "wd-dep" });
  const result = await alice.post("/api/wallet/withdraw", { amount: 500, idem: "wd-1" });
  assert.equal(result.status, 200);
  assert.equal(result.data.chips, 500);
  assert.equal(result.data.coins, 9495);
  const wd = result.data.withdrawals[0];
  assert.equal(wd.coins, 495);
  assert.equal(wd.fee, 5);
  assert.equal(wd.status, "paid");
  const state = await alice.get("/api/state");
  assert.equal(state.data.budget.pending, 0);
  assert.ok(state.data.budget.reserve >= 0);
  close();
});

test("hourly withdrawal fee is randomized between 2% and 10%", async () => {
  const { alice, close } = await setup({ WITHDRAW_FEE_BPS: undefined });
  await alice.post("/api/wallet/deposit", { amount: 1000, idem: "dyn-dep" });
  const before = await alice.get("/api/state");
  const bps = before.data.config.withdrawFeeBps;
  assert.ok(bps >= 200 && bps <= 1000 && bps % 100 === 0, `fee ${bps}`);
  const now = Math.floor(Date.now() / 1000);
  assert.ok(before.data.config.withdrawFeeRefreshAt > now);
  assert.ok(before.data.config.withdrawFeeRefreshAt <= now + 3600);
  const result = await alice.post("/api/wallet/withdraw", { amount: 500, idem: "dyn-wd" });
  assert.equal(result.status, 200);
  const expectedFee = Math.floor((500 * bps) / 10000);
  assert.equal(result.data.withdrawals[0].fee, expectedFee);
  assert.equal(result.data.withdrawals[0].coins, 500 - expectedFee);
  close();
});

test("withdrawals queue when the app budget is short and pay when reserve recovers", async () => {
  const { env, sqlite, alice, bob, close } = await setup();
  await alice.post("/api/wallet/deposit", { amount: 500, idem: "a-dep" });
  await bob.post("/api/wallet/deposit", { amount: 1000, idem: "b-dep" });
  sqlite.prepare("UPDATE app SET budget_local = 500 WHERE id = 1").run();

  const queued = await alice.post("/api/wallet/withdraw", { amount: 500, idem: "a-wd" });
  assert.equal(queued.status, 200);
  assert.equal(queued.data.withdrawals[0].status, "queued");
  assert.ok(queued.data.budget.available < 0);

  const bobRow = sqlite.prepare("SELECT user_id FROM wallets WHERE user_id = (SELECT id FROM users WHERE nickname = 'bob')").get();
  sqlite.prepare("UPDATE wallets SET chips = 0 WHERE user_id = ?").run(bobRow.user_id);

  // Queue processing now runs from cron (scheduled), not as a GET /api/state side effect.
  sqlite.prepare("UPDATE app SET budget_at = CAST(strftime('%s','now') AS INTEGER) WHERE id = 1").run();
  const worker = (await import("../src/index.js")).default;
  await worker.scheduled({}, env, { waitUntil() {} });
  const after = await alice.get("/api/state");
  assert.equal(after.data.withdrawals[0].status, "paid");
  assert.equal(after.data.coins, 9995);
  assert.equal(after.data.budget.pending, 0);
  assert.equal(after.data.budget.budget, 5);
  assert.equal(after.data.budget.reserve, 5);
  close();
});

test("daily wager limit blocks further bets", async () => {
  const { alice, close } = await setup({ DAILY_WAGER: "100" });
  await alice.post("/api/wallet/deposit", { amount: 500, idem: "limit-dep" });
  const first = await alice.post("/api/games/dice", { bet: 100, target: 2, direction: "under", idem: "limit-1" });
  assert.equal(first.status, 200);
  const second = await alice.post("/api/games/dice", { bet: 10, target: 2, direction: "under", idem: "limit-2" });
  assert.equal(second.status, 400);
  assert.match(JSON.stringify(second.data), /limit/i);
  close();
});

test("daily limit escalation: free raise, chip raise, then hard stop", async () => {
  const { alice, close } = await setup({ DAILY_WAGER: "100", MAX_BET: "5000", MAX_WIN: "10000" });
  await alice.post("/api/wallet/deposit", { amount: 5000, idem: "lim-dep" });
  const start = await alice.get("/api/state");
  assert.equal(start.data.day.limit, 100);
  assert.equal(start.data.day.steps, 0);
  assert.equal(start.data.day.next.add, 1500);
  assert.equal(start.data.day.next.cost, 0);
  const early = await alice.post("/api/wallet/limit", {});
  assert.equal(early.status, 400);
  assert.match(early.data.error, /не исчерпан/);
  const bet1 = await alice.post("/api/games/dice", { bet: 100, target: 2, direction: "under", idem: "lim-1" });
  assert.equal(bet1.status, 200);
  const beforeFree = await chipsOf(alice);
  const raised = await alice.post("/api/wallet/limit", {});
  assert.equal(raised.status, 200);
  assert.equal(raised.data.day.limit, 1600);
  assert.equal(raised.data.day.steps, 1);
  assert.equal(raised.data.chips, beforeFree);
  const bet2 = await alice.post("/api/games/dice", { bet: 1500, target: 2, direction: "under", idem: "lim-2" });
  assert.equal(bet2.status, 200, JSON.stringify(bet2.data));
  const beforePaid = await chipsOf(alice);
  const paid = await alice.post("/api/wallet/limit", {});
  assert.equal(paid.status, 200);
  assert.equal(paid.data.day.limit, 4100);
  assert.equal(paid.data.day.steps, 2);
  assert.equal(paid.data.chips, beforePaid - 100);
  const bet3 = await alice.post("/api/games/dice", { bet: 2500, target: 2, direction: "under", idem: "lim-3" });
  assert.equal(bet3.status, 200, JSON.stringify(bet3.data));
  const stop = await alice.post("/api/wallet/limit", {});
  assert.equal(stop.status, 400);
  assert.match(stop.data.error, /останов/);
  assert.equal((await alice.get("/api/state")).data.day.limit, 4100);
  close();
});

test("limit raise rolls back when chips are short", async () => {
  const { alice, sqlite, close } = await setup({ DAILY_WAGER: "100", MAX_BET: "5000" });
  const day = new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
  sqlite.exec("UPDATE wallets SET chips = 0");
  sqlite.exec(
    `INSERT INTO limits (user_id, day, wagered, won, lost, limit_extra, limit_steps) SELECT id, '${day}', 1600, 0, 0, 1500, 1 FROM users WHERE nickname = 'alice'`
  );
  const res = await alice.post("/api/wallet/limit", {});
  assert.equal(res.status, 400);
  const state = await alice.get("/api/state");
  assert.equal(state.data.day.limit, 1600);
  assert.equal(state.data.day.steps, 1);
  close();
});

test("a player cannot shorten an active pause", async () => {
  const { alice, close } = await setup();
  await alice.post("/api/wallet/deposit", { amount: 1000, idem: "pause-dep" });
  const paused = await alice.post("/api/self-exclude", { days: 7 });
  const until = paused.data.user.selfExcludeUntil;
  for (const days of [0, 1]) {
    const res = await alice.post("/api/self-exclude", { days });
    assert.equal(res.data.user.selfExcludeUntil, until);
  }
  const bet = await alice.post("/api/games/dice", { bet: 10, target: 50, direction: "under", idem: "pause-bet" });
  assert.equal(bet.status, 403);
  assert.equal((await alice.post("/api/wallet/limit", {})).status, 403);
  close();
});

test("withdrawal above the balance creates no request and keeps chips", async () => {
  const { alice, sqlite, close } = await setup();
  await alice.post("/api/wallet/deposit", { amount: 100, idem: "wd-dep" });
  const res = await alice.post("/api/wallet/withdraw", { amount: 500, idem: "wd-over" });
  assert.equal(res.status, 400);
  assert.equal(await chipsOf(alice), 100);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM withdrawals").get().n, 0);
  close();
});

test("wallet mutations are rate limited", async () => {
  const { alice, close } = await setup();
  await alice.post("/api/wallet/deposit", { amount: 1000, idem: "rl-dep" });
  const statuses = [];
  for (let i = 0; i < 70; i++) {
    const res = await alice.post("/api/wallet/withdraw", { amount: 1, idem: `rl-${i}` });
    statuses.push(res.status);
    if (res.status === 429) break;
  }
  assert.ok(statuses.includes(400));
  assert.equal(statuses[statuses.length - 1], 429);
  close();
});

test("daily leaderboard includes the current user", async () => {
  const { alice, close } = await setup();
  await alice.post("/api/wallet/deposit", { amount: 1000, idem: "lb-dep" });
  await alice.post("/api/games/dice", { bet: 100, target: 50, direction: "over", idem: "lb-dice" });
  const state = await alice.get("/api/state");
  assert.ok(Array.isArray(state.data.leaderboard));
  const me = state.data.leaderboard.find((row) => row.me);
  assert.ok(me && me.wagered >= 100);
  assert.equal(state.data.myRank, 1);
  close();
});

test("small bankroll caps payouts and rejects uncovered bets", async () => {
  const { alice, sqlite, close } = await setup();
  sqlite.exec("UPDATE app SET budget_local = 30, budget_at = 9999999999 WHERE id = 1");
  await alice.post("/api/wallet/deposit", { amount: 1000, idem: "small-dep" });
  const before = await alice.get("/api/state");
  assert.equal(before.data.config.maxWin, 15);
  sqlite.exec("UPDATE app SET reserve_pct = 100 WHERE id = 1");
  assert.equal((await alice.get("/api/state")).data.config.maxWin, 30);
  sqlite.exec("UPDATE app SET reserve_pct = 50 WHERE id = 1");
  const big = await alice.post("/api/games/slots", { bet: 100, idem: "small-big" });
  assert.equal(big.status, 409);
  const small = await alice.post("/api/games/dice", { bet: 10, target: 50, direction: "over", idem: "small-ok" });
  assert.equal(small.status, 200);
  close();
});

test("admin panel is restricted to the configured Margy UID", async () => {
  const { env, alice, close } = await setup({ ADMIN_UIDS: "mock:boss" });
  const forbidden = await alice.get("/api/admin/panel");
  assert.equal(forbidden.status, 403);
  const boss = new Client(undefined, env);
  await boss.get("/api/mock/login?user=boss");
  const bossState = await boss.get("/api/state");
  assert.equal(bossState.data.user.isAdmin, true);
  const aliceState = await alice.get("/api/state");
  assert.equal(aliceState.data.user.isAdmin, false);
  const panel = await boss.get("/api/admin/panel");
  assert.equal(panel.status, 200);
  assert.ok(panel.data.admin.overview.budget >= 100000);
  const me = panel.data.admin.users.find((u) => u.handle === "boss");
  assert.ok(me);
  const grant = await boss.post("/api/admin/action", { action: "chips", userId: me.id, delta: 500 });
  assert.equal(grant.status, 200);
  assert.equal((await boss.get("/api/state")).data.chips, 500);
  await boss.post("/api/admin/action", { action: "self-exclude", userId: me.id, days: 1 });
  const blocked = await boss.post("/api/games/dice", { bet: 10, target: 50, direction: "over", idem: "adm-blocked" });
  assert.equal(blocked.status, 403);
  await boss.post("/api/admin/action", { action: "self-exclude", userId: me.id, days: 0 });
  const after = await boss.get("/api/admin/panel");
  assert.ok(after.data.admin.actions.length >= 3);
  assert.ok(Array.isArray(after.data.admin.overview.series));
  assert.ok(Array.isArray(after.data.admin.overview.topPlayers));
  await boss.post("/api/admin/action", { action: "pause", paused: true, text: "Технические работы" });
  const pausedState = await boss.get("/api/state");
  assert.equal(pausedState.data.config.paused, true);
  assert.equal(pausedState.data.config.pauseText, "Технические работы");
  const blockedBet = await boss.post("/api/games/dice", { bet: 10, target: 50, direction: "over", idem: "adm-paused-bet" });
  assert.equal(blockedBet.status, 503);
  await boss.post("/api/admin/action", { action: "reserve-pct", pct: 25 });
  assert.equal((await boss.get("/api/admin/panel")).data.admin.overview.reservePct, 25);
  await boss.post("/api/admin/action", { action: "reserve-pct", pct: 50 });
  await boss.post("/api/admin/action", { action: "pause", paused: false, text: "" });
  const resumed = await boss.post("/api/games/dice", { bet: 10, target: 50, direction: "over", idem: "adm-resumed-bet" });
  assert.equal(resumed.status, 200);
  const panel2 = await boss.get("/api/admin/panel");
  const meTop = panel2.data.admin.overview.topPlayers.find((u) => u.handle === "boss");
  assert.equal(meTop && meTop.admin, true);
  const lbState = await boss.get("/api/state");
  assert.equal(lbState.data.leaderboard.find((r) => r.me)?.admin, true);
  close();
});

test("admin panel renders with the dynamic hourly fee when no fixed rate is set", async () => {
  const { env, close } = await setup({ ADMIN_UIDS: "mock:boss", WITHDRAW_FEE_BPS: undefined });
  const boss = new Client(undefined, env);
  await boss.get("/api/mock/login?user=boss");
  const panel = await boss.get("/api/admin/panel");
  assert.equal(panel.status, 200);
  assert.ok(panel.data.admin.overview.feeBps >= 200 && panel.data.admin.overview.feeBps <= 1000);
  assert.ok(panel.data.admin.overview.feeRefreshAt > Math.floor(Date.now() / 1000));
  close();
});

test("admin cannot refund an uncertain grant and records manual payouts locally", async () => {
  const { env, sqlite, alice, close } = await setup({ ADMIN_UIDS: "mock:boss" });
  await alice.post("/api/wallet/deposit", { amount: 1000, idem: "admin-wd-dep" });
  const created = await alice.post("/api/wallet/withdraw", { amount: 100, idem: "admin-wd-1" });
  assert.equal(created.status, 200);
  const first = sqlite.prepare("SELECT * FROM withdrawals WHERE idem = 'admin-wd-1'").get();
  const boss = new Client(undefined, env);
  await boss.get("/api/mock/login?user=boss");
  sqlite.exec(`UPDATE withdrawals SET status = 'review', grant_state = 'unknown' WHERE id = '${first.id}'`);
  const before = await chipsOf(alice);
  const blocked = await boss.post("/api/admin/action", { action: "withdraw-reject", withdrawalId: first.id });
  assert.equal(blocked.status, 409);
  assert.equal(await chipsOf(alice), before);

  sqlite.exec(`UPDATE withdrawals SET status = 'review', grant_state = '', error = NULL WHERE id = '${first.id}'`);
  const rejected = await boss.post("/api/admin/action", { action: "withdraw-reject", withdrawalId: first.id });
  assert.equal(rejected.status, 200);
  assert.equal(await chipsOf(alice), before + first.chips);

  sqlite.exec("UPDATE app SET budget_local = 0 WHERE id = 1");
  const created2 = await alice.post("/api/wallet/withdraw", { amount: 100, idem: "admin-wd-2" });
  assert.equal(created2.status, 200);
  const second = sqlite.prepare("SELECT * FROM withdrawals WHERE idem = 'admin-wd-2'").get();
  sqlite.exec("UPDATE app SET budget_local = 100000 WHERE id = 1");
  sqlite.exec(`UPDATE withdrawals SET status = 'review', grant_state = '' WHERE id = '${second.id}'`);
  const userBefore = sqlite.prepare("SELECT coins FROM users WHERE id = ?").get(second.user_id).coins;
  const paid = await boss.post("/api/admin/action", { action: "withdraw-pay", withdrawalId: second.id });
  assert.equal(paid.status, 200, JSON.stringify(paid.data));
  const userAfter = sqlite.prepare("SELECT coins FROM users WHERE id = ?").get(second.user_id).coins;
  assert.equal(userAfter, userBefore + second.coins);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM ledger WHERE idem = ?").get(`wd:${second.id}`).n, 1);
  close();
});

test("unauthenticated calls are rejected", async () => {
  const { close } = await setup();
  const anon = new Client(undefined, createEnv({ schemaPath }).env);
  const state = await anon.get("/api/state");
  assert.equal(state.status, 401);
  close();
});

test("logout revokes the current session", async () => {
  const { alice, close } = await setup();
  const loggedOut = await alice.post("/api/logout", {});
  assert.equal(loggedOut.status, 200);
  assert.equal((await alice.get("/api/state")).status, 401);
  close();
});

;

test("retired solo coinflip cannot debit chips", async () => {
  const { alice, close } = await setup();
  await alice.post("/api/wallet/deposit", { amount: 1000, idem: "cf-dep" });
  const before = (await alice.get("/api/state")).data.chips;
  const flip = await alice.post("/api/games/coinflip", { bet: 10, choice: "heads", idem: "cf-1" });
  assert.equal(flip.status, 404);
  assert.equal(await chipsOf(alice), before);
  close();
});

test("hilo hides second rank until guess and settles balance", async () => {
  const { alice, close } = await setup();
  await alice.post("/api/wallet/deposit", { amount: 1000, idem: "hl-dep" });
  const started = await alice.post("/api/games/hilo/start", { bet: 10, idem: "hl-1" });
  assert.equal(started.status, 200);
  const round0 = started.data.round;
  assert.equal(round0.status, "running");
  assert.ok(round0.state.baseCard);
  assert.equal(round0.state.secondRank, undefined);
  const before = started.data.chips;
  const guessed = await alice.post("/api/games/hilo/guess", { id: round0.id, dir: "higher" });
  assert.equal(guessed.status, 200);
  const round = guessed.data.round;
  assert.equal(round.status, "settled");
  assert.ok(typeof round.result.secondRank === "number");
  assert.equal(guessed.data.chips, before + round.payout);
  const again = await alice.post("/api/games/hilo/guess", { id: round0.id, dir: "higher" });
  assert.equal(again.status, 409);
  close();
});

test("blackjack flow keeps balance exact and hides the hole card", async () => {
  const { alice, close } = await setup();
  await alice.post("/api/wallet/deposit", { amount: 1000, idem: "bj-dep" });
  const started = await alice.post("/api/games/blackjack/start", { bet: 10, idem: "bj-1" });
  assert.equal(started.status, 200);
  const round0 = started.data.round;
  const afterStart = started.data.chips;
  const playedBet = round0.payout > 0 ? 10 : 10;
  if (round0.status === "running") {
    assert.equal(round0.state.player.length, 2);
    assert.ok(round0.state.dealerUp);
    assert.equal(round0.state.dealer, undefined);
    const stood = await alice.post("/api/games/blackjack/stand", { id: round0.id });
    assert.equal(stood.status, 200);
    const settled = stood.data.round;
    assert.equal(settled.status, "settled");
    assert.ok(settled.result.dealer.length >= 2);
    assert.ok(settled.result.dealerValue >= 17 || settled.result.outcome === "blackjack" || settled.result.outcome === "bust");
    assert.equal(stood.data.chips, afterStart + settled.payout);
    const hitAfter = await alice.post("/api/games/blackjack/hit", { id: round0.id });
    assert.equal(hitAfter.status, 409);
  } else {
    assert.equal(afterStart, 1000 - playedBet + round0.payout);
  }
  close();
});

test("mines requires at least 3 mines", async () => {
  const { alice, close } = await setup();
  await alice.post("/api/wallet/deposit", { amount: 1000, idem: "mm-dep" });
  const tooFew = await alice.post("/api/games/mines/start", { bet: 10, mines: 2, idem: "mm-2" });
  assert.equal(tooFew.status, 400);
  const ok = await alice.post("/api/games/mines/start", { bet: 10, mines: 3, idem: "mm-3" });
  assert.equal(ok.status, 200);
  close();
});

test("demo mode money is fully isolated from real balance", async () => {
  const { alice, close } = await setup();
  await alice.post("/api/wallet/deposit", { amount: 1000, idem: "demo-dep" });
  const on = await alice.post("/api/demo/toggle", { demo: true });
  assert.equal(on.status, 200);
  assert.equal(on.data.demoMode, true);
  assert.equal(on.data.chips, 0);
  assert.equal(on.data.realChips, 1000);
  const funded = await alice.post("/api/wallet/faucet", {});
  assert.equal(funded.data.chips, 5000);
  const depBlocked = await alice.post("/api/wallet/deposit", { amount: 100, idem: "demo-dep2" });
  assert.equal(depBlocked.status, 400);
  const wdBlocked = await alice.post("/api/wallet/withdraw", { amount: 100, idem: "demo-wd" });
  assert.equal(wdBlocked.status, 400);
  const flip = await alice.post("/api/games/dice", { bet: 10, direction: "over", target: 50, idem: "demo-dice" });
  assert.equal(flip.status, 200);
  const demoAfterDice = 5000 - 10 + flip.data.round.payout;
  assert.equal(flip.data.chips, demoAfterDice);
  const off = await alice.post("/api/demo/toggle", { demo: false });
  assert.equal(off.data.demoMode, false);
  assert.equal(off.data.chips, 1000);
  const backOn = await alice.post("/api/demo/toggle", { demo: true });
  assert.equal(backOn.data.chips, demoAfterDice);
  close();
});

test("round started in demo settles to demo wallet even after toggling off", async () => {
  const { alice, close } = await setup();
  await alice.post("/api/wallet/deposit", { amount: 1000, idem: "cross-dep" });
  await alice.post("/api/demo/toggle", { demo: true });
  await alice.post("/api/wallet/faucet", {});
  const start = await alice.post("/api/games/blackjack/start", { bet: 10, idem: "cross-bj" });
  assert.equal(start.status, 200);
  const round0 = start.data.round;
  let payout = round0.payout || 0;
  if (round0.status === "running") {
    await alice.post("/api/demo/toggle", { demo: false });
    const stood = await alice.post("/api/games/blackjack/stand", { id: round0.id });
    assert.equal(stood.status, 200);
    payout = stood.data.round.payout;
    assert.equal(stood.data.chips, 1000);
  }
  const backOn = await alice.post("/api/demo/toggle", { demo: true });
  assert.equal(backOn.data.chips, 5000 - 10 + payout);
  close();
});

test("american roulette straight bet on double zero settles exactly", async () => {
  const { alice, close } = await setup();
  await alice.post("/api/wallet/deposit", { amount: 1000, idem: "dz-dep" });
  const before = (await alice.get("/api/state")).data.chips;
  const roundRes = await alice.post("/api/games/roulette", { bets: [{ type: "straight", value: 37, amount: 10 }], idem: "dz-1" });
  assert.equal(roundRes.status, 200);
  const round = roundRes.data.round;
  assert.equal(round.payout, round.result.number === 37 ? 360 : 0);
  assert.equal(roundRes.data.chips, before - 10 + round.payout);
  close();
});

;

test("bearer session token authenticates without cookies", async () => {
  const { env, alice, close } = await setup();
  const { default: worker } = await import("../src/index.js");
  const { sha256Hex } = await import("../src/fair.js");
  const state = await alice.get("/api/state");
  const token = "bearer-webview-token";
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
    .bind(await sha256Hex(token), state.data.user.id, Math.floor(Date.now() / 1000), Math.floor(Date.now() / 1000) + 3600)
    .run();
  const res = await worker.fetch(
    new Request("http://local.test/api/state", { headers: { Authorization: `Bearer ${token}` } }),
    env,
    {}
  );
  assert.equal(res.status, 200);
  const payload = await res.json();
  assert.equal(payload.user.handle, state.data.user.handle);
  close();
});

test("blackjack double stakes twice and settles exactly", async () => {
  const { alice, close } = await setup();
  await alice.post("/api/wallet/deposit", { amount: 1000, idem: "dbl-dep" });
  const started = await alice.post("/api/games/blackjack/start", { bet: 10, idem: "dbl-1" });
  assert.equal(started.status, 200);
  const round0 = started.data.round;
  if (round0.status === "running") {
    const doubled = await alice.post("/api/games/blackjack/double", { id: round0.id });
    assert.equal(doubled.status, 200);
    const settled = doubled.data.round;
    assert.equal(settled.status, "settled");
    assert.equal(settled.bet, 20);
    assert.ok([0, 20, 40].includes(settled.payout));
    assert.equal(doubled.data.chips, 1000 - 20 + settled.payout);
    const again = await alice.post("/api/games/blackjack/double", { id: round0.id });
    assert.equal(again.status, 409);
  } else {
    assert.equal(started.data.chips, 1000 - 10 + round0.payout);
  }
  close();
});

test("crash auto-cashout settles at target before bust", async () => {
  const { alice, sqlite, close } = await setup();
  await alice.post("/api/wallet/deposit", { amount: 1000, idem: "ac-dep" });
  const started = await alice.post("/api/games/crash/start", { bet: 10, autoCashout: 1.5, idem: "ac-1" });
  assert.equal(started.status, 200);
  const round0 = started.data.round;
  if (round0.status === "running") {
    const startAt = Date.now() - 2600;
    sqlite
      .prepare("UPDATE rounds SET result_json = ?, state_json = ? WHERE id = ?")
      .run(JSON.stringify({ crashPoint: 5 }), JSON.stringify({ startAt, autoTarget: 1.5 }), round0.id);
    const status = await alice.get(`/api/games/crash/status?id=${round0.id}`);
    assert.equal(status.status, 200);
    assert.equal(status.data.alive, false);
    assert.equal(status.data.round.status, "settled");
    assert.equal(status.data.round.payout, 15);
    assert.equal(status.data.round.result.auto, true);
  }
  close();
});

test("promo codes: chips type withdrawable, bonus type wagered first", async () => {
  const { env, alice, close } = await setup({ ADMIN_UIDS: "mock:boss" });
  const boss = new Client(undefined, env);
  await boss.get("/api/mock/login?user=boss");
  const createdChips = await boss.post("/api/admin/action", { action: "promo-create", type: "chips", amount: 250, maxUses: 1, expiresDays: 1 });
  assert.equal(createdChips.status, 200);
  assert.match(createdChips.data.code, /^[A-Z2-9]{8}$/);
  await alice.post("/api/wallet/deposit", { amount: 1000, idem: "pr-dep" });
  const redeemed = await alice.post("/api/wallet/promo", { code: createdChips.data.code });
  assert.equal(redeemed.status, 200);
  assert.equal(redeemed.data.chips, 1250);
  const replay = await alice.post("/api/wallet/promo", { code: createdChips.data.code });
  assert.equal(replay.status, 400);
  const createdBonus = await boss.post("/api/admin/action", { action: "promo-create", type: "bonus", amount: 100, maxUses: 1, expiresDays: 1 });
  const bonusRedeemed = await alice.post("/api/wallet/promo", { code: createdBonus.data.code });
  assert.equal(bonusRedeemed.data.bonusChips, 100);
  assert.equal(bonusRedeemed.data.chips, 1250);
  const tooMuch = await alice.post("/api/wallet/withdraw", { amount: 1300, idem: "pr-wd-big" });
  assert.equal(tooMuch.status, 400);
  const flip = await alice.post("/api/games/dice", { bet: 10, direction: "over", target: 50, idem: "pr-dice" });
  assert.equal(flip.status, 200);
  const payout = flip.data.round.payout;
  const bonusCredit = Math.min(10, payout);
  assert.equal(flip.data.bonusChips, 100 - 10 + bonusCredit);
  assert.equal(flip.data.chips, 1250 + (payout - bonusCredit));
  close();
});

test("promo codes: same user cannot redeem twice even with uses left", async () => {
  const { env, alice, bob, close } = await setup({ ADMIN_UIDS: "mock:boss" });
  const boss = new Client(undefined, env);
  await boss.get("/api/mock/login?user=boss");
  const created = await boss.post("/api/admin/action", { action: "promo-create", type: "bonus", amount: 100, maxUses: 5, expiresDays: 1 });
  assert.equal(created.status, 200);
  const first = await alice.post("/api/wallet/promo", { code: created.data.code });
  assert.equal(first.status, 200);
  assert.equal(first.data.bonusChips, 100);
  assert.equal(first.data.promo.amount, 100);
  const second = await alice.post("/api/wallet/promo", { code: created.data.code });
  assert.equal(second.status, 400);
  const state = await alice.get("/api/state");
  assert.equal(state.data.bonusChips, 100);
  const bobRedeem = await bob.post("/api/wallet/promo", { code: created.data.code });
  assert.equal(bobRedeem.status, 200);
  assert.equal(bobRedeem.data.bonusChips, 100);
  close();
});

test("public player profile exposes stats without balances", async () => {
  const { alice, bob, close } = await setup();
  const bobState = await bob.get("/api/state");
  const profile = await alice.get(`/api/players/${bobState.data.user.id}`);
  assert.equal(profile.status, 200);
  assert.equal(profile.data.profile.handle, "bob");
  assert.equal(profile.data.profile.chips, undefined);
  assert.equal(profile.data.profile.coins, undefined);
  assert.equal(typeof profile.data.profile.stats.rounds, "number");
  const missing = await alice.get("/api/players/nope");
  assert.equal(missing.status, 404);
  close();
});

test("pvp coinflip duel: stakes to bank, dynamic rake taken, winner paid pot minus rake", async () => {
  const { alice, bob, close } = await setup();
  await alice.post("/api/wallet/deposit", { amount: 1000 });
  await bob.post("/api/wallet/deposit", { amount: 1000 });
  const created = await alice.post("/api/pvp/create", { game: "coinflip", bet: 100, choice: "heads" });
  assert.equal(created.status, 200);
  assert.equal(created.data.status, "open");
  assert.equal((await alice.get("/api/state")).data.chips, 900);
  const joined = await bob.post(`/api/pvp/${created.data.id}/join`, {});
  assert.equal(joined.status, 200);
  assert.equal(joined.data.status, "finished");
  assert.ok(joined.data.serverSeed.length > 0);
  const rakeBps = joined.data.rakeBps;
  assert.ok(rakeBps >= 0 && rakeBps <= 1000);
  const rake = Math.floor((200 * rakeBps) / 10000);
  const aliceState = await alice.get("/api/state");
  const bobState = await bob.get("/api/state");
  const winnerChips = joined.data.winnerId === aliceState.data.user.id ? aliceState.data.chips : bobState.data.chips;
  const loserChips = joined.data.winnerId === aliceState.data.user.id ? bobState.data.chips : aliceState.data.chips;
  assert.equal(winnerChips, 900 + (200 - rake));
  assert.equal(loserChips, 900);
  const again = await bob.post(`/api/pvp/${created.data.id}/join`, {});
  assert.equal(again.status, 400);
  close();
});

test("pvp cancel refunds creator stake; self-join and broke create rejected", async () => {
  const { alice, bob, close } = await setup();
  const broke = await alice.post("/api/pvp/create", { game: "durak", bet: 50 });
  assert.equal(broke.status, 400);
  await alice.post("/api/wallet/deposit", { amount: 1000 });
  const created = await alice.post("/api/pvp/create", { game: "durak", bet: 50 });
  assert.equal(created.status, 200);
  assert.equal((await alice.get("/api/state")).data.chips, 950);
  const selfJoin = await alice.post(`/api/pvp/${created.data.id}/join`, {});
  assert.equal(selfJoin.status, 400);
  const bobCancel = await bob.post(`/api/pvp/${created.data.id}/cancel`, {});
  assert.equal(bobCancel.status, 403);
  const cancelled = await alice.post(`/api/pvp/${created.data.id}/cancel`, {});
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.data.status, "cancelled");
  assert.equal((await alice.get("/api/state")).data.chips, 1000);
  const joinCancelled = await bob.post(`/api/pvp/${created.data.id}/join`, {});
  assert.equal(joinCancelled.status, 400);
  close();
});

test("pvp durak: dealt hands, turn order enforced, lead and take cycle", async () => {
  const { alice, bob, close } = await setup();
  await alice.post("/api/wallet/deposit", { amount: 1000 });
  await bob.post("/api/wallet/deposit", { amount: 1000 });
  const created = await alice.post("/api/pvp/create", { game: "durak", bet: 10 });
  assert.equal(created.status, 200);
  const joined = await bob.post(`/api/pvp/${created.data.id}/join`, {});
  assert.equal(joined.status, 200);
  assert.equal(joined.data.status, "active");
  assert.equal(joined.data.state.myCards.length, 6);
  const aliceView = await alice.get(`/api/pvp/${created.data.id}`);
  assert.equal(aliceView.data.state.myCards.length, 6);
  assert.notEqual(aliceView.data.state.turnIsMe, joined.data.state.turnIsMe);
  const attacker = aliceView.data.state.turnIsMe ? alice : bob;
  const defender = aliceView.data.state.turnIsMe ? bob : alice;
  const attackerView = aliceView.data.state.turnIsMe ? aliceView.data : joined.data;
  const leadCard = attackerView.state.legal.playable[0];
  assert.ok(leadCard);
  const badMove = await defender.post(`/api/pvp/${created.data.id}/move`, { action: "play", card: (await defender.get(`/api/pvp/${created.data.id}`)).data.state.myCards[0] });
  assert.equal(badMove.status, 400);
  const played = await attacker.post(`/api/pvp/${created.data.id}/move`, { action: "play", card: leadCard });
  assert.equal(played.status, 200);
  assert.equal(played.data.state.table[0].atk, leadCard);
  const took = await defender.post(`/api/pvp/${created.data.id}/move`, { action: "take" });
  assert.equal(took.status, 200);
  assert.equal(took.data.state.table.length, 0);
  assert.equal(took.data.state.myCards.length, 7);
  close();
});

test("pvp quick play: second player queues into a match with the first", async () => {
  const { alice, bob, close } = await setup();
  await alice.post("/api/wallet/deposit", { amount: 1000 });
  await bob.post("/api/wallet/deposit", { amount: 1000 });
  const q1 = await alice.post("/api/pvp/queue", { game: "war", bet: 10 });
  assert.equal(q1.status, 200);
  assert.equal(q1.data.matched, false);
  assert.equal(q1.data.queued, true);
  assert.equal((await alice.get("/api/state")).data.chips, 1000);
  const status1 = await alice.get("/api/pvp/queue/status");
  assert.equal(status1.data.queued, true);
  const wrongBet = await bob.post("/api/pvp/queue", { game: "war", bet: 25 });
  assert.equal(wrongBet.data.matched, false);
  const matched = await bob.post("/api/pvp/queue", { game: "war", bet: 10 });
  assert.equal(matched.status, 200);
  assert.equal(matched.data.matched, true);
  assert.equal(matched.data.match.status, "finished");
  assert.equal(matched.data.match.game, "war");
  const aliceStatus = await alice.get("/api/pvp/queue/status");
  assert.equal(aliceStatus.data.matched, true);
  assert.equal(aliceStatus.data.match.id, matched.data.match.id);
  const left = await bob.post("/api/pvp/queue/leave", {});
  assert.equal(left.status, 200);
  close();
});

test("withdrawal quote changes require confirmation and replay keeps the original fee", async t => {
  const { alice, close } = await setup();
  t.after(() => close());
  await alice.post("/api/wallet/deposit", {amount: 1000, idem: "quote-dep"});
  const path = "/api/wallet/withdraw";
  const request = {amount: 200, idem: "quote", expectedFeeBps: 200};
  assert.equal((await alice.post(path, request)).status, 409);
  assert.equal(await chipsOf(alice), 1000);
  const accepted = await alice.post(path, {...request, expectedFeeBps: 100});
  assert.equal(accepted.status, 200);
  assert.equal(accepted.data.withdrawal.fee, 2);
  const replay = await alice.post(path, request);
  assert.equal(replay.status, 200);
  assert.equal(replay.data.withdrawal.id, accepted.data.withdrawal.id);
  assert.equal(await chipsOf(alice), 800);
});

test("fractional deposit and withdrawal never round down silently", async t => {
  const { alice, close } = await setup();
  t.after(() => close());
  await alice.post("/api/wallet/deposit", {amount: 1000, idem: "integer"});
  for (const action of ["deposit", "withdraw"]) {
    const response = await alice.post("/api/wallet/" + action, {amount: 100.9, idem: action});
    assert.equal(response.status, 400);
    assert.equal(await chipsOf(alice), 1000);
  }
});

test("login page sees the configured mock mode", async t => {
  const { alice, env, close } = await setup();
  t.after(() => close());
  assert.equal((await alice.get("/api/health")).data.mock, true);
  env.MOCK_MARGY = "0";
  assert.equal((await alice.get("/api/health")).data.mock, false);
});

test("admin reserve changes reject invalid and stale submissions",async t=>{
  const {env,close}=await setup({ADMIN_UIDS:"mock:boss"});
  t.after(()=>close());
  const boss=new Client(undefined,env);
  await boss.get("/api/mock/login?user=boss");
  const save=(pct,expectedPct)=>boss.post("/api/admin/action",{action:"reserve-pct",pct,expectedPct});
  for(const n of [0,101,-1,50.2,null]) assert.equal((await save(n,50)).status,400);
  assert.equal((await save(35,50)).status,200);
  assert.equal((await save(40,50)).status,409);
  assert.equal((await boss.get("/api/admin/panel")).data.admin.overview.reservePct,35);
});

test("withdrawal positions follow row order within the same second",async t=>{
  const {sqlite,alice,bob,close}=await setup();
  t.after(()=>close());
  const insert=sqlite.prepare("INSERT INTO withdrawals(id,user_id,chips,fee,coins,status,created_at) VALUES (?,?,100,5,95,'queued',1234)");
  insert.run("first",(await alice.get("/api/state")).data.user.id);
  insert.run("second",(await bob.get("/api/state")).data.user.id);
  assert.equal((await alice.get("/api/state")).data.queuePosition,1);
  assert.equal((await bob.get("/api/state")).data.queuePosition,2);
});

test("state exposes the withdrawal limit and the effective fixed fee", async t => {
  const {alice,close}=await setup({MAX_WITHDRAW:"750",WITHDRAW_FEE_BPS:"1100"});
  t.after(close);
  const {config}= (await alice.get("/api/state")).data;
  assert.equal(config.maxWithdraw,750);
  assert.equal(config.withdrawFeeBps,1000);
  assert.equal(config.withdrawFeeRefreshAt,null);
});

test("active hands survive history pagination without exposing other players or hidden cards", async t => {
  const {alice,bob,env,close}=await setup();
  t.after(close);
  await alice.post("/api/wallet/deposit",{amount:1000,idem:"resume-deposit"});
  const hand=(await alice.post("/api/games/hilo/start",{bet:10,idem:"resume-hand"})).data.round;
  await env.DB.prepare(`WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<26)
    INSERT INTO rounds(id,user_id,game,bet,status,created_at)
    SELECT 'later-'||n,user_id,'dice',10,'settled',created_at+n FROM rounds,seq WHERE id=?`).bind(hand.id).run();
  const state=(await alice.get("/api/state")).data;
  assert.equal(state.rounds.length,25);
  assert.ok(!state.rounds.some(r=>r.id===hand.id));
  assert.deepEqual(state.activeRounds,[hand]);
  assert.equal(state.activeRounds[0].state.secondRank,undefined);
  assert.deepEqual((await bob.get("/api/state")).data.activeRounds,[]);
  const done=await alice.post("/api/games/hilo/guess",{id:hand.id,dir:"higher"});
  assert.deepEqual(done.data.activeRounds,[]);
});
