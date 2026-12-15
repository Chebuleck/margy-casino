const encoder = new TextEncoder();

export function toHex(bytes) {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function fromHex(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function randomHex(bytes = 32) {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return toHex(digest);
}

const hmacKeyCache = new Map();
async function hmacKey(key) {
  let cached = hmacKeyCache.get(key);
  if (!cached) {
    cached = crypto.subtle.importKey("raw", encoder.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    hmacKeyCache.set(key, cached);
  }
  return cached;
}

export async function hmacHex(key, message) {
  const cryptoKey = await hmacKey(key);
  const signature = await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(message));
  return toHex(signature);
}

export async function floatStream(serverSeed, clientSeed, nonce, count) {
  const out = [];
  let block = 0;
  while (out.length < count) {
    const hex = await hmacHex(serverSeed, `${clientSeed}:${nonce}:${block}`);
    for (let i = 0; i + 8 <= hex.length && out.length < count; i += 8) {
      out.push(parseInt(hex.slice(i, i + 8), 16) / 4294967296);
    }
    block++;
  }
  return out;
}

export function intFrom(float, maxExclusive) {
  return Math.floor(float * maxExclusive);
}
