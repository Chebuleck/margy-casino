import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createEnv } from "../local/env.mjs";
import worker from "../src/index.js";
import { sha256Hex } from "../src/fair.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.join(here, "..", "schema.sql");
const nowSec = () => Math.floor(Date.now() / 1000);

// Real (non-mock) auth, but Margy ID pointed at a dead port so the code
// exchange fails fast and deterministically with "Не удалось войти".
function setup() {
  return createEnv({
    schemaPath,
    overrides: { MOCK_MARGY: "0", MARGY_ID_URL: "http://127.0.0.1:1" },
  });
}

async function call(env, url, headers = {}) {
  return worker.fetch(new Request("http://local.test" + url, { headers }), env, {});
}

function setCookies(res) {
  const raw = res.headers.get("Set-Cookie") || "";
  return raw.split(", ").filter(Boolean);
}

async function seedState(env, state, browserHash = "") {
  await env.DB.prepare(
    "INSERT INTO oauth_states (state_hash, created_at, browser_hash) VALUES (?, ?, ?)"
  )
    .bind(await sha256Hex(state), nowSec(), browserHash)
    .run();
}

test("auth/start (web) binds state to an HttpOnly mc_state cookie", async () => {
  const { env, close } = setup();
  const res = await call(env, "/auth/start");
  assert.equal(res.status, 302);
  const location = res.headers.get("Location");
  const state = new URL(location).searchParams.get("state");
  assert.ok(state && !state.endsWith(".app"));

  const cookies = setCookies(res);
  const mcState = cookies.find((c) => c.startsWith("mc_state="));
  assert.ok(mcState, "mc_state cookie must be set");
  assert.match(mcState, /HttpOnly/);
  assert.match(mcState, /Path=\/auth/);
  const nonce = decodeURIComponent(mcState.split(";")[0].slice("mc_state=".length));
  assert.notEqual(nonce, state);

  const row = await env.DB.prepare("SELECT * FROM oauth_states WHERE state_hash = ?")
    .bind(await sha256Hex(state))
    .first();
  assert.ok(row);
  assert.equal(row.browser_hash, await sha256Hex(nonce));
  close();
});

test("auth/start?app=1 leaves the state unbound and sets no mc_state cookie", async () => {
  const { env, close } = setup();
  const res = await call(env, "/auth/start?app=1");
  assert.equal(res.status, 302);
  const state = new URL(res.headers.get("Location")).searchParams.get("state");
  assert.ok(state.endsWith(".app"));
  assert.ok(!setCookies(res).some((c) => c.startsWith("mc_state=")));

  const row = await env.DB.prepare("SELECT * FROM oauth_states WHERE state_hash = ?")
    .bind(await sha256Hex(state))
    .first();
  assert.ok(row);
  assert.equal(row.browser_hash || "", "");
  close();
});

test("auth/callback without the mc_state cookie is rejected (login CSRF) and consumes the state", async () => {
  const { env, close } = setup();
  const state = "web-state-no-cookie";
  await seedState(env, state, await sha256Hex("right-nonce"));

  const res = await call(env, `/auth/callback?code=abc&state=${state}`);
  assert.equal(res.status, 302);
  const location = res.headers.get("Location");
  assert.match(location, /%D0%9F%D1%80%D0%BE%D0%B2%D0%B5%D1%80%D0%BA%D0%B0/); // Проверка состояния…
  assert.ok(!/mc_session=/.test(res.headers.get("Set-Cookie") || ""));

  // State was consumed even on failure: retrying with the right cookie fails too.
  const retry = await call(env, `/auth/callback?code=abc&state=${state}`, {
    Cookie: "mc_state=right-nonce",
  });
  assert.match(retry.headers.get("Location"), /%D0%9F%D1%80%D0%BE%D0%B2%D0%B5%D1%80%D0%BA%D0%B0/);
  close();
});

test("auth/callback with a wrong mc_state cookie is rejected", async () => {
  const { env, close } = setup();
  const state = "web-state-wrong-cookie";
  await seedState(env, state, await sha256Hex("right-nonce"));
  const res = await call(env, `/auth/callback?code=abc&state=${state}`, {
    Cookie: "mc_state=wrong-nonce",
  });
  assert.match(res.headers.get("Location"), /%D0%9F%D1%80%D0%BE%D0%B2%D0%B5%D1%80%D0%BA%D0%B0/);
  close();
});

test("auth/callback with the right mc_state passes binding and never puts a session in the URL", async () => {
  const { env, close } = setup();
  const state = "web-state-right-cookie";
  await seedState(env, state, await sha256Hex("right-nonce"));
  const res = await call(env, `/auth/callback?code=abc&state=${state}`, {
    Cookie: "mc_state=right-nonce",
  });
  const location = res.headers.get("Location");
  // Binding passed -> failure is now at the (dead) Margy exchange, not at state check.
  assert.match(decodeURIComponent(location), /Не удалось войти/);
  assert.ok(!location.includes("#auth="), "session token must not be in the URL fragment");
  close();
});

test("app state cannot be redeemed at the web callback", async () => {
  const { env, close } = setup();
  const state = "app-state-for-web.app";
  await seedState(env, state, "");
  const res = await call(env, `/auth/callback?code=abc&state=${encodeURIComponent(state)}`, {
    Cookie: "mc_state=anything",
  });
  assert.match(res.headers.get("Location"), /%D0%9F%D1%80%D0%BE%D0%B2%D0%B5%D1%80%D0%BA%D0%B0/);
  close();
});

test("web-bound state cannot be redeemed through /api/auth/code", async () => {
  const { env, close } = setup();
  const state = "bound-state.app";
  await seedState(env, state, await sha256Hex("some-nonce"));
  const res = await call(env, `/api/auth/code?code=abc&state=${state}`);
  assert.match(decodeURIComponent(res.headers.get("Location")), /Ссылка входа устарела/);
  close();
});

test("app state passes /api/auth/code binding and fails only at the Margy exchange, with no token in the URL", async () => {
  const { env, close } = setup();
  const state = "free-app-state.app";
  await seedState(env, state, "");
  const res = await call(env, `/api/auth/code?code=abc&state=${state}`);
  const location = res.headers.get("Location");
  assert.match(decodeURIComponent(location), /Не удалось войти/);
  assert.ok(!location.includes("#auth="));
  close();
});

test("mock login redirects to / with an HttpOnly cookie and no fragment token", async () => {
  const { env, close } = createEnv({ schemaPath });
  const res = await call(env, "/api/mock/login?user=alice");
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("Location"), "/");
  const cookie = res.headers.get("Set-Cookie") || "";
  assert.match(cookie, /^mc_session=/);
  assert.match(cookie, /HttpOnly/);
  close();
});

test("web auth callback completes against a working Margy ID and sets the session cookie", async () => {
  const http = await import("node:http");
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/api/oauth/token") {
        assert.match(body, /"code":"good-code"/);
        res.end(JSON.stringify({ access_token: "at-regress", token_type: "Bearer", scope: "profile" }));
      } else if (req.url === "/api/oauth/userinfo") {
        assert.equal(req.headers.authorization, "Bearer at-regress");
        res.end(JSON.stringify({ user: { uid: "regress-uid", username: "regress", display_name: "Regress" } }));
      } else {
        res.statusCode = 404;
        res.end("{}");
      }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const { env, close } = createEnv({
    schemaPath,
    overrides: { MOCK_MARGY: "0", MARGY_ID_URL: `http://127.0.0.1:${port}` },
  });
  try {
    const state = "web-state-working-margy";
    await seedState(env, state, await sha256Hex("nonce-ok"));
    const res = await call(env, `/auth/callback?code=good-code&state=${state}`, {
      Cookie: "mc_state=nonce-ok",
    });
    assert.equal(res.status, 302, "callback must redirect, not 500");
    assert.equal(res.headers.get("Location"), "/");
    const cookie = res.headers.get("Set-Cookie") || "";
    assert.match(cookie, /^mc_session=/);
    assert.match(cookie, /HttpOnly/);
    const row = await env.DB.prepare("SELECT * FROM users WHERE margy_uid = ?").bind("regress-uid").first();
    assert.ok(row, "user row must be created");
    assert.equal(row.handle, "regress");
  } finally {
    close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("logging in on a second client keeps other live sessions valid", async () => {
  const { env, close } = createEnv({ schemaPath });
  try {
    const login = async () => {
      const res = await call(env, "/api/mock/login?user=alice");
      assert.equal(res.status, 302);
      return /mc_session=([^;]+)/.exec(res.headers.get("Set-Cookie") || "")[1];
    };
    const appToken = await login();
    const webToken = await login();
    assert.ok(appToken && webToken);
    assert.notEqual(appToken, webToken);
    const appState = await call(env, "/api/state", { Cookie: `mc_session=${appToken}` });
    const webState = await call(env, "/api/state", { Cookie: `mc_session=${webToken}` });
    assert.equal(appState.status, 200, "app session must survive a web login");
    assert.equal(webState.status, 200, "web session must be valid");
  } finally {
    close();
  }
});
