import http from "node:http";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createEnv } from "./local/env.mjs";
import worker from "./src/index.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const dbFile = path.join(root, "dev.db");
if (process.argv.includes("--reset") && fs.existsSync(dbFile)) fs.unlinkSync(dbFile);
const { env } = createEnv({
  file: dbFile,
  assetsDir: path.join(root, "public"),
  schemaPath: path.join(root, "schema.sql"),
});

const port = Number(process.env.PORT || 8787);
const server = http.createServer(async (req, res) => {
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks);
    const request = new Request(`http://${req.headers.host}${req.url}`, {
      method: req.method,
      headers: req.headers,
      body,
    });
    const response = await worker.fetch(request, env, {});
    res.statusCode = response.status;
    response.headers.forEach((value, key) => res.setHeader(key, value));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error(error);
    res.statusCode = 500;
    res.end(JSON.stringify({ error: "dev server error" }));
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Clover dev: http://127.0.0.1:${port}`);
});
