// Chess between two players. The server keeps the board and checks every move.
import { Chess } from "chess.js";
import { nowSec } from "./core.js";

export const CHESS_MOVE_SECONDS = 180;

const uci = (m) => m.from + m.to + (m.promotion || "");
const positionKey = (chess) => chess.fen().split(" ").slice(0, 4).join(" ");

export function createChessDuel(creatorId, joinerId, creatorWhite) {
  const chess = new Chess();
  return {
    white: creatorWhite ? creatorId : joinerId,
    black: creatorWhite ? joinerId : creatorId,
    fen: chess.fen(),
    moves: [],
    positions: [positionKey(chess)],
    finished: false,
    winnerId: "",
    reason: "",
    deadline: nowSec() + CHESS_MOVE_SECONDS,
  };
}

const sideToMove = (st) => (st.fen.split(" ")[1] === "w" ? st.white : st.black);
const otherPlayer = (st, userId) => (userId === st.white ? st.black : st.white);

function finish(st, winnerId, reason) {
  st.finished = true;
  st.winnerId = winnerId;
  st.reason = reason;
}

export function chessDuelAct(st, userId, action, move) {
  if (action === "resign") return finish(st, otherPlayer(st, userId), "Соперник сдался");
  if (action !== "move") throw new Error("Неизвестное действие");
  if (sideToMove(st) !== userId) throw new Error("Сейчас ход соперника");
  const chess = new Chess(st.fen);
  const found = chess.moves({ verbose: true }).find((m) => uci(m) === move);
  if (!found) throw new Error("Так ходить нельзя");
  chess.move(found);
  st.fen = chess.fen();
  st.moves.push(move);
  const key = positionKey(chess);
  st.positions.push(key);
  if (chess.isCheckmate()) finish(st, userId, "Мат");
  else if (chess.isStalemate()) finish(st, "draw", "Пат");
  else if (chess.isInsufficientMaterial()) finish(st, "draw", "Мало фигур для мата");
  else if (chess.isDrawByFiftyMoves()) finish(st, "draw", "Правило 50 ходов");
  else if (st.positions.filter((p) => p === key).length >= 3) finish(st, "draw", "Троекратное повторение");
}

export function chessDuelTimeout(st) {
  finish(st, otherPlayer(st, sideToMove(st)), "Вышло время на ход");
}

export function chessDuelView(st, viewerId, finished) {
  if (!st.fen) return {};
  const chess = new Chess(st.fen);
  const turnIsMe = !finished && sideToMove(st) === viewerId;
  return {
    fen: st.fen,
    moves: st.moves,
    myColor: viewerId === st.black ? "b" : "w",
    turnIsMe,
    check: chess.inCheck(),
    legal: turnIsMe ? chess.moves({ verbose: true }).map(uci) : [],
    deadline: st.deadline,
    reason: st.reason,
  };
}
