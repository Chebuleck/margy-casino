import { randomHex, sha256Hex } from "./fair.js";
import { randomId } from "./crypto.js";
import * as G from "./games.js";

export const SEC = 1000;
export const SESSION_TTL = 30 * 24 * 3600;

export class HttpError extends Error {
  constructor(message, status = 400, code = "bad_request") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function num(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function config(env) {
  return {
    appName: env.APP_NAME || "Clover",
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

export const nowSec = () => Math.floor(Date.now() / 1000);
export const nowMs = () => Date.now();

export function dayKey() {
  return new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export async function readJson(request) {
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

export function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return request.method !== "POST";
  try {
    return origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export const q = {
  one: (db, sql, ...args) => db.prepare(sql).bind(...args).first(),
  all: (db, sql, ...args) => db.prepare(sql).bind(...args).all(),
  run: (db, sql, ...args) => db.prepare(sql).bind(...args).run(),
};

export function clientIp(request) {
  return request.headers.get("CF-Connecting-IP")?.trim() || "unknown";
}

export async function enforceRate(env, key, limit, windowSec = 60) {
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

export function isAdmin(env, user) {
  return !!user && config(env).adminUids.includes(String(user.margy_uid || ""));
}

export async function requireAdmin(env, user) {
  if (!isAdmin(env, user)) throw new HttpError("Доступ запрещён", 403, "forbidden");
}

export async function auditAdmin(env, actor, action, target, details) {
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

export async function ensureWallet(env, userId) {
  await q.run(
    env.DB,
    "INSERT INTO wallets (user_id, chips, updated_at) VALUES (?, 0, ?) ON CONFLICT(user_id) DO NOTHING",
    userId,
    nowSec()
  );
}

export async function appRow(env) {
  return q.one(env.DB, "SELECT * FROM app WHERE id = 1");
}

export async function fairFor(env, user) {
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

export function sanitizeRound(row) {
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
  } else if (row.game === "road" || row.game === "tower") {
    // traps stay on the server until the round is over
    base.state = {
      level: state.level,
      maxPayout: row.max_payout,
      picks: state.picks || [],
      multiplier: state.multiplier || 1,
      nextMultiplier: state.nextMultiplier || 0,
    };
  } else if (row.game === "mines") {
    base.state = {
      mines: state.mines,
      maxPayout: row.max_payout,
      picks: state.picks || [],
      multiplier: state.multiplier || 1,
      nextMultiplier: state.nextMultiplier || 0,
      remaining: state.remaining || null,
    };
  } else if (row.game === "blackjack") {
    base.state = {
      player: Array.isArray(state.player) ? state.player : [],
      dealerUp: (state.dealer || [])[0] || null,
      maxPayout: row.max_payout,
      dealerCount: (state.dealer || []).length,
      playerValue: state.player ? G.bjValue(state.player).total : 0,
    };
  } else if (row.game === "hilo") {
    base.state = {
      baseCard: state.baseCard || null,
      higherCount: Number.isInteger(state.baseRank) ? G.hiloWinCount(state.baseRank, "higher") : 0,
      lowerCount: Number.isInteger(state.baseRank) ? G.hiloWinCount(state.baseRank, "lower") : 0,
      maxPayout: row.max_payout,
      multHigher: state.multHigher || 0,
      multLower: state.multLower || 0,
    };
  } else if (row.game === "coinflip") {
    base.state = { choice: state.choice || "heads" };
  }
  return base;
}
