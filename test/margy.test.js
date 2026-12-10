import test from "node:test";
import assert from "node:assert/strict";
import { appBudget, coinBalance, parseUser } from "../src/margy.js";

test("parses profile, avatar and platform badges", () => {
  const user = parseUser({
    user: {
      uid: 42,
      username: "cloud",
      display_name: "Cloud",
      avatar_url: "https://cdn.example/avatar.png",
      platform_badges: {
        store: [{ id: "supporter", title_ru: "Поддержка", image: "supporter.png", colour: "#2ec476" }],
        gram: [{ badge: "chat_owner", title: "Владелец чата" }],
      },
      tiktok: { badges: [{ id: "margyid", title: "Margy ID", image: "https://cdn.example/margyid.png" }] },
    },
    badges: ["owner", { id: "hidden", title: "Скрытый", hidden: true },
      { id: "unworn", title: "Не надет", shown: false }],
  });
  assert.equal(user.uid, "42");
  assert.equal(user.handle, "cloud");
  assert.equal(user.nickname, "Cloud");
  assert.equal(user.avatar, "https://cdn.example/avatar.png");
  assert.deepEqual(user.badges.map((b) => b.id), ["supporter", "chat_owner", "owner", "margyid"]);
  assert.equal(user.badges[0].title, "Поддержка");
  assert.equal(user.badges[0].colour, "#2ec476");
  assert.equal(user.badges[2].title, "Owner");
});

test("deduplicates badges and tolerates missing fields", () => {
  const user = parseUser({
    user: { uid: "7", badges: [{ id: "margyid", title: "Margy ID" }, { id: "margyid", title: "Margy ID" }] },
    platform_badges: { chat_titles: ["vip"] },
  });
  assert.deepEqual(user.badges.map((b) => b.id), ["margyid", "vip"]);
  assert.equal(user.badges[1].title, "Vip");
  assert.deepEqual(parseUser({}).badges, []);
});

test("reads rewards badges and TikTok avatar from real userinfo shape", () => {
  const user = parseUser({
    sub: "1341",
    id: 1341,
    username: "4ebuleck",
    display_name: "...",
    avatar_url: "",
    rewards: {
      tiktok: [
        {
          badges: [
            { id: "party_hat", title: "Праздничный колпак", colour: "F2B33D", image: "party_hat.png", shown: true },
            { id: "margyid", title: "Margy ID", colour: "2EC476", image: "margyid.png", shown: true },
          ],
          frames: [{ id: "gold_frame", title: "Золотая рамка", image: "gold.png" }],
          fonts: [{ id: "font", title: "Шрифт", image: "font.png" }],
        },
      ],
      store: [],
      chat_titles: [],
      gram: [],
    },
    tiktok_accounts: [{ uid: "7339", handle: "4ebuleck6", avatar_url: "https://cdn.example/avatar.webp" }],
  });
  assert.equal(user.avatar, "https://cdn.example/avatar.webp");
  assert.deepEqual(user.badges.map((b) => b.id), ["party_hat", "margyid"]);
  assert.equal(user.badges[0].image, "party_hat.png");
});

test("reads Margy coin balance and app budget field names", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const body = String(url).includes("/coins/balance")
      ? { total_coins: 191, accounts: [{ uid: "1", coins: 191 }] }
      : { client_id: "app", coins_budget: 250 };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    assert.equal(await coinBalance({ MARGY_ID_URL: "https://id.narez.xyz" }, "token"), 191);
    assert.equal(await appBudget({ MARGY_ID_URL: "https://id.narez.xyz", MARGY_CLIENT_ID: "app", MARGY_CLIENT_SECRET: "secret" }), 250);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("parses worn frame and nickname font from rewards", () => {
  const user = parseUser({
    uid: "9",
    username: "player",
    rewards: {
      tiktok: [
        {
          badges: [],
          frames: [
            { id: "hidden_frame", title: "Скрытая", image: "no.png", shown: false },
            { id: "gold", title: "Золотая рамка", image: "gold.png", shown: true },
          ],
          fonts: [
            { id: "font1", title: "Неон", family: "Rubik Neon", shown: true },
            { id: "font2", title: "Ломаный", url: "https://cdn.example/bad.woff2", shown: false },
          ],
        },
      ],
    },
  });
  assert.equal(user.frame.id, "gold");
  assert.equal(user.frame.image, "gold.png");
  assert.equal(user.font.id, "font1");
  assert.equal(user.font.family, "Rubik Neon");
  assert.deepEqual(user.badges, []);
});
