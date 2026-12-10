import test from "node:test";
import assert from "node:assert/strict";
import { feeRefreshAt, hourlyWithdrawFeeBps } from "../src/fees.js";

test("hourly withdrawal fee stays stable within the hour and rolls at the boundary", async () => {
  const start = 1796940000;
  const first = await hourlyWithdrawFeeBps("test-secret", start);
  const sameHour = await hourlyWithdrawFeeBps("test-secret", start + 1800);
  assert.equal(first, sameHour);
  assert.ok(first >= 200 && first <= 1000 && first % 100 === 0);
  assert.equal(feeRefreshAt(start), start + 3600);
  assert.equal(feeRefreshAt(start + 3599), start + 3600);
  assert.equal(feeRefreshAt(start + 3600), start + 7200);
});

test("hourly withdrawal fees cover the 2% to 10% range", async () => {
  const seen = new Set();
  for (let hour = 0; hour < 240; hour++) seen.add(await hourlyWithdrawFeeBps("range-secret", 1796937600 + hour * 3600));
  assert.ok(seen.size >= 8);
  for (const fee of seen) assert.ok(fee >= 200 && fee <= 1000 && fee % 100 === 0);
});
