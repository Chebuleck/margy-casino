// "Вызов": free chess against the Clover mascot. The server owns the position
// and the bot, so the phone can only ask to move. Rewards are once per account.
import { Chess } from "chess.js";
import { q, nowSec, HttpError, ensureWallet, requireAdmin, auditAdmin } from "./core.js";
import { randomId } from "./crypto.js";

export const CHESS_LEVELS = ["easy", "medium", "hard"];
export const CHESS_PRIZE = 100; // bonus chips for beating the hard level
export const CHESS_API = "https://chess-api.com/v1";

const uci = (m) => m.from + m.to + (m.promotion || "");
const squares = (move) => ({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] });
const isLegal = (chess, move) => chess.moves({ verbose: true }).some((m) => uci(m) === move);

// Easy is played by Stockfish lite on the phone (public/js/challenge.js), which
// reports the bot's move to /api/chess/bot. That can be faked, so it pays
// nothing. Medium (badge) and hard (prize) are played here.
export const SERVER_LEVELS = {
  // shallow search plus some careless moves, so a person can beat it
  medium: { depth: 2, random: 0.2 },
  hard: { depth: 18, random: 0 },
};

// Stockfish behind chess-api.com. Never falls back to a weaker move when the
// service fails, because these levels give rewards.
export async function serverMove(env, level, chess, random = Math.random) {
  const { depth, random: careless } = SERVER_LEVELS[level];
  if (random() < careless) {
    const moves = chess.moves({ verbose: true });
    return uci(moves[Math.floor(random() * moves.length)]);
  }
  const fetcher = env.CHESS_FETCH || fetch;
  let move = "";
  try {
    const response = await fetcher(CHESS_API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fen: chess.fen(), depth, maxThinkingTime: 100 }),
      signal: AbortSignal.timeout(8000),
    });
    const data = await response.json();
    move = String(data.move || "");
  } catch {}
  const legal = chess.moves({ verbose: true }).find((m) => uci(m) === move);
  if (!legal) throw new HttpError("Клевер задумался и не ответил. Повторите ход.", 503);
  return move;
}

// Position without move counters, for threefold repetition.
const positionKey = (chess) => chess.fen().split(" ").slice(0, 4).join(" ");

function outcome(chess, positions) {
  if (chess.isCheckmate()) return chess.turn() === "b" ? "win" : "loss";
  const key = positionKey(chess);
  if (chess.isStalemate() || chess.isInsufficientMaterial() || chess.isDrawByFiftyMoves()) return "draw";
  return positions.filter((p) => p === key).length >= 3 ? "draw" : "";
}

async function rewardRow(env, userId) {
  return q.one(env.DB, "SELECT badge_at, prize_status FROM chess_rewards WHERE user_id = ?", userId);
}

async function view(env, user, game, extra = {}) {
  const reward = await rewardRow(env, user.id);
  let current = null;
  if (game) {
    const chess = new Chess(game.fen);
    const active = game.status === "active" && chess.turn() === "w";
    current = {
      id: game.id,
      level: game.level,
      fen: game.fen,
      status: game.status,
      check: chess.inCheck(),
      moves: JSON.parse(game.moves_json || "[]"),
      legal: active ? chess.moves({ verbose: true }).map(uci) : [],
    };
  }
  return {
    ok: true,
    game: current,
    prize: CHESS_PRIZE,
    badge: !!reward?.badge_at,
    prizeStatus: reward?.prize_status || "",
    ...extra,
  };
}

const loadGame = (env, userId) => q.one(env.DB, "SELECT * FROM chess_games WHERE user_id = ?", userId);

export async function handleChessState(env, user) {
  return view(env, user, await loadGame(env, user.id));
}

export async function handleChessNew(env, user, body) {
  const level = CHESS_LEVELS.includes(body.level) ? body.level : null;
  if (!level) throw new HttpError("Выберите уровень", 400);
  const t = nowSec();
  await q.run(
    env.DB,
    "INSERT OR REPLACE INTO chess_games (user_id, id, level, fen, positions_json, moves_json, status, created_at, updated_at, version) " +
      "VALUES (?, ?, ?, ?, '[]', '[]', 'active', ?, ?, 0)",
    user.id,
    randomId(),
    level,
    new Chess().fen(),
    t,
    t
  );
  return view(env, user, await loadGame(env, user.id));
}

async function grantRewards(env, user, game) {
  if (game.level === "easy") return;
  const t = nowSec();
  await q.run(env.DB, "INSERT OR IGNORE INTO chess_rewards (user_id, badge_at, prize_status) VALUES (?, 0, '')", user.id);
  await q.run(env.DB, "UPDATE chess_rewards SET badge_at = ? WHERE user_id = ? AND badge_at = 0", t, user.id);
  if (game.level === "hard") {
    // Only the first hard win files a prize request; an admin confirms it.
    await q.run(
      env.DB,
      "UPDATE chess_rewards SET prize_status = 'pending', prize_game = ?, prize_at = ? WHERE user_id = ? AND prize_status = ''",
      game.moves_json,
      t,
      user.id
    );
  }
}

// Applies moves to a stored game and saves it if nothing else changed it meanwhile.
async function advance(env, user, game, pick) {
  const chess = new Chess(game.fen);
  const moves = JSON.parse(game.moves_json || "[]");
  const positions = JSON.parse(game.positions_json || "[]");
  const play = (move) => {
    chess.move(squares(move));
    moves.push(move);
    positions.push(positionKey(chess));
    return outcome(chess, positions);
  };
  const { result, reply } = await pick(chess, play);
  const next = { ...game, fen: chess.fen(), moves_json: JSON.stringify(moves), status: result || "active" };
  const saved = await q.run(
    env.DB,
    "UPDATE chess_games SET fen = ?, positions_json = ?, moves_json = ?, status = ?, updated_at = ?, version = version + 1 " +
      "WHERE user_id = ? AND id = ? AND version = ? AND status = 'active'",
    next.fen,
    JSON.stringify(positions),
    next.moves_json,
    next.status,
    nowSec(),
    user.id,
    game.id,
    game.version
  );
  if (!saved.meta.changes) throw new HttpError("Партия изменилась, обновите доску", 409);
  if (result === "win") await grantRewards(env, user, next);
  return view(env, user, next, { reply });
}

async function activeGame(env, user, id) {
  const game = await loadGame(env, user.id);
  if (!game || game.id !== id) throw new HttpError("Партия не найдена", 404);
  if (game.status !== "active") throw new HttpError("Партия уже окончена", 409);
  return game;
}

export async function handleChessMove(env, user, body) {
  const game = await activeGame(env, user, body.id);
  const wanted = String(body.move || "");
  return advance(env, user, game, async (chess, play) => {
    if (chess.turn() !== "w" || !isLegal(chess, wanted)) throw new HttpError("Так ходить нельзя", 400);
    let result = play(wanted);
    let reply = "";
    if (!result && SERVER_LEVELS[game.level]) {
      reply = await serverMove(env, game.level, chess);
      result = play(reply);
    }
    return { result, reply };
  });
}

export async function handleChessBot(env, user, body) {
  const game = await activeGame(env, user, body.id);
  const move = String(body.move || "");
  if (SERVER_LEVELS[game.level]) throw new HttpError("На этом уровне ходит сервер", 400);
  return advance(env, user, game, async (chess, play) => {
    if (chess.turn() !== "b" || !isLegal(chess, move)) throw new HttpError("Так ходить нельзя", 400);
    return { result: play(move), reply: move };
  });
}

export async function handleChessResign(env, user) {
  await q.run(env.DB, "UPDATE chess_games SET status = 'loss', updated_at = ? WHERE user_id = ? AND status = 'active'", nowSec(), user.id);
  return handleChessState(env, user);
}

// ---------- Admin: prize requests ----------

export async function handleChessPrizes(env, user) {
  await requireAdmin(env, user);
  const rows = (await q.all(
    env.DB,
    "SELECT r.user_id, r.prize_status, r.prize_at, r.prize_game, u.handle, u.nickname FROM chess_rewards r " +
      "JOIN users u ON u.id = r.user_id WHERE r.prize_status <> '' ORDER BY r.prize_status = 'pending' DESC, r.prize_at DESC LIMIT 30"
  )).results || [];
  return {
    ok: true,
    prize: CHESS_PRIZE,
    requests: rows.map((r) => ({
      userId: r.user_id,
      name: r.nickname || r.handle || "Игрок",
      status: r.prize_status,
      at: r.prize_at,
      moves: JSON.parse(r.prize_game || "[]"),
    })),
  };
}

export async function handleChessDecide(env, user, body) {
  await requireAdmin(env, user);
  const userId = String(body.userId || "");
  const approve = body.approve === true;
  const row = await rewardRow(env, userId);
  if (row?.prize_status !== "pending") throw new HttpError("Заявка уже обработана", 409);
  if (approve) {
    await ensureWallet(env, userId);
    const t = nowSec();
    // The unique ledger idem makes a second approval roll the whole batch back.
    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO ledger (id, user_id, kind, delta, ref, note, created_at, idem) VALUES (?, ?, 'chess_prize', ?, 'chess', 'Победа над Клевером', ?, ?)")
          .bind(randomId(), userId, CHESS_PRIZE, t, "chess-prize:" + userId),
        env.DB.prepare("UPDATE wallets SET bonus_chips = bonus_chips + ?, updated_at = ? WHERE user_id = ?").bind(CHESS_PRIZE, t, userId),
        env.DB.prepare("UPDATE chess_rewards SET prize_status = 'paid' WHERE user_id = ? AND prize_status = 'pending'").bind(userId),
      ]);
    } catch {
      throw new HttpError("Заявка уже обработана", 409);
    }
  } else {
    await q.run(env.DB, "UPDATE chess_rewards SET prize_status = 'rejected' WHERE user_id = ? AND prize_status = 'pending'", userId);
  }
  await auditAdmin(env, user, approve ? "chess-approve" : "chess-reject", userId, {});
  return { ok: true };
}
