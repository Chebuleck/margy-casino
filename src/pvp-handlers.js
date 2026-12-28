import { q, config, nowSec, dayKey, json, HttpError, ensureWallet, appRow } from "./core.js";
import { checkDaily } from "./wallet.js";
import { floatStream, sha256Hex, randomHex } from "./fair.js";
import { hourlyWithdrawFeeBps } from "./fees.js";
import { createDurakGame, durakPlay, durakBita, durakTake, durakLegalMoves, durakTimeout, playDiceDuel, playWar, resolveCoinflip } from "./pvp.js";
import { randomId } from "./crypto.js";
import { createChessDuel, chessDuelAct, chessDuelTimeout, chessDuelView, CHESS_MOVE_SECONDS } from "./pvp-chess.js";

export const PVP_GAMES = ["coinflip", "dice", "war", "durak", "chess"];
export const PVP_MOVE_SECONDS = 30;

// PvP rake = the same dynamic hourly commission as withdrawals (2–10%),
// fixed on the match when the bank is formed (second stake lands).
export async function pvpCurrentRakeBps(env) {
  const cfg = config(env);
  return Math.max(0, Math.min(1000, cfg.withdrawFeeBps ?? (await hourlyWithdrawFeeBps(env.TOKEN_KEY))));
}
export const PVP_OPEN_TTL = 600;

export async function pvpGate(env, user, bet) {
  const app = await appRow(env);
  if (app && app.paused) {
    throw new HttpError(app.pause_text || "Казино временно на паузе", 503, "paused");
  }
  if (user.self_exclude_until && nowSec() < user.self_exclude_until) {
    throw new HttpError("Вы поставили паузу. Загляните позже", 403, "self_excluded");
  }
  await checkDaily(env, user.id, bet);
}

export async function pvpCasState(env, match, stateJson) {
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

export async function pvpDebitStake(env, user, bet, matchId) {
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

// Ledger row plus wallet credit. The idem key makes the pair safe to replay;
// `matchSql` ties it to the status change made earlier in the same batch.
function pvpCreditStatements(env, userId, amount, matchId, kind, matchSql = "", key = "") {
  const idem = key || (kind === "pvp_win" ? `pvp-win:${matchId}` : `pvp-refund:${matchId}:${userId}`);
  const note = kind === "pvp_win" ? "Выигрыш PvP" : "Возврат ставки PvP";
  const t = nowSec();
  const row = [randomId(), userId, kind, amount, matchId, note, t, idem];
  return [
    env.DB.prepare(
      `INSERT OR IGNORE INTO ledger (id, user_id, kind, delta, ref, note, created_at, idem) SELECT ?, ?, ?, ?, ?, ?, ?, ?${matchSql ? ` WHERE EXISTS (SELECT 1 FROM pvp_matches WHERE id = ? AND ${matchSql})` : " WHERE 1"}`
    ).bind(...row, ...(matchSql ? [matchId] : [])),
    env.DB.prepare("UPDATE wallets SET chips = chips + ?, updated_at = ? WHERE user_id = ? AND changes() = 1").bind(amount, t, userId),
  ];
}

export async function pvpCredit(env, userId, amount, matchId, kind, key = "") {
  if (!(amount > 0)) return false;
  await ensureWallet(env, userId);
  const done = await env.DB.batch(pvpCreditStatements(env, userId, amount, matchId, kind, "", key));
  return done[0]?.meta?.changes === 1;
}

// Status change, payouts and daily won/lost land together or not at all, so a
// database hiccup leaves the match 'active' for the cron to settle again.
export async function pvpSettle(env, match, winnerId) {
  const t = nowSec();
  const players = [match.creator_id, match.joiner_id].filter(Boolean).map(String);
  const winner = players.includes(String(winnerId || "")) ? String(winnerId) : winnerId ? "draw" : "";
  const decided = winner && winner !== "draw";
  for (const id of players) await ensureWallet(env, id);
  const batch = [];
  const credits = [];
  if (decided) {
    const pot = match.bet * 2;
    const payout = pot - Math.floor((pot * match.rake_bps) / 10000);
    // before the status change: counts only while the match is still active
    for (const id of players) {
      const won = id === winner ? Math.max(0, payout - match.bet) : 0;
      const lost = id === winner ? 0 : match.bet;
      batch.push(env.DB.prepare(
        `INSERT INTO limits (user_id, day, wagered, won, lost) SELECT ?, ?, 0, ?, ? WHERE EXISTS (SELECT 1 FROM pvp_matches WHERE id = ? AND status = 'active')
         ON CONFLICT(user_id, day) DO UPDATE SET won = won + excluded.won, lost = lost + excluded.lost`
      ).bind(id, dayKey(), won, lost, match.id));
    }
    credits.push([winner, payout, "pvp_win"]);
  } else {
    for (const id of players) credits.push([id, match.bet, "pvp_refund"]);
  }
  const statusAt = batch.length;
  batch.push(env.DB.prepare(
    "UPDATE pvp_matches SET status = 'finished', winner_id = ?, finished_at = ?, updated_at = ? WHERE id = ? AND status = 'active'"
  ).bind(winner, t, t, match.id));
  for (const [id, amount, kind] of credits) batch.push(...pvpCreditStatements(env, id, amount, match.id, kind, "status = 'finished'"));
  const done = await env.DB.batch(batch);
  return done[statusAt]?.meta?.changes === 1;
}

// Closes an unplayed match and returns the stakes in one transaction.
async function pvpCancel(env, match, fromStatus, userIds) {
  for (const id of userIds) await ensureWallet(env, id);
  const done = await env.DB.batch([
    env.DB.prepare("UPDATE pvp_matches SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = ?").bind(nowSec(), match.id, fromStatus),
    ...userIds.flatMap((id) => pvpCreditStatements(env, id, match.bet, match.id, "pvp_refund", "status = 'cancelled'")),
  ]);
  return done[0]?.meta?.changes === 1;
}

export async function pvpCancelOpen(env, match) {
  return pvpCancel(env, match, "open", [match.creator_id]);
}

export async function pvpCleanupExpired(env) {
  const rows = await q.all(env.DB, "SELECT * FROM pvp_matches WHERE status = 'open' AND expires_at > 0 AND expires_at <= ? LIMIT 20", nowSec());
  for (const m of rows.results || []) await pvpCancelOpen(env, m).catch(() => {});
}

export function pvpParseState(match) {
  try { return JSON.parse(match.state_json || "{}"); } catch { return {}; }
}

const moveSeconds = (game) => (game === "chess" ? CHESS_MOVE_SECONDS : PVP_MOVE_SECONDS);

export async function pvpApplyTimeouts(env, match) {
  let current = match;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!current || current.status !== "active" || !["durak", "chess"].includes(current.game)) return current;
    const st = pvpParseState(current);
    if (st.finished || !st.deadline || nowSec() <= st.deadline) return current;
    if (current.game === "chess") chessDuelTimeout(st);
    else durakTimeout(st);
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

export async function pvpCronDurakSweep(env) {
  const rows = await q.all(env.DB, "SELECT id FROM pvp_matches WHERE status = 'active' ORDER BY updated_at LIMIT 50");
  for (const r of rows.results || []) {
    const m = await q.one(env.DB, "SELECT * FROM pvp_matches WHERE id = ?", r.id);
    if (!m) continue;
    const st = pvpParseState(m);
    const stale = m.updated_at <= nowSec() - 120;
    try {
      // the game is over but its payout did not go through
      if (st.finished) {
        if (stale) await pvpSettle(env, m, st.winnerId);
      } else if (stale && (!["durak", "chess"].includes(m.game) || !st.deadline)) {
        // never got going: both stakes come back
        await pvpCancel(env, m, "active", [m.creator_id, m.joiner_id]);
      } else {
        await pvpApplyTimeouts(env, m);
      }
    } catch (error) {
      console.error("pvp sweep:", error);
    }
  }
}

export async function pvpPublicPlayers(env, match) {
  const ids = [match.creator_id, match.joiner_id].filter(Boolean);
  const out = {};
  if (!ids.length) return out;
  const rows = await q.all(env.DB, `SELECT id, nickname, handle, avatar FROM users WHERE id IN (${ids.map(() => "?").join(",")})`, ...ids);
  for (const r of rows.results || []) {
    out[r.id] = { id: r.id, nickname: r.nickname || "Игрок", handle: r.handle || "", avatar: /^https?:\/\//.test(r.avatar || "") ? r.avatar : "" };
  }
  return out;
}

export function pvpDurakView(st, viewerId, finished, isParticipant) {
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

export async function pvpView(env, match, viewer) {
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
    state: match.game === "durak" ? pvpDurakView(st, viewer.id, finished, isParticipant)
      : match.game === "chess" ? chessDuelView(st, viewer.id, finished) : st,
  };
}

export const PVP_QUEUE_TTL = 60;

export function pvpValidateBetGame(env, body) {
  const game = String(body.game || "");
  if (!PVP_GAMES.includes(game)) throw new HttpError("Неизвестная игра для дуэли", 400);
  const cfg = config(env);
  const bet = Math.floor(Number(body.bet));
  if (!Number.isFinite(bet) || bet < cfg.minBet) throw new HttpError(`Минимальная ставка — ${cfg.minBet} фишек`, 400);
  if (bet > cfg.maxBet) throw new HttpError(`Максимальная ставка — ${cfg.maxBet} фишек`, 400);
  return { game, bet, choice: body.choice === "tails" ? "tails" : "heads" };
}

export async function pvpTryMatch(env, me, game, bet, myChoice) {
  const t = nowSec();
  const mySide = myChoice === "tails" ? "tails" : "heads";
  const isCoinflip = game === "coinflip";
  const opp = await q.one(
    env.DB,
    `SELECT * FROM pvp_queue WHERE game = ? AND bet = ? AND user_id != ? AND heartbeat_at > ?${isCoinflip ? " AND choice != ?" : ""} ORDER BY created_at ASC LIMIT 1`,
    ...(isCoinflip ? [game, bet, me.id, t - 20, mySide] : [game, bet, me.id, t - 20])
  );
  if (!opp) return null;
  // take both queue rows at once, or two players who find each other make two matches
  const claim = await q.run(
    env.DB,
    "DELETE FROM pvp_queue WHERE user_id IN (?, ?) AND (SELECT COUNT(*) FROM pvp_queue WHERE user_id = ? OR (user_id = ? AND created_at = ?)) = 2",
    me.id, opp.user_id, me.id, opp.user_id, opp.created_at
  );
  if (!claim.meta || claim.meta.changes !== 2) return null;
  const requeueOpp = () =>
    q.run(env.DB, "INSERT OR IGNORE INTO pvp_queue (user_id, game, bet, choice, created_at, heartbeat_at) VALUES (?, ?, ?, ?, ?, ?)", opp.user_id, opp.game, opp.bet, opp.choice, opp.created_at, nowSec()).catch(() => {});
  const requeueMe = () =>
    q.run(env.DB, "INSERT OR IGNORE INTO pvp_queue (user_id, game, bet, choice, created_at, heartbeat_at) VALUES (?, ?, ?, ?, ?, ?)", me.id, game, bet, mySide, t, nowSec()).catch(() => {});
  const id = randomId();
  const seed = randomHex(32);
  const seedHash = await sha256Hex(seed);
  const rakeBps = await pvpCurrentRakeBps(env);
  const state = game === "coinflip" ? { choice: opp.choice === "tails" ? "tails" : "heads" } : {};
  try {
    await pvpDebitStake(env, { id: opp.user_id }, bet, id);
  } catch {
    await requeueOpp();
    await requeueMe();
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
    await requeueMe();
    return null;
  }
}

export async function handlePvpQueue(env, user, body) {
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

export async function pvpRecentView(env, user, t) {
  const recent = await q.one(
    env.DB,
    "SELECT id FROM pvp_matches WHERE (creator_id = ? OR joiner_id = ?) AND created_at > ? ORDER BY created_at DESC LIMIT 1",
    user.id, user.id, t - 120
  );
  if (!recent) return null;
  const match = await q.one(env.DB, "SELECT * FROM pvp_matches WHERE id = ?", recent.id);
  return match ? pvpView(env, match, user) : null;
}

export function pvpQueueFresh(row, t) {
  const hb = Number(row.heartbeat_at || 0);
  return hb > t - 20 || (!hb && row.created_at > t - PVP_QUEUE_TTL);
}

export async function handlePvpQueueStatus(env, user) {
  const t = nowSec();
  const row = await q.one(env.DB, "SELECT * FROM pvp_queue WHERE user_id = ?", user.id);
  if (row && pvpQueueFresh(row, t)) {
    return { matched: false, queued: true, since: row.created_at };
  }
  const view = await pvpRecentView(env, user, t);
  if (view) return { matched: true, match: view };
  return { matched: false, queued: false };
}

export async function handlePvpQueuePoll(env, user) {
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

export async function handlePvpQueueLeave(env, user) {
  await q.run(env.DB, "DELETE FROM pvp_queue WHERE user_id = ?", user.id);
  return { left: true };
}

export async function handlePvpCreate(env, user, body) {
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

export async function handlePvpList(env, user) {
  await pvpCleanupExpired(env);
  const rows = await q.all(env.DB, "SELECT * FROM pvp_matches WHERE status = 'open' AND (expires_at = 0 OR expires_at > ?) ORDER BY created_at DESC LIMIT 30", nowSec());
  const matches = [];
  for (const m of rows.results || []) matches.push(await pvpView(env, m, user));
  return { matches };
}

export async function handlePvpMine(env, user) {
  await pvpCleanupExpired(env);
  const rows = await q.all(env.DB, "SELECT * FROM pvp_matches WHERE creator_id = ? OR joiner_id = ? ORDER BY updated_at DESC LIMIT 20", user.id, user.id);
  const matches = [];
  for (let m of rows.results || []) {
    m = await pvpApplyTimeouts(env, m);
    matches.push(await pvpView(env, m, user));
  }
  return { matches };
}

export async function handlePvpGet(env, user, id) {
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

export function pvpFloatIter(floats) {
  let i = 0;
  return () => floats[Math.min(i++, floats.length - 1)];
}

export async function handlePvpJoin(env, user, id) {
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
    await pvpCredit(env, user.id, match.bet, id, "pvp_refund", `pvp-late-join:${id}:${randomId()}`);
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
      const st = { choice: st0.choice, result, finished: true, winnerId };
      if (!(await pvpCasState(env, match, JSON.stringify(st)))) throw new HttpError("Состояние матча изменилось", 409);
      await pvpSettle(env, match, winnerId);
    } else if (match.game === "dice") {
      const floats = await floatStream(seed, `${id}:dice`, 0, 64);
      const res = playDiceDuel(match.creator_id, user.id, pvpFloatIter(floats));
      const last = res.pairs[res.pairs.length - 1];
      const st = { pairs: res.pairs.length, creatorRoll: last.creator, joinerRoll: last.joiner, finished: true, winnerId: res.winnerId };
      if (!(await pvpCasState(env, match, JSON.stringify(st)))) throw new HttpError("Состояние матча изменилось", 409);
      await pvpSettle(env, match, res.winnerId);
    } else if (match.game === "war") {
      const fa = await floatStream(seed, `${id}:warA`, 0, 64);
      const fb = await floatStream(seed, `${id}:warB`, 0, 64);
      const res = playWar(match.creator_id, user.id, pvpFloatIter(fa), pvpFloatIter(fb));
      const st = { creatorCard: res.creatorCard, joinerCard: res.joinerCard, pairs: res.pairs, finished: true, winnerId: res.winnerId };
      if (!(await pvpCasState(env, match, JSON.stringify(st)))) throw new HttpError("Состояние матча изменилось", 409);
      await pvpSettle(env, match, res.winnerId);
    } else if (match.game === "durak") {
      const floats = await floatStream(seed, `${id}:durak`, 0, 64);
      const st = createDurakGame({ creatorId: match.creator_id, joinerId: user.id, rng: pvpFloatIter(floats) });
      st.deadline = nowSec() + PVP_MOVE_SECONDS;
      if (!(await pvpCasState(env, match, JSON.stringify(st)))) throw new HttpError("Состояние матча изменилось", 409);
    } else if (match.game === "chess") {
      const [coin] = await floatStream(seed, `${id}:chess`, 0, 1);
      const st = createChessDuel(match.creator_id, user.id, coin < 0.5);
      if (!(await pvpCasState(env, match, JSON.stringify(st)))) throw new HttpError("Состояние матча изменилось", 409);
    }
  } catch (e) {
    // if this fails too, the match stays active and the cron finishes or refunds it
    await pvpCancel(env, match, "active", [match.creator_id, user.id]).catch(() => {});
    throw e;
  }
  match = await q.one(env.DB, "SELECT * FROM pvp_matches WHERE id = ?", id);
  return pvpView(env, match, user);
}

export async function handlePvpCancel(env, user, id) {
  const match = await q.one(env.DB, "SELECT * FROM pvp_matches WHERE id = ?", id);
  if (!match) throw new HttpError("Матч не найден", 404);
  if (String(user.id) !== String(match.creator_id)) throw new HttpError("Отменить может только создатель вызова", 403);
  if (match.status !== "open") throw new HttpError("Вызов уже не открыт", 400);
  await pvpCancelOpen(env, match);
  const fresh = await q.one(env.DB, "SELECT * FROM pvp_matches WHERE id = ?", id);
  return pvpView(env, fresh || match, user);
}

export async function handlePvpMove(env, user, id, body) {
  let match = await q.one(env.DB, "SELECT * FROM pvp_matches WHERE id = ?", id);
  if (!match) throw new HttpError("Матч не найден", 404);
  if (!["durak", "chess"].includes(match.game)) throw new HttpError("В этой игре ходы не нужны", 400);
  if (match.status !== "active") throw new HttpError("Матч не идёт", 400);
  const isPart = String(user.id) === String(match.creator_id) || String(user.id) === String(match.joiner_id);
  if (!isPart) throw new HttpError("Вы не участник матча", 403);
  const action = String(body.action || "");
  for (let attempt = 0; attempt < 2; attempt++) {
    match = await pvpApplyTimeouts(env, match);
    if (!match || match.status !== "active") throw new HttpError("Матч завершён", 400);
    const st = pvpParseState(match);
    try {
      if (match.game === "chess") chessDuelAct(st, user.id, action, String(body.move || ""));
      else if (action === "play") durakPlay(st, user.id, String(body.card || ""));
      else if (action === "bita") durakBita(st, user.id);
      else if (action === "take") durakTake(st, user.id);
      else throw new Error("Неизвестное действие");
    } catch (e) {
      throw new HttpError(e.message || "Недопустимый ход", 400);
    }
    if (!st.finished) st.deadline = nowSec() + moveSeconds(match.game);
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
