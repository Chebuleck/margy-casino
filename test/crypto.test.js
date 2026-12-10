import test from "node:test";
import assert from "node:assert/strict";
import { decryptToken, encryptToken } from "../src/crypto.js";

const env = { TOKEN_KEY: Buffer.alloc(32, 7).toString("base64") };

test("access tokens are encrypted at rest and round-trip", async () => {
  const blob = await encryptToken(env, "secret-token");
  assert.ok(blob.startsWith("v1:"));
  assert.equal(await decryptToken(env, blob), "secret-token");
  assert.equal(await decryptToken(env, "plain:secret-token"), "");
});

test("encrypting without TOKEN_KEY fails closed", async () => {
  await assert.rejects(() => encryptToken({}, "secret-token"), /TOKEN_KEY/);
  await assert.rejects(() => encryptToken({ TOKEN_KEY: "not-base64" }, "secret-token"), /TOKEN_KEY/);
});
