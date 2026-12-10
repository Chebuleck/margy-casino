export class MargyError extends Error {
  constructor(message, status = 0, code = "") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function baseUrl(env) {
  return (env.MARGY_ID_URL || "https://id.narez.xyz").replace(/\/+$/, "");
}

async function call(env, path, { method = "GET", body = null, headers = {} } = {}) {
  const options = {
    method,
    headers: { Accept: "application/json", ...headers },
    signal: AbortSignal.timeout(20000),
  };
  if (body !== null) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(baseUrl(env) + path, options);
  } catch (error) {
    throw new MargyError("Margy ID не отвечает", 0, "network");
  }
  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!response.ok) {
    throw new MargyError(data.error || `Ошибка Margy ID (${response.status})`, response.status, data.error || "");
  }
  return data;
}

export async function exchangeCode(env, code) {
  return call(env, "/api/oauth/token", {
    method: "POST",
    body: { code, client_id: env.MARGY_CLIENT_ID, client_secret: env.MARGY_CLIENT_SECRET },
  });
}

export async function userinfo(env, token) {
  return call(env, "/api/oauth/userinfo", {
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function parseUser(info) {
  const src = info.user || info.account || info.profile || info;
  const tiktok = src.tiktok || info.tiktok || {};
  const uid = String(
    src.uid ?? src.id ?? src.user_id ?? src.margy_uid ?? info.uid ?? info.sub ?? info.id ?? ""
  );
  const handle = String(
    src.username ?? src.handle ?? src.login ?? tiktok.username ?? tiktok.handle ?? ""
  );
  const nickname = String(
    src.display_name ?? src.nickname ?? src.name ?? src.first_name ?? handle ?? ""
  );
  const avatar = String(
    src.avatar_url ?? src.avatar ?? src.photo ?? tiktok.avatar_url ?? tiktok.avatar ?? ""
  );
  return { uid, handle, nickname, avatar };
}

function asInt(value, fallback = 0) {
  const number = Math.floor(Number(value));
  return Number.isFinite(number) ? number : fallback;
}

export async function coinBalance(env, token) {
  const data = await call(env, "/api/oauth/coins/balance", {
    headers: { Authorization: `Bearer ${token}` },
  });
  const source = data.coins && typeof data.coins === "object" ? data.coins : data;
  return asInt(source.balance ?? source.amount ?? source.coins ?? source.value, 0);
}

export async function spendCoins(env, token, amount, note) {
  const data = await call(env, "/api/oauth/coins/spend", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "X-Client-Secret": env.MARGY_CLIENT_SECRET },
    body: { amount, note },
  });
  return data;
}

export async function grantCoins(env, token, amount, note) {
  const data = await call(env, "/api/oauth/coins/grant", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "X-Client-Secret": env.MARGY_CLIENT_SECRET },
    body: { amount, note },
  });
  return data;
}

export async function appBudget(env) {
  const headers = { "X-Client-Secret": env.MARGY_CLIENT_SECRET, "X-Client-Id": env.MARGY_CLIENT_ID };
  const attempts = [
    () => call(env, "/api/oauth/app/budget", { headers }),
    () =>
      call(env, `/api/oauth/app/budget?client_id=${encodeURIComponent(env.MARGY_CLIENT_ID)}`, {
        headers: { "X-Client-Secret": env.MARGY_CLIENT_SECRET },
      }),
    () =>
      call(env, "/api/oauth/app/budget", {
        headers: {
          Authorization:
            "Basic " +
            btoa(`${env.MARGY_CLIENT_ID}:${env.MARGY_CLIENT_SECRET}`),
        },
      }),
  ];
  let lastError = null;
  for (const attempt of attempts) {
    try {
      const data = await attempt();
      const source = data.budget && typeof data.budget === "object" ? data.budget : data;
      const value =
        source.balance ?? source.amount ?? source.budget ?? source.coins ?? source.value ?? null;
      if (value === null) return null;
      return asInt(value, 0);
    } catch (error) {
      lastError = error;
    }
  }
  if (lastError) throw lastError;
  return null;
}
