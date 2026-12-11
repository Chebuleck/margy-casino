import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/index.js";

const norm = (value) => {
  if (value === undefined) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  return value;
};

class Statement {
  constructor(db, sql, args = []) {
    this.db = db;
    this.sql = sql;
    this.args = args;
  }
  bind(...args) {
    return new Statement(this.db, this.sql, args.map(norm));
  }
  first(...args) {
    const rows = this.db.prepare(this.sql).all(...(args.length ? args.map(norm) : this.args));
    return rows[0] || null;
  }
  all(...args) {
    return {
      results: this.db.prepare(this.sql).all(...(args.length ? args.map(norm) : this.args)),
      success: true,
    };
  }
  run(...args) {
    const res = this.db.prepare(this.sql).run(...(args.length ? args.map(norm) : this.args));
    return { success: true, meta: { changes: res.changes, last_row_id: Number(res.lastInsertRowid) } };
  }
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

export function createEnv({ file = ":memory:", assetsDir = null, overrides = {}, schemaPath = null } = {}) {
  const sqlite = new DatabaseSync(file);
  if (schemaPath) sqlite.exec(fs.readFileSync(schemaPath, "utf8"));

  const DB = {
    prepare(sql) {
      return new Statement(sqlite, sql);
    },
    batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const out = statements.map((st) => st.run());
        sqlite.exec("COMMIT");
        return out;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };

  const ASSETS = {
    async fetch(request) {
      if (!assetsDir) return new Response("Not found", { status: 404 });
      const url = new URL(request.url);
      let rel = decodeURIComponent(url.pathname);
      if (rel === "/") rel = "/index.html";
      const file = path.join(assetsDir, rel);
      if (file.startsWith(assetsDir) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        return new Response(fs.readFileSync(file), {
          headers: { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" },
        });
      }
      const index = path.join(assetsDir, "index.html");
      if (fs.existsSync(index)) {
        return new Response(fs.readFileSync(index), { headers: { "Content-Type": TYPES[".html"] } });
      }
      return new Response("Not found", { status: 404 });
    },
  };

  const env = {
    DB,
    ASSETS,
    APP_NAME: "Слоты 67",
    MARGY_ID_URL: "https://id.narez.xyz",
    MARGY_SCOPES: "profile tiktok rewards coins:grant coins:spend",
    MOCK_MARGY: "1",
    MIN_BET: "5",
    MAX_BET: "100",
    DAILY_WAGER: "5000",
    MAX_WIN: "2000",
    MIN_DEPOSIT: "50",
    MIN_WITHDRAW: "50",
    ADMIN_UIDS: "mock:boss",
    TOKEN_KEY: Buffer.alloc(32, 7).toString("base64"),
    ...overrides,
  };

  return {
    env,
    sqlite,
    close() {
      sqlite.close();
    },
  };
}

export class Client {
  constructor(base = "http://local.test", env) {
    this.base = base;
    this.env = env;
    this.cookies = new Map();
  }
  async call(method, pathname, body, headers = {}) {
    const init = { method, headers: { ...headers } };
    if (body !== undefined) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    if (this.cookies.size) {
      init.headers.Cookie = [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    }
    if (!init.headers.Origin) init.headers.Origin = new URL(this.base).origin;
    const request = new Request(this.base + pathname, init);
    const response = await worker.fetch(request, this.env, {});
    const setCookie = response.headers.get("Set-Cookie");
    if (setCookie) {
      const [pair] = setCookie.split(";");
      const i = pair.indexOf("=");
      this.cookies.set(pair.slice(0, i), pair.slice(i + 1));
    }
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { status: response.status, data, headers: response.headers };
  }
  get(pathname) {
    return this.call("GET", pathname);
  }
  post(pathname, body = {}) {
    return this.call("POST", pathname, body);
  }
}

