// Daily quests, chat rain, the unread marker and profile awards.
//
// Bonus chips can be played through into real chips, so everything here is small
// and limited: quests once a day per account, rain only from an admin with a cap.
import { q, nowSec, dayKey, HttpError, ensureWallet, isAdmin, requireAdmin, auditAdmin } from "./core.js";
import { randomId } from "./crypto.js";
import { holidayState } from "./season.js";

export const QUESTS = [
  { id: "games", title: "Сыграй в 3 разные игры (можно в демо)", reward: 3, need: 3,
    sql: "SELECT COUNT(DISTINCT game) AS n FROM rounds WHERE user_id = ? AND status = 'settled' AND created_at >= ?" },
  { id: "chat", title: "Напиши что-нибудь в чат", reward: 2, need: 1,
    sql: "SELECT COUNT(*) AS n FROM chat_messages WHERE user_id = ? AND kind = 'text' AND deleted = 0 AND at >= ?" },
  { id: "duel", title: "Победи в дуэли", reward: 5, need: 1,
    sql: "SELECT COUNT(*) AS n FROM pvp_matches WHERE winner_id = ? AND status = 'finished' AND finished_at >= ?" },
];
export const RAIN_MAX = 1000;
export const RAIN_TTL = 600;

// Bonus chips can turn into real ones, so a fresh account gets none: it has to
// be a couple of days old AND have played with real chips. Waiting alone or a
// burst of rounds alone would be too easy to farm.
export const BONUS_MIN_AGE = 2 * 86400;
export const BONUS_MIN_ROUNDS = 10;

export async function bonusAccess(env, userId) {
  const row = await q.one(
    env.DB,
    "SELECT created_at, " +
      "(SELECT COUNT(*) FROM rounds WHERE user_id = users.id AND status = 'settled' AND demo = 0 AND bet > COALESCE(bonus_used, 0)) " +
      "+ (SELECT COUNT(*) FROM pvp_matches WHERE (creator_id = users.id OR joiner_id = users.id) AND status = 'finished') AS rounds " +
      "FROM users WHERE id = ?",
    userId
  );
  const wait = Math.max(0, (row?.created_at || nowSec()) + BONUS_MIN_AGE - nowSec());
  const rounds = Math.min(BONUS_MIN_ROUNDS, row?.rounds || 0);
  return { open: wait === 0 && rounds >= BONUS_MIN_ROUNDS, hoursLeft: Math.ceil(wait / 3600), rounds, need: BONUS_MIN_ROUNDS };
}

async function requireBonusAccess(env, userId) {
  const access = await bonusAccess(env, userId);
  if (access.open) return;
  const todo = [];
  if (access.hoursLeft) todo.push(`подожди ещё ${access.hoursLeft} ч`);
  if (access.rounds < access.need) todo.push(`сыграй на настоящие фишки: ${access.rounds}/${access.need}`);
  throw new HttpError(`Бонусы пока закрыты: ${todo.join(" и ")}`, 403);
}

// Moscow midnight, matching dayKey()
const dayStart = () => Math.floor(Date.parse(dayKey() + "T00:00:00+03:00") / 1000);
const questIdem = (userId, id) => `quest:${userId}:${dayKey()}:${id}`;

async function progress(env, userId, quest) {
  const row = await q.one(env.DB, quest.sql, userId, dayStart());
  return Math.min(quest.need, row?.n || 0);
}

export async function handleQuests(env, user) {
  const quests = [];
  for (const quest of QUESTS) {
    const claimed = !!(await q.one(env.DB, "SELECT 1 AS x FROM ledger WHERE idem = ?", questIdem(user.id, quest.id)));
    quests.push({ id: quest.id, title: quest.title, reward: quest.reward, need: quest.need, have: await progress(env, user.id, quest), claimed });
  }
  return { ok: true, quests, access: await bonusAccess(env, user.id), holiday: await holidayState(env, user.id) };
}

export async function handleQuestClaim(env, user, body) {
  const quest = QUESTS.find((x) => x.id === body.id);
  if (!quest) throw new HttpError("Нет такого задания", 404);
  await requireBonusAccess(env, user.id);
  if ((await progress(env, user.id, quest)) < quest.need) throw new HttpError("Задание ещё не выполнено", 400);
  await ensureWallet(env, user.id);
  const t = nowSec();
  try {
    // the unique idem rolls the whole batch back on a second claim
    await env.DB.batch([
      env.DB.prepare("INSERT INTO ledger (id, user_id, kind, delta, ref, note, created_at, idem) VALUES (?, ?, 'quest', ?, ?, 'Задание дня', ?, ?)")
        .bind(randomId(), user.id, quest.reward, quest.id, t, questIdem(user.id, quest.id)),
      env.DB.prepare("UPDATE wallets SET bonus_chips = bonus_chips + ?, updated_at = ? WHERE user_id = ?").bind(quest.reward, t, user.id),
    ]);
  } catch {
    throw new HttpError("Награда уже получена", 409);
  }
  return handleQuests(env, user);
}

export async function createRain(env, user, rain) {
  await requireAdmin(env, user);
  const total = Math.floor(Number(rain.total));
  const slots = Math.floor(Number(rain.slots));
  if (!(total >= 1 && total <= RAIN_MAX)) throw new HttpError(`Сумма дождя от 1 до ${RAIN_MAX}`, 400);
  if (!(slots >= 1 && slots <= 50 && slots <= total)) throw new HttpError("Мест от 1 до 50 и не больше суммы", 400);
  const share = Math.floor(total / slots);
  const id = randomId();
  const t = nowSec();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO chat_rains (id, share, slots, expires_at) VALUES (?, ?, ?, ?)").bind(id, share, slots, t + RAIN_TTL),
    env.DB.prepare("INSERT INTO chat_messages (user_id, kind, text, ref, at) VALUES (?, 'rain', '', ?, ?)").bind(user.id, id, t),
  ]);
  await auditAdmin(env, user, "chat-rain", id, { share, slots });
  return { ok: true };
}

export async function handleRainClaim(env, user, body) {
  if (isAdmin(env, user)) throw new HttpError("Свой дождь не ловят", 403);
  await requireBonusAccess(env, user.id);
  const id = String(body.id || "");
  await ensureWallet(env, user.id);
  const t = nowSec();
  const entry = randomId();
  let results;
  try {
    // One transaction: the ledger row appears only while a place is free, and
    // the wallet and claim follow that row. The idem stops a second share.
    results = await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO ledger (id, user_id, kind, delta, ref, note, created_at, idem) " +
          "SELECT ?, ?, 'chat_rain', r.share, r.id, 'Дождь в чате', ?, ? FROM chat_rains r " +
          "WHERE r.id = ? AND r.expires_at > ? AND (SELECT COUNT(*) FROM chat_rain_claims WHERE rain_id = r.id) < r.slots"
      ).bind(entry, user.id, t, `rain:${id}:${user.id}`, id, t),
      env.DB.prepare("UPDATE wallets SET bonus_chips = bonus_chips + COALESCE((SELECT delta FROM ledger WHERE id = ?), 0), updated_at = ? WHERE user_id = ?").bind(entry, t, user.id),
      env.DB.prepare("INSERT INTO chat_rain_claims (rain_id, user_id) SELECT ?, ? WHERE EXISTS (SELECT 1 FROM ledger WHERE id = ?)").bind(id, user.id, entry),
    ]);
  } catch {
    throw new HttpError("Ты уже забрал свою долю", 409);
  }
  if (!results[0].meta.changes) throw new HttpError("Дождь закончился", 409);
  return { ok: true };
}

// Anything new in the chat for the marker on the tab: a mention, a duel or rain.
export async function handleChatUnread(env, user, url) {
  const after = Math.max(0, Math.floor(Number(url.searchParams.get("after")) || 0));
  const rows = (await q.all(
    env.DB,
    "SELECT id, user_id, kind, text FROM chat_messages WHERE id > ? AND deleted = 0 ORDER BY id DESC LIMIT 60",
    after
  )).results || [];
  const me = "@" + String(user.nickname || user.handle || "Игрок").toLowerCase();
  const hit = rows.some((m) => m.user_id !== user.id && (m.kind === "duel" || m.kind === "rain" || String(m.text).toLowerCase().includes(me)));
  return { ok: true, last: rows[0]?.id || after, unread: hit };
}

export async function awardsOf(env, userId) {
  const chess = await q.one(env.DB, "SELECT badge_at FROM chess_rewards WHERE user_id = ?", userId);
  const first = await q.one(env.DB, "SELECT 1 AS x FROM cicada_winner WHERE user_id = ?", userId);
  const duels = await q.one(
    env.DB,
    "SELECT COUNT(*) AS n, COALESCE(SUM(game = 'chess'), 0) AS chess FROM pvp_matches WHERE winner_id = ? AND status = 'finished'",
    userId
  );
  const holiday = await q.one(env.DB, "SELECT 1 AS x FROM holiday_badges WHERE user_id = ?", userId);
  return { newYear: !!holiday, grandmaster: !!chess?.badge_at, illuminat: !!first, duelWins: duels?.n || 0, chessWins: duels?.chess || 0 };
}
