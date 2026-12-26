// Общий чат. Duel invitations are ordinary PvP matches, so stakes, limits and
// commission are handled by pvp-handlers.js.
import { q, config, nowSec, HttpError, enforceRate, isAdmin, requireAdmin, auditAdmin } from "./core.js";
import { createRain } from "./extras.js";
import { handlePvpCreate, pvpCleanupExpired } from "./pvp-handlers.js";

export const CHAT_REACTIONS = ["👍", "🔥", "😂", "😢", "🍀"];
export const CHAT_MAX = 300;
const PAGE = 60;
// longer than the slowest chat poll, so an idle reader stays counted
const ONLINE_SEC = 90;

const clean = (text) => String(text || "").replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, " ").replace(/\s+/g, " ").trim();
const nameOf = (row) => row.nickname || row.handle || "Игрок";

async function touch(env, userId) {
  await q.run(
    env.DB,
    "INSERT INTO chat_users (user_id, seen_at) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET seen_at = excluded.seen_at WHERE excluded.seen_at - chat_users.seen_at >= 20",
    userId, nowSec()
  );
}

async function assertNotMuted(env, user) {
  const row = await q.one(env.DB, "SELECT muted_until FROM chat_users WHERE user_id = ?", user.id);
  if (row && row.muted_until > nowSec()) {
    const minutes = Math.ceil((row.muted_until - nowSec()) / 60);
    throw new HttpError(`Ты не можешь писать ещё ${minutes} мин.`, 403, "muted");
  }
}

// Short announcements about rewards. A chat failure must never undo a reward.
export async function postNews(env, userId, text) {
  try {
    await q.run(env.DB, "INSERT INTO chat_messages (user_id, kind, text, at) VALUES (?, 'news', ?, ?)", userId, text, nowSec());
  } catch {}
}

export async function handleChatList(env, user) {
  await touch(env, user.id);
  await pvpCleanupExpired(env);
  const admins = config(env).adminUids;
  const rows = (await q.all(
    env.DB,
    `SELECT m.*, u.nickname, u.handle, u.avatar, u.margy_uid, c.badge_at, v.at AS illuminat_at, h.at AS holiday_at,
            p.game, p.bet, p.status AS duel_status, p.winner_id, p.creator_id, p.joiner_id, p.state_json,
            r.share, r.slots, r.expires_at AS rain_until,
            (SELECT COUNT(*) FROM chat_rain_claims x WHERE x.rain_id = r.id) AS rain_taken,
            EXISTS (SELECT 1 FROM chat_rain_claims x WHERE x.rain_id = r.id AND x.user_id = ?) AS rain_mine
     FROM chat_messages m
     JOIN users u ON u.id = m.user_id
     LEFT JOIN chess_rewards c ON c.user_id = m.user_id
     LEFT JOIN cicada_winner v ON v.user_id = m.user_id
     LEFT JOIN holiday_badges h ON h.user_id = m.user_id
     LEFT JOIN pvp_matches p ON m.kind = 'duel' AND p.id = m.ref
     LEFT JOIN chat_rains r ON m.kind = 'rain' AND r.id = m.ref
     WHERE m.deleted = 0 ORDER BY m.id DESC LIMIT ${PAGE}`,
    user.id
  )).results || [];
  rows.reverse();

  const reactions = {};
  if (rows.length) {
    const list = (await q.all(env.DB, "SELECT message_id, user_id, emoji FROM chat_reactions WHERE message_id >= ?", rows[0].id)).results || [];
    for (const r of list) {
      const byEmoji = (reactions[r.message_id] ||= {});
      const item = (byEmoji[r.emoji] ||= { emoji: r.emoji, count: 0, mine: false });
      item.count++;
      if (r.user_id === user.id) item.mine = true;
    }
  }

  const players = {};
  const winners = rows.filter((r) => r.duel_status === "finished" && r.winner_id && r.winner_id !== "draw").map((r) => r.winner_id);
  if (winners.length) {
    const found = (await q.all(env.DB, `SELECT id, nickname, handle FROM users WHERE id IN (${winners.map(() => "?").join(",")})`, ...winners)).results || [];
    for (const p of found) players[p.id] = nameOf(p);
  }

  const messages = rows.map((r) => {
    const message = {
      id: r.id,
      kind: r.kind,
      text: r.text,
      at: r.at,
      mine: r.user_id === user.id,
      author: {
        id: r.user_id,
        name: nameOf(r),
        avatar: /^https?:\/\//.test(r.avatar || "") ? r.avatar : "",
        admin: admins.includes(String(r.margy_uid || "")),
        grandmaster: !!r.badge_at,
        illuminat: !!r.illuminat_at,
        newYear: !!r.holiday_at,
      },
      reactions: Object.values(reactions[r.id] || {}),
    };
    if (r.kind === "duel" && r.game) {
      let side = "";
      try { side = r.game === "coinflip" ? JSON.parse(r.state_json || "{}").choice || "" : ""; } catch {}
      message.duel = {
        id: r.ref,
        game: r.game,
        bet: r.bet,
        status: r.duel_status,
        side,
        winner: r.winner_id === "draw" ? "draw" : players[r.winner_id] || "",
        canJoin: r.duel_status === "open" && r.creator_id !== user.id,
        playing: r.creator_id === user.id || r.joiner_id === user.id,
      };
    }
    if (r.kind === "rain" && r.share) {
      const left = Math.max(0, r.slots - r.rain_taken);
      const open = left > 0 && r.rain_until > nowSec();
      message.rain = { id: r.ref, share: r.share, slots: r.slots, left, open, taken: !!r.rain_mine, canClaim: open && !r.rain_mine && !isAdmin(env, user) };
    }
    return message;
  });

  const pin = await q.one(
    env.DB,
    "SELECT m.id, m.text, u.nickname, u.handle FROM chat_pin p JOIN chat_messages m ON m.id = p.message_id JOIN users u ON u.id = m.user_id WHERE p.id = 1 AND m.deleted = 0"
  );
  const online = await q.one(env.DB, "SELECT COUNT(*) AS n FROM chat_users WHERE seen_at > ?", nowSec() - ONLINE_SEC);
  return {
    ok: true,
    messages,
    pin: pin ? { id: pin.id, text: pin.text, name: nameOf(pin) } : null,
    online: online?.n || 0,
    admin: isAdmin(env, user),
    reactions: CHAT_REACTIONS,
    me: nameOf(user),
  };
}

export async function handleChatSend(env, user, body) {
  await assertNotMuted(env, user);
  await enforceRate(env, "chat:" + user.id, 12, 60);
  const t = nowSec();

  if (body.rain) return createRain(env, user, body.rain);

  if (body.duel) {
    const match = await handlePvpCreate(env, user, body.duel);
    await q.run(env.DB, "INSERT INTO chat_messages (user_id, kind, text, ref, at) VALUES (?, 'duel', '', ?, ?)", user.id, match.id, t);
    return { ok: true, matchId: match.id };
  }

  const text = clean(body.text);
  if (!text) throw new HttpError("Пустое сообщение", 400);
  if (text.length > CHAT_MAX) throw new HttpError(`Не длиннее ${CHAT_MAX} знаков`, 400);
  const last = await q.one(env.DB, "SELECT text, at FROM chat_messages WHERE user_id = ? AND kind = 'text' ORDER BY id DESC LIMIT 1", user.id);
  if (last && last.text === text && t - last.at < 30) throw new HttpError("Это сообщение уже отправлено", 400);
  await q.run(env.DB, "INSERT INTO chat_messages (user_id, kind, text, at) VALUES (?, 'text', ?, ?)", user.id, text, t);
  return { ok: true };
}

async function messageRow(env, id) {
  const row = await q.one(env.DB, "SELECT * FROM chat_messages WHERE id = ? AND deleted = 0", Number(id) || 0);
  if (!row) throw new HttpError("Сообщение не найдено", 404);
  return row;
}

export async function handleChatReact(env, user, body) {
  await assertNotMuted(env, user);
  await enforceRate(env, "chat-react:" + user.id, 40, 60);
  const emoji = String(body.emoji || "");
  if (!CHAT_REACTIONS.includes(emoji)) throw new HttpError("Нет такой реакции", 400);
  const message = await messageRow(env, body.id);
  const removed = await q.run(env.DB, "DELETE FROM chat_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?", message.id, user.id, emoji);
  if (!removed.meta.changes) {
    await q.run(env.DB, "INSERT OR IGNORE INTO chat_reactions (message_id, user_id, emoji) VALUES (?, ?, ?)", message.id, user.id, emoji);
  }
  return { ok: true };
}

// Hiding a duel card does not cancel the match: the stake stays in the arena.
export async function handleChatDelete(env, user, body) {
  const message = await messageRow(env, body.id);
  if (message.user_id !== user.id) {
    await requireAdmin(env, user);
    await auditAdmin(env, user, "chat-delete", message.user_id, { text: message.text.slice(0, 120) });
  }
  await q.run(env.DB, "UPDATE chat_messages SET deleted = 1 WHERE id = ?", message.id);
  return { ok: true };
}

export async function handleChatModerate(env, user, body) {
  await requireAdmin(env, user);
  if (body.action === "unpin") {
    await q.run(env.DB, "DELETE FROM chat_pin WHERE id = 1");
    return { ok: true };
  }
  const message = await messageRow(env, body.id);
  if (body.action === "pin") {
    await q.run(env.DB, "INSERT INTO chat_pin (id, message_id) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET message_id = excluded.message_id", message.id);
  } else if (body.action === "mute") {
    const minutes = Math.min(1440, Math.max(1, Math.floor(Number(body.minutes) || 60)));
    await q.run(
      env.DB,
      "INSERT INTO chat_users (user_id, muted_until) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET muted_until = excluded.muted_until",
      message.user_id, nowSec() + minutes * 60
    );
    await auditAdmin(env, user, "chat-mute", message.user_id, { minutes });
  } else {
    throw new HttpError("Неизвестное действие", 400);
  }
  return { ok: true };
}
