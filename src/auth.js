import { q, config, nowSec, json, HttpError, clientIp, sameOrigin, ensureWallet } from "./core.js";
import { decryptToken, encryptToken, clearCookie, cookie, parseCookies, randomId } from "./crypto.js";
import { sha256Hex, randomHex } from "./fair.js";
import * as M from "./margy.js";
const SESSION_TTL = 30 * 24 * 3600;

export async function loadUser(request, env) {
  const cookies = parseCookies(request);
  const authHeader = request.headers.get("Authorization") || "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const token = bearer || cookies.mc_session;
  if (!token) return null;
  const hash = await sha256Hex(token);
  const row = await q.one(
    env.DB,
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`,
    hash,
    nowSec()
  );
  return row || null;
}

export async function makeSession(env, userId) {
  const token = randomHex(24);
  const hash = await sha256Hex(token);
  const t = nowSec();
  await q.run(
    env.DB,
    "INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
    hash,
    userId,
    t,
    t + SESSION_TTL
  );
  // Keep other live sessions (app + browser + other devices) so logging in
  // on one client never signs the others out; only prune this user's expired rows.
  await q.run(env.DB, "DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?", userId, t);
  return token;
}

export function authError(env) {
  return json(
    {
      error: "login_required",
      message: "Войдите через Margy ID",
      loginUrl: "/auth/start",
      mock: config(env).mock,
    },
    401
  );
}

export async function requireUser(request, env) {
  const user = await loadUser(request, env);
  if (!user) throw new HttpError("login_required", 401, "login_required");
  return user;
}

export async function upsertUser(env, info, accessToken, scope, mock = false) {
  const db = env.DB;
  const parsed = M.parseUser(info);
  const uid = parsed.uid || (mock ? "mock:" + randomHex(6) : "");
  if (!uid) throw new HttpError("Margy ID не вернул пользователя", 502, "userinfo");
  let row = await q.one(db, "SELECT * FROM users WHERE margy_uid = ?", uid);
  const t = nowSec();
  const encrypted = accessToken ? await encryptToken(env, accessToken) : "";
  const badgesJson = parsed.badges.length ? JSON.stringify(parsed.badges) : "";
  const frameJson = parsed.frame ? JSON.stringify(parsed.frame) : "";
  const fontJson = parsed.font ? JSON.stringify(parsed.font) : "";
  if (!row) {
    const id = randomId();
    await q.run(
      db,
      `INSERT INTO users (id, margy_uid, handle, nickname, avatar, badges_json, frame_json, font_json, access_token, scope, client_seed, mock, created_at, last_seen)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      uid,
      parsed.handle,
      parsed.nickname || parsed.handle || "Игрок",
      parsed.avatar,
      badgesJson,
      frameJson,
      fontJson,
      encrypted,
      scope || "",
      randomHex(8),
      mock ? 1 : 0,
      t,
      t
    );
    row = await q.one(db, "SELECT * FROM users WHERE id = ?", id);
  } else {
    await q.run(
      db,
      `UPDATE users SET handle = ?, nickname = ?, avatar = ?, badges_json = CASE WHEN ? = '' THEN badges_json ELSE ? END,
       frame_json = CASE WHEN ? = '' THEN frame_json ELSE ? END, font_json = CASE WHEN ? = '' THEN font_json ELSE ? END,
       access_token = CASE WHEN ? = '' THEN access_token ELSE ? END, scope = ?, mock = ?, last_seen = ? WHERE id = ?`,
      parsed.handle || row.handle,
      parsed.nickname || row.nickname,
      parsed.avatar || row.avatar,
      badgesJson,
      badgesJson,
      frameJson,
      frameJson,
      fontJson,
      fontJson,
      encrypted,
      encrypted,
      scope || row.scope,
      mock ? 1 : row.mock,
      t,
      row.id
    );
    row = await q.one(db, "SELECT * FROM users WHERE id = ?", row.id);
  }
  await ensureWallet(env, row.id);
  return row;
}

export function redirect(location, headers = {}) {
  return new Response(null, { status: 302, headers: { Location: location, ...headers } });
}

export function authBase(env, request) {
  if (env.APP_URL) return env.APP_URL.replace(/\/+$/, "");
  return new URL(request.url).origin;
}

export async function handleAuthStart(env, request) {
  const cfg = config(env);
  if (cfg.mock) return redirect("/api/mock/login");
  const url = new URL(request.url);
  const fromApp = url.searchParams.get("app") === "1";
  const state = randomHex(16) + (fromApp ? ".app" : "");
  // Web flow: bind the state to this browser via an HttpOnly cookie, so a
  // code+state pair leaked from another browser/device cannot be redeemed
  // here (login CSRF). The app flow has no shared cookie jar with the
  // Custom Tab, so its states stay unbound (browser_hash = '') and can
  // only be redeemed through /api/auth/code, never through /auth/callback.
  const browserNonce = fromApp ? "" : randomHex(16);
  await q.run(env.DB, "DELETE FROM oauth_states WHERE created_at < ?", nowSec() - 600);
  await q.run(
    env.DB,
    "INSERT INTO oauth_states (state_hash, created_at, browser_hash) VALUES (?, ?, ?)",
    await sha256Hex(state),
    nowSec(),
    browserNonce ? await sha256Hex(browserNonce) : ""
  );
  const base = authBase(env, request);
  const target = new URL(env.MARGY_ID_URL || "https://id.narez.xyz");
  target.searchParams.set("oauth", "1");
  target.searchParams.set("client_id", env.MARGY_CLIENT_ID || "");
  target.searchParams.set("redirect_uri", fromApp ? "sloty67://auth/callback" : base + "/auth/callback");
  target.searchParams.set("scope", env.MARGY_SCOPES || "profile tiktok rewards coins:read coins:grant coins:spend");
  target.searchParams.set("state", state);
  if (!browserNonce) return redirect(target.toString());
  return redirect(target.toString(), {
    "Set-Cookie": cookie("mc_state", browserNonce, {
      maxAge: 600,
      path: "/auth",
      secure: url.protocol === "https:",
    }),
  });
}

export async function handleAuthCallback(env, request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  if (!code) return redirect("/?error=" + encodeURIComponent("Вход отменён"));
  const consumedState = state
    ? await q.one(
        env.DB,
        "DELETE FROM oauth_states WHERE state_hash = ? RETURNING created_at, browser_hash",
        await sha256Hex(state)
      )
    : null;
  const browserNonce = parseCookies(request).mc_state || "";
  const browserOk =
    consumedState &&
    consumedState.browser_hash &&
    browserNonce &&
    (await sha256Hex(browserNonce)) === consumedState.browser_hash;
  if (!consumedState || consumedState.created_at < nowSec() - 600 || !browserOk) {
    return redirect("/?error=" + encodeURIComponent("Проверка состояния не прошла"));
  }
  let info;
  let access;
  let token;
  try {
    token = await M.exchangeCode(env, code, authBase(env, request) + "/auth/callback");
    access = token.access_token || token.token || "";
    if (!access) return redirect("/?error=" + encodeURIComponent("Margy ID не выдал токен"));
    info = await M.userinfo(env, access);
  } catch {
    return redirect("/?error=" + encodeURIComponent("Не удалось войти через Margy ID"));
  }
  const scope = String((token && token.scope) || info.scope || env.MARGY_SCOPES || "");
  const user = await upsertUser(env, info, access, scope, false);
  const session = await makeSession(env, user.id);
  // Session lives only in the HttpOnly cookie below — never in the URL
  // fragment or localStorage, where any XSS/CDN script could read it.
  return redirect("/", {
    "Set-Cookie": cookie("mc_session", session, { maxAge: SESSION_TTL, secure: new URL(request.url).protocol === "https:" }),
  });
}

export async function handleAuthCodeExchange(env, request) {
  const url = new URL(request.url);
  const code = String(url.searchParams.get("code") || "");
  const state = String(url.searchParams.get("state") || "");
  if (!code || !state.endsWith(".app")) {
    return redirect("/?error=" + encodeURIComponent("Неверный запрос входа из приложения"));
  }
  const consumed = await q.one(
    env.DB,
    "DELETE FROM oauth_states WHERE state_hash = ? RETURNING created_at, browser_hash",
    await sha256Hex(state)
  );
  // App states are unbound (browser_hash = ''); a web-bound state must
  // never be redeemable through this endpoint.
  if (!consumed || consumed.created_at < nowSec() - 600 || consumed.browser_hash) {
    return redirect("/?error=" + encodeURIComponent("Ссылка входа устарела — войди ещё раз"));
  }
  let access;
  let info;
  let token;
  try {
    token = await M.exchangeCode(env, code, "sloty67://auth/callback");
    access = token.access_token || token.token || "";
    if (!access) return redirect("/?error=" + encodeURIComponent("Margy ID не выдал токен"));
    info = await M.userinfo(env, access);
  } catch {
    return redirect("/?error=" + encodeURIComponent("Не удалось войти через Margy ID"));
  }
  const scope = String(token.scope || info.scope || env.MARGY_SCOPES || "");
  const user = await upsertUser(env, info, access, scope, false);
  const session = await makeSession(env, user.id);
  // The Android WebView stores this HttpOnly cookie and sends it on
  // same-origin fetches; no token is handed to page JS any more.
  return redirect("/", {
    "Set-Cookie": cookie("mc_session", session, { maxAge: SESSION_TTL, secure: url.protocol === "https:" }),
  });
}

export async function handleAuthLogout(env, request) {
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") return redirect("/");
  const cookies = parseCookies(request);
  if (cookies.mc_session) {
    const hash = await sha256Hex(cookies.mc_session);
    await q.run(env.DB, "DELETE FROM sessions WHERE token_hash = ?", hash);
  }
  return redirect("/", { "Set-Cookie": clearCookie("mc_session", "/", new URL(request.url).protocol === "https:") });
}

export async function handleMockLogin(env, request) {
  if (!config(env).mock) return redirect("/");
  const host = new URL(request.url).hostname;
  if (!["localhost", "127.0.0.1", "::1", "local.test"].includes(host) && !env.ALLOW_MOCK_REMOTE) {
    return redirect("/");
  }
  const url = new URL(request.url);
  const name = String(url.searchParams.get("user") || "Тестер").slice(0, 30);
  const user = await upsertUser(
    env,
    { uid: "mock:" + name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), username: name, display_name: name },
    "",
    "mock",
    true
  );
  await q.run(env.DB, "UPDATE users SET coins = CASE WHEN coins = 0 THEN 10000 ELSE coins END WHERE id = ?", user.id);
  await ensureWallet(env, user.id);
  const session = await makeSession(env, user.id);
  return redirect("/", {
    "Set-Cookie": cookie("mc_session", session, { maxAge: SESSION_TTL, secure: new URL(request.url).protocol === "https:" }),
  });
}

export const schemaReady = new WeakSet();
