const encoder = new TextEncoder();

export function feeRefreshAt(now = Math.floor(Date.now() / 1000)) {
  return (Math.floor(now / 3600) + 1) * 3600;
}

export async function hourlyWithdrawFeeBps(secret, now = Math.floor(Date.now() / 1000)) {
  const hour = Math.floor(now / 3600);
  const keyBytes = encoder.encode(secret || "slots67-withdraw-fee");
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`withdraw-fee:${hour}`)));
  const random = new DataView(digest.buffer, digest.byteOffset, digest.byteLength).getUint32(0);
  return 200 + (random % 9) * 100;
}
