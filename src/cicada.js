// A hidden quest. The repository is public, so the riddles and answer hashes are
// stored encrypted in cicada-data.js; the key is the CICADA_KEY Worker secret.
import { q, nowSec, HttpError, ensureWallet, isAdmin } from "./core.js";
import { randomId } from "./crypto.js";
import { sha256Hex } from "./fair.js";
import { postNews } from "./chat.js";
import DATA from "./cicada-data.js";

export const CICADA_PRIZE = 500; // bonus chips, first solver only
export const CICADA_TRIES = 10; // answers per hour

const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
let cache = null;

async function quest(env) {
  if (env.CICADA_DATA) return env.CICADA_DATA; // tests
  if (!env.CICADA_KEY) throw new HttpError("Тишина", 503);
  if (cache?.key !== env.CICADA_KEY) {
    const key = await crypto.subtle.importKey("raw", bytes(env.CICADA_KEY), "AES-GCM", false, ["decrypt"]);
    const raw = bytes(DATA);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.slice(0, 12) }, key, raw.slice(12));
    cache = { key: env.CICADA_KEY, data: JSON.parse(new TextDecoder().decode(plain)) };
  }
  return cache.data;
}

export const normalizeAnswer = (text) => String(text || "").slice(0, 64).toUpperCase().replace(/Ё/g, "Е").replace(/[^А-ЯA-Z0-9]/g, "");

const progressOf = (env, userId) => q.one(env.DB, "SELECT * FROM cicada_progress WHERE user_id = ?", userId);
const winnerOf = (env) => q.one(env.DB, "SELECT w.user_id, u.handle, u.nickname FROM cicada_winner w JOIN users u ON u.id = w.user_id WHERE w.id = 1");

export async function handleCicadaState(env, user, extra = {}) {
  const data = await quest(env);
  const row = await progressOf(env, user.id);
  const solved = row?.stage || 0;
  const done = solved >= data.stages.length;
  const winner = await winnerOf(env);
  const stage = done ? null : data.stages[solved];
  return {
    ok: true,
    whisper: data.whisper,
    total: data.stages.length,
    number: done ? data.stages.length : solved + 1,
    done,
    prize: CICADA_PRIZE,
    winner: winner ? { name: winner.nickname || winner.handle || "Игрок", me: winner.user_id === user.id } : null,
    stage: stage && { title: stage.title, body: stage.body, asset: stage.asset || null },
    ...extra,
  };
}

export async function handleCicadaAnswer(env, user, body) {
  const data = await quest(env);
  const t = nowSec();
  await q.run(env.DB, "INSERT OR IGNORE INTO cicada_progress (user_id) VALUES (?)", user.id);
  // counts the attempt and enforces the hourly limit in one statement
  const spent = await q.run(
    env.DB,
    "UPDATE cicada_progress SET tries = CASE WHEN window_start <= ? THEN 1 ELSE tries + 1 END, " +
      "window_start = CASE WHEN window_start <= ? THEN ? ELSE window_start END " +
      "WHERE user_id = ? AND (window_start <= ? OR tries < ?)",
    t - 3600, t - 3600, t, user.id, t - 3600, CICADA_TRIES
  );
  if (!spent.meta.changes) throw new HttpError("Слишком много попыток. Вернись через час.", 429);
  const { stage: solved } = await progressOf(env, user.id);
  const stage = data.stages[solved];
  if (!stage) throw new HttpError("Все двери уже открыты", 409);
  const hash = await sha256Hex(data.salt + normalizeAnswer(body.answer));
  if (hash !== stage.hash) return handleCicadaState(env, user, { correct: false });

  const advance = env.DB.prepare("UPDATE cicada_progress SET stage = stage + 1, solved_at = ?, tries = 0 WHERE user_id = ? AND stage = ?")
    .bind(t, user.id, solved);
  const last = solved + 1 === data.stages.length;
  if (last && !isAdmin(env, user) && !(await winnerOf(env))) {
    await ensureWallet(env, user.id);
    try {
      // one batch: the single winner row makes a second claim roll everything back
      await env.DB.batch([
        env.DB.prepare("INSERT INTO cicada_winner (id, user_id, at) VALUES (1, ?, ?)").bind(user.id, t),
        env.DB.prepare("INSERT INTO ledger (id, user_id, kind, delta, ref, note, created_at, idem) VALUES (?, ?, 'cicada_prize', ?, 'cicada', 'Первым прошёл испытание', ?, ?)")
          .bind(randomId(), user.id, CICADA_PRIZE, t, "cicada-prize"),
        env.DB.prepare("UPDATE wallets SET bonus_chips = bonus_chips + ?, updated_at = ? WHERE user_id = ?").bind(CICADA_PRIZE, t, user.id),
        advance,
      ]);
      await postNews(env, user.id, "стал первым Иллюминатом");
    } catch (error) {
      if (!(await winnerOf(env))) throw error;
      await advance.run();
    }
  } else {
    await advance.run();
  }
  return handleCicadaState(env, user, { correct: true });
}
