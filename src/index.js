import { q, config, nowSec, json, HttpError, sameOrigin, clientIp, enforceRate, readJson } from "./core.js";
import { requireUser, authError, handleAuthStart, handleAuthCallback, handleAuthCodeExchange, handleAuthLogout, handleMockLogin } from "./auth.js";
import { handleState, handleLimitIncrease, handlePromoRedeem, handleDeposit, handleWithdraw, handleCancelWithdraw, handleFaucet, handleSetSeed, handlePublicProfile, handleDemoToggle, handleSelfExclude, processQueue, syncBudget, reconcileExposureCounter } from "./wallet.js";
import { handleDice, handleInstant, handleSlots, handleHiloStart, handleHiloGuess, handleBlackjackStart, handleBlackjackHit, handleBlackjackDouble, handleBlackjackStand, handleRoulette, handleLadderStart, handleLadderStep, handleLadderCashout, handleMinesStart, handleMinesPick, handleMinesCashout, handleCrashStart, handleCrashStatus, handleCrashCashout, settleStaleCrash, settleStuckInstant, settleStuckRounds, settleCrashMissingPoint } from "./games-handlers.js";
import { handlePvpCreate, handlePvpList, handlePvpMine, handlePvpGet, handlePvpJoin, handlePvpCancel, handlePvpMove, handlePvpQueue, handlePvpQueueStatus, handlePvpQueuePoll, handlePvpQueueLeave, pvpCleanupExpired, pvpCronDurakSweep } from "./pvp-handlers.js";
import { handleAdminPanel, handleAdminAction } from "./admin.js";
import { INSTANT_GAMES } from "./instant.js";
import { ensureSchema } from "./db.js";
import { handleStats } from "./stats.js";
import { handleQuests, handleQuestClaim, handleChatUnread, handleRainClaim } from "./extras.js";
import { handleHolidayClaim } from "./season.js";
import { handleChatList, handleChatSend, handleChatReact, handleChatDelete, handleChatModerate } from "./chat.js";
import { handleCicadaState, handleCicadaAnswer } from "./cicada.js";
import { handleChessState, handleChessNew, handleChessMove, handleChessBot, handleChessResign, handleChessPrizes, handleChessDecide } from "./challenge.js";
import { clearCookie, parseCookies } from "./crypto.js";
import { sha256Hex } from "./fair.js";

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

  if (path === "/api/health") return json({ ok: true, mock: config(env).mock });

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
      path === "/api/wallet/faucet" ||
      path === "/api/wallet/limit"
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
    if (path === "/api/stats" && method === "GET") return json(await handleStats(env, user));
    if (path === "/api/holiday/claim" && method === "POST") return json(await handleHolidayClaim(env, user));
    if (path === "/api/quests" && method === "GET") return json(await handleQuests(env, user));
    if (path === "/api/quests/claim" && method === "POST") return json(await handleQuestClaim(env, user, body));
    if (path === "/api/chat/unread" && method === "GET") return json(await handleChatUnread(env, user, url));
    if (path === "/api/chat/claim" && method === "POST") return json(await handleRainClaim(env, user, body));
    if (path === "/api/chat" && method === "GET") return json(await handleChatList(env, user));
    if (path === "/api/chat" && method === "POST") return json(await handleChatSend(env, user, body));
    if (path === "/api/chat/react" && method === "POST") return json(await handleChatReact(env, user, body));
    if (path === "/api/chat/delete" && method === "POST") return json(await handleChatDelete(env, user, body));
    if (path === "/api/chat/moderate" && method === "POST") return json(await handleChatModerate(env, user, body));
    if (path === "/api/cicada" && method === "GET") return json(await handleCicadaState(env, user));
    if (path === "/api/cicada/answer" && method === "POST") return json(await handleCicadaAnswer(env, user, body));
    if (path === "/api/chess" && method === "GET") return json(await handleChessState(env, user));
    if (path === "/api/chess/new" && method === "POST") return json(await handleChessNew(env, user, body));
    if (path === "/api/chess/move" && method === "POST") return json(await handleChessMove(env, user, body));
    if (path === "/api/chess/bot" && method === "POST") return json(await handleChessBot(env, user, body));
    if (path === "/api/chess/resign" && method === "POST") return json(await handleChessResign(env, user));
    if (path === "/api/admin/chess" && method === "GET") return json(await handleChessPrizes(env, user));
    if (path === "/api/admin/chess" && method === "POST") return json(await handleChessDecide(env, user, body));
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
    if (path === "/api/wallet/limit" && method === "POST") return json(await handleLimitIncrease(env, user));
    if (path === "/api/seed" && method === "POST") return json(await handleSetSeed(env, user, body));
    if (path === "/api/self-exclude" && method === "POST") return json(await handleSelfExclude(env, user, body));
    if (path === "/api/games/dice" && method === "POST") return json(await handleDice(env, user, body));
    const instant = path.startsWith("/api/games/") ? path.slice("/api/games/".length) : "";
    if (method === "POST" && Object.hasOwn(INSTANT_GAMES, instant)) return json(await handleInstant(env, user, instant, body));
    if (path === "/api/games/slots" && method === "POST") return json(await handleSlots(env, user, body));
    if (path === "/api/games/roulette" && method === "POST") return json(await handleRoulette(env, user, body));
    const ladder = method === "POST" && /^\/api\/games\/(road|tower)\/(start|step|cashout)$/.exec(path);
    if (ladder) {
      const handle = { start: handleLadderStart, step: handleLadderStep, cashout: handleLadderCashout }[ladder[2]];
      return json(await handle(env, user, ladder[1], body));
    }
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
        "default-src 'self'; img-src 'self' https: data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; font-src 'self' https: data:; media-src 'self' data:; connect-src 'self' https://id.narez.xyz; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://id.narez.xyz"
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
