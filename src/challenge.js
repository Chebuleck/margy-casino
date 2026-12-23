// "Вызов": free chess against the Clover mascot. The server owns the position
// and checks every move. The bot is Stockfish lite on the phone
// (public/js/challenge.js), so its moves can be faked: no reward is given until
// an admin has looked at the game. Rewards are once per account.
import { postNews } from "./chat.js";
import { Chess } from "chess.js";
import { q, nowSec, HttpError, ensureWallet, requireAdmin, auditAdmin } from "./core.js";
import { randomId } from "./crypto.js";

export const CHESS_LEVELS = ["easy", "medium", "hard"];
export const CHESS_PRIZE = 100; // bonus chips for beating the hard level

const uci = (m) => m.from + m.to + (m.promotion || "");
const squares = (move) => ({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] });
const isLegal = (chess, move) => chess.moves({ verbose: true }).some((m) => uci(m) === move);

// Position without move counters, for threefold repetition.
const positionKey = (chess) => chess.fen().split(" ").slice(0, 4).join(" ");

function outcome(chess, positions) {
  if (chess.isCheckmate()) return chess.turn() === "b" ? "win" : "loss";
  const key = positionKey(chess);
  if (chess.isStalemate() || chess.isInsufficientMaterial() || chess.isDrawByFiftyMoves()) return "draw";
  return positions.filter((p) => p === key).length >= 3 ? "draw" : "";
}

async function rewardRow(env, userId) {
  return q.one(env.DB, "SELECT badge_at, badge_status, prize_status FROM chess_rewards WHERE user_id = ?", userId);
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
    badgeStatus: reward?.badge_status || "",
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

// A win only files a request; the first one per reward counts.
async function fileRequest(env, user, game) {
  const kind = { medium: "badge", hard: "prize" }[game.level];
  if (!kind) return;
  await q.run(env.DB, "INSERT OR IGNORE INTO chess_rewards (user_id) VALUES (?)", user.id);
  await q.run(
    env.DB,
    `UPDATE chess_rewards SET ${kind}_status = 'pending', ${kind}_game = ?, ${kind === "badge" ? "badge_asked_at" : "prize_at"} = ? WHERE user_id = ? AND ${kind}_status = ''` +
      (kind === "badge" ? " AND badge_at = 0" : ""),
    game.moves_json,
    nowSec(),
    user.id
  );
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
  if (result === "win") await fileRequest(env, user, next);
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
    return { result: play(wanted), reply: "" };
  });
}

export async function handleChessBot(env, user, body) {
  const game = await activeGame(env, user, body.id);
  const move = String(body.move || "");
  return advance(env, user, game, async (chess, play) => {
    if (chess.turn() !== "b" || !isLegal(chess, move)) throw new HttpError("Так ходить нельзя", 400);
    return { result: play(move), reply: move };
  });
}

export async function handleChessResign(env, user) {
  await q.run(env.DB, "UPDATE chess_games SET status = 'loss', updated_at = ? WHERE user_id = ? AND status = 'active'", nowSec(), user.id);
  return handleChessState(env, user);
}

// ---------- Admin: reward requests ----------

// The whole game as PGN, to paste into an analysis board.
function toPgn(movesJson) {
  const chess = new Chess();
  for (const move of JSON.parse(movesJson || "[]")) chess.move(squares(move));
  const parts = [];
  chess.history().forEach((san, i) => parts.push(i % 2 ? san : `${i / 2 + 1}. ${san}`));
  return parts.join(" ");
}

export async function handleChessPrizes(env, user) {
  await requireAdmin(env, user);
  const rows = (await q.all(
    env.DB,
    "SELECT r.*, u.handle, u.nickname FROM chess_rewards r JOIN users u ON u.id = r.user_id " +
      "WHERE r.badge_status = 'pending' OR r.prize_status = 'pending' ORDER BY r.prize_at DESC, r.badge_asked_at DESC LIMIT 30"
  )).results || [];
  const requests = [];
  for (const r of rows) {
    for (const kind of ["prize", "badge"]) {
      if (r[kind + "_status"] !== "pending") continue;
      requests.push({ userId: r.user_id, kind, name: r.nickname || r.handle || "Игрок", pgn: toPgn(r[kind + "_game"]) });
    }
  }
  return { ok: true, prize: CHESS_PRIZE, requests };
}

export async function handleChessDecide(env, user, body) {
  await requireAdmin(env, user);
  const userId = String(body.userId || "");
  const kind = body.kind === "badge" ? "badge" : "prize";
  const approve = body.approve === true;
  const row = await rewardRow(env, userId);
  if (row?.[kind + "_status"] !== "pending") throw new HttpError("Заявка уже обработана", 409);
  const t = nowSec();
  if (!approve) {
    await q.run(env.DB, `UPDATE chess_rewards SET ${kind}_status = 'rejected' WHERE user_id = ? AND ${kind}_status = 'pending'`, userId);
  } else if (kind === "badge") {
    await q.run(env.DB, "UPDATE chess_rewards SET badge_status = 'paid', badge_at = ? WHERE user_id = ? AND badge_status = 'pending'", t, userId);
  } else {
    await ensureWallet(env, userId);
    // The unique ledger idem makes a second approval roll the whole batch back.
    // Beating the hard level also earns the badge.
    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO ledger (id, user_id, kind, delta, ref, note, created_at, idem) VALUES (?, ?, 'chess_prize', ?, 'chess', 'Победа над Клевером', ?, ?)")
          .bind(randomId(), userId, CHESS_PRIZE, t, "chess-prize:" + userId),
        env.DB.prepare("UPDATE wallets SET bonus_chips = bonus_chips + ?, updated_at = ? WHERE user_id = ?").bind(CHESS_PRIZE, t, userId),
        env.DB.prepare(
          "UPDATE chess_rewards SET prize_status = 'paid', badge_at = CASE WHEN badge_at = 0 THEN ? ELSE badge_at END, " +
            "badge_status = 'paid' WHERE user_id = ? AND prize_status = 'pending'"
        ).bind(t, userId),
      ]);
    } catch {
      throw new HttpError("Заявка уже обработана", 409);
    }
  }
  if (approve) await postNews(env, userId, kind === "badge" ? "получил бейдж «Грандмастер»" : "обыграл Клевера на сложном уровне");
  await auditAdmin(env, user, `chess-${kind}-${approve ? "approve" : "reject"}`, userId, {});
  return { ok: true };
}
