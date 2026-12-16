import { q, config, nowSec, dayKey, json, HttpError, ensureWallet, appRow, fairFor, sanitizeRound, isAdmin } from "./core.js";
import { randomId, encryptToken, decryptToken } from "./crypto.js";
import { sha256Hex, randomHex, floatStream } from "./fair.js";
import { hourlyWithdrawFeeBps, feeRefreshAt } from "./fees.js";
import * as M from "./margy.js";
import { settleStaleCrash } from "./games-handlers.js";

export async function reserveState(env) {
  const db = env.DB;
  const [appRowResult, chipsRow, pendingRow, pvpEscrowRow, exposureRow] = await Promise.all([
    appRow(env),
    q.one(db, "SELECT COALESCE(SUM(chips), 0) AS total FROM wallets"),
    q.one(db, "SELECT COALESCE(SUM(coins), 0) AS total FROM withdrawals WHERE status IN ('queued', 'processing', 'review')"),
    q.one(db, "SELECT COALESCE(SUM(CASE WHEN status = 'open' THEN bet WHEN status = 'active' THEN bet * 2 ELSE 0 END), 0) AS total FROM pvp_matches"),
    q.one(db, "SELECT COALESCE(SUM(max_payout), 0) AS total FROM rounds WHERE status IN ('running', 'settling') AND (demo = 0 OR demo IS NULL)"),
  ]);
  const app = appRowResult || { budget_local: 0 };
  const chips = chipsRow?.total || 0;
  const pending = pendingRow?.total || 0;
  const pvpEscrow = pvpEscrowRow?.total || 0;
  const exposure = exposureRow?.total || 0;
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

export async function syncBudget(env, force = false) {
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

export async function syncCoins(env, user, force = false) {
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

export async function userToken(env, user) {
  const token = user.mock ? "" : await decryptToken(env, user.access_token);
  if (!user.mock && !token) throw new HttpError("Сессия Margy ID истекла, войдите снова", 401, "relogin");
  return token;
}

export async function coinSpend(env, user, amount, note) {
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

export async function coinGrant(env, user, amount, note) {
  if (user.mock) {
    return { balance: (user.coins || 0) + amount };
  }
  const token = await userToken(env, user);
  return M.grantCoins(env, token, amount, note);
}

// Daily limit escalation: the base limit can be raised twice per day.
// First raise is free (+1500), the second costs 100 chips (+2500). After
// that the limit stays put for the rest of the day — even for chips.
export const LIMIT_STEPS = [
  { add: 1500, cost: 0 },
  { add: 2500, cost: 100 },
];

export async function dailyLimit(env, userId) {
  const day = dayKey();
  const row =
    (await q.one(env.DB, "SELECT * FROM limits WHERE user_id = ? AND day = ?", userId, day)) || {
      wagered: 0,
      won: 0,
      lost: 0,
    };
  const base = config(env).dailyWager;
  const steps = Math.max(0, Math.min(LIMIT_STEPS.length, Number(row.limit_steps) || 0));
  const extra = Math.max(0, Number(row.limit_extra) || 0);
  return {
    ...row,
    day,
    base,
    steps,
    limit: base + extra,
    canIncrease: steps < LIMIT_STEPS.length,
    next: LIMIT_STEPS[steps] || null,
  };
}

export async function handleLimitIncrease(env, user) {
  if (user.demo_mode) throw new HttpError("В демо-режиме лимит не повышается", 400);
  const day = await dailyLimit(env, user.id);
  if (day.wagered < day.limit) throw new HttpError("Дневной лимит ещё не исчерпан", 400, "limit_open");
  const step = LIMIT_STEPS[day.steps];
  if (!step) {
    throw new HttpError("Сегодня лимит больше не повышаем — лучше остановиться. Завтра лимит обновится.", 400, "limit_max");
  }
  const res = await q.run(
    env.DB,
    "UPDATE limits SET limit_extra = limit_extra + ?, limit_steps = limit_steps + 1 WHERE user_id = ? AND day = ? AND limit_steps = ?",
    step.add,
    user.id,
    day.day,
    day.steps
  );
  if (!res.meta.changes) throw new HttpError("Лимит уже обновлён — обнови экран", 409, "limit_conflict");
  if (step.cost) {
    try {
      await debitChips(env, user.id, step.cost);
    } catch (error) {
      await q.run(
        env.DB,
        "UPDATE limits SET limit_extra = limit_extra - ?, limit_steps = limit_steps - 1 WHERE user_id = ? AND day = ?",
        step.add,
        user.id,
        day.day
      );
      throw error;
    }
  }
  return statePayload(env, user);
}

export function checkBet(env, user, bet) {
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

export async function checkDaily(env, userId, bet) {
  const day = await dailyLimit(env, userId);
  if (day.wagered + bet > day.limit) {
    throw new HttpError(`Дневной лимит — ${day.limit} фишек`, 400, "limit");
  }
}

export async function debitChips(env, userId, amount, demo = false) {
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

export async function creditChips(env, userId, amount, demo = false) {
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

export function reservePct(app) {
  const pct = Math.floor(Number(app && app.reserve_pct) || 50);
  return Math.max(1, Math.min(100, pct));
}

export async function availableCap(env, bet) {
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
export const EXPOSURE_FREE_SQL =
  "COALESCE((SELECT budget_local FROM app WHERE id = 1), 0) - (SELECT COALESCE(SUM(chips), 0) FROM wallets) - " +
  "(SELECT COALESCE(SUM(coins), 0) FROM withdrawals WHERE status IN ('queued', 'processing', 'review')) - " +
  "(SELECT COALESCE(SUM(bet), 0) FROM pvp_matches WHERE status = 'open') - " +
  "(SELECT COALESCE(SUM(bet * 2), 0) FROM pvp_matches WHERE status = 'active') - exposure_reserved";

export async function tryReserveExposure(env, desired) {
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

export async function reserveExposure(env, desired, bet) {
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

export async function releaseExposure(env, amount) {
  const value = Math.max(0, Math.floor(amount || 0));
  if (!value) return;
  await q.run(env.DB, "UPDATE counters SET exposure_reserved = MAX(0, exposure_reserved - ?) WHERE id = 1", value);
}

export async function reconcileExposureCounter(env) {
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

export async function processQueue(env) {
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

const LB_PERIODS = new Set(["day", "week", "month", "all"]);

export function normalizeLbPeriod(value) {
  const period = String(value || "").trim().toLowerCase();
  return LB_PERIODS.has(period) ? period : "day";
}

function lbBoundary(period) {
  if (period === "all") return null;
  const day = dayKey();
  if (period === "month") return `${day.slice(0, 7)}-01`;
  if (period === "week") {
    const date = new Date(`${day}T00:00:00Z`);
    const back = (date.getUTCDay() + 6) % 7;
    date.setUTCDate(date.getUTCDate() - back);
    return date.toISOString().slice(0, 10);
  }
  return day;
}

export async function leaderboardPayload(env, fresh, period = "day") {
  const since = lbBoundary(period);
  const where = since ? "l.day >= ?" : "1 = 1";
  const params = since ? [since] : [];
  const boardRows =
    (await q.all(
      env.DB,
      "SELECT l.user_id, u.margy_uid, u.mock, u.handle, u.nickname, u.avatar, SUM(l.wagered) AS wagered, SUM(l.won) AS won " +
        "FROM limits l JOIN users u ON u.id = l.user_id " +
        `WHERE ${where} GROUP BY l.user_id HAVING SUM(l.wagered) > 0 ORDER BY wagered DESC, won DESC LIMIT 10`,
      ...params
    )).results || [];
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
  const mine = since
    ? await q.one(env.DB, "SELECT COALESCE(SUM(wagered), 0) AS wagered FROM limits WHERE user_id = ? AND day >= ?", fresh.id, since)
    : await q.one(env.DB, "SELECT COALESCE(SUM(wagered), 0) AS wagered FROM limits WHERE user_id = ?", fresh.id);
  let myRank = null;
  if (mine.wagered > 0) {
    const rankRow = since
      ? await q.one(
          env.DB,
          "SELECT COUNT(*) AS n FROM (SELECT user_id FROM limits WHERE day >= ? GROUP BY user_id HAVING SUM(wagered) > ?)",
          since,
          mine.wagered
        )
      : await q.one(
          env.DB,
          "SELECT COUNT(*) AS n FROM (SELECT user_id FROM limits GROUP BY user_id HAVING SUM(wagered) > ?)",
          mine.wagered
        );
    myRank = rankRow.n + 1;
  }
  return { period, leaderboard, myRank };
}

export async function handleLeaderboard(env, user, url) {
  const period = normalizeLbPeriod(url.searchParams.get("period"));
  const fresh = await q.one(env.DB, "SELECT * FROM users WHERE id = ?", user.id);
  return json(await leaderboardPayload(env, fresh, period));
}

export async function statePayload(env, user, extra = {}) {
  await ensureWallet(env, user.id);
  await settleStaleCrash(env, user.id);
  const cfg = config(env);
  const feeNow = nowSec();
  const feePromise = cfg.withdrawFeeBps ?? hourlyWithdrawFeeBps(env.TOKEN_KEY, feeNow);
  const fresh = await q.one(env.DB, "SELECT * FROM users WHERE id = ?", user.id);
  // Independent reads run concurrently; queuePosition/boardRows still chain after.
  const [coins, wallet, reserve, appRowNow, day, roundsRes, withdrawalsRes, recentRowsRes] = await Promise.all([
    syncCoins(env, fresh, false),
    q.one(env.DB, "SELECT * FROM wallets WHERE user_id = ?", fresh.id),
    reserveState(env),
    appRow(env),
    dailyLimit(env, fresh.id),
    q.all(env.DB, "SELECT * FROM rounds WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 25", fresh.id),
    q.all(
      env.DB,
      "SELECT id, chips, fee, coins, status, created_at, paid_at, error FROM withdrawals WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 15",
      fresh.id
    ),
    q.all(
      env.DB,
      "SELECT r.id, r.game, r.bet, r.payout, r.multiplier, r.demo, r.created_at, u.id AS user_id, u.margy_uid, u.mock, u.nickname, u.handle, u.avatar " +
        "FROM rounds r JOIN users u ON u.id = r.user_id WHERE r.status = 'settled' AND (r.demo = 0 OR r.demo IS NULL) AND r.created_at >= ? ORDER BY r.settled_at DESC, r.rowid DESC LIMIT 12",
      nowSec() - 300
    ),
  ]);
  const feeBps = await feePromise;
  const rounds = roundsRes.results || [];
  const withdrawals = withdrawalsRes.results || [];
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
  const recentRows = recentRowsRes.results || [];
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
  const board = await leaderboardPayload(env, fresh, "day");
  const leaderboard = board.leaderboard;
  const myRank = board.myRank;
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

export async function handleState(env, user) {
  await syncBudget(env);
  return statePayload(env, user);
}

export async function handlePromoRedeem(env, user, body) {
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

export async function handleDeposit(env, user, body) {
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

export async function handleWithdraw(env, user, body) {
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

export async function handleCancelWithdraw(env, user, body) {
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

export async function handleFaucet(env, user) {
  if (user.demo_mode) {
    await ensureWallet(env, user.id);
    await q.run(env.DB, "UPDATE wallets SET demo_chips = MIN(demo_chips + 5000, 100000), updated_at = ? WHERE user_id = ?", nowSec(), user.id);
    return statePayload(env, user);
  }
  if (!config(env).mock) throw new HttpError("Только в тестовом режиме", 403);
  await q.run(env.DB, "UPDATE users SET coins = coins + 5000 WHERE id = ?", user.id);
  return statePayload(env, user);
}

export async function handleSetSeed(env, user, body) {
  const seed = String(body.seed || "").trim().slice(0, 64);
  if (!seed) throw new HttpError("Сид не может быть пустым", 400);
  await q.run(env.DB, "UPDATE users SET client_seed = ? WHERE id = ?", seed, user.id);
  return statePayload(env, user);
}

export async function handlePublicProfile(env, user, url) {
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

export async function handleDemoToggle(env, user, body) {
  const demo = body.demo ? 1 : 0;
  await q.run(env.DB, "UPDATE users SET demo_mode = ? WHERE id = ?", demo, user.id);
  return statePayload(env, user);
}

export async function handleSelfExclude(env, user, body) {
  const days = Math.max(0, Math.min(365, Math.floor(Number(body.days) || 0)));
  const until = days ? nowSec() + days * 86400 : 0;
  await q.run(env.DB, "UPDATE users SET self_exclude_until = ? WHERE id = ?", until, user.id);
  return statePayload(env, user);
}
