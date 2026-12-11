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

export async function exchangeCode(env, code, redirectUri) {
  return call(env, "/api/oauth/token", {
    method: "POST",
    body: {
      code,
      client_id: env.MARGY_CLIENT_ID,
      client_secret: env.MARGY_CLIENT_SECRET,
      ...(redirectUri ? { redirect_uri: redirectUri } : {}),
    },
  });
}

export async function userinfo(env, token) {
  return call(env, "/api/oauth/userinfo", {
    headers: { Authorization: `Bearer ${token}` },
  });
}

function badgeTitle(value) {
  return value.replace(/^badge:/, "").replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function normalizeBadge(raw) {
  if (!raw) return null;
  if (typeof raw === "string") {
    const id = raw.trim();
    return id ? { id, title: badgeTitle(id), image: "", colour: "" } : null;
  }
  if (typeof raw !== "object" || raw.hidden === true || raw.shown === false) return null;
  const id = String(raw.id ?? raw.badge ?? raw.slug ?? raw.code ?? raw.name ?? "").trim();
  const title = String(raw.title_ru ?? raw.title ?? raw.name ?? raw.label ?? id).trim();
  const image = String(raw.image ?? raw.icon ?? raw.icon_url ?? raw.picture ?? raw.avatar ?? "").trim();
  const colour = String(raw.colour ?? raw.color ?? "").trim();
  if (!id && !title && !image) return null;
  return { id: id || title, title: title || id, image, colour };
}

function collectBadges(value, out) {
  if (!value) return;
  if (Array.isArray(value)) {
    for (const item of value) {
      const badge = normalizeBadge(item);
      if (badge) out.push(badge);
    }
    return;
  }
  if (typeof value !== "object") return;
  if (value.id || value.badge || value.image || value.title || value.name) {
    const badge = normalizeBadge(value);
    if (badge) out.push(badge);
    return;
  }
  for (const item of Object.values(value)) collectBadges(item, out);
}

function collectRewards(value, out) {
  if (!value || typeof value !== "object") return;
  for (const [key, items] of Object.entries(value)) {
    if (key === "frames" || key === "fonts") continue;
    if (Array.isArray(items)) {
      for (const item of items) {
        if (item && typeof item === "object" && Array.isArray(item.badges)) collectBadges(item.badges, out);
        else collectBadges(item, out);
      }
    } else {
      collectBadges(items, out);
    }
  }
}

function normalizeCosmetic(raw) {
  const base = normalizeBadge(raw);
  if (!base) return null;
  if (typeof raw !== "object") return { ...base, family: "", url: "" };
  const family = String(raw.family ?? raw.font_family ?? raw.fontFamily ?? raw.css_family ?? "").trim();
  const url = String(raw.url ?? raw.src ?? raw.file ?? raw.href ?? raw.font_url ?? raw.fontUrl ?? "").trim();
  return { ...base, family, url };
}

function collectCosmetics(value, out) {
  if (!Array.isArray(value)) return;
  for (const item of value) {
    const cosmetic = normalizeCosmetic(item);
    if (cosmetic) out.push(cosmetic);
  }
}

function parseCosmetic(info, src, tiktok, accounts, kind) {
  const found = [];
  for (const obj of [src, info, tiktok, ...accounts]) {
    if (obj && typeof obj === "object") collectCosmetics(obj[kind], found);
  }
  for (const rewards of [src.rewards, info.rewards]) {
    if (!rewards || typeof rewards !== "object") continue;
    collectCosmetics(rewards[kind], found);
    if (Array.isArray(rewards.tiktok)) {
      for (const account of rewards.tiktok) {
        if (account && typeof account === "object") collectCosmetics(account[kind], found);
      }
    }
  }
  if (!found.length) return null;
  const rich = found.find((item) => (kind === "frames" ? item.image : item.url || item.family));
  return rich || found[0];
}

function parseBadges(info, src, tiktok) {
  const found = [];
  collectBadges(src.badges, found);
  collectBadges(src.all_badges, found);
  collectBadges(src.platform_badges, found);
  collectBadges(info.badges, found);
  collectBadges(info.all_badges, found);
  collectBadges(info.platform_badges, found);
  collectBadges(tiktok.badges, found);
  collectBadges(tiktok.all_badges, found);
  collectRewards(src.rewards, found);
  collectRewards(info.rewards, found);
  const unique = new Map();
  for (const badge of found) {
    const key = badge.id || badge.title || badge.image;
    if (key && !unique.has(key)) unique.set(key, badge);
  }
  return [...unique.values()];
}

function firstText(...values) {
  for (const value of values) {
    if (value === undefined || value === null) continue;
    const text = String(value).trim();
    if (text) return text;
  }
  return "";
}

export function parseUser(info) {
  const src = info.user || info.account || info.profile || info;
  const tiktok = src.tiktok || info.tiktok || {};
  const accounts = [src.tiktok_accounts, info.tiktok_accounts, tiktok.tiktok_accounts].find(Array.isArray) || [];
  const account = accounts.find((item) => item && item.avatar_url) || {};
  const uid = String(
    src.uid ?? src.id ?? src.user_id ?? src.margy_uid ?? info.uid ?? info.sub ?? info.id ?? ""
  );
  const handle = String(
    src.username ?? src.handle ?? src.login ?? tiktok.username ?? tiktok.handle ?? ""
  );
  const nickname = String(
    src.display_name ?? src.nickname ?? src.name ?? src.first_name ?? handle ?? ""
  );
  const avatar = firstText(
    src.avatar_url,
    src.avatar,
    src.photo,
    tiktok.avatar_url,
    tiktok.avatar,
    account.avatar_url
  );
  return {
    uid,
    handle,
    nickname,
    avatar,
    badges: parseBadges(info, src, tiktok),
    frame: parseCosmetic(info, src, tiktok, accounts, "frames"),
    font: parseCosmetic(info, src, tiktok, accounts, "fonts"),
  };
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
  const direct = source.total_coins ?? source.totalCoins ?? source.balance ?? source.amount ?? source.coins ?? source.value;
  if (direct !== undefined && direct !== null && !Array.isArray(direct)) return asInt(direct, 0);
  const accounts = Array.isArray(source.accounts) ? source.accounts : Array.isArray(data.accounts) ? data.accounts : [];
  return accounts.reduce((sum, item) => sum + asInt(item && (item.coins ?? item.balance ?? item.amount), 0), 0);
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
        source.balance ?? source.amount ?? source.budget ?? source.coins ?? source.coins_budget ?? source.value ?? null;
      if (value === null) return null;
      return asInt(value, 0);
    } catch (error) {
      lastError = error;
    }
  }
  if (lastError) throw lastError;
  return null;
}
