const encoder = new TextEncoder();

export function b64encode(bytes) {
  let binary = "";
  const view = new Uint8Array(bytes);
  for (let i = 0; i < view.length; i++) binary += String.fromCharCode(view[i]);
  return btoa(binary);
}

export function b64decode(text) {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function keyBytes(env) {
  const raw = env.TOKEN_KEY || "";
  if (!raw) return null;
  try {
    const bytes = b64decode(raw);
    if (bytes.length === 32) return bytes;
  } catch {}
  return null;
}

export async function encryptToken(env, token) {
  const key = keyBytes(env);
  if (!key) throw new Error("TOKEN_KEY is not configured");
  const cryptoKey = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, cryptoKey, encoder.encode(token));
  return "v1:" + b64encode(iv) + ":" + b64encode(cipher);
}

export async function decryptToken(env, blob) {
  if (!blob) return "";
  if (blob.startsWith("plain:")) return "";
  const key = keyBytes(env);
  if (!key) return "";
  const parts = blob.split(":");
  if (parts.length !== 3 || parts[0] !== "v1") return "";
  try {
    const cryptoKey = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["decrypt"]);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: b64decode(parts[1]) },
      cryptoKey,
      b64decode(parts[2])
    );
    return new TextDecoder().decode(plain);
  } catch {
    return "";
  }
}

export function parseCookies(request) {
  const header = request.headers.get("Cookie") || "";
  const out = {};
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const name = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (name) {
      try {
        out[name] = decodeURIComponent(value);
      } catch {
        out[name] = value;
      }
    }
  }
  return out;
}

export function cookie(name, value, { maxAge = 0, path = "/", httpOnly = true, secure = true } = {}) {
  let out = `${name}=${encodeURIComponent(value)}; Path=${path}; SameSite=Lax`;
  if (httpOnly) out += "; HttpOnly";
  if (maxAge > 0) out += `; Max-Age=${maxAge}`;
  if (secure) out += "; Secure";
  return out;
}

export function clearCookie(name, path = "/", secure = true) {
  return `${name}=; Path=${path}; SameSite=Lax; HttpOnly${secure ? "; Secure" : ""}; Max-Age=0`;
}

export function randomId() {
  return crypto.randomUUID();
}
