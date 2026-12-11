import * as M from "./margy.js";
import * as G from "./games.js";
import {
  decryptToken,
  encryptToken,
  clearCookie,
  cookie,
  parseCookies,
  randomId,
} from "./crypto.js";
import { floatStream, randomHex, sha256Hex } from "./fair.js";
import { createDurakGame, durakPlay, durakBita, durakTake, durakLegalMoves, durakTimeout, playDiceDuel, playWar, resolveCoinflip } from "./pvp.js";
import { feeRefreshAt, hourlyWithdrawFeeBps } from "./fees.js";

const SEC = 1000;
const SESSION_TTL = 30 * 24 * 3600;

class HttpError extends Error {
  constructor(message, status = 400, code = "bad_request") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function num(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function config(env) {
  return {
    appName: env.APP_NAME || "Слоты 67",
    minBet: num(env.MIN_BET, 5),
    maxBet: num(env.MAX_BET, 100),
    dailyWager: num(env.DAILY_WAGER, 5000),
    maxWin: num(env.MAX_WIN, 2000),
    minDeposit: num(env.MIN_DEPOSIT, 50),
    minWithdraw: num(env.MIN_WITHDRAW, 50),
    maxDeposit: Math.max(0, Math.floor(num(env.MAX_DEPOSIT, 10000000))),
    maxWithdraw: Math.max(0, Math.floor(num(env.MAX_WITHDRAW, 10000000))),
    withdrawFeeBps: env.WITHDRAW_FEE_BPS === undefined ? null : num(env.WITHDRAW_FEE_BPS, 100),
    mock: env.MOCK_MARGY === "1",
    adminUids: String(env.ADMIN_UIDS || "")
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean),
  };
}

const nowSec = () => Math.floor(Date.now() / 1000);
const nowMs = () => Date.now();

function dayKey() {
  return new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

async function readJson(request) {
  const type = request.headers.get("Content-Type") || "";
  if (!type.includes("application/json")) throw new HttpError("Нужен JSON", 415, "content_type");
  const MAX_BODY = 65536;
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > MAX_BODY) throw new HttpError("Тело запроса слишком большое", 413, "too_large");
  const text = await request.text();
  if (text.length > MAX_BODY) throw new HttpError("Тело запроса слишком большое", 413, "too_large");
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpError("Некорректное тело запроса", 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return {};
  return body;
}

function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return request.method !== "POST";
  try {
    return origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

const q = {
  one: (db, sql, ...args) => db.prepare(sql).bind(...args).first(),
  all: (db, sql, ...args) => db.prepare(sql).bind(...args).all(),
  run: (db, sql, ...args) => db.prepare(sql).bind(...args).run(),
};

async function loadUser(request, env) {
  const cookies = parseCookies(request);
  const authHeader = request.headers.get("Authorization") || "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const token = bearer || cookies.mc_session;
  if (!token) return null;
  const hash = await sha256Hex(token);
  const row = await q.one(
    env.DB,
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`,
    hash,
    nowSec()
  );
  return row || null;
}

async function makeSession(env, userId) {
  const token = randomHex(24);
  const hash = await sha256Hex(token);
  const t = nowSec();
  await q.run(
    env.DB,
    "INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
    hash,
    userId,
    t,
    t + SESSION_TTL
  );
  await q.run(env.DB, "DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?", userId, hash);
  return token;
}

function authError(env) {
  return json(
    {
      error: "login_required",
      message: "Войдите через Margy ID",
      loginUrl: "/auth/start",
      mock: config(env).mock,
    },
    401
  );
}

async function requireUser(request, env) {
  const user = await loadUser(request, env);
  if (!user) throw new HttpError("login_required", 401, "login_required");
  return user;
}

function clientIp(request) {
  return request.headers.get("CF-Connecting-IP")?.trim() || "unknown";
}

async function enforceRate(env, key, limit, windowSec = 60) {
  const now = nowSec();
  const bucket = Math.floor(now / windowSec);
  const row = await q.one(
    env.DB,
    "INSERT INTO rate_hits (bucket_key, hits, reset_at) VALUES (?, 1, ?) ON CONFLICT(bucket_key) DO UPDATE SET hits = hits + 1 RETURNING hits",
    `${key}:${bucket}`,
    (bucket + 1) * windowSec
  );
  if ((row?.hits || 0) > limit) {
    throw new HttpError("Слишком много запросов. Подожди минуту.", 429, "rate_limited");
  }
}

function isAdmin(env, user) {
  return !!user && config(env).adminUids.includes(String(user.margy_uid || ""));
}

async function requireAdmin(env, user) {
  if (!isAdmin(env, user)) throw new HttpError("Доступ запрещён", 403, "forbidden");
}

async function auditAdmin(env, actor, action, target, details) {
  await q.run(
    env.DB,
    "INSERT INTO admin_actions (id, actor_uid, action, target, details, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    randomId(),
    String(actor.margy_uid || ""),
    action,
    String(target || ""),
    JSON.stringify(details || {}).slice(0, 500),
    nowSec()
  );
}

async function ensureWallet(env, userId) {
  await q.run(
    env.DB,
    "INSERT INTO wallets (user_id, chips, updated_at) VALUES (?, 0, ?) ON CONFLICT(user_id) DO NOTHING",
    userId,
    nowSec()
  );
}

async function appRow(env) {
  return q.one(env.DB, "SELECT * FROM app WHERE id = 1");
}

async function reserveState(env) {
  const db = env.DB;
  const app = (await appRow(env)) || { budget_local: 0 };
  const chips = (await q.one(db, "SELECT COALESCE(SUM(chips), 0) AS total FROM wallets")).total || 0;
  const pending =
    (await q.one(
      db,
      "SELECT COALESCE(SUM(coins), 0) AS total FROM withdrawals WHERE status IN ('queued', 'processing', 'review')"
    )).total || 0;
  const pvpEscrow =
    (await q.one(
      db,
      "SELECT COALESCE(SUM(CASE WHEN status = 'open' THEN bet WHEN status = 'active' THEN bet * 2 ELSE 0 END), 0) AS total FROM pvp_matches"
    )).total || 0;
  const exposure =
    (await q.one(
      db,
      "SELECT COALESCE(SUM(max_payout), 0) AS total FROM rounds WHERE status IN ('running', 'settling') AND (demo = 0 OR demo IS NULL)"
    )).total || 0;
  const obligations = chips + pending + pvpEscrow;
  const reserve = app.budget_local - obligations;
  return {
    budget: app.budget_local,
    chips,
    pending,
    pvpEscrow,
    obligations,
    exposure,
    reserve,
    available: reserve - exposure,
  };
}

async function syncBudget(env, force = false) {
  const cfg = config(env);
  const app = await appRow(env);
  if (cfg.mock) {
    if (!app || app.budget_at === 0) {
      await q.run(env.DB, "UPDATE app SET budget_local = ?, budget_at = ? WHERE id = 1", 100000, nowSec());
    }
    return;
  }
  if (!env.MARGY_CLIENT_ID || !env.MARGY_CLIENT_SECRET) return;
  if (!force && app && app.budget_at && nowSec() - app.budget_at < 60) return;
  try {
    const value = await M.appBudget(env);
    if (value !== null) {
      await q.run(
        env.DB,
        "UPDATE app SET budget_local = ?, budget_cached = ?, budget_at = ? WHERE id = 1",
        value,
        value,
        nowSec()
      );
    }
  } catch (error) {
    console.log("budget sync failed:", error.message);
  }
}

async function syncCoins(env, user, force = false) {
  if (user.mock) return user.coins || 0;
  if (!force && user.coins_at && nowSec() - user.coins_at < 45) return user.coins || 0;
  try {
    const token = await decryptToken(env, user.access_token);
    if (!token) return user.coins || 0;
    const balance = await M.coinBalance(env, token);
    await q.run(
      env.DB,
      "UPDATE users SET coins = ?, coins_at = ? WHERE id = ?",
      balance,
      nowSec(),
      user.id
    );
    return balance;
  } catch (error) {
    if (error.status === 401) {
      await q.run(env.DB, "UPDATE users SET access_token = '' WHERE id = ?", user.id);
    }
    return user.coins || 0;
  }
}

async function userToken(env, user) {
  const token = user.mock ? "" : await decryptToken(env, user.access_token);
  if (!user.mock && !token) throw new HttpError("Сессия Margy ID истекла, войдите снова", 401, "relogin");
  return token;
}

async function coinSpend(env, user, amount, note) {
  if (user.mock) {
    const res = await q.run(
      env.DB,
      "UPDATE users SET coins = coins - ?, coins_at = ? WHERE id = ? AND coins >= ?",
      amount,
      nowSec(),
      user.id,
      amount
    );
    if (!res.meta.changes) throw new HttpError("Недостаточно коинов", 400, "coins");
    return { balance: (user.coins || 0) - amount };
  }
  const token = await userToken(env, user);
  const data = await M.spendCoins(env, token, amount, note);
  return data;
}

async function coinGrant(env, user, amount, note) {
  if (user.mock) {
    return { balance: (user.coins || 0) + amount };
  }
  const token = await userToken(env, user);
  return M.grantCoins(env, token, amount, note);
}

async function fairFor(env, user) {
  const db = env.DB;
  let row = user;
  for (let attempt = 0; attempt < 3; attempt++) {
    const nonce = (row.nonce || 0) + 1;
    const updated = await q.run(
      db,
      "UPDATE users SET nonce = ?, client_seed = CASE WHEN client_seed = '' THEN ? ELSE client_seed END WHERE id = ? AND nonce = ?",
      nonce,
      randomHex(8),
      row.id,
      row.nonce || 0
    );
    if (updated.meta.changes) {
      row = { ...row, nonce, client_seed: row.client_seed || "" };
      break;
    }
    row = await q.one(db, "SELECT * FROM users WHERE id = ?", row.id);
  }
  const serverSeed = randomHex(32);
  const serverSeedHash = await sha256Hex(serverSeed);
  const clientSeed = row.client_seed || randomHex(8);
  if (!row.client_seed) {
    await q.run(env.DB, "UPDATE users SET client_seed = ? WHERE id = ?", clientSeed, row.id);
  }
  return { serverSeed, serverSeedHash, clientSeed, nonce: row.nonce };
}

async function dailyLimit(env, userId) {
  const day = dayKey();
  const row =
    (await q.one(env.DB, "SELECT * FROM limits WHERE user_id = ? AND day = ?", userId, day)) || {
      wagered: 0,
      won: 0,
      lost: 0,
    };
  return { ...row, day, limit: config(env).dailyWager };
}

function checkBet(env, user, bet) {
  const cfg = config(env);
  const amount = Math.floor(Number(bet));
  if (!Number.isFinite(amount) || amount <= 0) throw new HttpError("Ставка должна быть числом", 400);
  if (amount < cfg.minBet) throw new HttpError(`Минимальная ставка — ${cfg.minBet} фишек`, 400);
  if (amount > cfg.maxBet) throw new HttpError(`Максимальная ставка — ${cfg.maxBet} фишек`, 400);
  if (user.self_exclude_until && nowSec() < user.self_exclude_until) {
    throw new HttpError("Вы поставили паузу. Загляните позже", 403, "self_excluded");
  }
  return amount;
}

async function checkDaily(env, userId, bet) {
  const cfg = config(env);
  const day = await dailyLimit(env, userId);
  if (day.wagered + bet > cfg.dailyWager) {
    throw new HttpError(`Дневной лимит — ${cfg.dailyWager} фишек`, 400, "limit");
  }
}

async function debitChips(env, userId, amount, demo = false) {
  const col = demo ? "demo_chips" : "chips";
  const res = await q.run(
    env.DB,
    `UPDATE wallets SET ${col} = ${col} - ?, updated_at = ? WHERE user_id = ? AND ${col} >= ?`,
    amount,
    nowSec(),
    userId,
    amount
  );
  if (!res.meta.changes) throw new HttpError("Недостаточно фишек — пополните", 400, "chips");
}

async function creditChips(env, userId, amount, demo = false) {
  if (amount <= 0) return;
  const col = demo ? "demo_chips" : "chips";
  await q.run(
    env.DB,
    `UPDATE wallets SET ${col} = ${col} + ?, updated_at = ? WHERE user_id = ?`,
    amount,
    nowSec(),
    userId
  );
}

function reservePct(app) {
  const pct = Math.floor(Number(app && app.reserve_pct) || 50);
  return Math.max(1, Math.min(100, pct));
}

async function availableCap(env, bet) {
  const cfg = config(env);
  const state = await reserveState(env);
  if (state.available < cfg.minBet) {
    throw new HttpError("Банк казино временно не принимает ставки", 409, "reserve");
  }
  const pct = reservePct(await appRow(env));
  const cap = Math.min(cfg.maxWin, Math.floor((state.available * pct) / 100));
  if (cap < bet) {
    throw new HttpError("Банк казино сейчас не покрывает такую ставку", 409, "reserve");
  }
  return cap;
}

// Atomic exposure reservation: budget minus every live obligation minus the
// already-reserved exposure must cover the new round's max_payout. The
// conditional UPDATE is the gate (checked via meta.changes before any batch).
const EXPOSURE_FREE_SQL =
  "COALESCE((SELECT budget_local FROM app WHERE id = 1), 0) - (SELECT COALESCE(SUM(chips), 0) FROM wallets) - " +
  "(SELECT COALESCE(SUM(coins), 0) FROM withdrawals WHERE status IN ('queued', 'processing', 'review')) - " +
  "(SELECT COALESCE(SUM(bet), 0) FROM pvp_matches WHERE status = 'open') - " +
  "(SELECT COALESCE(SUM(bet * 2), 0) FROM pvp_matches WHERE status = 'active') - exposure_reserved";

async function tryReserveExposure(env, desired) {
  const amount = Math.max(0, Math.floor(desired || 0));
  if (!amount) return 0;
  await q.run(env.DB, "INSERT OR IGNORE INTO counters (id, exposure_reserved) VALUES (1, 0)");
  const res = await q.run(
    env.DB,
    `UPDATE counters SET exposure_reserved = exposure_reserved + ? WHERE id = 1 AND (${EXPOSURE_FREE_SQL}) >= ?`,
    amount,
    amount
  );
  return res.meta && res.meta.changes === 1 ? amount : 0;
}

async function reserveExposure(env, desired, bet) {
  const first = await tryReserveExposure(env, desired);
  if (first) return first;
  const state = await reserveState(env);
  const retryDesired = Math.max(0, Math.floor(state.available || 0));
  if (!retryDesired || retryDesired < bet) {
    throw new HttpError("Банк казино сейчас не покрывает такую ставку", 409, "reserve");
  }
  const second = await tryReserveExposure(env, retryDesired);
  if (!second) {
    throw new HttpError("Банк казино сейчас не покрывает такую ставку", 409, "reserve");
  }
  return second;
}

async function releaseExposure(env, amount) {
  const value = Math.max(0, Math.floor(amount || 0));
  if (!value) return;
  await q.run(env.DB, "UPDATE counters SET exposure_reserved = MAX(0, exposure_reserved - ?) WHERE id = 1", value);
}

async function reconcileExposureCounter(env) {
  await q.run(env.DB, "INSERT OR IGNORE INTO counters (id, exposure_reserved) VALUES (1, 0)");
  const row = await q.one(env.DB, "SELECT exposure_reserved FROM counters WHERE id = 1");
  const sum =
    (await q.one(
      env.DB,
      "SELECT COALESCE(SUM(max_payout), 0) AS total FROM rounds WHERE status IN ('running', 'settling') AND (demo = 0 OR demo IS NULL)"
    )).total || 0;
  const current = Math.max(0, Math.floor(row?.exposure_reserved || 0));
  const target = Math.max(0, Math.floor(sum || 0));
  if (current !== target) {
    await q.run(env.DB, "UPDATE counters SET exposure_reserved = ? WHERE id = 1 AND exposure_reserved = ?", target, current);
  }
}

function sanitizeRound(row) {
  const base = {
    id: row.id,
    game: row.game,
    demo: !!row.demo,
    bet: row.bet,
    status: row.status,
    payout: row.payout,
    multiplier: row.multiplier,
    createdAt: row.created_at,
    settledAt: row.settled_at,
    serverSeedHash: row.server_seed_hash,
    clientSeed: row.client_seed,
    nonce: row.nonce,
  };
  let state = {};
  try {
    state = JSON.parse(row.state_json || "{}");
  } catch {}
  let result = {};
  try {
    result = JSON.parse(row.result_json || "{}");
  } catch {}

  if (row.status === "settled") {
    base.result = result;
    base.serverSeed = row.server_seed;
  } else if (row.game === "crash") {
    base.state = { startAt: state.startAt || 0, autoTarget: state.autoTarget || 0 };
  } else if (row.game === "mines") {
    base.state = {
      mines: state.mines,
      picks: state.picks || [],
      multiplier: state.multiplier || 1,
      nextMultiplier: state.nextMultiplier || 0,
      remaining: state.remaining || null,
    };
  } else if (row.game === "blackjack") {
    base.state = {
      player: Array.isArray(state.player) ? state.player : [],
      dealerUp: (state.dealer || [])[0] || null,
      dealerCount: (state.dealer || []).length,
      playerValue: state.player ? G.bjValue(state.player).total : 0,
    };
  } else if (row.game === "hilo") {
    base.state = {
      baseCard: state.baseCard || null,
      multHigher: state.multHigher || 0,
      multLower: state.multLower || 0,
    };
  } else if (row.game === "coinflip") {
    base.state = { choice: state.choice || "heads" };
  }
  return base;
}

async function crashDeadline(row) {
  let result = {};
  let state = {};
  try {
    result = JSON.parse(row.result_json || "{}");
  } catch {}
  try {
    state = JSON.parse(row.state_json || "{}");
  } catch {}
  const point = Number(result.crashPoint) || 1;
  const startAt = Number(state.startAt) || row.created_at * 1000;
  return { point, startAt, crashAt: startAt + G.crashDuration(point) * 1000 };
}

async function claimRound(env, roundId) {
  const res = await q.run(
    env.DB,
    "UPDATE rounds SET status = 'settling' WHERE id = ? AND status = 'running'",
    roundId
  );
  return res.meta.changes === 1;
}

async function finalizeRound(env, round, payout, result, multiplier) {
  const db = env.DB;
  const t = nowSec();
  // Callers claim first (running -> settling); re-read so bet/max_payout/
  // bonus_used reflect later DB writes (e.g. blackjack double) and refuse
  // to settle a round that is no longer ours to settle.
  const fresh = await q.one(db, "SELECT * FROM rounds WHERE id = ?", round.id);
  if (!fresh || fresh.status !== "settling") {
    throw new HttpError("Игра уже завершена", 409);
  }
  const eff = fresh;
  const cap = Math.max(0, Math.floor(eff.max_payout || 0));
  const finalPayout = Math.max(0, Math.min(Math.floor(payout), cap));
  const bet = Math.floor(eff.bet);
  const won = Math.max(0, finalPayout - bet);
  const lost = Math.max(0, bet - finalPayout);
  const bonusUsed = Math.max(0, Math.floor(eff.bonus_used || 0));
  const bonusCredit = !eff.demo && bonusUsed > 0 ? Math.min(bonusUsed, finalPayout) : 0;
  const realCredit = eff.demo ? finalPayout : finalPayout - bonusCredit;
  const walletCol = eff.demo ? "demo_chips" : "chips";
  const batch = [
    db.prepare(
      "UPDATE rounds SET status = 'settled', payout = ?, result_json = ?, multiplier = ?, settled_at = ? WHERE id = ? AND status = 'settling'"
    ).bind(finalPayout, JSON.stringify(result), multiplier || 0, t, eff.id),
    db.prepare(
      `UPDATE wallets SET ${walletCol} = ${walletCol} + ?, bonus_chips = bonus_chips + ?, updated_at = ? WHERE user_id = ?`
    ).bind(realCredit, bonusCredit, t, eff.user_id),
  ];
  if (!eff.demo) {
    batch.push(
      db.prepare(
        `INSERT INTO limits (user_id, day, wagered, won, lost) VALUES (?, ?, 0, ?, ?)
         ON CONFLICT(user_id, day) DO UPDATE SET won = won + excluded.won, lost = lost + excluded.lost`
      ).bind(eff.user_id, dayKey(), won, lost),
      db.prepare(
        "INSERT INTO ledger (id, user_id, kind, delta, ref, note, created_at, idem) VALUES (?, ?, 'game_settle', ?, ?, ?, ?, ?)"
      ).bind(
        randomId(),
        eff.user_id,
        finalPayout - bet,
        eff.id,
        `bonus_used=${bonusUsed},bonus_credit=${bonusCredit},real_credit=${realCredit}`,
        t,
        `game:${eff.id}:settle`
      )
    );
    if (cap > 0) {
      batch.push(
        db.prepare("UPDATE counters SET exposure_reserved = MAX(0, exposure_reserved - ?) WHERE id = 1").bind(cap)
      );
    }
  }
  await db.batch(batch);
  return { ...eff, status: "settled", payout: finalPayout, result_json: JSON.stringify(result), multiplier, settled_at: t };
}

async function settleStaleCrash(env, userId = "") {
  const sql = userId
    ? "SELECT * FROM rounds WHERE user_id = ? AND game = 'crash' AND status = 'running'"
    : "SELECT * FROM rounds WHERE game = 'crash' AND status = 'running'";
  const rows = (await (userId ? q.all(env.DB, sql, userId) : q.all(env.DB, sql))).results || [];
  for (const row of rows) {
    let stored = {};
    try { stored = JSON.parse(row.result_json || "{}"); } catch {}
    if (!Number(stored.crashPoint)) continue;
    const deadline = await crashDeadline(row);
    let storedState = {};
    try { storedState = JSON.parse(row.state_json || "{}"); } catch {}
    const autoTarget = Number(storedState.autoTarget) || 0;
    const currentMult = G.crashMultiplierAt(nowMs() - deadline.startAt);
    if (autoTarget && autoTarget <= deadline.point && currentMult >= autoTarget) {
      if (!(await claimRound(env, row.id))) continue;
      const payout = Math.floor(row.bet * autoTarget);
      await finalizeRound(env, row, payout, { crashPoint: deadline.point, win: true, auto: true, cashoutAt: autoTarget }, autoTarget);
      continue;
    }
    if (nowMs() < deadline.crashAt) continue;
    if (!(await claimRound(env, row.id))) continue;
    await finalizeRound(env, row, 0, { crashPoint: deadline.point, win: false }, 1);
  }
}

async function settleStuckInstant(env) {
  const rows =
    (await q.all(
      env.DB,
      "SELECT * FROM rounds WHERE game IN ('dice', 'slots', 'roulette', 'coinflip') AND status = 'running' AND created_at < ? LIMIT 20",
      nowSec() - 120
    )).results || [];
  for (const row of rows) {
    if (!(await claimRound(env, row.id))) continue;
    await finalizeRound(env, row, row.bet, { recovered: true }, 1);
  }
}

async function settleStuckRounds(env) {
  const rows =
    (await q.all(
      env.DB,
      "SELECT * FROM rounds WHERE game IN ('blackjack', 'mines', 'hilo') AND status IN ('running', 'settling') AND created_at < ? LIMIT 20",
      nowSec() - 600
    )).results || [];
  for (const row of rows) {
    try {
      // 'settling' rows are stale claims whose owner died after claiming;
      // finalizeRound re-verifies the settling state before crediting.
      if (row.status === "running" && !(await claimRound(env, row.id))) continue;
      await finalizeRound(env, row, row.bet, { recovered: true, stuckRefund: true }, 1);
    } catch {
      continue;
    }
  }
}

async function settleCrashMissingPoint(env) {
  const rows =
    (await q.all(
      env.DB,
      "SELECT * FROM rounds WHERE game = 'crash' AND status IN ('running', 'settling') AND created_at < ? LIMIT 20",
      nowSec() - 600
    )).results || [];
  for (const row of rows) {
    let stored = {};
    try { stored = JSON.parse(row.result_json || "{}"); } catch {}
    if (Number(stored.crashPoint)) continue;
    try {
      if (row.status === "running" && !(await claimRound(env, row.id))) continue;
      await finalizeRound(env, row, row.bet, { recovered: true, stuckRefund: true, missingCrashPoint: true }, 1);
    } catch {
      continue;
    }
  }
}

async function processQueue(env) {
  const cfg = config(env);
  for (let i = 0; i < 8; i++) {
    const state = await reserveState(env);
    if (state.available < 0) return;
    const row = await q.one(
      env.DB,
      "SELECT * FROM withdrawals WHERE status = 'queued' ORDER BY created_at ASC, rowid ASC LIMIT 1"
    );
    if (!row) return;
    if (row.grant_state === "unknown") {
      await q.run(
        env.DB,
        "UPDATE withdrawals SET status = 'review', error = 'grant_unknown: manual Margy reconciliation required' WHERE id = ? AND status = 'queued'",
        row.id
      );
      continue;
    }
    const claimed = await q.run(
      env.DB,
      "UPDATE withdrawals SET status = 'processing', claimed_at = ? WHERE id = ? AND status = 'queued'",
      nowSec(),
      row.id
    );
    if (!claimed.meta.changes) continue;
    const user = await q.one(env.DB, "SELECT * FROM users WHERE id = ?", row.user_id);
    if (!user) {
      await q.run(env.DB, "UPDATE withdrawals SET status = 'review', error = 'no_user' WHERE id = ?", row.id);
      continue;
    }
    const sentMark = await q.run(
      env.DB,
      "UPDATE withdrawals SET grant_state = 'sent', grant_attempts = COALESCE(grant_attempts, 0) + 1 WHERE id = ? AND status = 'processing'",
      row.id
    );
    if (!sentMark.meta || sentMark.meta.changes !== 1) continue;
    try {
      const data = await coinGrant(env, user, row.coins, `wd:${row.id}`);
      const margin = Math.max(0, Number(row.fee) || 0);
      const ref = String(data.reference || data.id || data.tx || "");
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE withdrawals SET status = 'paid', grant_state = 'confirmed', paid_at = ?, margy_ref = ? WHERE id = ? AND status = 'processing'"
        ).bind(nowSec(), ref, row.id),
        env.DB.prepare(
          "INSERT INTO ledger (id, user_id, kind, delta, ref, note, created_at, idem) VALUES (?, ?, 'withdraw', ?, ?, ?, ?, ?)"
        ).bind(
          randomId(),
          row.user_id,
          row.coins,
          row.id,
          `Вывод фишек, комиссия ${margin}`,
          nowSec(),
          `wd:${row.id}`
        ),
        env.DB.prepare("UPDATE users SET coins = coins + ?, coins_at = ? WHERE id = ?").bind(
          row.coins,
          nowSec(),
          row.user_id
        ),
        env.DB.prepare("UPDATE app SET budget_local = budget_local - ? WHERE id = 1").bind(row.coins),
      ]);
    } catch (error) {
      await q.run(
        env.DB,
        "UPDATE withdrawals SET status = 'review', grant_state = 'unknown', error = ? WHERE id = ?",
        String(error.message || error).slice(0, 200),
        row.id
      );
      continue;
    }
  }
}

async function upsertUser(env, info, accessToken, scope, mock = false) {
  const db = env.DB;
  const parsed = M.parseUser(info);
  const uid = parsed.uid || (mock ? "mock:" + randomHex(6) : "");
  if (!uid) throw new HttpError("Margy ID не вернул пользователя", 502, "userinfo");
  let row = await q.one(db, "SELECT * FROM users WHERE margy_uid = ?", uid);
  const t = nowSec();
  const encrypted = accessToken ? await encryptToken(env, accessToken) : "";
  const badgesJson = parsed.badges.length ? JSON.stringify(parsed.badges) : "";
  const frameJson = parsed.frame ? JSON.stringify(parsed.frame) : "";
  const fontJson = parsed.font ? JSON.stringify(parsed.font) : "";
  if (!row) {
    const id = randomId();
    await q.run(
      db,
      `INSERT INTO users (id, margy_uid, handle, nickname, avatar, badges_json, frame_json, font_json, access_token, scope, client_seed, mock, created_at, last_seen)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      uid,
      parsed.handle,
      parsed.nickname || parsed.handle || "Игрок",
      parsed.avatar,
      badgesJson,
      frameJson,
      fontJson,
      encrypted,
      scope || "",
      randomHex(8),
      mock ? 1 : 0,
      t,
      t
    );
    row = await q.one(db, "SELECT * FROM users WHERE id = ?", id);
  } else {
    await q.run(
      db,
      `UPDATE users SET handle = ?, nickname = ?, avatar = ?, badges_json = CASE WHEN ? = '' THEN badges_json ELSE ? END,
       frame_json = CASE WHEN ? = '' THEN frame_json ELSE ? END, font_json = CASE WHEN ? = '' THEN font_json ELSE ? END,
       access_token = CASE WHEN ? = '' THEN access_token ELSE ? END, scope = ?, mock = ?, last_seen = ? WHERE id = ?`,
      parsed.handle || row.handle,
      parsed.nickname || row.nickname,
      parsed.avatar || row.avatar,
      badgesJson,
      badgesJson,
      frameJson,
      frameJson,
      fontJson,
      fontJson,
      encrypted,
      encrypted,
      scope || row.scope,
      mock ? 1 : row.mock,
      t,
      row.id
    );
    row = await q.one(db, "SELECT * FROM users WHERE id = ?", row.id);
  }
  await ensureWallet(env, row.id);
  return row;
}

async function statePayload(env, user, extra = {}) {
  await ensureWallet(env, user.id);
  await settleStaleCrash(env, user.id);
  const cfg = config(env);
  const feeNow = nowSec();
  const feeBps = cfg.withdrawFeeBps ?? (await hourlyWithdrawFeeBps(env.TOKEN_KEY, feeNow));
  const fresh = await q.one(env.DB, "SELECT * FROM users WHERE id = ?", user.id);
  const coins = await syncCoins(env, fresh, false);
  const wallet = await q.one(env.DB, "SELECT * FROM wallets WHERE user_id = ?", fresh.id);
  const reserve = await reserveState(env);
  const appRowNow = await appRow(env);
  const day = await dailyLimit(env, fresh.id);
  const rounds = (await q.all(
    env.DB,
    "SELECT * FROM rounds WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 25",
    fresh.id
  )).results || [];
  const withdrawals = (await q.all(
    env.DB,
    "SELECT id, chips, fee, coins, status, created_at, paid_at, error FROM withdrawals WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 15",
    fresh.id
  )).results || [];
  const queuePosition = withdrawals.filter((w) => w.status === "queued").length
    ? (await q.one(
        env.DB,
        "SELECT COUNT(*) AS n FROM withdrawals WHERE status IN ('queued', 'processing') AND created_at <= ?",
        withdrawals.find((w) => w.status === "queued").created_at
      )).n
    : 0;
  let badges = [];
  try {
    const stored = JSON.parse(fresh.badges_json || "[]");
    if (Array.isArray(stored)) badges = stored.slice(0, 100);
  } catch {}
  const readCosmetic = (value) => {
    try {
      const parsedCosmetic = JSON.parse(value || "{}");
      return parsedCosmetic && typeof parsedCosmetic === "object" && !Array.isArray(parsedCosmetic) && Object.keys(parsedCosmetic).length
        ? parsedCosmetic
        : null;
    } catch {
      return null;
    }
  };
  const frame = readCosmetic(fresh.frame_json);
  const font = readCosmetic(fresh.font_json);
  const boardRows =
    (await q.all(
      env.DB,
      "SELECT l.user_id, u.margy_uid, u.mock, u.handle, u.nickname, u.avatar, l.wagered, l.won FROM limits l JOIN users u ON u.id = l.user_id WHERE l.day = ? ORDER BY l.wagered DESC, l.won DESC LIMIT 10",
      day.day
    )).results || [];
  const recentRows =
    (await q.all(
      env.DB,
      "SELECT r.id, r.game, r.bet, r.payout, r.multiplier, r.demo, r.created_at, u.id AS user_id, u.margy_uid, u.mock, u.nickname, u.handle, u.avatar " +
        "FROM rounds r JOIN users u ON u.id = r.user_id WHERE r.status = 'settled' AND (r.demo = 0 OR r.demo IS NULL) AND r.created_at >= ? ORDER BY r.settled_at DESC, r.rowid DESC LIMIT 12",
      nowSec() - 300
    )).results || [];
  const recentRounds = recentRows.map((row) => ({
    id: row.id,
    game: row.game,
    bet: row.bet,
    payout: row.payout,
    multiplier: row.multiplier,
    demo: !!row.demo,
    createdAt: row.created_at,
    userId: row.user_id,
    nickname: row.nickname,
    handle: row.handle,
    avatar: row.avatar,
    admin: isAdmin(env, row),
  }));
  const leaderboard = boardRows.map((row) => ({
    id: row.user_id,
    nickname: row.nickname,
    handle: row.handle,
    avatar: row.avatar,
    wagered: row.wagered,
    won: row.won,
    me: row.user_id === fresh.id,
    admin: isAdmin(env, row),
  }));
  const myRank = day.wagered > 0
    ? (await q.one(env.DB, "SELECT COUNT(*) AS n FROM limits WHERE day = ? AND wagered > ?", day.day, day.wagered)).n + 1
    : null;
  const effectiveMaxWin = Math.max(0, Math.min(cfg.maxWin, Math.floor((reserve.available * reservePct(appRowNow)) / 100)));

  return {
    ok: true,
    config: {
      appName: cfg.appName,
      minBet: cfg.minBet,
      maxBet: cfg.maxBet,
      dailyWager: cfg.dailyWager,
      maxWin: effectiveMaxWin,
      minDeposit: cfg.minDeposit,
      minWithdraw: cfg.minWithdraw,
      withdrawFeeBps: feeBps,
      withdrawFeeRefreshAt: feeRefreshAt(feeNow),
      paused: !!(appRowNow && appRowNow.paused),
      pauseText: (appRowNow && appRowNow.pause_text) || "",
      mock: cfg.mock,
    },
    user: {
      id: fresh.id,
      nickname: fresh.nickname,
      handle: fresh.handle,
      avatar: fresh.avatar,
      badges,
      frame,
      font,
      isAdmin: isAdmin(env, fresh),
      clientSeed: fresh.client_seed,
      selfExcludeUntil: fresh.self_exclude_until,
    },
    chips: fresh.demo_mode ? (wallet ? wallet.demo_chips || 0 : 0) : wallet ? wallet.chips : 0,
    demoMode: !!fresh.demo_mode,
    realChips: wallet ? wallet.chips : 0,
    demoChips: wallet ? wallet.demo_chips || 0 : 0,
    bonusChips: wallet ? wallet.bonus_chips || 0 : 0,
    coins,
    ...(isAdmin(env, fresh) || config(env).mock ? { budget: reserve } : {}),
    day,
    rounds: rounds.map(sanitizeRound),
    withdrawals,
    queuePosition,
    leaderboard,
    recentRounds,
    myRank,
    ...extra,
  };
}

async function handleState(env, user) {
  await syncBudget(env);
  return statePayload(env, user);
}

async function handleAdminPanel(env, user, url) {
  await requireAdmin(env, user);
  const cfg = config(env);
  const feeBps = cfg.withdrawFeeBps ?? (await hourlyWithdrawFeeBps(env.TOKEN_KEY));
  const reserve = await reserveState(env);
  const day = dayKey();
  const totals =
    (await q.one(
      env.DB,
      "SELECT COALESCE(SUM(wagered), 0) AS wagered, COALESCE(SUM(won), 0) AS won, COALESCE(SUM(lost), 0) AS lost FROM limits WHERE day = ?",
      day
    )) || { wagered: 0, won: 0, lost: 0 };
  const usersCount = (await q.one(env.DB, "SELECT COUNT(*) AS n FROM users")).n || 0;
  const queueCount =
    (await q.one(env.DB, "SELECT COUNT(*) AS n FROM withdrawals WHERE status IN ('queued', 'processing', 'review')")).n || 0;
  const search = String(url.searchParams.get("q") || "").trim().slice(0, 40);
  const like = "%" + search.replace(/[\\%_]/g, "\\$&") + "%";
  const users =
    (
      await q.all(
        env.DB,
        "SELECT u.id, u.margy_uid, u.handle, u.nickname, u.avatar, u.mock, u.demo_mode, u.self_exclude_until, u.created_at, u.last_seen, u.coins, COALESCE(w.chips, 0) AS chips, COALESCE(w.demo_chips, 0) AS demo_chips " +
          "FROM users u LEFT JOIN wallets w ON w.user_id = u.id " +
          "WHERE (? = '' OR u.handle LIKE ? ESCAPE '\\' OR u.nickname LIKE ? ESCAPE '\\' OR u.margy_uid LIKE ? ESCAPE '\\') " +
          "ORDER BY u.last_seen DESC LIMIT 50",
        search,
        like,
        like,
        like
      )
    ).results || [];
  const withdrawals =
    (
      await q.all(
        env.DB,
        "SELECT wd.id, wd.user_id, wd.chips, wd.fee, wd.coins, wd.status, wd.error, wd.created_at, wd.paid_at, u.handle, u.nickname " +
          "FROM withdrawals wd JOIN users u ON u.id = wd.user_id " +
          "WHERE wd.status IN ('queued', 'processing', 'review') ORDER BY wd.created_at ASC LIMIT 30"
      )
    ).results || [];
  const roundGame = String(url.searchParams.get("game") || "").trim().slice(0, 20);
    const roundStatus = String(url.searchParams.get("status") || "").trim().slice(0, 20);
    const rounds =
    (
      await q.all(
        env.DB,
        "SELECT r.id, r.game, r.bet, r.payout, r.status, r.demo, r.created_at, u.handle, u.nickname " +
          "FROM rounds r JOIN users u ON u.id = r.user_id " +
          "WHERE (? = '' OR r.game = ?) AND (? = '' OR r.status = ?) ORDER BY r.created_at DESC LIMIT 25",
        roundGame,
        roundGame,
        roundStatus,
        roundStatus
      )
    ).results || [];
  const actions =
    (await q.all(env.DB, "SELECT actor_uid, action, target, details, created_at FROM admin_actions ORDER BY created_at DESC LIMIT 20")).results ||
    [];
  const dayStart = Math.floor((nowSec() + 10800) / 86400) * 86400 - 10800;
  const allTotals =
    (await q.one(env.DB, "SELECT COALESCE(SUM(wagered), 0) AS wagered, COALESCE(SUM(won), 0) AS won, COALESCE(SUM(lost), 0) AS lost FROM limits")) || {
      wagered: 0,
      won: 0,
      lost: 0,
    };
  const feesCollected =
    (await q.one(env.DB, "SELECT COALESCE(SUM(fee), 0) AS total FROM withdrawals WHERE status = 'paid'")) || { total: 0 };
  const feesToday =
    (await q.one(
      env.DB,
      "SELECT COALESCE(SUM(fee), 0) AS total FROM withdrawals WHERE status = 'paid' AND paid_at >= ?",
      dayStart
    )) || { total: 0 };
  const roundsToday =
    (await q.one(env.DB, "SELECT COUNT(*) AS n FROM rounds WHERE created_at >= ? AND (demo = 0 OR demo IS NULL)", dayStart)) || { n: 0 };
  const demoRoundsToday =
    (await q.one(env.DB, "SELECT COUNT(*) AS n FROM rounds WHERE created_at >= ? AND demo = 1", dayStart)) || { n: 0 };
  const openRounds =
    (await q.one(env.DB, "SELECT COUNT(*) AS n FROM rounds WHERE status IN ('running', 'settling') AND (demo = 0 OR demo IS NULL)")) || { n: 0 };
  const depositsToday =
    (await q.one(
      env.DB,
      "SELECT COUNT(*) AS n, COALESCE(SUM(coins), 0) AS total FROM deposits WHERE created_at >= ? AND status = 'paid'",
      dayStart
    )) || { n: 0, total: 0 };
  const seriesRows =
    (
      await q.all(
        env.DB,
        "SELECT day, COALESCE(SUM(wagered), 0) AS wagered, COALESCE(SUM(won), 0) AS won, COALESCE(SUM(lost), 0) AS lost FROM limits GROUP BY day ORDER BY day DESC LIMIT 14"
      )
    ).results || [];
  const roundsByDay =
    (
      await q.all(
        env.DB,
        "SELECT strftime('%Y-%m-%d', created_at, 'unixepoch', '+3 hours') AS day, COUNT(*) AS n FROM rounds GROUP BY day ORDER BY day DESC LIMIT 14"
      )
    ).results || [];
  const roundsByDayMap = new Map(roundsByDay.map((r) => [r.day, r.n]));
  const series = seriesRows
    .map((r) => ({ day: r.day, wagered: r.wagered, won: r.won, lost: r.lost, rounds: roundsByDayMap.get(r.day) || 0 }))
    .reverse();
  const topPlayers =
    (
      await q.all(
        env.DB,
        "SELECT u.id, u.margy_uid, u.mock, u.handle, u.nickname, u.avatar, COALESCE(SUM(l.wagered), 0) AS wagered, COALESCE(SUM(l.won), 0) AS won, COALESCE(SUM(l.lost), 0) AS lost " +
          "FROM limits l JOIN users u ON u.id = l.user_id GROUP BY u.id ORDER BY wagered DESC LIMIT 10"
      )
    ).results || [];
  const appNow = await appRow(env);
  const profitToday = totals.lost - totals.won + (feesToday.total || 0);
  for (const u of users) u.admin = isAdmin(env, u);
  for (const u of topPlayers) u.admin = isAdmin(env, u);
  const promos =
    (
      await q.all(
        env.DB,
        "SELECT id, type, amount, max_uses, used_count, expires_at, active, created_at FROM promo_codes ORDER BY created_at DESC LIMIT 30"
      )
    ).results || [];
  const deposits =
    (
      await q.all(
        env.DB,
        "SELECT d.id, d.user_id, d.coins, d.status, d.margy_ref, d.created_at, u.handle, u.nickname, u.avatar " +
          "FROM deposits d JOIN users u ON u.id = d.user_id ORDER BY d.created_at DESC LIMIT 15"
      )
    ).results || [];
  return json({
    ok: true,
    admin: {
      overview: {
        ...reserve,
        users: usersCount,
        queue: queueCount,
        today: {
          day,
          wagered: totals.wagered,
          won: totals.won,
          lost: totals.lost,
          rounds: roundsToday.n || 0,
          demoRounds: demoRoundsToday.n || 0,
          profit: profitToday,
          fees: feesToday.total || 0,
          deposits: depositsToday.n || 0,
          depositsTotal: depositsToday.total || 0,
        },
        allTime: { wagered: allTotals.wagered, won: allTotals.won, lost: allTotals.lost, feesCollected: feesCollected.total || 0 },
        openRounds: openRounds.n || 0,
        reservePct: reservePct(appNow),
        paused: !!(appNow && appNow.paused),
        pauseText: (appNow && appNow.pause_text) || "",
        series,
        topPlayers,
        feeBps,
        feeRefreshAt: feeRefreshAt(),
        mock: cfg.mock,
        limits: {
          minBet: cfg.minBet,
          maxBet: cfg.maxBet,
          dailyWager: cfg.dailyWager,
          maxWin: cfg.maxWin,
          minDeposit: cfg.minDeposit,
          minWithdraw: cfg.minWithdraw,
        },
      },
      users,
      withdrawals,
      rounds,
      actions,
      deposits,
      promos,
    },
  });
}

async function adminFindUser(env, body) {
  let row = null;
  if (body.userId) row = await q.one(env.DB, "SELECT * FROM users WHERE id = ?", String(body.userId));
  else if (body.uid) row = await q.one(env.DB, "SELECT * FROM users WHERE margy_uid = ?", String(body.uid));
  if (!row) throw new HttpError("Пользователь не найден", 404);
  return row;
}

async function handleAdminAction(env, user, body) {
  await requireAdmin(env, user);
  const action = String(body.action || "");
  if (action === "reserve-pct") {
    const pct = Math.max(1, Math.min(100, Math.floor(Number(body.pct) || 50)));
    await q.run(env.DB, "UPDATE app SET reserve_pct = ? WHERE id = 1", pct);
    await auditAdmin(env, user, action, "app", { pct });
    return json({ ok: true });
  }
  if (action === "pause") {
    const paused = body.paused ? 1 : 0;
    const text = String(body.text || "").trim().slice(0, 200);
    await q.run(env.DB, "UPDATE app SET paused = ?, pause_text = ? WHERE id = 1", paused, text);
    await auditAdmin(env, user, action, "app", { paused: !!paused, text });
    return json({ ok: true });
  }
  if (action === "sync-budget") {
    await syncBudget(env, true);
    await auditAdmin(env, user, action, "app", {});
    return json({ ok: true });
  }
  if (action === "process-queue") {
    await processQueue(env);
    await auditAdmin(env, user, action, "queue", {});
    return json({ ok: true });
  }
  if (action === "chips") {
    const target = await adminFindUser(env, body);
    await ensureWallet(env, target.id);
    const wallet = await q.one(env.DB, "SELECT chips FROM wallets WHERE user_id = ?", target.id);
    const before = wallet ? wallet.chips : 0;
    let after;
    if (body.set !== undefined) {
      after = Math.max(0, Math.floor(Number(body.set)) || 0);
      const applied = await q.run(
        env.DB,
        "UPDATE wallets SET chips = ?, updated_at = ? WHERE user_id = ? AND chips = ?",
        after,
        nowSec(),
        target.id,
        before
      );
      if (!applied.meta.changes) throw new HttpError("Баланс изменился, обнови панель", 409);
    } else {
      const delta = Math.floor(Number(body.delta)) || 0;
      after = Math.max(0, before + delta);
      await q.run(
        env.DB,
        "UPDATE wallets SET chips = MAX(0, chips + ?), updated_at = ? WHERE user_id = ?",
        delta,
        nowSec(),
        target.id
      );
    }
    await auditAdmin(env, user, action, target.id, { before, after, delta: body.delta, set: body.set });
    return json({ ok: true });
  }
  if (action === "self-exclude") {
    const target = await adminFindUser(env, body);
    const days = Math.max(0, Math.min(365, Math.floor(Number(body.days) || 0)));
    const until = days ? nowSec() + days * 86400 : 0;
    await q.run(env.DB, "UPDATE users SET self_exclude_until = ? WHERE id = ?", until, target.id);
    await auditAdmin(env, user, action, target.id, { days, until });
    return json({ ok: true });
  }
  if (action === "withdraw-pay" || action === "withdraw-reject" || action === "withdraw-requeue") {
    const id = String(body.withdrawalId || "");
    const row = await q.one(env.DB, "SELECT * FROM withdrawals WHERE id = ?", id);
    if (!row) throw new HttpError("Заявка не найдена", 404);
    if (action === "withdraw-requeue") {
      if (row.status !== "review") throw new HttpError("Заявку можно вернуть в очередь только из review", 409);
      if (row.grant_state === "unknown" || row.grant_state === "sent") {
        throw new HttpError(
          "Исход гранта Margy неопределён: сверьте баланс Margy вручную и оплатите через withdraw-pay с force:true",
          409
        );
      }
      const requeued = await q.run(
        env.DB,
        "UPDATE withdrawals SET status = 'queued', grant_state = '', error = NULL WHERE id = ? AND status = 'review' AND COALESCE(grant_state, '') NOT IN ('unknown', 'sent')",
        id
      );
      if (!requeued.meta.changes) throw new HttpError("Статус заявки уже изменился", 409);
      await auditAdmin(env, user, action, id, {});
      return json({ ok: true });
    }
    if (action === "withdraw-reject") {
      const claimed = await q.run(
        env.DB,
        "UPDATE withdrawals SET status = 'rejected' WHERE id = ? AND status IN ('queued', 'review')",
        id
      );
      if (!claimed.meta.changes) throw new HttpError("Заявку уже нельзя отклонить", 409);
      await creditChips(env, row.user_id, row.chips);
      await auditAdmin(env, user, action, id, { chips: row.chips });
      return json({ ok: true });
    }
    if (row.grant_state === "unknown" && !body.force) {
      throw new HttpError(
        "Исход гранта Margy неопределён: сверьте баланс Margy вручную; повторная выплата только с force:true",
        409
      );
    }
    const claimed = await q.run(
      env.DB,
      "UPDATE withdrawals SET status = 'processing' WHERE id = ? AND status IN ('queued', 'review')",
      id
    );
    if (!claimed.meta.changes) throw new HttpError("Заявку уже обрабатывают или она закрыта", 409);
    const owner = await q.one(env.DB, "SELECT * FROM users WHERE id = ?", row.user_id);
    const freshRow = await q.one(env.DB, "SELECT grant_state FROM withdrawals WHERE id = ?", id);
    if (freshRow && freshRow.grant_state === "unknown" && !body.force) {
      await q.run(env.DB, "UPDATE withdrawals SET status = 'review' WHERE id = ? AND status = 'processing'", id);
      throw new HttpError(
        "Исход гранта Margy неопределён: сверьте баланс Margy вручную; повторная выплата только с force:true",
        409
      );
    }
    const sentMark = await q.run(
      env.DB,
      "UPDATE withdrawals SET grant_state = 'sent', grant_attempts = COALESCE(grant_attempts, 0) + 1 WHERE id = ? AND status = 'processing'",
      id
    );
    if (!sentMark.meta || sentMark.meta.changes !== 1) {
      throw new HttpError("Заявку уже обрабатывают или она закрыта", 409);
    }
    let grantData;
    try {
      grantData = await coinGrant(env, owner, row.coins, `wd:${row.id}`);
    } catch (error) {
      await q.run(
        env.DB,
        "UPDATE withdrawals SET status = 'review', grant_state = 'unknown', error = ? WHERE id = ?",
        String(error.message || error).slice(0, 200),
        id
      );
      throw new HttpError("Margy отклонил выплату: " + String(error.message || error).slice(0, 160), 502);
    }
    const ref = String((grantData && (grantData.reference || grantData.id || grantData.tx)) || row.margy_ref || "");
    const t = nowSec();
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE withdrawals SET status = 'paid', grant_state = 'confirmed', paid_at = ?, margy_ref = ?, error = NULL WHERE id = ? AND status = 'processing'"
      ).bind(t, ref, id),
      env.DB.prepare("UPDATE app SET budget_local = budget_local - ? WHERE id = 1").bind(row.coins),
    ]);
    await auditAdmin(env, user, action, id, { coins: row.coins, force: !!body.force });
    return json({ ok: true });
  }
  if (action === "deposit-paid" || action === "deposit-failed") {
    const depId = String(body.depositId || "");
    const dep = await q.one(env.DB, "SELECT * FROM deposits WHERE id = ?", depId);
    if (!dep) throw new HttpError("Депозит не найден", 404);
    if (action === "deposit-failed") {
      const failed = await q.run(
        env.DB,
        "UPDATE deposits SET status = 'failed' WHERE id = ? AND status IN ('review', 'pending')",
        depId
      );
      if (!failed.meta || failed.meta.changes !== 1) throw new HttpError("Депозит уже закрыт", 409);
      await auditAdmin(env, user, action, depId, { coins: dep.coins });
      return json({ ok: true });
    }
    await ensureWallet(env, dep.user_id);
    const claimedDep = await q.run(
      env.DB,
      "UPDATE deposits SET status = 'paid' WHERE id = ? AND status IN ('review', 'pending')",
      depId
    );
    if (!claimedDep.meta || claimedDep.meta.changes !== 1) throw new HttpError("Депозит уже закрыт", 409);
    await env.DB.batch([
      env.DB.prepare("UPDATE wallets SET chips = chips + ?, updated_at = ? WHERE user_id = ?").bind(
        dep.coins,
        nowSec(),
        dep.user_id
      ),
      env.DB.prepare("UPDATE app SET budget_local = budget_local + ? WHERE id = 1").bind(dep.coins),
      env.DB.prepare(
        "INSERT OR IGNORE INTO ledger (id, user_id, kind, delta, ref, note, created_at, idem) VALUES (?, ?, 'deposit', ?, ?, ?, ?, ?)"
      ).bind(randomId(), dep.user_id, -dep.coins, depId, "Покупка фишек (вручную)", nowSec(), `dep:${depId}`),
    ]);
    await auditAdmin(env, user, action, depId, { coins: dep.coins, userId: dep.user_id });
    return json({ ok: true });
  }
  if (action === "promo-create") {
    const type = body.type === "bonus" ? "bonus" : "chips";
    const amount = Math.floor(Number(body.amount));
    if (!Number.isFinite(amount) || amount < 1 || amount > 1000000) {
      throw new HttpError("Сумма промокода — от 1 до 1000000", 400);
    }
    const maxUses = Math.max(1, Math.min(100000, Math.floor(Number(body.maxUses) || 1)));
    const days = Math.max(1, Math.min(365, Math.floor(Number(body.expiresDays) || 30)));
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const buf = new Uint8Array(8);
    crypto.getRandomValues(buf);
    const code = Array.from(buf, (b) => alphabet[b % alphabet.length]).join("");
    const id = randomId();
    await q.run(
      env.DB,
      "INSERT INTO promo_codes (id, code_hash, type, amount, max_uses, used_count, expires_at, active, created_by, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, 1, ?, ?)",
      id,
      await sha256Hex(code),
      type,
      amount,
      maxUses,
      nowSec() + days * 86400,
      String(user.margy_uid || user.id),
      nowSec()
    );
    await auditAdmin(env, user, action, id, { type, amount, maxUses, days });
    return json({ ok: true, code });
  }
  if (action === "promo-disable") {
    await q.run(env.DB, "UPDATE promo_codes SET active = 0 WHERE id = ?", String(body.promoId || ""));
    await auditAdmin(env, user, action, String(body.promoId || ""), {});
    return json({ ok: true });
  }
  throw new HttpError("Неизвестное действие админа", 400);
}

// ---------- PvP arena (1v1 duels: coinflip, dice, war, durak) ----------
const PVP_GAMES = ["coinflip", "dice", "war", "durak"];
const PVP_MOVE_SECONDS = 30;

// PvP rake = the same dynamic hourly commission as withdrawals (2–10%),
// fixed on the match when the bank is formed (second stake lands).
async function pvpCurrentRakeBps(env) {
  const cfg = config(env);
  return Math.max(0, Math.min(1000, cfg.withdrawFeeBps ?? (await hourlyWithdrawFeeBps(env.TOKEN_KEY))));
}
const PVP_OPEN_TTL = 600;

async function pvpGate(env, user, bet) {
  const app = await appRow(env);
  if (app && app.paused) {
    throw new HttpError(app.pause_text || "Казино временно на паузе", 503, "paused");
  }
  if (user.self_exclude_until && nowSec() < user.self_exclude_until) {
    throw new HttpError("Вы поставили паузу. Загляните позже", 403, "self_excluded");
  }
  await checkDaily(env, user.id, bet);
}

async function pvpRecordWonLost(env, userId, won, lost) {
  if (!userId || (!won && !lost)) return;
  await q.run(
    env.DB,
    `INSERT INTO limits (user_id, day, wagered, won, lost) VALUES (?, ?, 0, ?, ?)
     ON CONFLICT(user_id, day) DO UPDATE SET won = won + excluded.won, lost = lost + excluded.lost`,
    userId,
    dayKey(),
    won,
    lost
  );
}

async function pvpCasState(env, match, stateJson) {
  const readVersion = Number(match.version || 0);
  const t = nowSec();
  const upd = await q.run(
    env.DB,
    "UPDATE pvp_matches SET state_json = ?, version = version + 1, updated_at = ? WHERE id = ? AND status = 'active' AND version = ?",
    stateJson,
    t,
    match.id,
    readVersion
  );
  if (!upd.meta || upd.meta.changes !== 1) return false;
  match.state_json = stateJson;
  match.version = readVersion + 1;
  match.updated_at = t;
  return true;
}

async function pvpDebitStake(env, user, bet, matchId) {
  await ensureWallet(env, user.id);
  const t = nowSec();
  const upd = await q.run(env.DB, "UPDATE wallets SET chips = chips - ?, updated_at = ? WHERE user_id = ? AND chips >= ?", bet, t, user.id, bet);
  if (!upd.meta || upd.meta.changes !== 1) throw new HttpError("Не хватает фишек для ставки", 400);
  await q.run(
    env.DB,
    `INSERT INTO limits (user_id, day, wagered, won, lost) VALUES (?, ?, ?, 0, 0)
     ON CONFLICT(user_id, day) DO UPDATE SET wagered = wagered + excluded.wagered`,
    user.id,
    dayKey(),
    bet
  );
  await q.run(
    env.DB,
    "INSERT OR IGNORE INTO ledger (id, user_id, kind, delta, ref, note, created_at, idem) VALUES (?, ?, 'pvp_stake', ?, ?, 'Ставка PvP', ?, ?)",
    randomId(), user.id, -bet, matchId, t, `pvp-stake:${matchId}:${user.id}`
  );
}

async function pvpCredit(env, userId, amount, matchId, kind) {
  if (!(amount > 0)) return false;
  const t = nowSec();
  await ensureWallet(env, userId);
  const idem = kind === "pvp_win" ? `pvp-win:${matchId}` : `pvp-refund:${matchId}:${userId}`;
  try {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO ledger (id, user_id, kind, delta, ref, note, created_at, idem) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(
        randomId(), userId, kind, amount, matchId, kind === "pvp_win" ? "Выигрыш PvP" : "Возврат ставки PvP", t, idem
      ),
      env.DB.prepare("UPDATE wallets SET chips = chips + ?, updated_at = ? WHERE user_id = ?").bind(amount, t, userId),
    ]);
    return true;
  } catch {
    // Plain INSERT rolled the batch back on an idem conflict: already credited.
    return false;
  }
}

async function pvpSettle(env, match, winnerId) {
  const t = nowSec();
  let effectiveWinner = winnerId || "";
  if (
    effectiveWinner &&
    effectiveWinner !== "draw" &&
    String(effectiveWinner) !== String(match.creator_id) &&
    String(effectiveWinner) !== String(match.joiner_id || "")
  ) {
    effectiveWinner = "draw";
  }
  const upd = await q.run(
    env.DB,
    "UPDATE pvp_matches SET status = 'finished', winner_id = ?, finished_at = ?, updated_at = ? WHERE id = ? AND status = 'active'",
    effectiveWinner, t, t, match.id
  );
  if (!upd.meta || upd.meta.changes !== 1) return false;
  if (!effectiveWinner || effectiveWinner === "draw") {
    await pvpCredit(env, match.creator_id, match.bet, match.id, "pvp_refund");
    if (match.joiner_id) await pvpCredit(env, match.joiner_id, match.bet, match.id, "pvp_refund");
    return true;
  }
  const pot = match.bet * 2;
  const rake = Math.floor((pot * match.rake_bps) / 10000);
  const payout = pot - rake;
  await pvpCredit(env, effectiveWinner, payout, match.id, "pvp_win");
  await pvpRecordWonLost(env, effectiveWinner, Math.max(0, payout - match.bet), 0);
  const loserId = String(effectiveWinner) === String(match.creator_id) ? match.joiner_id : match.creator_id;
  if (loserId) await pvpRecordWonLost(env, loserId, 0, match.bet);
  return true;
}

async function pvpCancelOpen(env, match) {
  const t = nowSec();
  const upd = await q.run(env.DB, "UPDATE pvp_matches SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = 'open'", t, match.id);
  if (!upd.meta || upd.meta.changes !== 1) return false;
  await pvpCredit(env, match.creator_id, match.bet, match.id, "pvp_refund");
  return true;
}

async function pvpCleanupExpired(env) {
  const rows = await q.all(env.DB, "SELECT * FROM pvp_matches WHERE status = 'open' AND expires_at > 0 AND expires_at <= ? LIMIT 20", nowSec());
  for (const m of rows.results || []) await pvpCancelOpen(env, m).catch(() => {});
}

function pvpParseState(match) {
  try { return JSON.parse(match.state_json || "{}"); } catch { return {}; }
}

async function pvpApplyTimeouts(env, match) {
  let current = match;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!current || current.status !== "active" || current.game !== "durak") return current;
    const st = pvpParseState(current);
    if (st.finished || !st.deadline || nowSec() <= st.deadline) return current;
    durakTimeout(st);
    if (!st.finished) st.deadline = nowSec() + PVP_MOVE_SECONDS;
    if (await pvpCasState(env, current, JSON.stringify(st))) {
      if (st.finished) {
        await pvpSettle(env, current, st.winnerId);
        current.status = "finished";
        current.winner_id = st.winnerId;
      }
      return current;
    }
    if (attempt === 0) {
      const fresh = await q.one(env.DB, "SELECT * FROM pvp_matches WHERE id = ?", current.id).catch(() => null);
      if (!fresh) return current;
      current = fresh;
    }
  }
  return current;
}

async function pvpCronDurakSweep(env) {
  const rows = await q.all(env.DB, "SELECT id FROM pvp_matches WHERE status = 'active' AND game = 'durak' LIMIT 50");
  for (const r of rows.results || []) {
    const m = await q.one(env.DB, "SELECT * FROM pvp_matches WHERE id = ?", r.id);
    if (m) await pvpApplyTimeouts(env, m).catch(() => {});
  }
}

async function pvpPublicPlayers(env, match) {
  const ids = [match.creator_id, match.joiner_id].filter(Boolean);
  const out = {};
  if (!ids.length) return out;
  const rows = await q.all(env.DB, `SELECT id, nickname, handle, avatar FROM users WHERE id IN (${ids.map(() => "?").join(",")})`, ...ids);
  for (const r of rows.results || []) {
    out[r.id] = { id: r.id, nickname: r.nickname || "Игрок", handle: r.handle || "", avatar: /^https?:\/\//.test(r.avatar || "") ? r.avatar : "" };
  }
  return out;
}

function pvpDurakView(st, viewerId, finished, isParticipant) {
  const oppId = String(viewerId) === String(st.creatorId) ? st.joinerId : st.creatorId;
  const mine = st.hands?.[viewerId] || st.hands?.[String(viewerId)] || [];
  const opp = st.hands?.[oppId] || [];
  const participant = !!isParticipant;
  return {
    trumpSuit: st.trumpSuit,
    trumpCard: st.trumpCard,
    deckCount: (st.deck || []).length,
    myCards: participant ? [...mine] : [],
    oppCardCount: opp.length,
    oppCards: participant && finished ? opp : null,
    table: st.table || [],
    phase: st.phase,
    turnIsMe: String(st.turn) === String(viewerId),
    attackerIsMe: String(st.attacker) === String(viewerId),
    deadline: st.deadline || 0,
    finished: !!st.finished,
    winnerId: st.winnerId || "",
    lastAction: st.lastAction || "",
    legal: finished ? null : participant ? durakLegalMoves(st, viewerId) : { playable: [], canBita: false, canTake: false },
  };
}

async function pvpView(env, match, viewer) {
  const players = await pvpPublicPlayers(env, match);
  const st = pvpParseState(match);
  const finished = match.status === "finished";
  const isParticipant = String(viewer.id) === String(match.creator_id) || String(viewer.id) === String(match.joiner_id || "");
  return {
    id: match.id,
    game: match.game,
    bet: match.bet,
    pot: match.bet * 2,
    rakeBps: match.rake_bps,
    status: match.status,
    winnerId: finished ? match.winner_id : "",
    creator: players[match.creator_id] || null,
    joiner: match.joiner_id ? players[match.joiner_id] || null : null,
    isCreator: String(viewer.id) === String(match.creator_id),
    isJoiner: String(viewer.id) === String(match.joiner_id),
    canJoin: match.status === "open" && String(viewer.id) !== String(match.creator_id),
    createdAt: match.created_at,
    expiresAt: match.expires_at,
    finishedAt: match.finished_at || 0,
    seedHash: match.server_seed_hash || "",
    serverSeed: finished ? match.server_seed || "" : "",
    state: match.game === "durak" ? pvpDurakView(st, viewer.id, finished, isParticipant) : st,
  };
}

const PVP_QUEUE_TTL = 60;

function pvpValidateBetGame(env, body) {
  const game = String(body.game || "");
  if (!PVP_GAMES.includes(game)) throw new HttpError("Неизвестная игра для дуэли", 400);
  const cfg = config(env);
  const bet = Math.floor(Number(body.bet));
  if (!Number.isFinite(bet) || bet < cfg.minBet) throw new HttpError(`Минимальная ставка — ${cfg.minBet} фишек`, 400);
  if (bet > cfg.maxBet) throw new HttpError(`Максимальная ставка — ${cfg.maxBet} фишек`, 400);
  return { game, bet, choice: body.choice === "tails" ? "tails" : "heads" };
}

async function pvpTryMatch(env, me, game, bet, myChoice) {
  const t = nowSec();
  const mySide = myChoice === "tails" ? "tails" : "heads";
  const isCoinflip = game === "coinflip";
  const opp = await q.one(
    env.DB,
    `SELECT * FROM pvp_queue WHERE game = ? AND bet = ? AND user_id != ? AND heartbeat_at > ?${isCoinflip ? " AND choice != ?" : ""} ORDER BY created_at ASC LIMIT 1`,
    ...(isCoinflip ? [game, bet, me.id, t - 20, mySide] : [game, bet, me.id, t - 20])
  );
  if (!opp) return null;
  const claim = await q.run(env.DB, "DELETE FROM pvp_queue WHERE user_id = ? AND created_at = ?", opp.user_id, opp.created_at);
  if (!claim.meta || claim.meta.changes !== 1) return null;
  const requeueOpp = () =>
    q.run(env.DB, "INSERT OR IGNORE INTO pvp_queue (user_id, game, bet, choice, created_at, heartbeat_at) VALUES (?, ?, ?, ?, ?, ?)", opp.user_id, opp.game, opp.bet, opp.choice, opp.created_at, nowSec()).catch(() => {});
  const id = randomId();
  const seed = randomHex(32);
  const seedHash = await sha256Hex(seed);
  const rakeBps = await pvpCurrentRakeBps(env);
  const state = game === "coinflip" ? { choice: opp.choice === "tails" ? "tails" : "heads" } : {};
  try {
    await pvpDebitStake(env, { id: opp.user_id }, bet, id);
  } catch {
    await requeueOpp();
    return null;
  }
  try {
    await q.run(
      env.DB,
      "INSERT INTO pvp_matches (id, game, bet, rake_bps, creator_id, status, state_json, server_seed, server_seed_hash, created_at, updated_at, expires_at) VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?)",
      id, game, bet, rakeBps, opp.user_id, JSON.stringify(state), seed, seedHash, t, t, t + PVP_OPEN_TTL
    );
    const view = await handlePvpJoin(env, me, id);
    await q.run(env.DB, "DELETE FROM pvp_queue WHERE user_id = ?", me.id);
    return view;
  } catch (e) {
    // handlePvpJoin may have refunded both stakes if it got that far and
    // cancelled the match. If the row was never created, refund the
    // opponent here. If it is still open (opponent debited, join failed
    // before activation), cancel+refund it FIRST and only then requeue.
    const row = await q.one(env.DB, "SELECT * FROM pvp_matches WHERE id = ?", id).catch(() => null);
    let requeue = false;
    if (!row) {
      await pvpCredit(env, opp.user_id, bet, id, "pvp_refund").catch(() => {});
      requeue = true;
    } else if (row.status === "open") {
      requeue = !!(await pvpCancelOpen(env, row).catch(() => false));
    }
    await q.run(env.DB, "DELETE FROM pvp_queue WHERE user_id = ?", me.id);
    if (requeue) await requeueOpp();
    if (e && e.status) throw e;
    return null;
  }
}

async function handlePvpQueue(env, user, body) {
  if (user.demo_mode) throw new HttpError("В демо-режиме PvP недоступен — выключи демо", 400);
  const { game, bet, choice } = pvpValidateBetGame(env, body);
  await pvpGate(env, user, bet);
  await ensureWallet(env, user.id);
  const wallet = await q.one(env.DB, "SELECT chips FROM wallets WHERE user_id = ?", user.id);
  if (!wallet || wallet.chips < bet) throw new HttpError("Не хватает фишек для ставки", 400);
  const t = nowSec();
  await q.run(
    env.DB,
    "DELETE FROM pvp_queue WHERE (heartbeat_at > 0 AND heartbeat_at <= ?) OR (heartbeat_at = 0 AND created_at <= ?)",
    t - 20,
    t - PVP_QUEUE_TTL
  );
  await q.run(
    env.DB,
    "INSERT INTO pvp_queue (user_id, game, bet, choice, created_at, heartbeat_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET game = excluded.game, bet = excluded.bet, choice = excluded.choice, created_at = excluded.created_at, heartbeat_at = excluded.heartbeat_at",
    user.id, game, bet, choice, t, t
  );
  const view = await pvpTryMatch(env, user, game, bet, choice);
  if (view) return { matched: true, match: view };
  return { matched: false, queued: true, since: t, feeBps: await pvpCurrentRakeBps(env) };
}

async function pvpRecentView(env, user, t) {
  const recent = await q.one(
    env.DB,
    "SELECT id FROM pvp_matches WHERE (creator_id = ? OR joiner_id = ?) AND created_at > ? ORDER BY created_at DESC LIMIT 1",
    user.id, user.id, t - 120
  );
  if (!recent) return null;
  const match = await q.one(env.DB, "SELECT * FROM pvp_matches WHERE id = ?", recent.id);
  return match ? pvpView(env, match, user) : null;
}

function pvpQueueFresh(row, t) {
  const hb = Number(row.heartbeat_at || 0);
  return hb > t - 20 || (!hb && row.created_at > t - PVP_QUEUE_TTL);
}

async function handlePvpQueueStatus(env, user) {
  const t = nowSec();
  const row = await q.one(env.DB, "SELECT * FROM pvp_queue WHERE user_id = ?", user.id);
  if (row && pvpQueueFresh(row, t)) {
    return { matched: false, queued: true, since: row.created_at };
  }
  const view = await pvpRecentView(env, user, t);
  if (view) return { matched: true, match: view };
  return { matched: false, queued: false };
}

async function handlePvpQueuePoll(env, user) {
  const t = nowSec();
  const row = await q.one(env.DB, "SELECT * FROM pvp_queue WHERE user_id = ?", user.id);
  if (row && pvpQueueFresh(row, t)) {
    await q.run(env.DB, "UPDATE pvp_queue SET heartbeat_at = ? WHERE user_id = ?", t, user.id);
    const view = await pvpTryMatch(env, user, row.game, row.bet, row.choice);
    if (view) return { matched: true, match: view };
    return { matched: false, queued: true, since: row.created_at };
  }
  const view = await pvpRecentView(env, user, t);
  if (view) return { matched: true, match: view };
  return { matched: false, queued: false };
}

async function handlePvpQueueLeave(env, user) {
  await q.run(env.DB, "DELETE FROM pvp_queue WHERE user_id = ?", user.id);
  return { left: true };
}

async function handlePvpCreate(env, user, body) {
  if (user.demo_mode) throw new HttpError("В демо-режиме PvP недоступен — выключи демо", 400);
  const game = String(body.game || "");
  if (!PVP_GAMES.includes(game)) throw new HttpError("Неизвестная игра для дуэли", 400);
  const cfg = config(env);
  const bet = Math.floor(Number(body.bet));
  if (!Number.isFinite(bet) || bet < cfg.minBet) throw new HttpError(`Минимальная ставка — ${cfg.minBet} фишек`, 400);
  if (bet > cfg.maxBet) throw new HttpError(`Максимальная ставка — ${cfg.maxBet} фишек`, 400);
  await pvpGate(env, user, bet);
  const openCount = await q.one(
    env.DB,
    "SELECT COUNT(*) AS n FROM pvp_matches WHERE creator_id = ? AND status = 'open' AND (expires_at = 0 OR expires_at > ?)",
    user.id,
    nowSec()
  );
  if (openCount && Number(openCount.n || 0) >= 5) throw new HttpError("Слишком много открытых вызовов", 400);
  const state = game === "coinflip" ? { choice: body.choice === "tails" ? "tails" : "heads" } : {};
  const seed = randomHex(32);
  const seedHash = await sha256Hex(seed);
  const id = randomId();
  const t = nowSec();
  await pvpDebitStake(env, user, bet, id);
  try {
    const rakeBps = await pvpCurrentRakeBps(env);
    await q.run(
      env.DB,
      "INSERT INTO pvp_matches (id, game, bet, rake_bps, creator_id, status, state_json, server_seed, server_seed_hash, created_at, updated_at, expires_at) VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?)",
      id, game, bet, rakeBps, user.id, JSON.stringify(state), seed, seedHash, t, t, t + PVP_OPEN_TTL
    );
  } catch (e) {
    await pvpCredit(env, user.id, bet, id, "pvp_refund").catch(() => {});
    throw e;
  }
  const match = await q.one(env.DB, "SELECT * FROM pvp_matches WHERE id = ?", id);
  return pvpView(env, match, user);
}

async function handlePvpList(env, user) {
  await pvpCleanupExpired(env);
  const rows = await q.all(env.DB, "SELECT * FROM pvp_matches WHERE status = 'open' AND (expires_at = 0 OR expires_at > ?) ORDER BY created_at DESC LIMIT 30", nowSec());
  const matches = [];
  for (const m of rows.results || []) matches.push(await pvpView(env, m, user));
  return { matches };
}

async function handlePvpMine(env, user) {
  await pvpCleanupExpired(env);
  const rows = await q.all(env.DB, "SELECT * FROM pvp_matches WHERE creator_id = ? OR joiner_id = ? ORDER BY updated_at DESC LIMIT 20", user.id, user.id);
  const matches = [];
  for (let m of rows.results || []) {
    m = await pvpApplyTimeouts(env, m);
    matches.push(await pvpView(env, m, user));
  }
  return { matches };
}

async function handlePvpGet(env, user, id) {
  let match = await q.one(env.DB, "SELECT * FROM pvp_matches WHERE id = ?", id);
  if (!match) throw new HttpError("Матч не найден", 404);
  if (match.status === "open" && match.expires_at && match.expires_at <= nowSec()) {
    await pvpCancelOpen(env, match);
    match.status = "cancelled";
  }
  match = await pvpApplyTimeouts(env, match);
  const isPart = String(user.id) === String(match.creator_id) || String(user.id) === String(match.joiner_id);
  if (match.status === "active" && !isPart) throw new HttpError("Матч уже идёт", 403);
  return pvpView(env, match, user);
}

function pvpFloatIter(floats) {
  let i = 0;
  return () => floats[Math.min(i++, floats.length - 1)];
}

async function handlePvpJoin(env, user, id) {
  if (user.demo_mode) throw new HttpError("В демо-режиме PvP недоступен — выключи демо", 400);
  let match = await q.one(env.DB, "SELECT * FROM pvp_matches WHERE id = ?", id);
  if (!match) throw new HttpError("Матч не найден", 404);
  if (match.status === "open" && match.expires_at && match.expires_at <= nowSec()) {
    await pvpCancelOpen(env, match);
    throw new HttpError("Вызов уже истёк", 400);
  }
  if (match.status !== "open") throw new HttpError("Вызов уже занят или закрыт", 400);
  if (String(user.id) === String(match.creator_id)) throw new HttpError("Нельзя играть с самим собой", 400);
  await pvpGate(env, user, match.bet);
  await pvpDebitStake(env, user, match.bet, id);
  const t = nowSec();
  const upd = await q.run(env.DB, "UPDATE pvp_matches SET status = 'active', joiner_id = ?, updated_at = ? WHERE id = ? AND status = 'open'", user.id, t, id);
  if (!upd.meta || upd.meta.changes !== 1) {
    await pvpCredit(env, user.id, match.bet, id, "pvp_refund");
    throw new HttpError("Этот вызов уже заняли", 400);
  }
  match = await q.one(env.DB, "SELECT * FROM pvp_matches WHERE id = ?", id);
  const seed = match.server_seed;
  // Bank formed (both stakes in): fix the current dynamic commission on the match.
  match.rake_bps = await pvpCurrentRakeBps(env);
  await q.run(env.DB, "UPDATE pvp_matches SET rake_bps = ? WHERE id = ?", match.rake_bps, id);
  try {
    if (match.game === "coinflip") {
      const st0 = pvpParseState(match);
      const floats = await floatStream(seed, `${id}:coinflip`, 0, 1);
      const result = resolveCoinflip(floats[0]);
      const winnerId = result === st0.choice ? match.creator_id : user.id;
      const st = { choice: st0.choice, result };
      if (!(await pvpCasState(env, match, JSON.stringify(st)))) throw new HttpError("Состояние матча изменилось", 409);
      await pvpSettle(env, match, winnerId);
    } else if (match.game === "dice") {
      const floats = await floatStream(seed, `${id}:dice`, 0, 64);
      const res = playDiceDuel(match.creator_id, user.id, pvpFloatIter(floats));
      const last = res.pairs[res.pairs.length - 1];
      const st = { pairs: res.pairs.length, creatorRoll: last.creator, joinerRoll: last.joiner };
      if (!(await pvpCasState(env, match, JSON.stringify(st)))) throw new HttpError("Состояние матча изменилось", 409);
      await pvpSettle(env, match, res.winnerId);
    } else if (match.game === "war") {
      const fa = await floatStream(seed, `${id}:warA`, 0, 64);
      const fb = await floatStream(seed, `${id}:warB`, 0, 64);
      const res = playWar(match.creator_id, user.id, pvpFloatIter(fa), pvpFloatIter(fb));
      const st = { creatorCard: res.creatorCard, joinerCard: res.joinerCard, pairs: res.pairs };
      if (!(await pvpCasState(env, match, JSON.stringify(st)))) throw new HttpError("Состояние матча изменилось", 409);
      await pvpSettle(env, match, res.winnerId);
    } else if (match.game === "durak") {
      const floats = await floatStream(seed, `${id}:durak`, 0, 64);
      const st = createDurakGame({ creatorId: match.creator_id, joinerId: user.id, rng: pvpFloatIter(floats) });
      st.deadline = nowSec() + PVP_MOVE_SECONDS;
      if (!(await pvpCasState(env, match, JSON.stringify(st)))) throw new HttpError("Состояние матча изменилось", 409);
    }
  } catch (e) {
    const cancelUpd = await q.run(env.DB, "UPDATE pvp_matches SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = 'active'", nowSec(), id).catch(() => null);
    if (cancelUpd && cancelUpd.meta && cancelUpd.meta.changes === 1) {
      await pvpCredit(env, match.creator_id, match.bet, id, "pvp_refund").catch(() => {});
      await pvpCredit(env, user.id, match.bet, id, "pvp_refund").catch(() => {});
    }
    throw e;
  }
  match = await q.one(env.DB, "SELECT * FROM pvp_matches WHERE id = ?", id);
  return pvpView(env, match, user);
}

async function handlePvpCancel(env, user, id) {
  const match = await q.one(env.DB, "SELECT * FROM pvp_matches WHERE id = ?", id);
  if (!match) throw new HttpError("Матч не найден", 404);
  if (String(user.id) !== String(match.creator_id)) throw new HttpError("Отменить может только создатель вызова", 403);
  if (match.status !== "open") throw new HttpError("Вызов уже не открыт", 400);
  await pvpCancelOpen(env, match);
  const fresh = await q.one(env.DB, "SELECT * FROM pvp_matches WHERE id = ?", id);
  return pvpView(env, fresh || match, user);
}

async function handlePvpMove(env, user, id, body) {
  let match = await q.one(env.DB, "SELECT * FROM pvp_matches WHERE id = ?", id);
  if (!match) throw new HttpError("Матч не найден", 404);
  if (match.game !== "durak") throw new HttpError("В этой игре ходы не нужны", 400);
  if (match.status !== "active") throw new HttpError("Матч не идёт", 400);
  const isPart = String(user.id) === String(match.creator_id) || String(user.id) === String(match.joiner_id);
  if (!isPart) throw new HttpError("Вы не участник матча", 403);
  const action = String(body.action || "");
  for (let attempt = 0; attempt < 2; attempt++) {
    match = await pvpApplyTimeouts(env, match);
    if (!match || match.status !== "active") throw new HttpError("Матч завершён", 400);
    const st = pvpParseState(match);
    try {
      if (action === "play") durakPlay(st, user.id, String(body.card || ""));
      else if (action === "bita") durakBita(st, user.id);
      else if (action === "take") durakTake(st, user.id);
      else throw new Error("Неизвестное действие");
    } catch (e) {
      throw new HttpError(e.message || "Недопустимый ход", 400);
    }
    if (!st.finished) st.deadline = nowSec() + PVP_MOVE_SECONDS;
    if (await pvpCasState(env, match, JSON.stringify(st))) {
      if (st.finished) await pvpSettle(env, match, st.winnerId);
      match = await q.one(env.DB, "SELECT * FROM pvp_matches WHERE id = ?", id);
      return pvpView(env, match, user);
    }
    if (attempt === 0) {
      match = await q.one(env.DB, "SELECT * FROM pvp_matches WHERE id = ?", id);
      if (!match) throw new HttpError("Матч не найден", 404);
    }
  }
  throw new HttpError("Состояние матча изменилось", 409);
}

async function handlePromoRedeem(env, user, body) {
  if (user.demo_mode) throw new HttpError("В демо-режиме промокоды недоступны", 400);
  const code = String(body.code || "").trim().toUpperCase().slice(0, 32);
  if (code.length < 4) throw new HttpError("Проверь код промокода", 400);
  const codeHash = await sha256Hex(code);
  const promo = await q.one(
    env.DB,
    "UPDATE promo_codes SET used_count = used_count + 1 WHERE code_hash = ? AND active = 1 AND expires_at >= ? AND used_count < max_uses RETURNING id, type, amount",
    codeHash,
    nowSec()
  );
  if (!promo) throw new HttpError("Промокод не найден, истёк или закончился", 400);
  const t = nowSec();
  // One redemption per account, credited atomically: redemption claim,
  // wallet credit and plain ledger INSERT in a single batch. A plain-INSERT
  // conflict (duplicate redemption or ledger idem) rolls the whole batch
  // back, so no credit can land without its redemption row; the catch
  // restores the used_count increment then. (A pre-existing ledger row with
  // no redemption would mean a past credit is already in the wallet, but
  // legacy rows are backfilled into promo_redemptions by ensureSchema, so
  // the redemption conflict fires first and this attempt is a pure replay.)
  await ensureWallet(env, user.id);
  const creditBatch = [
    env.DB.prepare("INSERT INTO promo_redemptions (promo_id, user_id, created_at) VALUES (?, ?, ?)").bind(
      promo.id,
      user.id,
      t
    ),
  ];
  if (promo.type === "bonus") {
    creditBatch.push(
      env.DB.prepare("UPDATE wallets SET bonus_chips = bonus_chips + ?, updated_at = ? WHERE user_id = ?").bind(promo.amount, t, user.id)
    );
  } else {
    creditBatch.push(
      env.DB.prepare("UPDATE wallets SET chips = chips + ?, updated_at = ? WHERE user_id = ?").bind(promo.amount, t, user.id),
      env.DB.prepare("UPDATE app SET budget_local = budget_local + ? WHERE id = 1").bind(promo.amount)
    );
  }
  creditBatch.push(
    env.DB.prepare(
      "INSERT INTO ledger (id, user_id, kind, delta, ref, note, created_at, idem) VALUES (?, ?, 'promo', ?, ?, ?, ?, ?)"
    ).bind(
      randomId(),
      user.id,
      -promo.amount,
      promo.id,
      promo.type === "bonus" ? "Бонусный промокод" : "Промокод фишками",
      t,
      `promo:${promo.id}:${user.id}`
    )
  );
  try {
    await env.DB.batch(creditBatch);
  } catch (error) {
    await q.run(env.DB, "UPDATE promo_codes SET used_count = used_count - 1 WHERE id = ?", promo.id);
    if (/UNIQUE|constraint/i.test(String((error && error.message) || error))) {
      throw new HttpError("Промокод уже активирован этим аккаунтом", 400);
    }
    throw error;
  }
  const payload = await statePayload(env, user);
  return { ...payload, promo: { type: promo.type, amount: promo.amount } };
}

async function handleDeposit(env, user, body) {
  if (user.demo_mode) throw new HttpError("В демо-режиме кошелёк недоступен — выключи демо", 400);
  const cfg = config(env);
  const amount = Math.floor(Number(body.amount));
  if (!Number.isFinite(amount) || amount < cfg.minDeposit) {
    throw new HttpError(`Минимальное пополнение — ${cfg.minDeposit} коинов`, 400);
  }
  if (!Number.isSafeInteger(amount) || amount > cfg.maxDeposit) {
    throw new HttpError(`Максимальное пополнение — ${cfg.maxDeposit} коинов`, 400);
  }
  const idem = String(body.idem || "").slice(0, 80) || randomId();
  const existing = await q.one(env.DB, "SELECT * FROM deposits WHERE idem = ?", idem);
  if (existing) {
    if (existing.user_id !== user.id) throw new HttpError("Чужой ключ", 409);
    if (existing.coins !== amount) throw new HttpError("Ключ уже использован с другой суммой", 409);
    return statePayload(env, user, { deposit: { id: existing.id, status: existing.status } });
  }
  await ensureWallet(env, user.id);
  const id = randomId();
  await q.run(
    env.DB,
    "INSERT INTO deposits (id, user_id, coins, status, idem, created_at) VALUES (?, ?, ?, 'pending', ?, ?)",
    id,
    user.id,
    amount,
    idem,
    nowSec()
  );

  let data;
  try {
    data = await coinSpend(env, user, amount, `dep:${id}`);
  } catch (error) {
    const ambiguous = !error.status || error.status === 0 || error.status >= 500;
    await q.run(env.DB, "UPDATE deposits SET status = ? WHERE id = ?", ambiguous ? "review" : "failed", id);
    throw error;
  }

  const balance = Number(data && (data.balance ?? data.coins ?? data.amount));
  await env.DB.batch([
    env.DB.prepare("UPDATE deposits SET status = 'paid', margy_ref = ? WHERE id = ?").bind(
      String(data.reference || data.id || data.tx || ""),
      id
    ),
    env.DB.prepare("UPDATE wallets SET chips = chips + ?, updated_at = ? WHERE user_id = ?").bind(
      amount,
      nowSec(),
      user.id
    ),
    env.DB.prepare("UPDATE users SET coins = ?, coins_at = ? WHERE id = ?").bind(
      Number.isFinite(balance) ? balance : Math.max(0, (user.coins || 0) - amount),
      nowSec(),
      user.id
    ),
    env.DB.prepare("UPDATE app SET budget_local = budget_local + ? WHERE id = 1").bind(amount),
    env.DB.prepare(
      "INSERT INTO ledger (id, user_id, kind, delta, ref, note, created_at, idem) VALUES (?, ?, 'deposit', ?, ?, ?, ?, ?)"
    ).bind(randomId(), user.id, -amount, id, "Покупка фишек", nowSec(), `dep:${id}`),
  ]);

  await processQueue(env);
  return statePayload(env, user, { deposit: { id, status: "paid" } });
}

async function handleWithdraw(env, user, body) {
  if (user.demo_mode) throw new HttpError("В демо-режиме кошелёк недоступен — выключи демо", 400);
  const cfg = config(env);
  const amount = Math.floor(Number(body.amount));
  if (!Number.isFinite(amount) || amount < cfg.minWithdraw) {
    throw new HttpError(`Минимальный вывод — ${cfg.minWithdraw} фишек`, 400);
  }
  if (!Number.isSafeInteger(amount) || amount > cfg.maxWithdraw) {
    throw new HttpError(`Максимальный вывод — ${cfg.maxWithdraw} фишек`, 400);
  }
  const idem = String(body.idem || "").slice(0, 80) || randomId();
  const existing = await q.one(env.DB, "SELECT * FROM withdrawals WHERE idem = ?", idem);
  if (existing) {
    if (existing.user_id !== user.id) throw new HttpError("Чужой ключ", 409);
    if (existing.chips !== amount) throw new HttpError("Ключ уже использован с другой суммой", 409);
    return statePayload(env, user, { withdrawal: existing });
  }
  const feeBps = Math.max(0, Math.min(1000, cfg.withdrawFeeBps ?? (await hourlyWithdrawFeeBps(env.TOKEN_KEY))));
  const fee = Math.floor((amount * feeBps) / 10000);
  const coins = amount - fee;
  if (coins <= 0) throw new HttpError("Сумма слишком мала с учётом комиссии", 400);
  const id = randomId();
  const debit = await q.run(
    env.DB,
    "UPDATE wallets SET chips = chips - ?, updated_at = ? WHERE user_id = ? AND chips >= ?",
    amount,
    nowSec(),
    user.id,
    amount
  );
  if (!debit.meta.changes) throw new HttpError("Недостаточно фишек", 400, "chips");
  try {
    await q.run(
      env.DB,
      `INSERT INTO withdrawals (id, user_id, chips, fee, coins, status, idem, created_at)
       VALUES (?, ?, ?, ?, ?, 'queued', ?, ?)`,
      id,
      user.id,
      amount,
      fee,
      coins,
      idem,
      nowSec()
    );
  } catch (insertError) {
    await creditChips(env, user.id, amount);
    const dup = await q.one(env.DB, "SELECT * FROM withdrawals WHERE idem = ?", idem);
    if (dup && dup.user_id === user.id) return statePayload(env, user, { withdrawal: dup });
    throw insertError;
  }

  await processQueue(env);
  const row = await q.one(env.DB, "SELECT * FROM withdrawals WHERE id = ?", id);
  return statePayload(env, user, { withdrawal: row });
}

async function handleCancelWithdraw(env, user, body) {
  if (user.demo_mode) throw new HttpError("В демо-режиме кошелёк недоступен — выключи демо", 400);
  const id = String(body.id || "");
  const row = await q.one(env.DB, "SELECT * FROM withdrawals WHERE id = ? AND user_id = ?", id, user.id);
  if (!row) throw new HttpError("Заявка не найдена", 404);
  if (row.status !== "queued") throw new HttpError("Заявку уже нельзя отменить", 409);
  const res = await q.run(
    env.DB,
    "UPDATE withdrawals SET status = 'cancelled' WHERE id = ? AND status = 'queued'",
    id
  );
  if (!res.meta.changes) throw new HttpError("Заявку уже обрабатывают", 409);
  await creditChips(env, user.id, row.chips);
  return statePayload(env, user);
}

async function handleFaucet(env, user) {
  if (user.demo_mode) {
    await ensureWallet(env, user.id);
    await q.run(env.DB, "UPDATE wallets SET demo_chips = MIN(demo_chips + 5000, 100000), updated_at = ? WHERE user_id = ?", nowSec(), user.id);
    return statePayload(env, user);
  }
  if (!config(env).mock) throw new HttpError("Только в тестовом режиме", 403);
  await q.run(env.DB, "UPDATE users SET coins = coins + 5000 WHERE id = ?", user.id);
  return statePayload(env, user);
}

async function handleSetSeed(env, user, body) {
  const seed = String(body.seed || "").trim().slice(0, 64);
  if (!seed) throw new HttpError("Сид не может быть пустым", 400);
  await q.run(env.DB, "UPDATE users SET client_seed = ? WHERE id = ?", seed, user.id);
  return statePayload(env, user);
}

async function handlePublicProfile(env, user, url) {
  const targetId = String(url.pathname.split("/")[3] || "");
  const target = await q.one(env.DB, "SELECT * FROM users WHERE id = ?", targetId);
  if (!target) throw new HttpError("Игрок не найден", 404);
  const totals =
    (await q.one(
      env.DB,
      "SELECT COALESCE(SUM(wagered), 0) AS wagered, COALESCE(SUM(won), 0) AS won, COALESCE(SUM(lost), 0) AS lost FROM limits WHERE user_id = ?",
      target.id
    )) || { wagered: 0, won: 0, lost: 0 };
  const roundsCount = (await q.one(env.DB, "SELECT COUNT(*) AS n FROM rounds WHERE user_id = ?", target.id)) || { n: 0 };
  const today = await dailyLimit(env, target.id);
  const rankToday =
    today.wagered > 0
      ? (await q.one(env.DB, "SELECT COUNT(*) AS n FROM limits WHERE day = ? AND wagered > ?", today.day, today.wagered)).n + 1
      : null;
  const parseJson = (value, fallback) => {
    try {
      const parsed = JSON.parse(value || "");
      return parsed === null || parsed === undefined ? fallback : parsed;
    } catch {
      return fallback;
    }
  };
  const badges = parseJson(target.badges_json, []);
  return json({
    ok: true,
    profile: {
      id: target.id,
      nickname: target.nickname,
      handle: target.handle,
      avatar: target.avatar,
      badges: Array.isArray(badges) ? badges : [],
      frame: parseJson(target.frame_json, null),
      font: parseJson(target.font_json, null),
      admin: isAdmin(env, target),
      joinedAt: target.created_at,
      stats: {
        wagered: totals.wagered,
        won: totals.won,
        lost: totals.lost,
        rounds: roundsCount.n || 0,
        rankToday,
      },
    },
  });
}

async function handleDemoToggle(env, user, body) {
  const demo = body.demo ? 1 : 0;
  await q.run(env.DB, "UPDATE users SET demo_mode = ? WHERE id = ?", demo, user.id);
  return statePayload(env, user);
}

async function handleSelfExclude(env, user, body) {
  const days = Math.max(0, Math.min(365, Math.floor(Number(body.days) || 0)));
  const until = days ? nowSec() + days * 86400 : 0;
  await q.run(env.DB, "UPDATE users SET self_exclude_until = ? WHERE id = ?", until, user.id);
  return statePayload(env, user);
}

async function beginRound(env, user, game, bet, idem, extra = {}) {
  const cfg = config(env);
  const amount = checkBet(env, user, bet);
  const demo = !!user.demo_mode;
  if (!demo) await checkDaily(env, user.id, amount);
  const app = await appRow(env);
  if (app && app.paused) {
    throw new HttpError(app.pause_text || "Казино временно на паузе", 503, "paused");
  }
  let cap = demo ? cfg.maxWin : await availableCap(env, amount);
  const fair = await fairFor(env, user);
  const id = randomId();
  const key = String(idem || "").slice(0, 80) || id;
  const existing = await q.one(env.DB, "SELECT * FROM rounds WHERE idem = ?", key);
  if (existing) {
    if (existing.user_id !== user.id) throw new HttpError("Чужой ключ", 409);
    if (existing.game !== game || existing.bet !== amount) {
      throw new HttpError("Ключ уже использован с другими параметрами", 409);
    }
    if (!!existing.demo !== demo) {
      throw new HttpError("Раунд создан в другом режиме", 409);
    }
    return { round: existing, reused: true, cap, fair };
  }
  // Reserve exposure atomically before wagering/debiting; the reserved
  // amount becomes this round's max_payout and is released at settlement.
  let reservedExposure = 0;
  if (!demo) {
    cap = await reserveExposure(env, cap, amount);
    reservedExposure = cap;
  }
  let rollbackWager = async () => {};
  if (!demo) {
    const day = dayKey();
    await q.run(
      env.DB,
      "INSERT OR IGNORE INTO limits (user_id, day, wagered, won, lost) VALUES (?, ?, 0, 0, 0)",
      user.id,
      day
    );
    const reserved = await q.run(
      env.DB,
      "UPDATE limits SET wagered = wagered + ? WHERE user_id = ? AND day = ? AND wagered + ? <= ?",
      amount,
      user.id,
      day,
      amount,
      cfg.dailyWager
    );
    if (!reserved.meta.changes) {
      await releaseExposure(env, reservedExposure);
      reservedExposure = 0;
      throw new HttpError(`Дневной лимит — ${cfg.dailyWager} фишек`, 400, "limit");
    }
    rollbackWager = async () => {
      await q.run(env.DB, "UPDATE limits SET wagered = MAX(0, wagered - ?) WHERE user_id = ? AND day = ?", amount, user.id, day);
    };
  }
  let bonusUsed = 0;
  try {
    if (demo) {
      await debitChips(env, user.id, amount, true);
    } else {
      const walletRow = await q.one(env.DB, "SELECT bonus_chips, chips FROM wallets WHERE user_id = ?", user.id);
      const bonusAvailable = Math.max(0, walletRow ? Math.floor(walletRow.bonus_chips || 0) : 0);
      bonusUsed = Math.min(bonusAvailable, amount);
      if (bonusUsed > 0) {
        const split = await q.run(
          env.DB,
          "UPDATE wallets SET bonus_chips = bonus_chips - ?, chips = chips - ?, updated_at = ? WHERE user_id = ? AND bonus_chips >= ? AND chips >= ?",
          bonusUsed,
          amount - bonusUsed,
          nowSec(),
          user.id,
          bonusUsed,
          amount - bonusUsed
        );
        if (!split.meta.changes) {
          bonusUsed = 0;
          await debitChips(env, user.id, amount, false);
        }
      } else {
        await debitChips(env, user.id, amount, false);
      }
    }
  } catch (debitError) {
    await rollbackWager();
    await releaseExposure(env, reservedExposure);
    reservedExposure = 0;
    throw debitError;
  }
  const t = nowSec();
  try {
    const insertBatch = [
      env.DB.prepare(
        `INSERT INTO rounds (id, user_id, game, bet, status, state_json, result_json, max_payout,
         server_seed, server_seed_hash, client_seed, nonce, created_at, idem, demo, bonus_used)
         VALUES (?, ?, ?, ?, 'running', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        id,
        user.id,
        game,
        amount,
        JSON.stringify(extra.state || {}),
        JSON.stringify(extra.result || {}),
        cap,
        fair.serverSeed,
        fair.serverSeedHash,
        fair.clientSeed,
        fair.nonce,
        t,
        key,
        demo ? 1 : 0,
        bonusUsed
      ),
    ];
    if (!demo) {
      insertBatch.push(
        env.DB.prepare(
          "INSERT INTO ledger (id, user_id, kind, delta, ref, note, created_at, idem) VALUES (?, ?, 'game_bet', ?, ?, ?, ?, ?)"
        ).bind(randomId(), user.id, -amount, id, `bonus_used=${bonusUsed}`, t, `game:${id}:bet`)
      );
    }
    await env.DB.batch(insertBatch);
  } catch (error) {
    if (!demo && bonusUsed > 0) {
      await q.run(env.DB, "UPDATE wallets SET bonus_chips = bonus_chips + ?, updated_at = ? WHERE user_id = ?", bonusUsed, nowSec(), user.id);
      await creditChips(env, user.id, amount - bonusUsed, false);
    } else {
      await creditChips(env, user.id, amount, demo);
    }
    await rollbackWager();
    await releaseExposure(env, reservedExposure);
    reservedExposure = 0;
    if (String(error.message || error).includes("UNIQUE")) {
      const row = await q.one(env.DB, "SELECT * FROM rounds WHERE idem = ?", key);
      if (row && row.user_id === user.id) return { round: row, reused: true, cap: row.max_payout, fair };
    }
    throw error;
  }
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", id);
  return { round: row, reused: false, cap, fair };
}

async function finishInstant(env, round, payout, result, multiplier) {
  // Claim first (running -> settling): if the stuck-round sweeper already
  // claimed and refunded this round, do not credit a second time.
  if (!(await claimRound(env, round.id))) {
    throw new HttpError("Игра уже завершена", 409);
  }
  const fresh = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
  const eff = fresh || round;
  const cap = Math.max(0, Math.floor(eff.max_payout || 0));
  const finalPayout = Math.max(0, Math.min(Math.floor(payout), cap));
  const bet = Math.floor(eff.bet);
  const won = Math.max(0, finalPayout - bet);
  const lost = Math.max(0, bet - finalPayout);
  const t = nowSec();
  const bonusUsed = Math.max(0, Math.floor(eff.bonus_used || 0));
  const bonusCredit = !eff.demo && bonusUsed > 0 ? Math.min(bonusUsed, finalPayout) : 0;
  const realCredit = eff.demo ? finalPayout : finalPayout - bonusCredit;
  const walletCol = eff.demo ? "demo_chips" : "chips";
  const batch = [
    env.DB.prepare(
      "UPDATE rounds SET status = 'settled', payout = ?, result_json = ?, multiplier = ?, settled_at = ? WHERE id = ? AND status = 'settling'"
    ).bind(finalPayout, JSON.stringify(result), multiplier || 0, t, eff.id),
    env.DB.prepare(
      `UPDATE wallets SET ${walletCol} = ${walletCol} + ?, bonus_chips = bonus_chips + ?, updated_at = ? WHERE user_id = ?`
    ).bind(realCredit, bonusCredit, t, eff.user_id),
  ];
  if (!eff.demo) {
    batch.push(
      env.DB.prepare(
        `INSERT INTO limits (user_id, day, wagered, won, lost) VALUES (?, ?, 0, ?, ?)
         ON CONFLICT(user_id, day) DO UPDATE SET won = won + excluded.won, lost = lost + excluded.lost`
      ).bind(eff.user_id, dayKey(), won, lost),
      env.DB.prepare(
        "INSERT INTO ledger (id, user_id, kind, delta, ref, note, created_at, idem) VALUES (?, ?, 'game_settle', ?, ?, ?, ?, ?)"
      ).bind(
        randomId(),
        eff.user_id,
        finalPayout - bet,
        eff.id,
        `bonus_used=${bonusUsed},bonus_credit=${bonusCredit},real_credit=${realCredit}`,
        t,
        `game:${eff.id}:settle`
      )
    );
    if (cap > 0) {
      batch.push(
        env.DB.prepare("UPDATE counters SET exposure_reserved = MAX(0, exposure_reserved - ?) WHERE id = 1").bind(cap)
      );
    }
  }
  await env.DB.batch(batch);
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
  await processQueue(env);
  return row;
}

async function handleDice(env, user, body) {
  const direction = body.direction === "under" ? "under" : "over";
  const target = Math.max(2, Math.min(98, Math.floor(Number(body.target) || 50)));
  const clientSeed = String(body.clientSeed || "").slice(0, 64);
  if (clientSeed) await q.run(env.DB, "UPDATE users SET client_seed = ? WHERE id = ?", clientSeed, user.id);
  const started = await beginRound(env, user, "dice", body.bet, body.idem);
  if (started.reused) return statePayload(env, user, { round: sanitizeRound(started.round) });
  const floats = await floatStream(started.fair.serverSeed, started.fair.clientSeed, started.fair.nonce, 1);
  const roll = G.diceRoll(floats[0]);
  const win = G.diceWin(direction, target, roll);
  const multiplier = G.diceMultiplier(direction, target);
  const payout = win ? Math.floor(started.round.bet * multiplier) : 0;
  const result = { roll, target, direction, chance: G.diceChance(direction, target), multiplier, win };
  const round = await finishInstant(env, started.round, payout, result, multiplier);
  return statePayload(env, user, { round: sanitizeRound(round) });
}

async function handleSlots(env, user, body) {
  const started = await beginRound(env, user, "slots", body.bet, body.idem);
  if (started.reused) return statePayload(env, user, { round: sanitizeRound(started.round) });
  const floats = await floatStream(started.fair.serverSeed, started.fair.clientSeed, started.fair.nonce, 3);
  const symbols = G.slotsSpin(floats);
  const pay = G.slotsPayout(symbols);
  const payout = pay * started.round.bet;
  const result = { symbols, pay, win: pay > 0 };
  const round = await finishInstant(env, started.round, payout, result, pay);
  return statePayload(env, user, { round: sanitizeRound(round) });
}

async function handleCoinFlip(env, user, body) {
  const choice = body.choice === "tails" ? "tails" : "heads";
  const clientSeed = String(body.clientSeed || "").slice(0, 64);
  if (clientSeed) await q.run(env.DB, "UPDATE users SET client_seed = ? WHERE id = ?", clientSeed, user.id);
  const started = await beginRound(env, user, "coinflip", body.bet, body.idem, { state: { choice } });
  if (started.reused) return statePayload(env, user, { round: sanitizeRound(started.round) });
  const floats = await floatStream(started.fair.serverSeed, started.fair.clientSeed, started.fair.nonce, 1);
  const side = G.coinFlipSide(floats[0]);
  const win = side === choice;
  const multiplier = win ? G.COINFLIP_MULTIPLIER : 0;
  const payout = win ? Math.floor(started.round.bet * multiplier) : 0;
  const round = await finishInstant(env, started.round, payout, { choice, side, win, multiplier }, multiplier);
  return statePayload(env, user, { round: sanitizeRound(round) });
}

async function handleHiloStart(env, user, body) {
  const clientSeed = String(body.clientSeed || "").slice(0, 64);
  if (clientSeed) await q.run(env.DB, "UPDATE users SET client_seed = ? WHERE id = ?", clientSeed, user.id);
  const started = await beginRound(env, user, "hilo", body.bet, body.idem, { state: { pending: true } });
  if (started.reused) return statePayload(env, user, { round: sanitizeRound(started.round) });
  const floats = await floatStream(started.fair.serverSeed, started.fair.clientSeed, started.fair.nonce, 2);
  const baseRank = G.hiloRankIndex(floats[0]);
  const secondRank = G.hiloSecondRank(baseRank, floats[1]);
  const baseCard = { rank: G.BJ_RANKS[baseRank], suit: "♠" };
  await q.run(
    env.DB,
    "UPDATE rounds SET state_json = ? WHERE id = ? AND status = 'running'",
    JSON.stringify({
      baseRank,
      secondRank,
      baseCard,
      multHigher: G.hiloMultiplier(baseRank, "higher"),
      multLower: G.hiloMultiplier(baseRank, "lower"),
    }),
    started.round.id
  );
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", started.round.id);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

async function handleHiloGuess(env, user, body) {
  const dir = body.dir === "lower" ? "lower" : "higher";
  const round = await q.one(
    env.DB,
    "SELECT * FROM rounds WHERE id = ? AND user_id = ? AND game = 'hilo'",
    String(body.id || ""),
    user.id
  );
  if (!round) throw new HttpError("Игра не найдена", 404);
  if (round.status !== "running") throw new HttpError("Игра уже завершена", 409);
  const state = JSON.parse(round.state_json || "{}");
  if (typeof state.secondRank !== "number" || typeof state.baseRank !== "number") {
    throw new HttpError("Раунд ещё не готов", 409);
  }
  if (!(await claimRound(env, round.id))) throw new HttpError("Игра уже завершена", 409);
  const win = dir === "higher" ? state.secondRank > state.baseRank : state.secondRank < state.baseRank;
  const multiplier = win ? (dir === "higher" ? state.multHigher : state.multLower) : 0;
  const payout = win ? Math.floor(round.bet * multiplier) : 0;
  const result = {
    baseRank: state.baseRank,
    secondRank: state.secondRank,
    baseCard: state.baseCard,
    secondCard: { rank: G.BJ_RANKS[state.secondRank], suit: "♠" },
    dir,
    win,
    multiplier,
    tie: state.secondRank === state.baseRank,
  };
  await finalizeRound(env, round, payout, result, multiplier);
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
  await processQueue(env);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

async function bjSettle(env, user, round, state, outcomeOverride = "") {
  if (!(await claimRound(env, round.id))) throw new HttpError("Игра уже завершена", 409);
  const dealer = [...(state.dealer || [])];
  const deck = [...(state.deck || [])];
  if (!outcomeOverride && !G.bjIsBlackjack(state.player) && !G.bjIsBlackjack(dealer)) {
    while (G.bjValue(dealer).total < 17 && deck.length) dealer.push(deck.shift());
  }
  const payout = G.bjPayout(round.bet, state.player, dealer);
  const pv = G.bjValue(state.player).total;
  const dv = G.bjValue(dealer).total;
  let outcome = outcomeOverride;
  if (!outcome) {
    outcome =
      pv > 21
        ? "bust"
        : G.bjIsBlackjack(state.player)
          ? "blackjack"
          : dv > 21 || pv > dv
            ? "win"
            : pv === dv
              ? "push"
              : "lose";
  }
  const result = {
    player: state.player,
    dealer,
    playerValue: pv,
    dealerValue: dv,
    outcome,
    win: payout > round.bet,
    blackjack: G.bjIsBlackjack(state.player),
  };
  const multiplier = round.bet ? Math.round((payout / round.bet) * 10000) / 10000 : 0;
  await finalizeRound(env, round, payout, result, multiplier);
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
  await processQueue(env);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

async function bjLoadRunning(env, user, body) {
  const round = await q.one(
    env.DB,
    "SELECT * FROM rounds WHERE id = ? AND user_id = ? AND game = 'blackjack'",
    String(body.id || ""),
    user.id
  );
  if (!round) throw new HttpError("Игра не найдена", 404);
  if (round.status !== "running") throw new HttpError("Игра уже завершена", 409);
  return round;
}

async function handleBlackjackStart(env, user, body) {
  const clientSeed = String(body.clientSeed || "").slice(0, 64);
  if (clientSeed) await q.run(env.DB, "UPDATE users SET client_seed = ? WHERE id = ?", clientSeed, user.id);
  const started = await beginRound(env, user, "blackjack", body.bet, body.idem, { state: { pending: true } });
  if (started.reused) return statePayload(env, user, { round: sanitizeRound(started.round) });
  const floats = await floatStream(started.fair.serverSeed, started.fair.clientSeed, started.fair.nonce, G.BJ_DECKS * 52);
  const shoe = G.bjShoe(floats);
  const state = { deck: shoe.slice(4), player: [shoe[0], shoe[2]], dealer: [shoe[1], shoe[3]] };
  if (G.bjIsBlackjack(state.player) || G.bjIsBlackjack(state.dealer)) {
    return bjSettle(env, user, started.round, state, "");
  }
  await q.run(
    env.DB,
    "UPDATE rounds SET state_json = ? WHERE id = ? AND status = 'running'",
    JSON.stringify(state),
    started.round.id
  );
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", started.round.id);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

async function handleBlackjackHit(env, user, body) {
  const round = await bjLoadRunning(env, user, body);
  const state = JSON.parse(round.state_json || "{}");
  if (!Array.isArray(state.deck) || !state.deck.length || !Array.isArray(state.player)) {
    throw new HttpError("Раунд ещё не готов", 409);
  }
  const deck = [...state.deck];
  const player = [...state.player, deck.shift()];
  const next = { ...state, deck, player };
  const value = G.bjValue(player).total;
  if (value > 21) return bjSettle(env, user, round, next, "bust");
  if (value === 21) return bjSettle(env, user, round, next, "");
  const applied = await q.run(
    env.DB,
    "UPDATE rounds SET state_json = ? WHERE id = ? AND status = 'running'",
    JSON.stringify(next),
    round.id
  );
  if (!applied.meta.changes) throw new HttpError("Игра уже завершена", 409);
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

async function handleBlackjackDouble(env, user, body) {
  const round = await bjLoadRunning(env, user, body);
  const state = JSON.parse(round.state_json || "{}");
  if (!Array.isArray(state.player) || state.player.length !== 2 || !Array.isArray(state.deck) || !state.deck.length) {
    throw new HttpError("Удвоение доступно только с первыми двумя картами", 400);
  }
  const cfg = config(env);
  const origBet = Math.floor(round.bet);
  const demo = !!round.demo;
  const newCap = Math.max(Math.floor(round.max_payout || 0), Math.min(cfg.maxWin, origBet * 4));
  if (!demo) {
    const st = await reserveState(env);
    if (st.available < newCap - Math.floor(round.max_payout || 0)) {
      throw new HttpError("Банк казино сейчас не покрывает удвоение", 409, "reserve");
    }
  }
  if (!(await claimRound(env, round.id))) throw new HttpError("Игра уже завершена", 409);
  let bonusTake2 = 0;
  let reservedDay = false;
  try {
    if (!demo) {
      const day = dayKey();
      await q.run(env.DB, "INSERT OR IGNORE INTO limits (user_id, day, wagered, won, lost) VALUES (?, ?, 0, 0, 0)", user.id, day);
      const reserved = await q.run(
        env.DB,
        "UPDATE limits SET wagered = wagered + ? WHERE user_id = ? AND day = ? AND wagered + ? <= ?",
        origBet,
        user.id,
        day,
        origBet,
        cfg.dailyWager
      );
      if (!reserved.meta.changes) throw new HttpError(`Дневной лимит — ${cfg.dailyWager} фишек`, 400, "limit");
      reservedDay = true;
      const walletRow = await q.one(env.DB, "SELECT bonus_chips FROM wallets WHERE user_id = ?", user.id);
      const bonusAvailable = Math.max(0, walletRow ? Math.floor(walletRow.bonus_chips || 0) : 0);
      bonusTake2 = Math.min(bonusAvailable, origBet);
      if (bonusTake2 > 0) {
        const split = await q.run(
          env.DB,
          "UPDATE wallets SET bonus_chips = bonus_chips - ?, chips = chips - ?, updated_at = ? WHERE user_id = ? AND bonus_chips >= ? AND chips >= ?",
          bonusTake2,
          origBet - bonusTake2,
          nowSec(),
          user.id,
          bonusTake2,
          origBet - bonusTake2
        );
        if (!split.meta.changes) {
          bonusTake2 = 0;
          await debitChips(env, user.id, origBet, false);
        }
      } else {
        await debitChips(env, user.id, origBet, false);
      }
    } else {
      await debitChips(env, user.id, origBet, true);
    }
  } catch (error) {
    if (reservedDay) {
      await q.run(env.DB, "UPDATE limits SET wagered = MAX(0, wagered - ?) WHERE user_id = ? AND day = ?", origBet, user.id, dayKey());
    }
    await q.run(env.DB, "UPDATE rounds SET status = 'running' WHERE id = ?", round.id);
    throw error;
  }
  const deck = [...state.deck];
  const player = [...state.player, deck.shift()];
  const updatedRound = {
    ...round,
    bet: origBet * 2,
    max_payout: newCap,
    bonus_used: Math.floor(round.bonus_used || 0) + bonusTake2,
  };
  await q.run(
    env.DB,
    "UPDATE rounds SET bet = ?, max_payout = ?, bonus_used = ?, state_json = ? WHERE id = ?",
    updatedRound.bet,
    newCap,
    updatedRound.bonus_used,
    JSON.stringify({ ...state, deck, player }),
    round.id
  );
  const dealer = [...(state.dealer || [])];
  const outcome = G.bjValue(player).total > 21 ? "bust" : "";
  if (!outcome) {
    while (G.bjValue(dealer).total < 17 && deck.length) dealer.push(deck.shift());
  }
  const payout = G.bjPayout(updatedRound.bet, player, dealer);
  const pv = G.bjValue(player).total;
  const dv = G.bjValue(dealer).total;
  const finalOutcome =
    outcome ||
    (G.bjIsBlackjack(player)
      ? "blackjack"
      : dv > 21 || pv > dv
        ? "win"
        : pv === dv
          ? "push"
          : "lose");
  const result = {
    player,
    dealer,
    playerValue: pv,
    dealerValue: dv,
    outcome: finalOutcome,
    win: payout > updatedRound.bet,
    blackjack: G.bjIsBlackjack(player),
    doubled: true,
  };
  const multiplier = updatedRound.bet ? Math.round((payout / updatedRound.bet) * 10000) / 10000 : 0;
  await finalizeRound(env, updatedRound, payout, result, multiplier);
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
  await processQueue(env);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

async function handleBlackjackStand(env, user, body) {
  const round = await bjLoadRunning(env, user, body);
  const state = JSON.parse(round.state_json || "{}");
  if (!Array.isArray(state.player) || !Array.isArray(state.dealer)) {
    throw new HttpError("Раунд ещё не готов", 409);
  }
  return bjSettle(env, user, round, state, "");
}

const ROULETTE_TYPES = new Set([
  "straight", "red", "black", "even", "odd", "low", "high", "dozen", "column",
]);

function validateRouletteBets(bets) {
  if (!Array.isArray(bets) || bets.length === 0) throw new HttpError("Сделайте ставку", 400);
  if (bets.length > 20) throw new HttpError("Слишком много ставок", 400);
  let total = 0;
  const clean = [];
  for (const bet of bets) {
    const type = String(bet.type || "");
    if (!ROULETTE_TYPES.has(type)) throw new HttpError("Неизвестная ставка", 400);
    const amount = Math.floor(Number(bet.amount));
    if (!Number.isFinite(amount) || amount < 1) throw new HttpError("Ставка должна быть больше нуля", 400);
    let value = 0;
    if (type === "straight") {
      value = Math.floor(Number(bet.value));
      if (!(value >= 0 && value <= 37)) throw new HttpError("Число от 0 до 37 (37 — это 00)", 400);
    } else if (type === "dozen" || type === "column") {
      value = Math.floor(Number(bet.value));
      if (!(value >= 1 && value <= 3)) throw new HttpError("Сектор 1–3", 400);
    }
    total += amount;
    clean.push({ type, value, amount });
  }
  return { clean, total };
}

async function handleRoulette(env, user, body) {
  const { clean, total } = validateRouletteBets(body.bets);
  const clientSeed = String(body.clientSeed || "").slice(0, 64);
  if (clientSeed) await q.run(env.DB, "UPDATE users SET client_seed = ? WHERE id = ?", clientSeed, user.id);
  const started = await beginRound(env, user, "roulette", total, body.idem);
  if (started.reused) return statePayload(env, user, { round: sanitizeRound(started.round) });
  const floats = await floatStream(started.fair.serverSeed, started.fair.clientSeed, started.fair.nonce, 1);
  const number = G.rouletteNumber(floats[0]);
  const returned = G.rouletteTotalReturn(clean, number);
  const result = { number, bets: clean, returned, win: returned > 0 };
  const round = await finishInstant(env, started.round, returned, result, total ? returned / total : 0);
  return statePayload(env, user, { round: sanitizeRound(round) });
}

async function handleMinesStart(env, user, body) {
  const mines = Math.floor(Number(body.mines));
  if (!Number.isFinite(mines) || mines < 3 || mines > 20) {
    throw new HttpError("Количество мин — от 3 до 20", 400);
  }
  const running = await q.one(
    env.DB,
    "SELECT id FROM rounds WHERE user_id = ? AND game = 'mines' AND status = 'running'",
    user.id
  );
  if (running) throw new HttpError("Сначала завершите текущую игру", 409, "busy");
  const started = await beginRound(env, user, "mines", body.bet, body.idem, {
    state: { mines, picks: [], multiplier: 1, nextMultiplier: G.minesMultiplier(1, mines) },
  });
  if (started.reused) return statePayload(env, user, { round: sanitizeRound(started.round) });
  const floats = await floatStream(
    started.fair.serverSeed,
    started.fair.clientSeed,
    started.fair.nonce,
    25
  );
  const deck = G.minesDeck(floats, mines);
  await q.run(
    env.DB,
    "UPDATE rounds SET state_json = ? WHERE id = ?",
    JSON.stringify({
      mines,
      deck,
      picks: [],
      multiplier: 1,
      nextMultiplier: G.minesMultiplier(1, mines),
      remaining: 25 - mines,
    }),
    started.round.id
  );
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", started.round.id);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

async function handleMinesPick(env, user, body) {
  const cell = Math.floor(Number(body.cell));
  if (!(cell >= 0 && cell <= 24)) throw new HttpError("Клетка 0–24", 400);
  const round = await q.one(
    env.DB,
    "SELECT * FROM rounds WHERE id = ? AND user_id = ? AND game = 'mines'",
    String(body.id || ""),
    user.id
  );
  if (!round) throw new HttpError("Игра не найдена", 404);
  if (round.status !== "running") throw new HttpError("Игра уже завершена", 409);
  const state = JSON.parse(round.state_json || "{}");
  const picks = Array.isArray(state.picks) ? state.picks : [];
  if (picks.includes(cell)) throw new HttpError("Эта клетка уже открыта", 400);
  if (state.deck[cell]) {
    if (!(await claimRound(env, round.id))) throw new HttpError("Игра уже завершена", 409);
    const result = {
      mines: state.mines,
      picks,
      hit: cell,
      deck: state.deck,
      multiplier: 0,
      win: false,
    };
    await finalizeRound(env, round, 0, result, 0);
    const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
    await processQueue(env);
    return statePayload(env, user, { round: sanitizeRound(row) });
  }
  const nextPicks = [...picks, cell];
  const multiplier = G.minesMultiplier(nextPicks.length, state.mines);
  const remaining = 25 - state.mines - nextPicks.length;
  if (remaining <= 0) {
    if (!(await claimRound(env, round.id))) throw new HttpError("Игра уже завершена", 409);
    const payout = Math.floor(round.bet * multiplier);
    const result = {
      mines: state.mines,
      picks: nextPicks,
      deck: state.deck,
      multiplier,
      win: true,
      cleared: true,
    };
    await finalizeRound(env, round, payout, result, multiplier);
    const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
    await processQueue(env);
    return statePayload(env, user, { round: sanitizeRound(row) });
  }
  await q.run(
    env.DB,
    "UPDATE rounds SET state_json = ? WHERE id = ? AND status = 'running'",
    JSON.stringify({
      ...state,
      picks: nextPicks,
      multiplier,
      nextMultiplier: G.minesMultiplier(nextPicks.length + 1, state.mines),
      remaining,
    }),
    round.id
  );
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

async function handleMinesCashout(env, user, body) {
  const round = await q.one(
    env.DB,
    "SELECT * FROM rounds WHERE id = ? AND user_id = ? AND game = 'mines'",
    String(body.id || ""),
    user.id
  );
  if (!round) throw new HttpError("Игра не найдена", 404);
  if (round.status !== "running") throw new HttpError("Игра уже завершена", 409);
  const state = JSON.parse(round.state_json || "{}");
  const picks = Array.isArray(state.picks) ? state.picks : [];
  if (!picks.length) throw new HttpError("Откройте хотя бы одну клетку", 400);
  if (!(await claimRound(env, round.id))) throw new HttpError("Игра уже завершена", 409);
  const multiplier = G.minesMultiplier(picks.length, state.mines);
  const payout = Math.floor(round.bet * multiplier);
  const result = {
    mines: state.mines,
    picks,
    deck: state.deck,
    multiplier,
    win: true,
    cashed: true,
  };
  await finalizeRound(env, round, payout, result, multiplier);
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
  await processQueue(env);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

async function handleCrashStart(env, user, body) {
  const running = await q.one(
    env.DB,
    "SELECT id FROM rounds WHERE user_id = ? AND game = 'crash' AND status = 'running'",
    user.id
  );
  if (running) throw new HttpError("Сначала завершите текущий раунд", 409, "busy");
  let autoTarget = 0;
  if (body.autoCashout !== undefined && body.autoCashout !== null && body.autoCashout !== "") {
    autoTarget = Number(body.autoCashout);
    if (!Number.isFinite(autoTarget) || autoTarget < 1.01 || autoTarget > 1000) {
      throw new HttpError("Авто-кэшаут — от 1.01x до 1000x", 400);
    }
  }
  const started = await beginRound(env, user, "crash", body.bet, body.idem, {
    state: { startAt: nowMs(), autoTarget },
  });
  if (started.reused) return statePayload(env, user, { round: sanitizeRound(started.round) });
  const floats = await floatStream(started.fair.serverSeed, started.fair.clientSeed, started.fair.nonce, 1);
  const point = G.crashPoint(floats[0]);
  await q.run(
    env.DB,
    "UPDATE rounds SET result_json = ?, state_json = ? WHERE id = ? AND status = 'running'",
    JSON.stringify({ crashPoint: point }),
    JSON.stringify({ startAt: nowMs(), autoTarget }),
    started.round.id
  );
  if (point <= 1) {
    if (await claimRound(env, started.round.id)) {
      await finalizeRound(env, started.round, 0, { crashPoint: point, win: false }, 1);
    }
    const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", started.round.id);
    return statePayload(env, user, { round: sanitizeRound(row) });
  }
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", started.round.id);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

async function handleCrashStatus(env, user, url) {
  const id = String(url.searchParams.get("id") || "");
  let round = await q.one(
    env.DB,
    "SELECT * FROM rounds WHERE id = ? AND user_id = ? AND game = 'crash'",
    id,
    user.id
  );
  if (!round) throw new HttpError("Раунд не найден", 404);
  if (round.status === "running") {
    const deadline = await crashDeadline(round);
    let crashState = {};
    try { crashState = JSON.parse(round.state_json || "{}"); } catch {}
    const autoTarget = Number(crashState.autoTarget) || 0;
    const currentMult = G.crashMultiplierAt(nowMs() - deadline.startAt);
    if (autoTarget && autoTarget <= deadline.point && currentMult >= autoTarget) {
      if (await claimRound(env, round.id)) {
        const payout = Math.floor(round.bet * autoTarget);
        await finalizeRound(env, round, payout, { crashPoint: deadline.point, win: true, auto: true, cashoutAt: autoTarget }, autoTarget);
        await processQueue(env);
      }
      round = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
      return json({ ok: true, alive: false, auto: true, round: sanitizeRound(round) });
    }
    if (nowMs() >= deadline.crashAt) {
      if (await claimRound(env, round.id)) {
        await finalizeRound(env, round, 0, { crashPoint: deadline.point, win: false }, 1);
        await processQueue(env);
      }
      round = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
    } else {
      return json({
        ok: true,
        alive: true,
        multiplier: Math.min(deadline.point, G.crashMultiplierAt(nowMs() - deadline.startAt)),
        startAt: deadline.startAt,
      });
    }
  }
  return json({ ok: true, alive: false, round: sanitizeRound(round) });
}

async function handleCrashCashout(env, user, body) {
  const round = await q.one(
    env.DB,
    "SELECT * FROM rounds WHERE id = ? AND user_id = ? AND game = 'crash'",
    String(body.id || ""),
    user.id
  );
  if (!round) throw new HttpError("Раунд не найден", 404);
  if (round.status !== "running") throw new HttpError("Раунд уже завершён", 409);
  const deadline = await crashDeadline(round);
  const elapsed = nowMs() - deadline.startAt;
  if (elapsed >= deadline.crashAt - deadline.startAt) {
    if (await claimRound(env, round.id)) {
      await finalizeRound(env, round, 0, { crashPoint: deadline.point, win: false }, 1);
      await processQueue(env);
    }
    const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
    return statePayload(env, user, { round: sanitizeRound(row), busted: true });
  }
  if (!(await claimRound(env, round.id))) throw new HttpError("Раунд уже завершён", 409);
  const multiplier = Math.min(deadline.point, G.crashMultiplierAt(elapsed));
  const payout = Math.floor(round.bet * multiplier);
  const result = { crashPoint: deadline.point, cashout: multiplier, win: true };
  await finalizeRound(env, round, payout, result, multiplier);
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
  await processQueue(env);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

function redirect(location, headers = {}) {
  return new Response(null, { status: 302, headers: { Location: location, ...headers } });
}

function authBase(env, request) {
  if (env.APP_URL) return env.APP_URL.replace(/\/+$/, "");
  return new URL(request.url).origin;
}

async function handleAuthStart(env, request) {
  const cfg = config(env);
  if (cfg.mock) return redirect("/api/mock/login");
  const url = new URL(request.url);
  const fromApp = url.searchParams.get("app") === "1";
  const state = randomHex(16) + (fromApp ? ".app" : "");
  // Web flow: bind the state to this browser via an HttpOnly cookie, so a
  // code+state pair leaked from another browser/device cannot be redeemed
  // here (login CSRF). The app flow has no shared cookie jar with the
  // Custom Tab, so its states stay unbound (browser_hash = '') and can
  // only be redeemed through /api/auth/code, never through /auth/callback.
  const browserNonce = fromApp ? "" : randomHex(16);
  await q.run(env.DB, "DELETE FROM oauth_states WHERE created_at < ?", nowSec() - 600);
  await q.run(
    env.DB,
    "INSERT INTO oauth_states (state_hash, created_at, browser_hash) VALUES (?, ?, ?)",
    await sha256Hex(state),
    nowSec(),
    browserNonce ? await sha256Hex(browserNonce) : ""
  );
  const base = authBase(env, request);
  const target = new URL(env.MARGY_ID_URL || "https://id.narez.xyz");
  target.searchParams.set("oauth", "1");
  target.searchParams.set("client_id", env.MARGY_CLIENT_ID || "");
  target.searchParams.set("redirect_uri", fromApp ? "sloty67://auth/callback" : base + "/auth/callback");
  target.searchParams.set("scope", env.MARGY_SCOPES || "profile tiktok rewards coins:read coins:grant coins:spend");
  target.searchParams.set("state", state);
  if (!browserNonce) return redirect(target.toString());
  return redirect(target.toString(), {
    "Set-Cookie": cookie("mc_state", browserNonce, {
      maxAge: 600,
      path: "/auth",
      secure: url.protocol === "https:",
    }),
  });
}

async function handleAuthCallback(env, request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  if (!code) return redirect("/?error=" + encodeURIComponent("Вход отменён"));
  const consumedState = state
    ? await q.one(
        env.DB,
        "DELETE FROM oauth_states WHERE state_hash = ? RETURNING created_at, browser_hash",
        await sha256Hex(state)
      )
    : null;
  const browserNonce = parseCookies(request).mc_state || "";
  const browserOk =
    consumedState &&
    consumedState.browser_hash &&
    browserNonce &&
    (await sha256Hex(browserNonce)) === consumedState.browser_hash;
  if (!consumedState || consumedState.created_at < nowSec() - 600 || !browserOk) {
    return redirect("/?error=" + encodeURIComponent("Проверка состояния не прошла"));
  }
  let info;
  let access;
  try {
    const token = await M.exchangeCode(env, code, authBase(env, request) + "/auth/callback");
    access = token.access_token || token.token || "";
    if (!access) return redirect("/?error=" + encodeURIComponent("Margy ID не выдал токен"));
    info = await M.userinfo(env, access);
  } catch {
    return redirect("/?error=" + encodeURIComponent("Не удалось войти через Margy ID"));
  }
  const scope = String(token.scope || info.scope || env.MARGY_SCOPES || "");
  const user = await upsertUser(env, info, access, scope, false);
  const session = await makeSession(env, user.id);
  // Session lives only in the HttpOnly cookie below — never in the URL
  // fragment or localStorage, where any XSS/CDN script could read it.
  return redirect("/", {
    "Set-Cookie": cookie("mc_session", session, { maxAge: SESSION_TTL, secure: new URL(request.url).protocol === "https:" }),
  });
}

async function handleAuthCodeExchange(env, request) {
  const url = new URL(request.url);
  const code = String(url.searchParams.get("code") || "");
  const state = String(url.searchParams.get("state") || "");
  if (!code || !state.endsWith(".app")) {
    return redirect("/?error=" + encodeURIComponent("Неверный запрос входа из приложения"));
  }
  const consumed = await q.one(
    env.DB,
    "DELETE FROM oauth_states WHERE state_hash = ? RETURNING created_at, browser_hash",
    await sha256Hex(state)
  );
  // App states are unbound (browser_hash = ''); a web-bound state must
  // never be redeemable through this endpoint.
  if (!consumed || consumed.created_at < nowSec() - 600 || consumed.browser_hash) {
    return redirect("/?error=" + encodeURIComponent("Ссылка входа устарела — войди ещё раз"));
  }
  let access;
  let info;
  let token;
  try {
    token = await M.exchangeCode(env, code, "sloty67://auth/callback");
    access = token.access_token || token.token || "";
    if (!access) return redirect("/?error=" + encodeURIComponent("Margy ID не выдал токен"));
    info = await M.userinfo(env, access);
  } catch {
    return redirect("/?error=" + encodeURIComponent("Не удалось войти через Margy ID"));
  }
  const scope = String(token.scope || info.scope || env.MARGY_SCOPES || "");
  const user = await upsertUser(env, info, access, scope, false);
  const session = await makeSession(env, user.id);
  // The Android WebView stores this HttpOnly cookie and sends it on
  // same-origin fetches; no token is handed to page JS any more.
  return redirect("/", {
    "Set-Cookie": cookie("mc_session", session, { maxAge: SESSION_TTL, secure: url.protocol === "https:" }),
  });
}

async function handleAuthLogout(env, request) {
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") return redirect("/");
  const cookies = parseCookies(request);
  if (cookies.mc_session) {
    const hash = await sha256Hex(cookies.mc_session);
    await q.run(env.DB, "DELETE FROM sessions WHERE token_hash = ?", hash);
  }
  return redirect("/", { "Set-Cookie": clearCookie("mc_session", "/", new URL(request.url).protocol === "https:") });
}

async function handleMockLogin(env, request) {
  if (!config(env).mock) return redirect("/");
  const host = new URL(request.url).hostname;
  if (!["localhost", "127.0.0.1", "::1", "local.test"].includes(host) && !env.ALLOW_MOCK_REMOTE) {
    return redirect("/");
  }
  const url = new URL(request.url);
  const name = String(url.searchParams.get("user") || "Тестер").slice(0, 30);
  const user = await upsertUser(
    env,
    { uid: "mock:" + name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), username: name, display_name: name },
    "",
    "mock",
    true
  );
  await q.run(env.DB, "UPDATE users SET coins = CASE WHEN coins = 0 THEN 10000 ELSE coins END WHERE id = ?", user.id);
  await ensureWallet(env, user.id);
  const session = await makeSession(env, user.id);
  return redirect("/", {
    "Set-Cookie": cookie("mc_session", session, { maxAge: SESSION_TTL, secure: new URL(request.url).protocol === "https:" }),
  });
}

const schemaReady = new WeakSet();
async function ensureSchema(env) {
  if (!env || !env.DB || schemaReady.has(env.DB)) return;
  const statements = [
    "ALTER TABLE users ADD COLUMN badges_json TEXT DEFAULT '[]'",
    "ALTER TABLE users ADD COLUMN frame_json TEXT DEFAULT '{}'",
    "ALTER TABLE users ADD COLUMN font_json TEXT DEFAULT '{}'",
    "ALTER TABLE app ADD COLUMN paused INTEGER DEFAULT 0",
    "ALTER TABLE app ADD COLUMN pause_text TEXT DEFAULT ''",
    "ALTER TABLE app ADD COLUMN reserve_pct INTEGER DEFAULT 50",
    "ALTER TABLE withdrawals ADD COLUMN claimed_at INTEGER DEFAULT 0",
    "ALTER TABLE withdrawals ADD COLUMN grant_state TEXT DEFAULT ''",
    "ALTER TABLE withdrawals ADD COLUMN grant_attempts INTEGER DEFAULT 0",
    "CREATE TABLE IF NOT EXISTS counters (id INTEGER PRIMARY KEY CHECK (id = 1), exposure_reserved INTEGER NOT NULL DEFAULT 0)",
    "INSERT OR IGNORE INTO counters (id, exposure_reserved) SELECT 1, COALESCE(SUM(max_payout), 0) FROM rounds WHERE status IN ('running', 'settling') AND (demo = 0 OR demo IS NULL)",
    "CREATE TABLE IF NOT EXISTS admin_actions (id TEXT PRIMARY KEY, actor_uid TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS rate_hits (bucket_key TEXT PRIMARY KEY, hits INTEGER NOT NULL DEFAULT 0, reset_at INTEGER NOT NULL)",
    "CREATE INDEX IF NOT EXISTS idx_rate_hits_reset ON rate_hits(reset_at)",
    "CREATE INDEX IF NOT EXISTS idx_admin_actions_at ON admin_actions(created_at)",
    "CREATE INDEX IF NOT EXISTS sessions_expires ON sessions(expires_at)",
    "CREATE INDEX IF NOT EXISTS limits_day ON limits(day, wagered)",
    "CREATE INDEX IF NOT EXISTS rounds_created ON rounds(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS deposits_status_created ON deposits(status, created_at)",
    "CREATE INDEX IF NOT EXISTS users_last_seen ON users(last_seen DESC)",
    "ALTER TABLE users ADD COLUMN demo_mode INTEGER DEFAULT 0",
    "ALTER TABLE wallets ADD COLUMN demo_chips INTEGER DEFAULT 0",
    "ALTER TABLE rounds ADD COLUMN demo INTEGER DEFAULT 0",
    "ALTER TABLE wallets ADD COLUMN bonus_chips INTEGER DEFAULT 0",
    "ALTER TABLE rounds ADD COLUMN bonus_used INTEGER DEFAULT 0",
    "CREATE TABLE IF NOT EXISTS promo_codes (id TEXT PRIMARY KEY, code_hash TEXT UNIQUE NOT NULL, type TEXT NOT NULL, amount INTEGER NOT NULL, max_uses INTEGER NOT NULL DEFAULT 1, used_count INTEGER DEFAULT 0, expires_at INTEGER NOT NULL, active INTEGER DEFAULT 1, created_by TEXT DEFAULT '', created_at INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS promo_redemptions (promo_id TEXT NOT NULL, user_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (promo_id, user_id))",
    // Backfill: every past promo credit left a ledger row with idem 'promo:<promoId36>:<userId36>'.
    "INSERT OR IGNORE INTO promo_redemptions (promo_id, user_id, created_at) SELECT substr(idem, 7, 36), substr(idem, -36), created_at FROM ledger WHERE kind = 'promo' AND idem LIKE 'promo:%' AND length(idem) = 79",
    "CREATE TABLE IF NOT EXISTS pvp_matches (id TEXT PRIMARY KEY, game TEXT NOT NULL, bet INTEGER NOT NULL, rake_bps INTEGER NOT NULL DEFAULT 500, creator_id TEXT NOT NULL, joiner_id TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'open', state_json TEXT NOT NULL DEFAULT '{}', server_seed TEXT DEFAULT '', server_seed_hash TEXT DEFAULT '', winner_id TEXT DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, expires_at INTEGER NOT NULL DEFAULT 0, finished_at INTEGER DEFAULT 0)",
    "CREATE INDEX IF NOT EXISTS idx_pvp_open ON pvp_matches(status, game, created_at)",
    "CREATE INDEX IF NOT EXISTS idx_pvp_creator ON pvp_matches(creator_id, status)",
    "CREATE TABLE IF NOT EXISTS pvp_queue (user_id TEXT PRIMARY KEY, game TEXT NOT NULL, bet INTEGER NOT NULL, choice TEXT DEFAULT 'heads', created_at INTEGER NOT NULL)",
    "CREATE INDEX IF NOT EXISTS idx_pvp_queue ON pvp_queue(game, bet, created_at)",
    "ALTER TABLE pvp_matches ADD COLUMN version INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE pvp_queue ADD COLUMN heartbeat_at INTEGER NOT NULL DEFAULT 0",
    "CREATE TABLE IF NOT EXISTS oauth_states (state_hash TEXT PRIMARY KEY, created_at INTEGER NOT NULL)",
    "ALTER TABLE oauth_states ADD COLUMN browser_hash TEXT DEFAULT ''",
    "CREATE TABLE IF NOT EXISTS auth_tickets (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, code_hash TEXT DEFAULT '')",
    "ALTER TABLE auth_tickets ADD COLUMN code_hash TEXT DEFAULT ''",
    "CREATE INDEX IF NOT EXISTS idx_auth_tickets_exp ON auth_tickets(expires_at)",
  ];
  let criticalOk = true;
  for (const sql of statements) {
    try {
      await q.run(env.DB, sql);
    } catch (error) {
      const critical = sql.includes("demo_mode") || sql.includes("demo_chips") || sql.includes("ADD COLUMN demo");
      if (critical && !String(error.message || error).toLowerCase().includes("duplicate")) criticalOk = false;
    }
  }
  if (criticalOk) schemaReady.add(env.DB);
}

async function route(request, env) {
  await ensureSchema(env);
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === "/auth/start") {
    await enforceRate(env, `auth-start:${clientIp(request)}`, 20);
    return handleAuthStart(env, request);
  }
  if (path === "/auth/callback") {
    await enforceRate(env, `auth-callback:${clientIp(request)}`, 60);
    const callbackResponse = await handleAuthCallback(env, request);
    const headers = new Headers(callbackResponse.headers);
    headers.append("Set-Cookie", clearCookie("mc_state", "/auth", url.protocol === "https:"));
    headers.append("Set-Cookie", clearCookie("mc_app", "/auth", url.protocol === "https:"));
    return new Response(callbackResponse.body, { status: callbackResponse.status, headers });
  }
  if (path === "/api/auth/code") {
    await enforceRate(env, `auth-code-get:${clientIp(request)}`, 10);
    return handleAuthCodeExchange(env, request);
  }
  if (path === "/auth/logout") return handleAuthLogout(env, request);
  if (path === "/api/mock/login") {
    await enforceRate(env, `mock-login:${clientIp(request)}`, 60);
    return handleMockLogin(env, request);
  }

  if (path === "/api/health") return json({ ok: true });

  if (path.startsWith("/api/")) {
    if (!sameOrigin(request)) return json({ error: "Запрос с чужого источника" }, 403);
    await enforceRate(env, `api-ip:${clientIp(request)}`, 900);
    let user;
    try {
      user = await requireUser(request, env);
    } catch (error) {
      if (error.code === "login_required") return authError(env);
      throw error;
    }
    if (path === "/api/games/crash/status") {
      await enforceRate(env, `api-user:${user.id}:read`, 1500);
    } else if (
      path === "/api/demo/toggle" ||
      path === "/api/wallet/promo" ||
      path === "/api/wallet/deposit" ||
      path === "/api/wallet/withdraw" ||
      path === "/api/wallet/cancel" ||
      path === "/api/wallet/faucet"
    ) {
      await enforceRate(env, `api-user:${user.id}:wallet`, 60);
    } else if (request.method === "POST") {
      await enforceRate(env, `api-user:${user.id}:mutate`, 300);
    } else {
      await enforceRate(env, `api-user:${user.id}:read`, 900);
    }
    await syncBudget(env);
    const method = request.method;
    const body = method === "POST" ? await readJson(request) : {};

    if (path === "/api/state" && method === "GET") return json(await handleState(env, user));
    if (path === "/api/admin/panel" && method === "GET") return handleAdminPanel(env, user, url);
    if (path === "/api/admin/action" && method === "POST") return handleAdminAction(env, user, body);
    if (path === "/api/demo/toggle" && method === "POST") return json(await handleDemoToggle(env, user, body));
    if (path === "/api/logout" && method === "POST") {
      const cookies = parseCookies(request);
      const authHeader = request.headers.get("Authorization") || "";
      const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      const hash = await sha256Hex(bearer || cookies.mc_session || "");
      await q.run(env.DB, "DELETE FROM sessions WHERE token_hash = ?", hash);
      const logoutResponse = json({ ok: true }, 200);
      logoutResponse.headers.set(
        "Set-Cookie",
        clearCookie("mc_session", "/", url.protocol === "https:")
      );
      return logoutResponse;
    }
    if (path === "/api/wallet/promo" && method === "POST") return json(await handlePromoRedeem(env, user, body));
    if (path === "/api/wallet/deposit" && method === "POST") return json(await handleDeposit(env, user, body));
    if (path === "/api/wallet/withdraw" && method === "POST") return json(await handleWithdraw(env, user, body));
    if (path === "/api/wallet/cancel" && method === "POST") return json(await handleCancelWithdraw(env, user, body));
    if (path === "/api/wallet/faucet" && method === "POST") return json(await handleFaucet(env, user));
    if (path === "/api/seed" && method === "POST") return json(await handleSetSeed(env, user, body));
    if (path === "/api/self-exclude" && method === "POST") return json(await handleSelfExclude(env, user, body));
    if (path === "/api/games/dice" && method === "POST") return json(await handleDice(env, user, body));
    if (path === "/api/games/slots" && method === "POST") return json(await handleSlots(env, user, body));
    if (path === "/api/games/roulette" && method === "POST") return json(await handleRoulette(env, user, body));
    if (path === "/api/games/mines/start" && method === "POST") return json(await handleMinesStart(env, user, body));
    if (path === "/api/games/mines/pick" && method === "POST") return json(await handleMinesPick(env, user, body));
    if (path === "/api/games/mines/cashout" && method === "POST") return json(await handleMinesCashout(env, user, body));
    if (path === "/api/games/crash/start" && method === "POST") return json(await handleCrashStart(env, user, body));
    if (path === "/api/games/crash/status" && method === "GET") return handleCrashStatus(env, user, url);
    if (path === "/api/games/crash/cashout" && method === "POST") return json(await handleCrashCashout(env, user, body));
    if (path === "/api/pvp/open" && method === "GET") return json(await handlePvpList(env, user));
    if (path === "/api/pvp/mine" && method === "GET") return json(await handlePvpMine(env, user));
    if (path === "/api/pvp/create" && method === "POST") return json(await handlePvpCreate(env, user, body));
    if (path === "/api/pvp/queue" && method === "POST") return json(await handlePvpQueue(env, user, body));
    if (path === "/api/pvp/queue/status" && method === "GET") return json(await handlePvpQueueStatus(env, user));
    if (path === "/api/pvp/queue/poll" && method === "POST") return json(await handlePvpQueuePoll(env, user));
    if (path === "/api/pvp/queue/leave" && method === "POST") return json(await handlePvpQueueLeave(env, user));
    const pvpRoute = path.match(/^\/api\/pvp\/([^/]+)(?:\/(join|cancel|move))?$/);
    if (pvpRoute) {
      let pid;
      try {
        pid = decodeURIComponent(pvpRoute[1]);
      } catch {
        return json({ error: "Матч не найден" }, 404);
      }
      const sub = pvpRoute[2] || "";
      if (!sub && method === "GET") return json(await handlePvpGet(env, user, pid));
      if (sub === "join" && method === "POST") return json(await handlePvpJoin(env, user, pid));
      if (sub === "cancel" && method === "POST") return json(await handlePvpCancel(env, user, pid));
      if (sub === "move" && method === "POST") return json(await handlePvpMove(env, user, pid, body));
    }
    if (path.startsWith("/api/players/") && method === "GET") return handlePublicProfile(env, user, url);
    if (path === "/api/games/coinflip" && method === "POST") return json(await handleCoinFlip(env, user, body));
    if (path === "/api/games/hilo/start" && method === "POST") return json(await handleHiloStart(env, user, body));
    if (path === "/api/games/hilo/guess" && method === "POST") return json(await handleHiloGuess(env, user, body));
    if (path === "/api/games/blackjack/start" && method === "POST") return json(await handleBlackjackStart(env, user, body));
    if (path === "/api/games/blackjack/hit" && method === "POST") return json(await handleBlackjackHit(env, user, body));
    if (path === "/api/games/blackjack/stand" && method === "POST") return json(await handleBlackjackStand(env, user, body));
    if (path === "/api/games/blackjack/double" && method === "POST") return json(await handleBlackjackDouble(env, user, body));
    return json({ error: "Неизвестный адрес" }, 404);
  }

  if (path.startsWith("/api/")) return json({ error: "Неизвестный адрес" }, 404);
  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request, env, ctx) {
    let response;
    try {
      response = await route(request, env);
    } catch (error) {
      if (error instanceof HttpError) {
        response = json({ error: error.message, code: error.code }, error.status);
      } else {
        console.error("unhandled:", error && error.stack ? error.stack : error);
        response = json({ error: "Внутренняя ошибка" }, 500);
      }
    }
    const headers = new Headers(response.headers);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "no-referrer");
    headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    headers.set("X-Frame-Options", "DENY");
    headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    headers.set("Cross-Origin-Opener-Policy", "same-origin");
    headers.set("Cross-Origin-Resource-Policy", "same-site");
    if ((response.headers.get("Content-Type") || "").includes("text/html") && !response.headers.has("Content-Security-Policy")) {
      headers.set(
        "Content-Security-Policy",
        "default-src 'self'; img-src 'self' https: data: blob:; style-src 'self' 'unsafe-inline' https://esm.run https://cdn.jsdelivr.net; script-src 'self' https://esm.run https://cdn.jsdelivr.net; font-src 'self' https: data:; connect-src 'self' https://id.narez.xyz https://esm.run https://cdn.jsdelivr.net; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://id.narez.xyz"
      );
    }
    return new Response(response.body, { status: response.status, headers });
  },
  async scheduled(event, env, ctx) {
    await ensureSchema(env).catch((error) => console.error("cron schema:", error));
    const steps = [
      () => settleStaleCrash(env),
      () => settleStuckInstant(env),
      () => settleStuckRounds(env),
      () => settleCrashMissingPoint(env),
      () => reconcileExposureCounter(env),
      () =>
        q.run(
          env.DB,
          "UPDATE withdrawals SET status = 'review', grant_state = CASE WHEN grant_state = 'sent' THEN 'unknown' ELSE grant_state END, error = 'claim_timeout' WHERE status = 'processing' AND claimed_at > 0 AND claimed_at < ?",
          nowSec() - 600
        ),
      () => processQueue(env),
      () => q.run(env.DB, "DELETE FROM sessions WHERE expires_at < ?", nowSec()),
      () => q.run(env.DB, "DELETE FROM rate_hits WHERE reset_at < ?", nowSec()),
      () => pvpCleanupExpired(env),
      () =>
        q.run(
          env.DB,
          "DELETE FROM pvp_queue WHERE (heartbeat_at > 0 AND heartbeat_at <= ?) OR (heartbeat_at = 0 AND created_at <= ?)",
          nowSec() - 20,
          nowSec() - 60
        ),
      () => pvpCronDurakSweep(env),
    ];
    for (const step of steps) {
      try {
        await step();
      } catch (error) {
        console.error("cron step:", error);
      }
    }
  },
};
